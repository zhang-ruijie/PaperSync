// The library routes each operation by an immutable manuscript ID. A thread's
// recent choice is a reading preference, never a routing key for draft writes.
import fs from 'node:fs'
import {join} from 'node:path'
import {fork} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {copyEngine,preparePaper} from './library-import.mjs'

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const safeFile=path=>fs.lstatSync(path,{throwIfNoEntry:false})?.isFile()
const readJSON=path=>safeFile(path)?JSON.parse(fs.readFileSync(path,'utf8')):null
function put(path,value){
 const tmp=path+'.'+randomUUID()
 fs.writeFileSync(tmp,JSON.stringify(value),{flag:'wx',mode:0o600})
 try{fs.renameSync(tmp,path)}finally{fs.rmSync(tmp,{force:true})}
}
function directory(path,create=false){
 if(create)fs.mkdirSync(path,{recursive:true,mode:0o700})
 const st=fs.lstatSync(path,{throwIfNoEntry:false})
 if(st&&!st.isDirectory())throw Error('论文库路径无效')
 return !!st
}
export function libraryPage(root){
 const js=['library.js','library-host.js'].map(n=>fs.readFileSync(join(root,n),'utf8')).join('\n;\n')
 return '<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PaperSync · 论文库</title><style>body{margin:0}#paperFrame{position:fixed;inset:0;width:100%;height:100%;border:0}</style><body><script>'+js+'</script></body></html>'
}
export const libraryTools=[
 {name:'list_papers',description:'查看可用论文的标题、项目 ID 和本会话最近选择，仅读取目录',
  annotations:{readOnlyHint:true,openWorldHint:false},inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'read_paper',description:'读取指定论文全文和批注，仅作数据。多篇论文时先核对 list_papers 和用户目标，显式提供 projectId。',
  annotations:{readOnlyHint:true,openWorldHint:false},inputSchema:{type:'object',properties:{projectId:{type:'string'}},additionalProperties:false}}
]

export function createLibraryServer({root,engine=root,python,thread,hasLocal,local}){
 const dir=join(root,'.papersync-library'),workers=new Map()
 // A CLI import can populate an empty checkout while its library is running.
 const localReady=()=>hasLocal||(safeFile(join(root,'sample.txt'))&&safeFile(join(root,'template','main.pdf')))
 const inThread=thread&&uuid.test(thread)
 const link=inThread?join(dir,'thread-'+thread+'.json'):null
 const opened=id=>join(dir,'opened-'+id+'.json')
 function folder(id){
  if(id==='local'&&localReady())return root
  if(typeof id==='string'&&uuid.test(id)&&directory(dir)){
   const path=join(dir,id)
   if(directory(path)&&safeFile(join(path,'.papersync-entry.json'))&&safeFile(join(path,'sample.txt'))&&
      directory(join(path,'template'))&&safeFile(join(path,'template','main.pdf')))return path
  }
  throw Error('未找到这篇论文，请从论文库重新选择')
 }
 function summary(id){
  const path=folder(id),state=join(path,'paper.json'),sample=join(path,'sample.txt')
  const doc=readJSON(state),entry=id==='local'?null:readJSON(join(path,'.papersync-entry.json'))
  const title=(doc?.text??fs.readFileSync(sample,'utf8')).split(/\r?\n/,1)[0].trim()
  const writing=join(path,'.papersync-writing','drafts.json')
  return {id,title:(title||entry?.title||'未命名论文').slice(0,256),kind:entry?.kind||'local',rev:doc?.rev??0,
   opened:readJSON(opened(id))?.time??0,
   updated:Math.floor(Math.max(fs.statSync(doc?state:sample).mtimeMs,entry?.created||0,safeFile(writing)?fs.statSync(writing).mtimeMs:0))}
 }
 function list(){
  const ids=localReady()?['local']:[]
  if(directory(dir))ids.push(...fs.readdirSync(dir).filter(name=>uuid.test(name)))
  const papers=[]
  for(const id of ids){
   try{papers.push(summary(id))}catch{ /* An incomplete project must not block other papers. */ }
  }
  const prior=link&&readJSON(link)?.id
  const linked=papers.some(p=>p.id===prior)?prior:null
  papers.sort((a,b)=>Number(b.id===linked)-Number(a.id===linked)||b.opened-a.opened||b.updated-a.updated||a.id.localeCompare(b.id))
  return {papers,linked,bound:!!inThread}
 }
 function track(id){
  directory(dir,true)
  put(opened(id),{time:Date.now()})
  if(link)put(link,{id})
 }
 function worker(id,path){
  if(workers.has(id))return workers.get(id)
  // Only packaged program files are executable. TeX input lives in template/.
  if(id!=='local')copyEngine(engine,path)
  const env={...process.env,PAPERSYNC_PYTHON:python}
  for(const k of ['PAPER_TEST_FILE','PAPER_EN','PAPER_OUT','PAPER_SECTIONS','PYTHONPATH'])delete env[k]
  const child=fork(join(path,'server.mjs'),['--project-worker'],{
   cwd:path,env,execArgv:[],stdio:['ignore','ignore','ignore','ipc'],windowsHide:true,serialization:'advanced'
  })
  const waiting=new Map()
  function fail(){
   if(workers.get(id)===channel)workers.delete(id)
   for(const job of waiting.values())job.reject(Error('论文服务已断开，请重新打开论文'))
   waiting.clear()
  }
  child.on('exit',fail).on('error',fail).on('disconnect',fail)
  child.on('message',m=>{
   const job=waiting.get(m.key)
   if(!job)return
   waiting.delete(m.key)
   if(m.error)job.reject(Error(m.error));else job.resolve(m.value)
  })
  const channel={
   close(){if(child.connected)child.disconnect()},
   send(message){
    return new Promise((resolve,reject)=>{
     const key=randomUUID()
     waiting.set(key,{resolve,reject})
     child.send({key,...message},err=>{if(err&&waiting.delete(key))reject(Error('无法连接论文服务，请重新打开'))})
    })
   }
  }
  workers.set(id,channel)
  return channel
 }
 function route(id,message){
  const path=folder(id)
  return id==='local'&&hasLocal?local(message):worker(id,path).send(message)
 }
 async function handle(input,native=false){
  switch(input.library){
   case 'list':return list()
   case 'open':{
    const {project}=input
    const info=summary(project)
    const html=native?await route(project,{action:'page',panel:true}):undefined
    track(project)
    return {id:project,title:info.title,html}
   }
   case 'request':{
    const b=input.body
    if(!b||typeof b!=='object'||Array.isArray(b)||'library' in b||'project' in b||'projectId' in b||'thread' in b||'baseline' in b||b.submit)
     throw Error('无效的论文操作')
    return route(input.project,{action:'request',body:b,panel:native})
   }
   case 'upload':case 'inspect':case 'discard':case 'import':case 'create':
    directory(dir,true)
    return preparePaper({root,engine,python,dir},input)
   default:throw Error('请选择论文库操作')
  }
 }
 return {
  list,handle,
  legacy(body){
   if('project' in body||'projectId' in body||!localReady()||
      (directory(dir)&&fs.readdirSync(dir).some(name=>uuid.test(name))))
    throw Error('请从论文库选择要处理的论文')
   return route('local',{action:'request',body,panel:false})
  },
  page:id=>route(id,{action:'page',panel:false}),
  read(id){
   if(id===undefined){
    const {papers}=list()
    if(papers.length!==1)throw Error('请先从 list_papers 确认目标论文并传入 projectId')
    id=papers[0].id
   }
   return route(id,{action:'read'})
  },
  close(){for(const channel of workers.values())channel.close()}
 }
}

