// Exercise independent desktop windows over stdio. Only temporary fixtures
// and local Git snapshots are used. No web listener, TeX or Codex queue.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {copyEngine} from '../library-import.mjs'
import {root} from '../runtime.mjs'

const app = fs.mkdtempSync(join(tmpdir(),'PaperSync 论文库-'))
const folder = id=>id==='local' ? app : join(app,'.papersync-library',id)
const clients = new Set()
function paper(id,text) {
  const dir = folder(id)
  fs.mkdirSync(join(dir,'template'),{recursive:true})
  fs.writeFileSync(join(dir,'sample.txt'),text)
  fs.writeFileSync(join(dir,'template','main.pdf'),'fixture')
  fs.writeFileSync(join(dir,'template','main.tex'),'% fixture')
  if (id!=='local') fs.writeFileSync(join(dir,'.papersync-entry.json'),JSON.stringify({kind:'new',created:Date.now()}))
}

async function connect(thread) {
  const env = {...process.env,CODEX_THREAD_ID:thread}
  for (const name of ['PAPER_TEST_FILE','PAPER_EN','PAPER_OUT','PAPER_SECTIONS','CODEX_APP_RUNTIME_CLI_PATH']) delete env[name]
  for (const name of ['PAPERSYNC_CODEX','PAPERSYNC_XELATEX','PAPERSYNC_PDFLATEX','PAPERSYNC_PYTHON'])
    env[name] = join(app,'disabled-for-test')
  if(thread==='')env.PAPERSYNC_CODEX=process.execPath
  const child = spawn(process.execPath,['server.mjs'],{
    cwd:app,env,stdio:['pipe','pipe','inherit'],windowsHide:true,timeout:60000
  })
  const done = once(child,'close')
  const reader = createInterface({input:child.stdout})[Symbol.asyncIterator]()
  let id = 0
  async function rpc(method,params) {
    const request = {jsonrpc:'2.0',id:++id,method,params}
    child.stdin.write(JSON.stringify(request)+'\n')
    const line = await reader.next()
    assert(!line.done,'MCP server closed without a response')
    const response = JSON.parse(line.value)
    assert.equal(response.id,request.id)
    assert(!response.error,response.error?.message)
    return response.result
  }
  async function tool(name,args={}) {
    const result = await rpc('tools/call',{name,arguments:args})
    if (result.isError) {
      assert.equal(result.structuredContent,undefined)
      throw Error(result.content[0].text)
    }
    return result.structuredContent
  }
  const panel = async request=>(await tool('paper_panel',{request})).value
  const client = {
    tool, list:()=>tool('list_papers'), read:projectId=>tool('read_paper',{projectId}),
    open:project=>panel({library:'open',project}),
    request:(project,body={})=>panel({library:'request',project,body}),
    async close() {
      child.stdin.end()
      const [code] = await done
      clients.delete(client)
      assert.equal(code,0)
    }
  }
  clients.add(client)
  await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'fixture',version:'1'}})
  return client
}

