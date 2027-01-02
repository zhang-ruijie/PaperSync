const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const html=fs.readFileSync(__dirname+'/../index.html','utf8')
const extract=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)))
const source=html.split('<script>')[1].split('</script>')[0]
const scripts=['align','navigation','diagnostics','style','writing'].map(name=>fs.readFileSync(__dirname+'/../'+name+'.js','utf8')).join('\n;\n')
new vm.Script(source.replace('/*PAPER_EXTENSIONS*/',()=>scripts))
const pins=[],buttons={},hits=[],text='起😀点\n另一段'
const view={top:0,bottom:400,left:0}
const node=()=>({style:{},dataset:{},setAttribute(){},getBoundingClientRect:()=>view,
 addEventListener(){},removeEventListener(){},replaceChildren(){},add(){},querySelectorAll:()=>[],
 remove(){pins.splice(pins.indexOf(this),1)},click(){this.onclick()}})
const context={
 live:{edits:[{key:'a',id:1,draft:'点',offset:3},{key:'b',id:2,draft:'另一段',offset:5}]},
 mode:'edit',selection:{a:'accept'},main:node(),a:node(),right:node(),strip:node(),
 $:id=>buttons[id]??=node(),document:{createElement:node,body:{append:p=>pins.push(p)}},
 get:()=>text,caretFor:i=>[{},i],Range:class{
  setStart(n,i){this.start=i}setEnd(n,i){this.end=i}
  getClientRects(){return [{top:this.start*12}]}
 },Option:class{},ResizeObserver:class{observe(){}disconnect(){}},
 opt:(e,v)=>v==='accept',picking:false,working:false,place(){},hidePop(){},rebuildScope(){},
 pointer:null,followEnglish(){},showPick:e=>hits.push(e.key),editorReveal(){}
}
vm.runInNewContext(extract('let editPins','let chapterNames')+
 extract('function updateMarks','function showPick')+
 extract('function goMark','function loadReview')+'adaptiveMarks()',context)
assert.deepEqual(pins.map(p=>p.dataset.choice),['accepted','pending'])
context.goMark(1,true);context.goMark(1)
assert.deepEqual(hits,['a','b'])
context.selection.b='undo';context.updateMarks()
assert.equal(pins[1].dataset.choice,'skipped')
context.clearMarks()
assert.equal(pins.length,0)
assert.equal(context.strip.hidden,true)
console.log('PASS adaptive review offsets, navigation, synchronized picks and teardown')
