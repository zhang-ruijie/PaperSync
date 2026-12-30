// Real CLI and listener. Never open an existing workspace or send a model request.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {root,python,runtimeEnv} from '../runtime.mjs'

const cwd=fs.mkdtempSync(join(tmpdir(),'PaperSync TeX 示例-'))
const env={...runtimeEnv(),PAPERSYNC_PYTHON:python}
delete env.CODEX_THREAD_ID
const file=name=>join(cwd,name)
const cli=(...args)=>execFileSync(process.execPath,['cli.mjs',...args],{
 cwd,env,windowsHide:true,encoding:'utf8',stdio:'pipe',timeout:140000
}).trim()
const tex=join(root,'examples','paths.tex'),zh=join(root,'examples','paths.zh.txt')
let url
try{
 for(const f of fs.readdirSync(root)){
  if(/\.(?:mjs|js|py|html)$/.test(f)||f==='package.json')fs.copyFileSync(join(root,f),file(f))
 }
 cli('inspect',tex,'--out','配对.json')
 const pairs=JSON.parse(fs.readFileSync(file('配对.json'),'utf8'))
 assert.equal(pairs.length,8)
 assert.throws(()=>cli('inspect',tex,'--out','配对.json'))
 assert(!fs.existsSync(file('template')))
 assert.throws(()=>cli('init',tex,'--engine','custom-script'))
 cli('init',tex,'--engine','xelatex','--zh',zh)
 assert.throws(()=>cli('init',tex))
 assert.deepEqual(fs.readFileSync(tex),fs.readFileSync(file('template/main.tex')))
 url=cli('start').replace(/#compare$/,'')
 const post=async body=>{
  const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  assert.equal(res.status,200)
  return res.json()
 }
 const html=await (await fetch(url+'?paper=local')).text()
 assert(html.includes('function englishTarget('))
 new Function(html.split('<script>').at(-1).split('</script>')[0])
 const en=await post({english:true})
 assert.equal(en.native.translated,true)
 assert.equal(en.sentences[7].length,3)
 assert(en.sentences[7][1].tokens.some(t=>t[0]==='A12'))
 const source=fs.readFileSync(file('sample.txt'),'utf8'),line=source.split('\n')[6]
 assert(line.includes('A12'))
 const key=createHash('sha256').update(line+'\0'+pairs[4].en).digest('hex')
 fs.writeFileSync(file('alignment.json'),JSON.stringify({[key]:[[0],[1],[2]],obsolete:[[1]]}))
 assert.deepEqual((await post({english:true})).links,{7:[[0],[1],[2]]})
 const cn=await post({preview:true,source,rev:0})
 assert(cn.images?.length&&cn.map.flat().some(p=>p[2]===source.indexOf('A12')))
 console.log('PASS TeX CLI, UTF-8 paths, native source, verified pairs, service and both PDF maps')
}finally{
 if(url)cli('stop')
 fs.rmSync(cwd,{recursive:true,force:true})
}
