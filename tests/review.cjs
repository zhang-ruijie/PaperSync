const html=require('fs').readFileSync(__dirname+'/../index.html','utf8')
const assert=require('node:assert/strict')
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1])
assert.equal(new Set(ids).size,ids.length,'duplicate control ID')
const part=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)))
class El{
 dataset={};children=[];style={}
 append(el){this.children.push(el)}
 replaceChildren(){this.children=[]}
 setAttribute(){}
 add(e){this.append(e)}
 querySelector(css){return this.children.find(n=>n.className===css.slice(1))}
}
const document={createElement:()=>new El},Option=class{constructor(t,v){this.text=t;this.value=v}}
const pop=new El(),working=false,updateMarks=()=>{},place=()=>{},hidePop=()=>{}
const active=false,dirty=false,saving=false,rev=3,watch=()=>{}
let live={id:'task',rev,edits:[]},pendingJob,picking=false,reviewEpoch=0
async function call({patch}){
 const picks={...selection}
 for(const {key,to} of patch){
  if(to===null)delete picks[key]
  else picks[key]=to
 }
 return {task:{...live,picks}}
}
const elements={},msg=()=>{}
const $=key=>elements[key]??=new El()
let pointer,selection={}
const take=()=>pop.children.find(n=>n.children.some(t=>t.className==='take')).children.at(-1).onclick()
eval(part('const codes=', 'function hidePop()')+part('function showPick','const bubbleSizeKey=')+part('function scopeKeys()', 'const bulk=$')+`
;(async()=>{
for(const n of [1,2,4,7]){
 const e={key:'a',id:1,title:'主',alternatives:Array.from({length:n-1},(_,i)=>({title:'候选'+i}))}
 live.edits=[e,{id:1,key:'b'}];showPick(e,false,{})
 assert.equal(pop.children[1].children.length,n)
 if(n>1)pop.children[1].children.at(-1).onclick()
 await take();showPick(e,true,{});await take()
 assert.equal(selection.a,codes(e).at(-1));assert.equal(selection.b,'accept')
 showPick(e,true,{})
 const choice=pop.querySelector('.compareText').children[1].children[0]
 choice.value='wait';choice.onchange();await take()
 assert.deepEqual(selection,{a:codes(e).at(-1),b:'wait'})
 showPick(e,true,{})
 assert.equal(pop.querySelector('.compareText').children[1].children[0].value,'wait')
 if(n>1){
  pop.children[1].children[1].onclick()
  const hold=pop.querySelector('.compareText').children[1].children[0]
  hold.value='wait';hold.onchange();await take()
  assert.deepEqual(selection,{a:'accept',b:'wait'})
 }
 $('#scope').value='all';$('#pickVersion').value='fill'
 live.edits.push({id:2,key:'c'},{id:3,key:'d'})
 await $('#pickScope').onclick()
 assert.deepEqual(selection,{a:'accept',b:'wait',c:'accept',d:'accept'})
 await choose({...selection,c:'wait'})
 await $('#undoBulk').onclick()
 assert.deepEqual(selection,{a:'accept',b:'wait',c:'wait'})
 selection={}
}
console.log('PASS mixed paragraph choices with 1, 2, 4 and 7 alternatives, deferred decision')
})().catch(e=>{console.error(e);process.exitCode=1})
`)
