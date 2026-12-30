import assert from 'node:assert/strict'
import {continueReview,compose,checkAdoption,changePicks} from '../review-state.mjs'
const old={rev:8,text:'前文\n甲一。甲二。\n乙。\n后文',baseline:'前文\n原甲。\n原乙。\n后文',englishJob:'source'}
const a={id:2,key:'a',draft:'甲一。',offset:3,alternatives:[{}]}
const b={id:2,key:'b',draft:'甲二。',offset:6}
const c={id:3,key:'c',draft:'乙。',offset:10}
const job={id:'task',thread:'thread',rev:8,edits:[a,b,c],phase:'ready',picks:{a:'B',c:'undo'},pickRev:3}
const newDoc={...old,rev:9,text:'𠮷：前文\n甲一。甲二。\n手动改乙。\n另写了末段'}
const next=continueReview(job,old,newDoc)
assert.deepEqual(next.skipped,[3])
assert.deepEqual(next.picks,{a:'B'})
assert.deepEqual(next.edits.map(e=>e.key),['a','b'])
for(const e of next.edits)assert(newDoc.text.startsWith(e.draft,e.offset))
const altered={...newDoc,text:newDoc.text.replace('甲二','手动修改')}
assert.equal(continueReview(job,old,altered).phase,'failed')
for(const doc of [{englishJob:'other'},{baseline:'other'},{sections:[{title:'new'}]},{text:'新增一行\n'+old.text}]){
 assert.equal(continueReview(job,old,{...newDoc,...doc}).phase,'failed')
}
const result={text:'前文\n新甲一。甲二。\n乙。\n后文',baseline:old.baseline.replace('原甲','新甲一'),edits:[a,{...b,offset:7},c]}
const out=compose(next,newDoc,result,{a:'B'})
assert.equal(out.candidate.text,'𠮷：前文\n新甲一。甲二。\n手动改乙。\n另写了末段')
assert.equal(out.rest.length,1)
assert(out.candidate.text.startsWith('甲二。',out.rest[0].offset))
assert.throws(()=>compose(next,newDoc,{...result,baseline:result.baseline+'多余内容'},{a:'B'}))
console.log('PASS unchanged paragraphs, UTF-16 anchors, unrelated text preservation, changed scope and edition guards')
const branch=changePicks(job,[{key:'b',from:null,to:'accept'}])
assert.equal(branch.pickRev,4)
assert.deepEqual(branch.picks,{a:'B',b:'accept',c:'undo'})
assert.equal(changePicks(branch,[{key:'b',from:null,to:'accept'}]),branch)
assert.throws(()=>changePicks(branch,[{key:'c',from:'undo',to:null},{key:'b',from:null,to:'undo'}]))
assert.equal(branch.picks.c,'undo')
assert.throws(()=>changePicks(branch,[{key:'c',from:'undo',to:'alt:9'}]))
assert.throws(()=>checkAdoption(branch,{a:'B'},3))
assert.throws(()=>checkAdoption(branch,{a:'accept'},4))
checkAdoption(branch,{b:'accept'},4)
assert.equal(job.picks.b,undefined)
console.log('PASS concurrent choices, atomic batch conflict, duplicate request, invalid options, stale approval')

const held=changePicks(job,[{key:'b',from:null,to:'wait'}])
assert.equal(held.picks.b,'wait')
assert.throws(()=>checkAdoption(held,{b:'wait'},4))
const rebased=continueReview(held,old,newDoc)
assert.deepEqual(rebased.picks,{a:'B',b:'wait'})
assert.deepEqual(compose(rebased,newDoc,result,{a:'B'}).picks,{b:'wait'})
console.log('PASS explicitly deferred decisions survive reopening and partial publication')
