// Run the actual single-file editor helpers against a tiny two-column PDF fixture.
const assert=require('node:assert/strict')
const html=require('node:fs').readFileSync(__dirname+'/../index.html','utf8')
const part=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)))
const api=new Function(
 part('function pdfPoint','function previewReveal')+
 part('function sourceRow','function flashLines')+
 part('function hit(e)','right.addEventListener(\'pointerdown\'')+
 part('function openLine','function applyField')+
 `
 const baseline='题目\\n作者\\n摘要\\n甲乙丙丁\\n正文'
 const start=baseline.indexOf('甲')
 const cache={text:baseline,map:[[[65,130,start],[75,130,start+1],[340,130,start+2],[350,130,start+3]]]}
 const field={classList:{remove(){}},focus(){},setSelectionRange(a){this.caret=a}}
 let active=null,blocked=false,refreshing=false,matched
 const get=()=>baseline,position=()=>{},status=()=>{},followEnglish=id=>matched=id
 const right={lastChild:{append(){}}}
 return {sourceRow,pdfPoint,hit,openLine,field,matched:()=>matched}`
)()
const {sourceRow,pdfPoint,hit,openLine}=api
const base='前文𠮷\\n段落\\n后文'.replaceAll('\\n','\n')
for(const [draft,needle,expected] of [
 [base,'段落',2],['前文𠮷\n重写\n后文','重写',2],['前文𠮷\n批注\n段落\n后文','段落',2],
 ['前文𠮷\n批注\n段落\n后文','批注',undefined],['前文𠮷\n后文','后文',3],
 ['段落\n段落\n后文','段落',undefined],['前文𠮷\n\n后文','\n后文',undefined],
 ['前文𠮷\n修改\n补充\n后文','补充',undefined]
])assert.equal(sourceRow(base,draft,draft.indexOf(needle)),expected)
assert.equal(pdfPoint('甲\n乙\n丙',[[[40,50,0]],[[20,30,4]]],2),undefined)
assert.deepEqual(pdfPoint('𠮷甲\n乙',[[[40,50,0]],[[20,30,4]]],4),{x:20,y:30,pg:1})
const img={tagName:'IMG',dataset:{pg:'0'},getBoundingClientRect:()=>({left:120,top:-10,width:306,height:396})}
const click=(x)=>hit({target:img,clientX:120+x/2,clientY:55})
assert.equal(click(306),undefined)
openLine(click(342))
assert.equal(api.matched(),4)
assert.equal(api.field.value,'丙丁')
assert.equal(api.field.caret,1)
console.log('PASS PDF hit, separate columns, caret, paragraph lookup, ambiguous rows, edits and UTF-16')
