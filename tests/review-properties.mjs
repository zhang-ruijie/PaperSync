import assert from 'node:assert/strict'
import {continueReview,changePicks,checkAdoption,compose} from '../review-state.mjs'

const seed=0x29ce2026
let state=seed
function random(n){
 state^=state<<13
 state^=state>>>17
 state^=state<<5
 return (state>>>0)%n
}
const pick=items=>items[random(items.length)]
const words=()=>Array.from({length:1+random(5)},()=>pick(['汉','𠮷','。','📘','文'])).join('')
const indexed=(edits,text)=>edits.map(e=>({...e,offset:text.indexOf(e.draft)}))
const subset=(edits,picks)=>Object.fromEntries(edits.map(e=>[e.key,picks[e.key]]))

function trial(){
 const rows=['引言𠮷'],all=[]
 for(let id=2,n=7+random(6);id<=n;id++){
  rows.push(words()+`【甲${id}】𠀀【乙${id}】`+words())
  for(const key of ['甲'+id,'乙'+id])all.push({id,key,draft:'【'+key+'】',alternatives:[{},{},{}]})
 }
 const initial=rows.join('\n')
 let doc={rev:1,text:initial,baseline:initial,englishJob:'first'}
 let job={phase:'ready',rev:1,edits:indexed(all,initial)}
 const picks={},skipped=new Set(),pending=new Set(all)
 for(const {key} of all)picks[key]=key.startsWith('乙')?'wait':pick(['B','C','alt:2','accept'])
 const patch=all.map(({key})=>({key,from:null,to:picks[key]}))
 const split=1+random(patch.length-1)
 job=changePicks(job,patch.slice(0,split))
 job=changePicks(job,patch.slice(split))
 assert.deepEqual(job.picks,picks)
 assert.equal(job.pickRev,2)
 assert.equal(changePicks(job,patch),job)

 for(let round=0;round<4;round++){
  // The last paragraph stays reviewable, including its explicitly deferred edit.
  const id=2+random(rows.length-2)
  rows[0]=words()+'𠮷'+rows[0]
  rows[id-1]+=words()
  for(const e of pending)if(e.id===id){pending.delete(e);skipped.add(id)}
  const next={...doc,rev:doc.rev+1+random(3),text:rows.join('\n')}
  job=continueReview(job,doc,next)
  doc=next
  assert.equal(job.rev,doc.rev)
  assert.deepEqual(job.skipped,[...skipped])
  assert.deepEqual(job.edits,indexed([...pending],doc.text))
  assert.deepEqual(job.picks,subset([...pending],picks))

  const held=pick([...pending].filter(e=>picks[e.key]==='wait'))
  const available=[...pending].filter(e=>picks[e.key]!=='wait')
  const other=pick([...pending].filter(e=>e!==held))
  const snapshot=structuredClone(job)
  assert.throws(()=>changePicks(job,[
   {key:other.key,from:picks[other.key],to:null},
   {key:held.key,from:null,to:'undo'}
  ]),/另一窗口/)
  assert.deepEqual(job,snapshot)
  assert.throws(()=>checkAdoption(job,{[held.key]:'wait'},job.pickRev))
  if(!available.length)continue

  const chosen=pick(available)
  const choices={[chosen.key]:picks[chosen.key]}
  assert.throws(()=>checkAdoption(job,choices,job.pickRev-1))
  checkAdoption(job,choices,job.pickRev)
  const replacement='通过𠮷'+words()
  const baseline=doc.baseline.replace(chosen.draft,replacement)
  const source={text:baseline,baseline,edits:indexed(all.filter(e=>baseline.includes(e.draft)),baseline)}
  assert.throws(()=>compose(job,doc,{...source,baseline:'越界'+baseline},choices))
  const {candidate,rest,picks:remaining}=compose(job,doc,source,choices)
  rows[chosen.id-1]=rows[chosen.id-1].replace(chosen.draft,replacement)
  pending.delete(chosen)
  assert.equal(candidate.text,rows.join('\n'))
  assert.deepEqual(rest,indexed([...pending],candidate.text))
  assert.deepEqual(remaining,subset([...pending],picks))
  assert.equal(remaining[held.key],'wait')
  doc={...doc,rev:doc.rev+1,text:candidate.text,baseline,englishJob:'job'+round}
  job={...job,rev:doc.rev,edits:rest,picks:remaining}
 }
 assert.equal(continueReview(job,doc,{...doc,rev:doc.rev+1,englishJob:'other'}).phase,'failed')
}

for(let i=0;i<100;i++){
 try{trial()}catch(err){console.error({seed,trial:i});throw err}
}
console.log('PASS 100 randomized review histories × 4 revisions, seed',seed)
