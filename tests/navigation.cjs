// Pure navigation helpers with synthetic blocks. Never reads a manuscript.
const assert=require('node:assert/strict')
const source=require('node:fs').readFileSync(__dirname+'/../navigation.js','utf8')
new Function(source)
function part(start,end){return source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)))}
const editor=require('node:fs').readFileSync(__dirname+'/../index.html','utf8')
const assets={'figure-1':[], 'table-2':[], 'table-3':[], 'figure-15':[]}
const {outline,exhibitBox,chapters}=new Function('assets',
 editor.slice(editor.indexOf('const heading='),editor.indexOf('function decorateCaption'))+
 part(' const clamp=', ' const style=')+'return {outline,exhibitBox,chapters}')(assets)
const blocks=['题𠮷','作者','摘要','甲','一　引言','图 1　示例一','图 1 本段引用了图。',
 '二　背景','2.10　小节','表 2　表题','表 3　结果','图 15　示例十五','表 4　无图',
 '三　方法','四　实验','五　结论','六　局限','七　下一步','八　观察','九　讨论','十　结语','十一　附记']
const info=chapters(blocks.join('\n'))
assert.deepEqual(info.starts,[5,8,14,15,16,17,18,19,20,21,22])
assert.equal(info.names[11],'附记')
assert.deepEqual(quiet(),['摘要','一　序章'])
function quiet(){
 const nodes=['一　示例题目','作者','摘要','正文','一　序章','表 4　未导入'].map(textContent=>({textContent}))
 return outline(nodes).map(t=>t.title)
}
const nodes=blocks.map(textContent=>({textContent}))
const extension={dataset:{extension:'analysis'},textContent:'分析\n\n附加说明'}
nodes.splice(7,0,extension)
const items=outline(nodes)
const media=items.filter(t=>t.type==='media')
assert.deepEqual(media.map(t=>[t.label,t.key]),[['图 1','figure-1'],['表 2','table-2'],['表 3','table-3'],['图 15','figure-15']])
assert.deepEqual(items.filter(t=>t.type==='section').map(t=>t.chapter),[1,2,3,4,5,6,7,8,9,10,11,12])
assert.equal(items.at(-1).type,'section')
assert.equal(items.find(t=>t.type==='extra').title,'分析')
assert.equal(items.find(t=>t.type==='sub').chapter,3)
for(const item of items.filter(t=>t.offset!=null)){
 assert(blocks.join('\n').startsWith(item.node.textContent,item.offset))
}
assert.equal(nodes[7],extension)
assert.equal(exhibitBox(media[0],[],1),undefined)
assert.equal(exhibitBox(media[0],[[1,25,90]],0),undefined)
const fig=exhibitBox(media[0],[[0,343,368],[0,350,384]],.85)
assert.equal(fig.page,0)
assert(fig.x0>306&&fig.y1<368&&fig.y0<95)
const table=exhibitBox(media[1],[[7,120,40],[7,210,68]],1)
assert(table.x0>58&&table.x1<306&&table.y0>68&&table.y1>310)
const tall=exhibitBox(media[1],[[7,120,40]],.35)
assert(tall.y1-tall.y0<439&&tall.x1-tall.x0<154)
const rightColumn=exhibitBox(media[2],[[2,322,170]],4.8)
assert(rightColumn.x0>306&&rightColumn.y0>170)

const open=new Function(`
 const cards=new Set(),narrow={matches:false}
 function createCard(){
  const card={load(item){this.key=item.key},expand(){},raise(){}}
  cards.add(card);return card
 }
 ${part(' function openCard(', ' // Keep the open plates')}
 return {openCard,cards}`)()
open.openCard(media[0])
open.openCard(media[1])
assert.equal(open.cards.size,1)
const first=Array.from(open.cards)[0]
assert.equal(first.key,'table-2')
first.pinned=true
open.openCard(media[2])
open.openCard(media[1])
assert.deepEqual(Array.from(open.cards,c=>c.key),['table-2','table-3'])
console.log('PASS outline order, caption references, UTF-16, extra sections, column hit boxes and pinned cards')
// Compiled Chinese, English preview and English draft use different anchors.
const jumpFixture=new Function(`
 let current=0
 const composing=false,blocked=false,working=false,switching=false,active=false,refreshing=false
 const marks=[],narrow={matches:false},main={hidden:true},baseline='fixture',get=()=>baseline
 const visits=[]
 const right={hidden:false,go:n=>visits.push('cn'+n),clientHeight:300}
 const left={hidden:false,go:n=>visits.push('en'+n)}
 const enExtra={analysis:9},en=[1,1,1,2,3,4,8,10,11],englishLocations={}
 const cache={text:baseline,extra:{analysis:6},starts:[1,1,1,2,3,4,5,6,7]}
 const window={jumpEnglishDraft:n=>visits.push('draft'+n)}
 const sourceRow=()=>15, previewReveal=spot=>{visits.push(spot);return true}
 ${part(' function jump(item)',' function createCard()')}
 return {jump,visits}`)()
jumpFixture.jump(items.find(t=>t.type==='extra'))
jumpFixture.jump(items.at(-1))
jumpFixture.jump(media[0])
assert.deepEqual(jumpFixture.visits,['cn6','en9',{offset:items.at(-1).offset,y:48},'en1','draft15',{offset:media[0].offset,y:300*.56},'en1','draft15'])
console.log('PASS dynamic chapter jumps, current edition and draft anchors')
