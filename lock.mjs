// Publish a complete owner record atomically, including across local servers.
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'

export function alive(pid){
 if(!Number.isSafeInteger(pid)||pid<=0)return false
 try{process.kill(pid,0);return true}catch(e){return e.code!=='ESRCH'}
}
export function acquire(path){
 const owner=process.pid+' '+randomUUID(),tmp=path+'.'+owner
 fs.writeFileSync(tmp,owner,{flag:'wx',mode:0o600})
 try{
  for(let attempt=0;attempt<3;attempt++){
   try{
    fs.linkSync(tmp,path)
    return ()=>{if(fs.readFileSync(path,'utf8')===owner)fs.unlinkSync(path)}
   }catch(e){
    if(e.code!=='EEXIST')throw e
    try{
     const record=fs.readFileSync(path,'utf8')
     if(!/^\d+ [a-f0-9-]{36}$/.test(record)||alive(Number(record.split(' ')[0])))break
     // Only one process may reclaim this particular stale record.
     const stale=path+'.reclaim-'+record
     fs.linkSync(path,stale)
     try{if(fs.readFileSync(path,'utf8')===record)fs.unlinkSync(path)}
     finally{fs.unlinkSync(stale)}
    }catch(err){if(err.code==='ENOENT')continue;if(err.code!=='EEXIST')throw err;break}
   }
  }
  throw Error('另一窗口正在保存或处理修订，请稍后重试')
 }finally{fs.unlinkSync(tmp)}
}
