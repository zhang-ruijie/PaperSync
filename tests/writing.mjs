// Run with node tests/writing.mjs. Two disposable local servers, no live queue.
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,sep} from 'node:path'
import {root,python,runtimeEnv} from '../runtime.mjs'

const copy=fs.mkdtempSync(join(tmpdir(),'PaperSync test-'))+sep,app=copy+'app'+sep
const thread=randomUUID(),env={...runtimeEnv(),PAPERSYNC_PYTHON:python,CODEX_THREAD_ID:thread,PAPERSYNC_CODEX:process.execPath}
for(const key of ['PAPER_TEST_FILE','PAPER_EN','PAPER_OUT','PAPER_SECTIONS'])delete env[key]
const servers=[]
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const write=(p,v)=>fs.writeFileSync(p,JSON.stringify(v))
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const job=id=>app+'submissions/'+id+'/'

async function boot(){
 const child=spawn(process.execPath,['server.mjs','--web','--direct'],{cwd:app,env,stdio:['ignore','pipe','inherit']})
 servers.push(child)
 const url=String(await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('server start failed')})])).trim()
 assert(url.startsWith('http://127.0.0.1:'))
 const post=async(body={})=>{
  const resp=await fetch(url,{method:'POST',headers:{'content-type':'application/json',connection:'close'},body:JSON.stringify(body)})
  if(!resp.ok)throw Error((await resp.text()).slice(0,300))
  return resp.json()
 }
 post.desk=(action,params={},rev=0)=>post({rev,writing:{action,...params}})
 return post
}

function fixture(id,versions){
 const dir=job(id),changes=read(dir+'changes.json')
 assert.equal(changes.length,1)
 assert.equal(fs.readFileSync(dir+'thread','utf8'),thread)
 const task={id:changes[0].id,key:'p',action:'edit',goal:'fixture',old:'*',draft:'*',source:'*'}
 write(dir+'intent.json',{planner:'test-plan',tasks:[task]})
 write(dir+'proposal.json',{edits:[{key:'p',versions}]})
 write(dir+'audit.json',{reviewer:'test-audit',passed:true,issues:[],requestSha256:hash(dir+'request.txt'),
  intentSha256:hash(dir+'intent.json'),sha256:hash(dir+'proposal.json')})
 fs.copyFileSync(dir+'proposal.json',dir+'reply.tmp')
 fs.renameSync(dir+'reply.tmp',dir+'reply.json')
}
const finish=id=>execFileSync(process.execPath,['cli.mjs','finish',id],{cwd:app,env,timeout:160000,stdio:'pipe'})

