// Exercise the actual diagnostics bar without a browser, server or manuscript.
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const code=fs.readFileSync(__dirname+'/../diagnostics.js','utf8')

function fixture(){
 let text='标题𠮷\n作者\n摘要：\n正文',panel
 const calls=[],writes=[],views=[],caret=[]
 function element(){
  return {children:[],append(...nodes){this.children.push(...nodes)},
   replaceChildren(){this.children=[]},setAttribute(){}}
 }
 const context={
  document:{head:element(),createElement:element},
  $:()=>({after:p=>panel=p}),window:{},get:()=>text,
  a:{focus(){},childNodes:[]},caretFor:k=>[null,k],
  getSelection:()=>({collapse:(n,k)=>caret.push(k)}),
  rev:4,baseline:'',mode:'cn',dual:true,working:false,switching:false,refreshing:false,
  saving:false,blocked:false,composing:false,active:null,demoMode:false,
  async change(mode,dual){context.mode=mode;views.push([mode,dual])},
  replaceDoc:d=>{text=d.text;writes.push(d.text)},changed(){},
  call:async request=>{calls.push(request);return {images:['test']}}
 }
 vm.runInNewContext(code,context)
 const show=context.window.showCompileError
 show({message:'标记异常',hint:'检查格式',row:3,fix:{before:'摘要：',after:'摘要'}})
 const button=s=>panel.children.find(n=>n.textContent===s)
 return {context,views,writes,calls,caret,panel,button,show}
}

async function test(){
 const a=fixture()
 await a.button('定位原文').onclick()
 assert.deepEqual(a.views,[['edit',true]])
 assert.deepEqual(a.caret,['标题𠮷\n作者\n'.length])
 await a.button('验证修正').onclick()
 assert.equal(a.calls[0].source,'标题𠮷\n作者\n摘要\n正文')
 assert.equal(a.calls[0].preview,true)
 assert.equal(a.writes.length,0)
 await a.button('采用修正').onclick()
 assert.deepEqual(a.writes,[a.calls[0].source])
 assert.deepEqual(a.views.at(-1),['cn',true])
 assert(a.panel.hidden)

 const b=fixture()
 b.context.call=async()=>({diagnostic:{message:'失败'}})
 await b.button('验证修正').onclick()
 assert(!b.button('采用修正'))
 assert.equal(b.writes.length,0)
 await b.button('重新编译').onclick()
 assert.deepEqual(b.views,[['cn',true]])

 const d=fixture(),questions=[]
 d.context.window.askCompileQuestion=(...args)=>questions.push(args)
 d.show({message:'无法识别公式',row:4,hint:'检查格式'})
 d.button('请 Codex 分析').onclick()
 const [start,end,question]=questions[0]
 assert.equal(d.context.get().slice(start,end),'正文')
 assert.match(question,/无法识别公式/)
 assert.equal(d.calls.length+d.writes.length,0)
 d.context.rev++
 d.button('请 Codex 分析').onclick()
 assert.equal(questions.length,1)
 d.show({message:'缺少字体',hint:'检查字体'})
 assert(!d.button('请 Codex 分析'))

 for(const stale of ['during','after','dismissed']){
  const c=fixture()
  const checking=c.button('验证修正').onclick()
  if(stale==='during')c.context.rev++
  if(stale==='dismissed')c.show(null)
  await checking
  if(stale==='after'){
   c.context.get=()=> 'another draft'
   await c.button('采用修正').onclick()
  }else assert(!c.button('采用修正'))
  assert.equal(c.writes.length,0)
 }
 console.log('PASS compile error jump, preview, acceptance, retry, stale and failed candidates')
}
test().catch(e=>{console.error(e);process.exitCode=1})