try {
  copyEngine(root,app)
  const thread = randomUUID(), otherThread = randomUUID()
  const empty = await connect(thread)
  assert.deepEqual(await empty.tool('open_paper'),{})
  assert.deepEqual(await empty.list(),{papers:[],linked:null,bound:true})
  await assert.rejects(empty.read(),/projectId/)
  await assert.rejects(empty.open('local'),/未找到/)
  for (const name of ['paper.json','submissions','.papersync-history.git','.papersync-library'])
    assert(!fs.existsSync(join(app,name)))
  console.log('PASS empty library starts without a manuscript, TeX, queue or implicit selection')

  const a=randomUUID(), b=randomUUID()
  const legacy='原项目\n既有正文', alpha='同名论文\n甲稿正文', beta='同名论文\n乙稿正文'
  paper('local',legacy)
  const first = await connect(thread)
  assert.equal((await first.read()).text,legacy)
  paper(a,alpha)
  paper(b,beta)
  assert.equal((await empty.read('local')).text,legacy)
  assert.equal((await empty.list()).papers.length,3)
  await empty.close()
  const second = await connect(thread), other = await connect(otherThread)
  const panel = await connect('')
  const runtime=join(app,'.papersync-runtime')
  fs.mkdirSync(runtime,{recursive:true})
  fs.writeFileSync(join(runtime,'panel-connections.json'),JSON.stringify({[a]:thread}))
  assert.equal((await panel.request(a)).thread,null)
  const job=join(folder(a),'submissions',randomUUID())
  fs.mkdirSync(job,{recursive:true})
  fs.writeFileSync(join(job,'thread'),thread)
  // The synthetic CLI accepts only a capability check, never a queued message.
  fs.writeFileSync(join(folder(a),'queue'),"if(process.argv.slice(2).join(' ')!=='--help')process.exit(1)")
  assert.equal((await panel.request(a)).thread,thread)
  assert.equal((await panel.request(a,{connectCodex:true})).thread,thread)
  assert.equal((await panel.request(b)).thread,null)
  assert.equal((await other.request(a)).thread,otherThread)
  await panel.close()
  fs.unlinkSync(join(job,'thread'))
  fs.rmdirSync(job)
  fs.unlinkSync(join(folder(a),'queue'))
  fs.unlinkSync(join(runtime,'panel-connections.json'))
  console.log('PASS pinned panel reconnect, submission provenance, thread priority and paper isolation')
  const list = await first.list()
  assert.deepEqual(list.papers.map(p=>p.id).sort(),['local',a,b].sort())
  assert(list.papers.every(p=>p.rev===0 && !('text' in p)))
  await assert.rejects(first.read(),/projectId/)
  assert.equal((await first.open(a)).id,a)
  const original = await first.request(a)
  assert.equal(original.thread,thread)
  assert.equal(original.text,alpha)
  const late = {rev:original.rev,text:alpha+'（请重写）',submit:false}
  assert.equal((await second.open(b)).id,b)
  const next = await second.request(b)
  assert.equal(next.rev,late.rev)
  assert.equal(next.text,beta)
  assert.equal((await other.list()).linked,null)
  await other.open(a)
  for (const [client,id] of [[first,b],[second,b],[other,a]]) {
    const {papers,linked} = await client.list()
    assert.equal(linked,id)
    assert.equal(papers[0].id,id)
  }
  await assert.rejects(second.read(),/projectId/)
  assert.equal((await other.request(a)).thread,otherThread)
  console.log('PASS same-title projects, session-specific ordering and explicit selection for ambiguous reads')

  // A save originating in the first window arrives after the second window
  // changed this conversation's preferred paper. Both still have revision 0.
  assert.equal((await first.request(a,late)).rev,1)
  assert.equal((await second.read(b)).text,beta)
  assert(!fs.existsSync(join(folder(b),'paper.json')))
  const savedB = await second.request(b,{text:beta+'。',rev:next.rev,submit:false})
  assert.equal(savedB.rev,1)
  assert.equal((await first.read(b)).text,savedB.text)
  assert.equal((await other.read(a)).text,late.text)
  assert.equal((await first.list()).linked,b)
  for (const [id,text,baseline] of [[a,late.text,alpha],[b,savedB.text,beta]]) {
    const draft = JSON.parse(fs.readFileSync(join(folder(id),'paper.json')))
    assert.equal(draft.text,text)
    assert.equal(draft.baseline,baseline)
    assert.equal(draft.pending,false)
    assert.equal((await second.request(id,{version:0})).text,baseline)
    assert.deepEqual(fs.readdirSync(join(folder(id),'submissions')),[])
  }
  console.log('PASS delayed save remains in the originating project with independent Git history')

  for (const id of [undefined,null,'','../local',randomUUID()]) {
    await assert.rejects(first.open(id),/未找到/)
    await assert.rejects(first.read(id),/未找到|projectId/)
    await assert.rejects(first.request(id,{rev:0,text:'无效选择'}),/未找到/)
  }
  await assert.rejects(first.request(a,{thread:otherThread}),/无效/)
  await assert.rejects(first.request(a,{library:'request',project:b,body:{}}),/无效/)
  assert.equal((await first.list()).linked,b)
  assert.equal((await first.read('local')).text,legacy)
  assert(!fs.existsSync(join(app,'paper.json')))
  assert(!fs.existsSync(join(app,'.papersync-history.git')))
  console.log('PASS missing, malformed and unknown project IDs never fall back to the legacy manuscript')
} finally {
  await Promise.all([...clients].map(c=>c.close()))
  fs.rmSync(app,{recursive:true,force:true,maxRetries:3})
}
