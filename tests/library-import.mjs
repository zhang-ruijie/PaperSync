// Full suite: compile two independent, temporary projects with no Codex queue.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {copyEngine,preparePaper} from '../library-import.mjs'
import {root,python} from '../runtime.mjs'

const work = fs.mkdtempSync(join(tmpdir(),'PaperSync 库-'))
const dir = join(work,'library'), engine = join(work,'program')
const submit = input=>preparePaper({dir,engine,python},input)
const sample = name=>fs.readFileSync(join(root,'examples',name))
const entry = id=>JSON.parse(fs.readFileSync(join(dir,id,'.papersync-entry.json')))
try {
  fs.mkdirSync(dir)
  fs.mkdirSync(engine)
  copyEngine(root,engine)
  for (const file of ['notes.py','preferences.js','paper.json','.mcp.json'])
    fs.writeFileSync(join(engine,file),'outside the program')
  await assert.rejects(submit({library:'create',title:'  '}))
  await assert.rejects(submit({library:'create',title:'Invalid\nsecond line'}))
  await assert.rejects(submit({library:'upload',chunk:'x',offset:2}))
  await assert.rejects(submit({library:'discard',upload:'../program'}))
  assert.deepEqual(fs.readdirSync(dir),[])

  const title = '步行路线 & 河岸'
  const first = (await submit({library:'create',title,english:'Paths & Rivers'})).id
  const project = join(dir,first)
  const before = fs.readFileSync(join(project,'sample.txt'),'utf8')
  assert.equal(before.split('\n')[0], title)
  assert.equal(entry(first).kind,'new')
  assert.equal(entry(first).title,title)
  assert.match(fs.readFileSync(join(project,'template/front.tex'),'utf8'),/Paths \\& Rivers/)
  for (const file of ['notes.py','preferences.js','paper.json','.mcp.json','starter.json'])
    assert(!fs.existsSync(join(project,file)))
  for (const file of ['server.mjs','index.html','template/main.pdf']) assert(fs.existsSync(join(project,file)))
  console.log('PASS blank bilingual template built, program-only copy, rejected invalid drafts')

  const main = '示例🌲/main.tex'
  const data = sample('paths.tex').toString('base64')
  const text = JSON.stringify({files:[{path:main,data}]})
  const split = text.indexOf('🌲')+1
  const {upload} = await submit({library:'upload',chunk:text.slice(0,split),offset:0})
  await assert.rejects(submit({library:'upload',upload,chunk:'wrong offset',offset:0}))
  const next = await submit({library:'upload',upload,chunk:text.slice(split),offset:split})
  assert.equal(next.upload,upload)
  const inspect = {library:'inspect',upload}
  assert.deepEqual((await submit(inspect)).mains,[main])
  assert.deepEqual((await submit(inspect)).mains,[main])
  await assert.rejects(submit({library:'upload',upload,offset:text.length,chunk:'extra'}))
  const input = {library:'import',upload,main,engine:'xelatex',trusted:true}
  await assert.rejects(submit({...input,trusted:false}))
  await assert.rejects(submit({...input,engine:'other'}))
  await assert.rejects(submit({...input,main:'../main.tex'}))
  await assert.rejects(submit({...input,zh:{ext:'txt',data:Buffer.from('单行').toString('base64')}}))
  const ready = submit({...input,zh:{ext:'txt',data:sample('paths.zh.txt').toString('base64')}})
  await assert.rejects(submit(input))
  const second = (await ready).id
  assert.notEqual(first,second)
  assert.equal(entry(second).kind,'latex')
  assert.equal(entry(second).title,sample('paths.zh.txt').toString('utf8').split(/\r?\n/)[0])
  assert.deepEqual(fs.readFileSync(join(dir,second,'template/main.tex')),sample('paths.tex'))
  assert.equal(fs.readFileSync(join(project,'sample.txt'),'utf8'),before)
  await assert.rejects(submit(input))
  const aborted = await submit({library:'upload',offset:0,chunk:text})
  await submit({library:'discard',upload:aborted.upload})
  assert.deepEqual(fs.readdirSync(dir).sort(),[first,second].sort())
  console.log('PASS chunked UTF-8, explicit trust, main selection, translation retry, exclusive import and cleanup')
} finally {
  fs.rmSync(work,{recursive:true,force:true})
}