try{
 fs.mkdirSync(app)
 for(const f of fs.readdirSync(root)){
  if(/\.(py|mjs|js)$/.test(f)||['index.html','package.json','REVISION.md'].includes(f))
   fs.cpSync(root+f,app+f,{recursive:true})
 }
 fs.writeFileSync(app+'queue','process.stdout.write("fixture-only")')
 execFileSync(process.execPath,['cli.mjs','init',join(root,'examples','reading.json')],{cwd:app,env})
 execFileSync(process.execPath,['cli.mjs','plugin'],{cwd:app,env})
 assert.equal(fs.realpathSync(read(app+'.papersync-plugin/.mcp.json').mcpServers.papersync.args[0]),fs.realpathSync(join(app,'server.mjs')))
 const market=read(app+'.papersync-plugin/.agents/plugins/marketplace.json')
 assert.equal(market.name,'papersync-local')
 assert.equal(market.plugins[0].name,'papersync')
 assert.equal(market.plugins[0].source.path,'./')
 assert.deepEqual(fs.readdirSync(app+'.papersync-plugin').sort(),['.agents','.codex-plugin','.mcp.json'])
 const a=await boot(),b=await boot()
 const initial=await a(),zh=initial.text.split('\n'),base=await b.desk('get'),en=base.rows
 const selection=lang=>({lang,parts:[{id:7,row:6,start:3,end:7,text:(lang==='zh'?zh[6]:en[7]).slice(3,7)}]})
 const ask={selection:selection('zh'),message:'只读提问'}
 const q=await a.desk('ask',ask),dir=app+'.papersync-writing/'+q.id+'/'
 assert.equal(fs.readFileSync(dir+'thread','utf8'),thread)
 assert.deepEqual(read(dir+'input.json').selection,ask.selection)
 fs.writeFileSync(dir+'answer.tmp','测试回答')
 fs.renameSync(dir+'answer.tmp',dir+'answer.txt')
 const [answer]=await b.desk('questions')
 assert.equal(answer.answer,'测试回答')
 assert.equal(answer.quote,ask.selection.parts[0].text)
 assert.equal(answer.seen,false)
 for(const operation of ['seen','resolve','reopen']){
  await a.desk('discussion',{ids:[q.id],operation})
  const [updated]=await b.desk('questions')
  assert.equal(updated.seen,true)
  assert.equal(updated.resolved,operation==='resolve')
 }
 await a.desk('queue',ask)
 const secondRange={lang:'zh',parts:[{row:6,id:7,start:0,end:2,text:zh[6].slice(0,2)}]}
 const list=await b.desk('queue',{selection:secondRange,message:'第二处'})
 const ids=list.queue.map(t=>t.id)
 assert.equal(ids.length,2)
 const batch=await a.desk('batch',{ids})
 const requested=read(job(batch.id)+'scope.json')
 assert.equal(requested.selection.parts[0].segments.length,2)
 assert.equal(requested.selection.parts[0].text,zh[6].slice(0,7))
 await b({bridge:batch.id,rev:0,dismiss:true})
 assert.equal((await a.desk('unqueue',{ids})).queue.length,0)
 const note=await b.desk('note',{selection:selection('en'),message:'测试批注'})
 assert.deepEqual((await a.desk('get')).notes,note.notes)
 const changed=selection('zh');changed.parts[0].text='错误选区'
 await assert.rejects(a.desk('note',{...ask,selection:changed}),/选区/)
 await a.desk('removeNote',{id:note.notes[0].id})
 assert.deepEqual((await b.desk('get')).notes,[])
 assert.deepEqual(await a(),initial)
 console.log('PASS read-only selection, question, note, stale quote, cross-window removal')

 for(const lang of ['zh','en']){
  const {id}=await a.desk('revise',{selection:selection(lang),message:'只改选中部分'})
  assert.match(id,/^[0-9a-f-]{36}$/)
  assert.equal(fs.readFileSync(job(id)+'receipt.txt','utf8'),'fixture-only')
  const ok={title:'A',english:en[7].slice(0,3)+'test'+en[7].slice(7),chinese:zh[6].slice(0,3)+'测试'+zh[6].slice(7)}
  const key=lang==='zh'?'chinese':'english'
  fixture(id,[ok,{...ok,title:'B',[key]:ok[key]+'!'}])
  assert.throws(()=>finish(id),/选区外/)
  assert(!fs.existsSync(job(id)+'ready.json'))
  await b({bridge:id,rev:0,dismiss:true})
 }
 console.log('PASS out-of-selection changes rejected even in a secondary alternative, both languages')

 const edit=(id,text)=>({id,from:en[id],source:en[id],text})
 const first=edit(7,'Edited '+en[7]),second=edit(8,'Pending '+en[8])
 const saved=await a.desk('save',{changes:[first]})
 await assert.rejects(b.desk('save',{changes:[second,edit(7,'Conflict '+en[7])]}),/另一窗口/)
 assert.deepEqual((await a.desk('get')).drafts,saved.drafts)
 const both=await b.desk('save',{changes:[second]})
 assert.equal((await a({watch:'qa',rev:0})).writingStamp,both.stamp)
 await assert.rejects(a.desk('translate',{ids:[7],stamp:saved.stamp}),/已更新/)
 const submit=()=>a.desk('translate',{ids:[7],stamp:both.stamp})
 const bad=await submit()
 const desired={title:'回译',english:first.text,chinese:'编辑'+zh[6]}
 fixture(bad.id,[desired,{...desired,title:'越权',english:'Extra '+first.text}])
 assert.throws(()=>finish(bad.id),/更改了英文草稿/)
 await b({bridge:bad.id,rev:0,dismiss:true})
 assert.deepEqual(await a(),initial)
 console.log('PASS atomic conflict protection, independent drafts, stale stamp, exact English required')

 const {id}=await submit()
 const scope=read(job(id)+'scope.json')
 assert.deepEqual(scope.ids,[7])
 assert.deepEqual(scope.englishDrafts,{'7':first.text})
 await assert.rejects(submit(),/在途|待审/)
 fixture(id,[desired])
 finish(id)
 assert(fs.existsSync(job(id)+'cn/cn.pdf')&&fs.existsSync(job(id)+'english/main.pdf'))
 assert.deepEqual((await b({bridge:id,rev:0})).edits.map(e=>e.id),[7])
 assert.deepEqual(await b(),initial)
 const newer={...first,from:first.text,text:'Later '+first.text}
 await a.desk('save',{changes:[newer]})
 await assert.rejects(b({bridge:id,rev:0,accept:true}),/英文草稿/)
 assert.deepEqual(await b(),initial)
 await a.desk('save',{changes:[{...first,from:newer.text}]})
 const result=await b({bridge:id,rev:0,accept:true})
 zh[6]=desired.chinese
 assert.equal(result.rev,1)
 assert.equal(result.text,zh.join('\n'))
 assert.equal(result.baseline,result.text)
 const final=await a.desk('get')
 assert.deepEqual(final.rows,{...en,7:first.text})
 assert.deepEqual(final.drafts,{'8':both.drafts[8]})
 await assert.rejects(a({bridge:id,rev:0,accept:true}),/版本/)
 await assert.rejects(a.desk('save',{changes:[second]}),/版本/)
 assert.equal((await a()).rev,1)
 console.log('PASS scoped translation, v3 review, dual PDF, explicit adoption, pending drafts retained, stale revision rejected')
 const remaining=zh.slice()
 remaining[10]='十一'+remaining[10];remaining[9]='十'+remaining[9]
 const next=await a({text:remaining.join('\n'),rev:1})
 const plan=await a({plan:true,rev:next.rev})
 assert.deepEqual(plan.changes.map(c=>c.id),[10,11])
 await assert.rejects(a({start:plan.id,ids:[12]}),/勾选/)
 await a({start:plan.id,auto:true,ids:[11]})
 const changes=read(job(plan.id)+'changes.json')
 assert.deepEqual(changes.map(c=>c.id),[11])
 const chosen={title:'首选',chinese:remaining[10],english:'Eleven '+changes[0].english}
 fixture(plan.id,[chosen])
 for(let i=0;i<400;i++){
  const res=await b({watch:'qa',rev:next.rev})
  if(res.task?.phase==='failed')throw Error(res.task.message)
  if(res.doc)break
  await new Promise(resolve=>setTimeout(resolve,500))
 }
 const done=await b()
 assert.equal(done.rev,next.rev+1)
 zh[10]=remaining[10]
 assert.equal(done.text,remaining.join('\n'))
 assert.equal(done.baseline,zh.join('\n'))
 assert.deepEqual((await b.desk('get')).rows,{...final.rows,11:chosen.english})
 assert.deepEqual((await b.desk('get')).drafts,final.drafts)
 console.log('PASS only checked changes published and unrelated Chinese and English drafts retained')
}finally{
 await Promise.all(servers.map(async child=>{
  if(child.exitCode!==null||child.signalCode!==null)return
  const closed=once(child,'exit');child.kill();await closed
 }))
 fs.rmSync(copy,{recursive:true,force:true,maxRetries:5})
}
