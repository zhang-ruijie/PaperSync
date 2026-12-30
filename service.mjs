// One loopback listener per project, paper and Codex conversation. The listener
// owns the port across worker crashes. Only fresh connections are forwarded.
import fs from 'node:fs'
import net from 'node:net'
import http from 'node:http'
import {fork} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {acquire,alive} from './lock.mjs'
import {root} from './runtime.mjs'

const host='127.0.0.1'
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const thread=process.env.CODEX_THREAD_ID||''
const key=createHash('sha256').update(JSON.stringify([root,resolve(root+'paper.json'),thread,'library-v1'])).digest('hex')
const dir=root+'.papersync-runtime/',file=dir+key+'.json',lock=file+'.lock'
const url=s=>'http://'+host+':'+s.port+'/'+s.token
function previous(){
 try{
  const s=JSON.parse(fs.readFileSync(file,'utf8'))
  if(s.key===key&&uuid.test(s.token)&&Number.isInteger(s.port)&&s.port>1023&&s.port<=65535)return s
 }catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e}
}
function record(s){
 const tmp=file+'.'+randomUUID()
 fs.writeFileSync(tmp,JSON.stringify(s),{mode:0o600,flag:'wx'})
 fs.renameSync(tmp,file)
}
async function running(){
 const s=previous()
 if(!s||!alive(s.owner)||!uuid.test(s.instance))return
 try{
  // A stale port can belong to another program. Never send the document URL
  // or stop a service until the endpoint has identified this instance.
  const r=await fetch('http://'+host+':'+s.port+'/',{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(1000)})
  if(r.status===204&&r.headers.get('X-PaperSync-Instance')===s.instance)return s
 }catch{}
}
// Reconnect only a conversation which has already opened this editor.
// A fresh conversation or a deliberate --stop never starts a web service.
export async function recoverConversation(){
 if(!uuid.test(thread))return
 const s=previous()
 if(s?.active&&!alive(s.owner))await launch()
}
export async function launch(stop=false){
 if(thread&&!uuid.test(thread))throw Error('无效的 Codex 会话标识')
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const live=await running()
 if(stop){
  if(!live)throw Error('当前会话没有可核实的运行实例')
  // Windows terminates a process immediately on SIGTERM. Request cooperative
  // shutdown so the worker, active flag and lock are released on every OS.
  fs.writeFileSync(file+'.stop',live.instance,{mode:0o600})
  for(let i=0;i<100&&fs.existsSync(lock);i++)await sleep(50)
  if(fs.existsSync(lock))throw Error('仍在等待 PaperSync 停止')
  return '已停止当前会话的 PaperSync'
 }
 if(live)return url(live)
 const child=fork(fileURLToPath(import.meta.url),['--supervise'],{detached:true,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']})
 return new Promise((ok,no)=>{
  child.once('error',no)
  child.once('exit',()=>no(Error('本地服务未能启动')))
  child.once('message',m=>{
   if(child.connected)child.disconnect()
   child.unref()
   if(m.error)no(Error(m.error));else ok(m.url)
  })
 })
}
function listen(server,port){
 return new Promise((ok,no)=>{
  server.once('error',no)
  server.listen(port,host,()=>{server.off('error',no);ok()})
 })
}
async function supervise(){
 let release
 try{release=acquire(lock)}catch(e){
  // An independent window may have launched a few milliseconds earlier.
  for(let i=0;i<100;i++){
   const existing=await running()
   if(existing)return process.send({url:url(existing)})
   if(!fs.existsSync(lock))break
   await sleep(100)
  }
  throw e
 }
 process.once('exit',release)
 const prior=previous()
 const s={key,token:prior?.token||randomUUID(),instance:randomUUID(),owner:process.pid,worker:null,active:true}
 let child,ready=false,started=false,stopping=false,attempt=0,retry,healthy,heartbeat=0
 const pending=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Connection','close')
  if(req.headers.host!==host+':'+s.port)return res.writeHead(404).end()
  if(req.method==='HEAD'&&req.url==='/')return res.writeHead(204,{'X-PaperSync-Instance':s.instance}).end()
  if(req.url!=='/'+s.token&&!req.url.startsWith('/'+s.token+'?paper='))return res.writeHead(404).end()
  if(req.method==='GET')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="2"><title>PaperSync</title><p>正在恢复 PaperSync，页面会自动重新打开…</p>')
  res.writeHead(503,{'Retry-After':'2'}).end('正在恢复 PaperSync')
 })
 const listener=net.createServer({pauseOnConnect:true},socket=>{
  socket.on('error',()=>socket.destroy())
  if(!ready||!child?.connected){
   pending.emit('connection',socket);socket.resume()
   return
  }
  child.send({socket:true},socket,err=>{if(err)socket.destroy()})
 })
 try{await listen(listener,prior?.port||0)}
 catch(e){
  if(e.code!=='EADDRINUSE'||!prior)throw e
  s.token=randomUUID()
  await listen(listener,0)
 }
 s.port=listener.address().port
 const stop=()=>{
  if(stopping)return
  stopping=true;clearTimeout(retry);clearTimeout(healthy)
  if(started)record({...s,active:false,worker:null})
  fs.rmSync(file+'.stop',{force:true})
  listener.close()
  if(!child)return process.exit(0)
  child.kill('SIGTERM')
  setTimeout(()=>child?.kill('SIGKILL'),4000).unref()
 }
 process.once('SIGTERM',stop);process.once('SIGINT',stop)
 setInterval(()=>{
  if(!stopping&&fs.existsSync(file+'.stop')&&fs.readFileSync(file+'.stop','utf8')===s.instance)stop()
 },250).unref()
 function start(){
  if(stopping)return
  child=fork(root+'server.mjs',['--worker'],{windowsHide:true,stdio:['ignore','ignore','ignore','ipc']})
  heartbeat=Date.now()
  child.on('message',m=>{
   heartbeat=Date.now()
   if(!m.ready||stopping)return
   ready=true;s.worker=child.pid;record(s)
   healthy=setTimeout(()=>{attempt=0},30000)
   if(!started){started=true;if(process.connected)process.send({url:url(s)})}
  })
  child.on('error',()=>child?.kill())
  child.once('exit',()=>{
   ready=false;child=null;clearTimeout(healthy)
   if(stopping)return process.exit(0)
   if(!started&&attempt>=2){
    if(process.connected)process.send({error:'PaperSync 启动失败，请检查稿件和本地历史'},()=>process.exit(1))
    else process.exit(1)
    return
   }
   retry=setTimeout(start,Math.min(15000,250*2**Math.min(attempt++,6)))
  })
  child.send({init:{port:s.port,token:s.token,instance:s.instance}})
 }
 // Allow slow Git operations and interrupted sleeps before replacing a wedged worker.
 let last=Date.now()
 setInterval(()=>{
  const now=Date.now()
  if(now-last>30000)heartbeat=now
  if(child&&now-heartbeat>300000)child.kill('SIGKILL')
  last=now
 },10000).unref()
 start()
}
if(process.argv[2]==='--supervise'&&process.send){
 supervise().catch(e=>process.send({error:e.message},()=>process.exit(1)))
}
