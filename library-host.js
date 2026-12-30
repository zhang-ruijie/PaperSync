// A web editor owns its URL. In a native panel the frame and project ID are
// paired for life, so delayed replies cannot cross a manuscript switch.
;(()=>{
 const native=parent!==window
 const endpoint=location.href.split('#')[0].split('?')[0]
 let active=null,seq=0
 const pending=new Map()
 function host(method,params){
  return new Promise((resolve,reject)=>{
   const id=++seq
   const timer=setTimeout(()=>{pending.delete(id);reject(Error('宿主未响应，请重新打开论文库'))},200000)
   pending.set(id,{resolve,reject,timer})
   parent.postMessage({jsonrpc:'2.0',id,method,params},'*')
  })
 }
 const tool=args=>host('tools/call',{name:'paper_panel',arguments:args})
 async function request(body){
  if(!native){
   const r=await fetch(endpoint,{method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(200000)})
   if(!r.ok)throw Error(await r.text()||'本机服务暂时不可用')
   return r.json()
  }
  let args={request:body},text=''
  const decoder=new TextDecoder()
  for(;;){
   const result=await tool(args),part=result?.structuredContent
   if(result?.isError||!part)throw Error(result?.content?.[0]?.text||'无法读取论文库')
   if(Object.hasOwn(part,'value'))return part.value
   if(typeof part.chunk!=='string')throw Error('论文库数据不完整')
   text+=decoder.decode(Uint8Array.from(atob(part.chunk),c=>c.charCodeAt(0)),{stream:!!part.cursor})
   if(!part.cursor)return JSON.parse(text)
   args={cursor:part.cursor}
  }
 }
 async function open(project){
  const result=await request({library:'open',project})
  if(!native){
   location.replace(endpoint+'?paper='+encodeURIComponent(result.id)+'#compare')
   return
  }
  if(!result.html||result.id!==project)throw Error('无法加载论文编辑器')
  const frame=document.createElement('iframe')
  frame.id='paperFrame'
  frame.title=result.title
  frame.srcdoc=result.html
  active?.frame.remove()
  active={frame,project}
  document.body.append(frame)
  document.title=result.title+' · PaperSync'
  ui.hide()
 }
 function close(){
  if(active){
   ui.hide()
   active.frame.inert=false
   active.frame.focus()
  }else if(previous)return open(previous)
 }
 const ui=createLibrary({request,open,close})
 const previous=!native&&location.hash.startsWith('#library/')?location.hash.slice(9):null
 window.addEventListener('message',async e=>{
  if(!native)return
  const m=e.data
  if(e.source===parent){
   if(m?.jsonrpc!=='2.0'||m.method)return
   const call=pending.get(m.id)
   if(!call)return
   clearTimeout(call.timer)
   pending.delete(m.id)
   if(m.error)call.reject(Error(m.error.message))
   else call.resolve(m.result)
   return
  }
  const session=active
  if(!session||e.source!==session.frame.contentWindow)return
  if(m?.type==='papersync:library'){
   session.frame.inert=true
   return ui.show(session.project)
  }
  if(m?.jsonrpc!=='2.0'||!Number.isInteger(m.id))return
  const reply={jsonrpc:'2.0',id:m.id}
  try{
   if(m.method==='ui/initialize'){
    reply.result={protocolVersion:m.params.protocolVersion,hostContext:{},hostCapabilities:{}}
   }else if(m.method==='tools/call'&&m.params?.name==='paper_panel'){
    const a=m.params.arguments
    reply.result=await tool(a.cursor?{cursor:a.cursor}:{request:{library:'request',project:session.project,body:a.request}})
   }else throw Error('未知的编辑操作')
  }catch(err){reply.error={code:-32602,message:err.message}}
  if(session===active)e.source.postMessage(reply,'*')
 })
 async function start(){
  if(native){
   await host('ui/initialize',{appInfo:{name:'PaperSync',version:'0.5.0'},appCapabilities:{},protocolVersion:'2026-01-26'})
   parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized'},'*')
  }else if(location.hash==='#compare'){
   const {papers}=await request({library:'list'})
   if(papers.length===1)return open(papers[0].id)
  }
  await ui.show(previous)
 }
 start().catch(()=>ui.show())
})()
