// Exercise the actual tab code without sending requests or loading a paper.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8')
function part(first,last){
 const start=html.indexOf(first),end=html.indexOf(last,start+1)
 assert(start>=0&&end>start)
 return html.slice(start,end)
}
const client=[
 part('const recoveryKey=', 'async function call('),
 part('let saveRequest=', 'a.oninput='),
 part('async function watch()', 'setInterval(watch,')
].join('\n')
function tab(storage=new Map()){
 const fields={}
 const t={
  sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  document:{querySelector:()=>null},location:{pathname:'/this-session'},
  $:key=>fields[key]??={},setBound:()=>{},embedded:false,serial:0,rev:7,text:'原文',baseline:'原文',
  dirty:false,saving:false,blocked:false,composing:false,writingDoc:false,auto:null,working:false,
  picking:false,checking:false,switching:false,live:null,active:null,refreshing:false,mode:'edit',enVersion:null,
  reviewEpoch:0,who:'test',inbox:[],offerBox:{open:false},offer:null,clearTimeout,setTimeout,
  get:()=>t.text,replaceDoc:d=>{t.text=d.text;t.rev=d.rev},msg:()=>{},status:()=>{},displayJob:()=>{},
  conflict:d=>{t.blocked=true;t.conflicting=d.remote.text},
  writes:[],call:async body=>{
   if(body.watch)return {count:1,thread:'test'}
   t.writes.push(body)
   if(t.fail)throw Object.assign(Error('connection'),{disconnected:true})
   if(t.validation)throw Error('validation')
   if(t.concurrent)t.edit('保存途中又输入')
   return {text:body.text,rev:body.rev+1,baseline:'原文'}
  },
  changed:()=>t.rememberDraft(),
  edit:text=>{t.text=text;t.dirty=true;t.serial++;t.rememberDraft()}
 }
 vm.runInNewContext(client,t)
 return t
}
const storage=new Map()
const page=tab(storage)
page.edit('一次改动')
page.fail=true
assert.equal(await page.save(false),false)
assert.equal(storage.size,1)
page.edit('断线继续改')
page.fail=false
await page.watch()
await page.watch()
assert.equal(page.writes.length,2)
assert.equal(page.writes[1].text,'断线继续改')
assert.equal(page.writes[1].submit,false)
assert.equal(page.rev,8)
assert.equal(storage.size,0)
console.log('PASS last offline input saved once, no submit, tab cache cleared on acknowledgement')
const original=tab(storage)
original.edit('刷新前的输入')
const stale=tab(storage)
stale.restoreDraft({rev:8,text:'其他窗口新稿'})
await stale.watch()
assert(stale.blocked)
assert.equal(stale.text,'刷新前的输入')
assert.equal(stale.conflicting,'其他窗口新稿')
assert.equal(stale.writes.length,0)
const reload=tab(storage)
reload.restoreDraft({rev:7,text:'原文'})
await reload.watch()
assert.equal(reload.writes[0].text,'刷新前的输入')
assert(!storage.size)
original.edit('已写入但响应丢失')
const acknowledged=tab(storage)
acknowledged.restoreDraft({rev:8,text:'已写入但响应丢失'})
await acknowledged.watch()
assert(!storage.size)
assert(!acknowledged.writes.length)
console.log('PASS refresh, conflicting remote version, acknowledged save after lost response')
const racing=tab(storage)
racing.edit('先输入')
racing.concurrent=true
await racing.save(false)
clearTimeout(racing.auto)
assert.deepEqual(JSON.parse([...storage.values()][0]),{rev:8,text:'保存途中又输入'})
racing.validation=true
await racing.save(false)
await racing.watch()
assert.equal(racing.writes.length,2)
assert.equal(storage.size,1)
const denied=tab()
denied.sessionStorage.setItem=()=>{throw Error('unavailable')}
denied.edit('仍在内存中')
denied.disconnected()
assert.match(denied.$('#online').textContent,/重连/)
await denied.save(false)
await denied.watch()
assert.equal(denied.writes[0].text,'仍在内存中')
console.log('PASS newer keystrokes retained, no validation retry, restricted session storage')