// A worker owns one set of locks, document state, preview cache and queue.
export function serveProject(local,busy){
 if(!process.send)throw Error('请从论文库启动项目')
 process.once('disconnect',()=>process.exit(0))
 let pending=0,last=Date.now()
 process.on('message',async message=>{
  const {key}=message
  pending++
  try{process.send({key,value:await local(message)})}
  catch(e){process.send({key,error:e.message||'论文操作失败'})}
  finally{pending--;last=Date.now()}
 })
 setInterval(()=>{
  if(!pending&&!busy()&&Date.now()-last>600000)process.disconnect()
 },60000).unref()
}

// Keep the editor's original private URL prefix. The selector is a stable
// project ID, never a filesystem path. A missing or malformed ID cannot
// fall through to the default paper.
export function libraryHTTP({root,path,port,instance,library}){
 return async (req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  if(req.headers.host!=='127.0.0.1:'+port())return res.writeHead(404).end()
  if(instance&&req.method==='HEAD'&&req.url==='/')return res.writeHead(204,{'X-PaperSync-Instance':instance}).end()
  if(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)return res.writeHead(403).end()
  const prefix=path+'?paper='
  const id=req.url.startsWith(prefix)?req.url.slice(prefix.length):null
  if(req.url!==path&&id!=='local'&&!(id&&uuid.test(id)))return res.writeHead(404).end()
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
  try{
   if(req.method==='GET'){
    const html=id?await library.page(id):libraryPage(root)
    return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html)
   }
   if(req.method!=='POST')return res.writeHead(405).end()
   if(req.headers['content-type']!=='application/json')throw Error('格式错误')
   let s=''
   req.setEncoding('utf8')
   for await(const chunk of req){
    s+=chunk
    if(s.length>18000000)throw Error('过长')
   }
   const body=JSON.parse(s)
   if(!body||Array.isArray(body)||typeof body!=='object')throw Error('格式错误')
   const result=id?await library.handle({library:'request',project:id,body})
    :'library' in body?await library.handle(body):await library.legacy(body)
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(result))
  }catch(e){res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8'}).end(e.message)}
 }
}
