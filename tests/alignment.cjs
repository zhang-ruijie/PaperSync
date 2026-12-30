const assert=require('node:assert/strict')
const fs=require('node:fs')
const html=fs.readFileSync(__dirname+'/../index.html','utf8')
const helpers=html.slice(html.indexOf('function sourceRow'),html.indexOf('function flashLines'))
const make=new Function('baseline','englishSentences','englishLinks',helpers+fs.readFileSync(__dirname+'/../align.js','utf8')+
 '\nreturn (text,offset)=>englishTarget(sourceRow(baseline,text,offset),text,offset)')
const box=i=>[i,12,90,40,99]
function setup(zh,parts,links){
 let end=0
 const rows=parts.map((text,i)=>{
  const start=end;end+=text.length
  return {text,start,end,boxes:[box(i)],tokens:[['AL-2',i,10,90,16,99],['3.14',i,17,90,22,99]]}
 })
 const test=make(zh,{1:rows},links?{1:links}:{})
 return (needle,draft=zh)=>{
  const offset=draft.indexOf(needle)
  assert.notEqual(offset,-1)
  return test(draft,offset)
 }
}
const zh='𠮷先生先把书放在架子上。AL-2 的测量值为 3.14。最后一部分包含手写的日期。'
const parts=['Mr. Lee 🧑‍🔬 put the book on a shelf. ','AL-2 measured 3.14. ','The last section has a handwritten date.']
const pick=setup(zh,parts)
assert.deepEqual(pick('架子').boxes,[box(0)])
assert.deepEqual(pick('测量').boxes,[box(1)])
assert.deepEqual(pick('日期').boxes,[box(2)])
assert.deepEqual(pick('AL-2').boxes,[[1,10,90,16,99]])
assert.deepEqual(pick('14').boxes,[[1,17,90,22,99]])
for(const [q,value] of [['测量',parts[1].trim()],['14','3.14'],['日期',parts[2]]]){
 const hit=pick(q)
 assert.equal(hit.source.slice(hit.start,hit.end),value)
}
const draft=zh.replace('。AL','。（请把上一句改写一下！）AL')
assert.equal(pick('请把',draft),undefined)
assert.deepEqual(pick('日期',draft).boxes,[box(2)])
assert.deepEqual(pick('日期',zh.replace('。最后','。\n\n最后')).boxes,[box(2)])
assert.deepEqual(pick('手写','开头新增的一句。\n'+zh).boxes,[box(2)])
assert.equal(pick('新增','开头新增的一句。\n'+zh),undefined)
const split=setup('第一段有 10 本书，另有 20 个书签。最后收回 50 张纸。',['There are 10 books. ','Another 20 bookmarks. ','Finally we collect 50 sheets.'])
assert.deepEqual(split('书签').boxes,[box(0),box(1)])
assert.deepEqual(split('收回').boxes,[box(2)])
const merged=setup('有 10 本书。还有 20 个书签。最后收回 50 张纸。',['There are 10 books and 20 bookmarks. ','Finally we collect 50 sheets.'])
assert.deepEqual(merged('书签').boxes,[box(0)])
assert.deepEqual(merged('张纸').boxes,[box(1)])
const uncertain=setup('这是一个不确定的长句。',parts)
assert.equal(uncertain('确定'),undefined)
const disjoint=setup(zh,parts,[[0,2],[1],[]])('架子')
assert.deepEqual(disjoint.boxes,[box(0),box(2)])
assert.deepEqual(disjoint.spans.map(s=>disjoint.source.slice(s.start,s.end)),[parts[0].trim(),parts[2]])
const verified=setup(zh,parts,[[2],[],[0]])
assert.deepEqual(verified('架子').boxes,[box(2)])
assert.equal(verified('测量'),undefined)
assert.equal(verified('AL-2'),undefined)
assert.deepEqual(verified('手写').boxes,[box(0)])
console.log('PASS sentence, literal, draft and reviewed alignments, split/merge, UTF-16 and uncertain matches')
