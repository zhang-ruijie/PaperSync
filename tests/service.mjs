// Exercise the real local listener and private history in a disposable UTF-8
// workspace. Placeholder preview files avoid requiring TeX, PDF tools or Codex.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {root} from '../runtime.mjs'

const app = fs.mkdtempSync(join(tmpdir(), 'PaperSync 服务测试-'))
const env = {...process.env}
for (const name of ['CODEX_THREAD_ID','PAPER_TEST_FILE','PAPERSYNC_CODEX','CODEX_APP_RUNTIME_CLI_PATH']) {
  delete env[name]
}
const cli = (...flags) => execFileSync(process.execPath, ['server.mjs', '--web', ...flags], {
  cwd:app, env, timeout:25000, encoding:'utf8', windowsHide:true
}).trim()
const local = (...parts) => join(app, ...parts)
const put = (name, text) => fs.writeFileSync(local(name), text)
const runtime = local('.papersync-runtime')
const state = () => {
  const records = fs.readdirSync(runtime).filter(name=>name.endsWith('.json'))
  assert.equal(records.length, 1)
  return JSON.parse(fs.readFileSync(join(runtime, records[0]), 'utf8'))
}
let url
async function post(body) {
  const response = await fetch(url, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body), signal:AbortSignal.timeout(8000)
  })
  if (!response.ok) throw Error(await response.text())
  return response.json()
}
function stop() {
  cli('--stop')
  url = null
  assert.equal(state().active, false)
  assert(!fs.readdirSync(runtime).some(name => name.endsWith('.lock')))
}
try {
  for (const name of fs.readdirSync(root)) {
    if (/\.(?:js|mjs|html)$/.test(name)) fs.copyFileSync(join(root, name), local(name))
  }
  fs.mkdirSync(local('template'))
  put('sample.txt', '小型样稿\r\n作者\r\n正文\r\n')
  put('template/main.tex', '% test only')
  put('template/main.pdf', 'fixture')
  put('template/main.aux', String.raw`\@writefile{toc}{\contentsline {section}{\numberline {1}Intro}{3}{}\protected@file@percent }`)
  put('template/p-01.jpg', 'fixture')
  // Test only English section metadata here. Page coordinate indexing has
  // separate integration tests with real PDF files.
  put('english_locations.py', 'print("{}")')
  url = cli()
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f-]{36}$/)
  assert.equal(cli(), url)
  const response = await fetch(url)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control'), /no-store/)
  const html = await response.text()
  assert(html.includes('PaperSync'))
  assert(!html.includes('/*PAPER_EXTENSIONS*/'))
  assert(!html.includes('ASSETMAP'))
  assert.equal((await fetch(url+'bad')).status, 404)
  assert.equal((await fetch(url,{headers:{Origin:'https://example.invalid'}})).status, 403)
  assert.equal((await fetch(url,{method:'POST',body:'{}'})).status, 400)
  assert.equal((await fetch(url,{method:'PUT'})).status, 405)
  console.log('PASS local-only service, reusable URL and request validation')

  const initial = await post({})
  assert.equal(initial.thread, null)
  assert.equal(initial.text, '小型样稿\n作者\n正文')
  const english = await post({english:true})
  assert.deepEqual(english.starts, [1,1,3])
  assert.equal(english.images.length, 1)
  await assert.rejects(post({plan:true,rev:0}), /Codex/)
  const draft = await post({rev:0,text:initial.text+'已改'})
  assert.equal(draft.rev, 1)
  assert(!Object.hasOwn(JSON.parse(fs.readFileSync(local('paper.json'))), 'thread'))
  assert.equal((await post({restore:0,rev:1})).text, initial.text)
  assert.deepEqual((await post({history:true})).items, [2,1,0])
  assert.equal((await post({version:1})).text, draft.text)
  console.log('PASS offline editing, UTF-8 paths, private Git history and non-destructive restore')

  // This PID is published by our own ephemeral supervisor. A fresh copy of
  // the project has no other listeners or runtime records.
  const worker = state().worker
  assert(Number.isInteger(worker) && worker > 0 && worker !== process.pid)
  process.kill(worker, 'SIGKILL')
  for (let attempt = 0; attempt < 150 && state().worker === worker; ++attempt) await sleep(100)
  assert.notEqual(state().worker, worker)
  assert.equal((await post({})).rev, 2)
  assert.equal(cli(), url)
  stop()
  url = cli()
  assert.equal((await post({})).text, initial.text)
  // A legacy request with a missing or contradictory target may not modify
  // a manuscript once more than one paper exists in this library.
  await assert.rejects(post({rev:2,text:'wrong',project:'other'}),/选择/)
  const added=local('.papersync-library',randomUUID())
  fs.mkdirSync(join(added,'template'),{recursive:true})
  fs.writeFileSync(join(added,'template','main.pdf'),'fixture')
  fs.writeFileSync(join(added,'sample.txt'),'第二篇')
  fs.writeFileSync(join(added,'.papersync-entry.json'),'{}')
  const catalog=await post({library:'list'})
  assert.equal(catalog.papers.length,2)
  await assert.rejects(post({rev:2,text:'wrong'}),/选择/)
  assert.equal((await fetch(url+'?paper=../../')).status,404)
  const explicit=await fetch(url+'?paper=local',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
  assert.equal((await explicit.json()).text,initial.text)
  console.log('PASS web writes require the intended paper when multiple manuscripts exist')
  stop()
  console.log('PASS worker recovery, explicit stop and reopen without replay')
} finally {
  if (url) stop()
  fs.rmSync(app,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}
