// The desktop host can launch this one tool either from global navigation
// or as a tab beside a conversation. The host supplies empty arguments.
import {randomUUID} from 'node:crypto'

const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#202124"/><path d="M10 14c10-2 17 0 20 3v35c-5-4-12-5-20-4zm44 0c-10-2-17 0-20 3v35c5-4 12-5 20-4z" fill="#fff"/><path fill="none" stroke="#202124" stroke-width="2.5" stroke-linecap="round" d="M16 24h8m-8 7h8m-8 7h5m19-14h8m-8 7h8m-8 7h5"/></svg>'
export function panelEntry(uri){
 return {
  name:'open_paper',title:'PaperSync',description:'打开 PaperSync 论文库，选择、新建或导入双语论文',
  icons:[{src:'data:image/svg+xml;base64,'+Buffer.from(icon).toString('base64'),mimeType:'image/svg+xml',sizes:['any']}],
  inputSchema:{type:'object',properties:{},additionalProperties:false},
  annotations:{readOnlyHint:true,openWorldHint:false},
  _meta:{ui:{resourceUri:uri},'openai/ui':{entrypoints:[{type:'global'},{type:'thread'}]}}
 }
}

export const panelTool={
 name:'paper_panel',description:'PaperSync 编辑器内部请求',
 inputSchema:{type:'object',properties:{request:{type:'object'},cursor:{type:'string'}},additionalProperties:false},
 _meta:{ui:{visibility:['app']}}
}

// A single manuscript can contain tens of MB of page images. Keep the
// resource small and retrieve large responses in bounded, single-use chunks.
// The cursor only consumes an existing result. It can never replay an edit.
export function panelTransport(handle){
 const pending=new Map(),limit=768*1024
 function packet(bytes){
  const chunk=bytes.subarray(0,limit).toString('base64')
  let cursor
  if(bytes.length>limit){
   if(pending.size>=8)throw Error('预览过多，请稍后重试')
   cursor=randomUUID()
   const timer=setTimeout(()=>pending.delete(cursor),120000)
   timer.unref()
   pending.set(cursor,{bytes:bytes.subarray(limit),timer})
  }
  return {structuredContent:{chunk,cursor},content:[]}
 }
 return async function panel({request,cursor}={}){
  if(cursor!==undefined){
   const item=pending.get(cursor)
   if(!item||request!==undefined)throw Error('预览请求已过期，请重新打开')
   clearTimeout(item.timer);pending.delete(cursor)
   return packet(item.bytes)
  }
  if(!request||typeof request!=='object'||Array.isArray(request))throw Error('无效的面板请求')
  const value=await handle(request)
  const bytes=Buffer.from(JSON.stringify(value))
  return bytes.length<=limit?{structuredContent:{value},content:[]}:packet(bytes)
 }
}
