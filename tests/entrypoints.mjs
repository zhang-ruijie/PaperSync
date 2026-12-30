// Test the stdio MCP contract with an isolated, unsent manuscript.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import vm from 'node:vm'
import {panelTransport} from '../panel.mjs'
import {root} from '../runtime.mjs'

const app=fs.mkdtempSync(join(tmpdir(),'PaperSync 入口-'))
const local=name=>join(app,name)
const env={...process.env}
for(const key of ['CODEX_THREAD_ID','CODEX_APP_RUNTIME_CLI_PATH','PAPER_TEST_FILE','PAPER_EN','PAPER_OUT','PAPER_SECTIONS'])delete env[key]
// No external program should be necessary just to load an entrypoint.
for(const key of ['PAPERSYNC_CODEX','PAPERSYNC_PYTHON','PAPERSYNC_XELATEX','PAPERSYNC_GIT'])env[key]=local('missing-executable')

try{
  for(const name of fs.readdirSync(root)){
    if(/\.(?:js|mjs|html)$/.test(name))fs.copyFileSync(join(root,name),local(name))
  }
  const baseline='虚构的论文\n示例作者\n一段正文。'
  const doc={rev:3,baseline,text:baseline+'（待修改）',notes:[],englishJob:randomUUID(),pending:false}
  const original=JSON.stringify(doc)
  fs.mkdirSync(local('template'))
  fs.mkdirSync(local('submissions'))
  fs.writeFileSync(local('template/main.pdf'),'fixture')
  fs.writeFileSync(local('sample.txt'),baseline)
  fs.writeFileSync(local('paper.json'),original)

  const uri='ui://papersync/editor.html'
  const calls=[
    {id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'fixture',version:'1'}}},
    {method:'notifications/initialized'},
    {id:2,method:'tools/list'},
    {id:3,method:'resources/list'},
    {id:4,method:'tools/call',params:{name:'open_paper',arguments:{}}},
    {id:5,method:'resources/read',params:{uri}},
    {id:6,method:'tools/call',params:{name:'paper_panel',arguments:{request:{library:'open',project:'local'}}}},
    ...[{library:'request',project:'local',body:{}}, {thread:randomUUID()}, {submit:true}, {baseline:'伪造原文'}].map((request,i)=>({
      id:7+i,method:'tools/call',params:{name:'paper_panel',arguments:{request}}
    }))
  ]
  const input=calls.map(c=>JSON.stringify({jsonrpc:'2.0',params:{},...c})+'\n').join('')
  const stdout=execFileSync(process.execPath,['server.mjs'],{
    input,cwd:app,env,encoding:'utf8',timeout:15000,windowsHide:true,maxBuffer:4000000
  })
  const responses=stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line))
  assert.deepEqual(responses.map(msg=>msg.id),calls.filter(c=>c.id).map(c=>c.id))
  for(const msg of responses){
    assert.equal(msg.jsonrpc,'2.0')
    assert.equal(msg.error,undefined)
  }
  const [init,list,resources,opened,read,selected,loaded,...rejected]=responses.map(msg=>msg.result)
  assert(init.capabilities.tools&&init.capabilities.resources)
  const panel=list.tools.find(tool=>tool.name==='paper_panel')
  assert.deepEqual(panel?._meta.ui.visibility,['app'])
  assert(!loaded.isError)
  const draft=loaded.structuredContent.value
  assert.equal(draft.thread,null)
  assert.deepEqual(draft.panelAssets,{})
  for(const key of ['rev','text','baseline','englishJob'])assert.equal(draft[key],doc[key])
  for(const result of rejected){
    assert.equal(result.isError,true)
    assert.equal(result.structuredContent,undefined)
  }
  const entries=list.tools.filter(tool=>tool._meta?.['openai/ui']?.entrypoints)
  assert.deepEqual(entries.map(tool=>tool.name),['open_paper'])
  const [entry]=entries
  assert.equal(entry.title,'PaperSync')
  assert.equal(entry._meta.ui.resourceUri,uri)
  assert.deepEqual(entry._meta['openai/ui'].entrypoints.map(point=>point.type).sort(),['global','thread'])
  assert.equal(entry.inputSchema.type,'object')
  assert.equal(entry.inputSchema.required?.length||0,0)
  assert.deepEqual(opened.structuredContent,{})
  assert(!opened.isError&&!JSON.stringify(opened).includes('待修改'))
  const resource=resources.resources.find(r=>r.uri===uri)
  assert.equal(resource?.mimeType,'text/html;profile=mcp-app')
  const [page]=read.contents
  assert.equal(page.uri,uri)
  assert.equal(page.mimeType,resource.mimeType)
  assert(page.text.includes('PaperSync')&&!page.text.includes('/*PAPER_EXTENSIONS*/'))
  assert(page.text.includes('createLibrary(')&&!page.text.includes('虚构的论文'))
  new vm.Script(page.text.match(/<script>([\s\S]+?)<\/script>/)[1])
  const script=selected.structuredContent.value.html.match(/<script>([\s\S]+?)<\/script>/)?.[1]
  assert(script)
  assert(script.includes('const panelApi=true'))
  new vm.Script(script)

  // Exercise the editor's streaming decoder. The ASCII prefix puts the
  // packet boundary in the middle of a three-byte Chinese character.
  const payload={text:'ab'+'汉字'.repeat(300000)}
  let edits=0
  const send=panelTransport(async request=>{
    assert.equal(request.text,'改动')
    edits++
    return payload
  })
  const cursors=[]
  const rpc=async(method,params)=>{
    assert.equal(method,'tools/call')
    assert.equal(params.name,'paper_panel')
    const {cursor}=params.arguments
    if(cursor){
      cursors.push(cursor)
      await assert.rejects(send({cursor,request:{text:'改动'}}))
    }
    const result=await send(params.arguments)
    if(cursor)await assert.rejects(send({cursor}))
    return result
  }
  const decode=script.match(/async function panelCall\(request\)\{[\s\S]*?\n\}/)?.[0]
  assert(decode)
  const decoded=await vm.runInNewContext(decode+'\npanelCall({text:"改动"})',{rpc,TextDecoder,atob},{timeout:2000})
  assert.equal(decoded.text,payload.text)
  assert(cursors.length>=2)
  assert.equal(new Set(cursors).size,cursors.length)
  assert.equal(edits,1)

  // Run the page's own bootstrap without a real renderer, network or TeX.
  // The host presents a resource without the web launcher's #compare hash.
  const start=script.indexOf('async function init('),end=script.indexOf('function openPaper(',start)
  assert(start>=0&&end>start)
  const bootstrap=script.slice(start,end)
  async function boot(embedded,hash=''){
    const events=[]
    await vm.runInNewContext(bootstrap+'\ninit()',{
      embedded,location:{hash},rev:undefined,serial:0,retryDraft:false,
      blocked:false,retryMode:null,rpc:async(method,params)=>{
        events.push(method)
        return {protocolVersion:params.protocolVersion,hostContext:{},hostCapabilities:{}}
      },
      parent:{postMessage:msg=>events.push(msg.method)},
      call:async body=>{assert.deepEqual(Object.keys(body),[]);return draft},
      setBound(){},show(){events.push('show')},restoreDraft(){},updateEnglish:async()=>{},
      change:async(mode,dual)=>events.push([mode,dual])
    },{timeout:2000})
    return events
  }
  assert.deepEqual(await boot(true),['ui/initialize','ui/notifications/initialized','show',['cn',true]])
  assert.deepEqual(await boot(false),['show'])
  assert.deepEqual(await boot(false,'#compare'),['show',['cn',true]])
  assert.equal(fs.readFileSync(local('paper.json'),'utf8'),original)
  assert.equal(fs.readFileSync(local('sample.txt'),'utf8'),baseline)
  assert.deepEqual(fs.readdirSync(local('submissions')),[])
  assert(!fs.existsSync(local('.papersync-runtime')))
  console.log('PASS MCP global/thread entrypoints, draft isolation and single-use UTF-8 chunks')
}finally{
  fs.rmSync(app,{recursive:true,force:true})
}
