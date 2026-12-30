// Test English-draft jumps with split text nodes. No manuscript, network or browser.
const fs=require('node:fs')
const vm=require('node:vm')
const assert=require('node:assert/strict')
const js=fs.readFileSync(__dirname+'/../writing.js','utf8')
function part(start,end){
 const i=js.indexOf(start),j=js.indexOf(end,i+1)
 assert(i>=0&&j>i)
 return js.slice(i,j)
}
const chunks=['Page 𠮷. ','A short ','passage.',' Next.']
let length=0
const nodes=chunks.map(text=>{
 const node={start:length,length:text.length}
 length+=text.length
 return node
})
const source=chunks.join('')
const target={source,start:nodes[1].start,end:nodes[3].start}
const text='第一页。短文。下一页。'
const rect=(top,height)=>({top,bottom:top+height,height})
const carets=[],messages=[],highlights=new Map()
let focus=0
const input={
 textContent:source,
 focus(options){
  assert(options.preventScroll)
  assert(vm.runInNewContext('focusingDraft',ctx))
  focus++
 }
}
const row={firstChild:input,getBoundingClientRect:()=>rect(400,480)}
const right={addEventListener(type,fn){this[type]=fn}}
const a={addEventListener(type,fn){this[type]=fn}}
const selection={isCollapsed:true,collapse(node,k){carets.push(node.start+k)}}
const ctx={
 window:{},rev:1,state:{rev:1,rows:{4:source},drafts:{}},ime:false,remote:false,
 document:{
  createTreeWalker(root){
   assert.equal(root,input)
   let i=0
   return {nextNode(){return this.currentNode=nodes[i++]}}
  },
  createRange(){
   return {
    setStart(node,k){this.startContainer=node;this.startOffset=k},
    setEnd(node,k){this.end=node.start+k},
    toString(){return source.slice(this.startContainer.start+this.startOffset,this.end)},
    getBoundingClientRect:()=>rect(660,30)
   }
  },
  caretPositionFromPoint:()=>({offset:4})
 },
 NodeFilter:{SHOW_TEXT:4},CSS:{highlights},Highlight:class{constructor(range){this.range=range}},
 clearTimeout(){},setTimeout(fn){return fn},msg:s=>messages.push(s),
 enBody:{scrollTop:0,getBoundingClientRect:()=>rect(20,300)},
 getSelection:()=>selection,visible:()=>true,panel:id=>id===4?row:null,
 right,a,followOption:{checked:true},hit:e=>({offset:4}),cache:{text},
 working:false,switching:false,blocked:false,refreshing:false,
 baseline:text,get:()=>text,editorOffset:(_,offset)=>offset,sourceRow:()=>4,
 englishTarget:(id,t,k)=>id===4&&t===text&&k===4?target:undefined
}
vm.runInNewContext(part(' function draftRange(', ' function locateChinese(')+
 part(" right.addEventListener('pointerdown'", ' window.writingWatch='),ctx)
const jump=ctx.window.jumpEnglishDraft
const highlighted=()=>highlights.get('papersync-en-draft')?.range.toString()
assert(jump(4,target))
assert.equal(highlighted(),'A short passage.')
assert.equal(ctx.enBody.scrollTop,550)
assert.equal(focus,0)
assert.deepEqual(carets,[])
assert(jump(4,{source,start:1,end:target.start+1}))
assert.equal(highlighted(),source.slice(1,target.start+1))
for(const changed of [undefined,{...target,start:-1},{...target,end:1e6},
 {...target,start:6},{...target,start:2,end:6},{...target,source:source+'!'}]){
 jump(4,changed,true)
 assert.equal(highlighted(),undefined)
 assert.match(messages.at(-1),/段落/)
}
input.textContent='Edited. '+source
assert(jump(4,target,true))
assert.equal(highlighted(),undefined)
assert.equal(input.textContent,'Edited. '+source)
input.textContent=source
ctx.state.rev=2
assert(!jump(4,target,true))
ctx.state.rev=1
ctx.remote=true
assert(!jump(4,target,true))
ctx.remote=false
assert(!jump(99,target,true))
assert.equal(focus,0)
const pdfClick=()=>right.pointerdown({target:{tagName:'IMG'},button:0,preventDefault(){},stopImmediatePropagation(){}})
pdfClick()
assert.equal(highlighted(),'A short passage.')
assert.deepEqual(carets,[target.start])
ctx.clearDraftFlash()
assert.equal(highlighted(),undefined)
const adaptiveClick=()=>a.click({target:{closest:()=>null},button:0,detail:1})
selection.isCollapsed=false
adaptiveClick()
selection.isCollapsed=true
ctx.followOption.checked=false
pdfClick()
ctx.followOption.checked=true
ctx.ime=true
pdfClick()
ctx.ime=false
assert.equal(focus,1)
adaptiveClick()
assert.equal(focus,2)
assert.deepEqual(carets,[target.start,target.start])
assert.equal(highlighted(),'A short passage.')
assert.equal(input.textContent,source)
console.log('PASS English draft span, UTF-16, stale anchors, click-only caret and unchanged source')
