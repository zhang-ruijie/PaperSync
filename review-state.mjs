// Only Chinese draft edits can be carried across reviews. English and accepted
// content always belong to the exact edition from which a proposal was made.
import {isDeepStrictEqual} from 'node:util'

export function sameEdition(a,b){
 return a.englishJob===b.englishJob&&a.baseline===b.baseline&&
   isDeepStrictEqual(a.sections||[],b.sections||[])&&
   isDeepStrictEqual(a.figures||{},b.figures||{})
}

function lines(text){
 const rows=text.split('\n'),starts=[]
 let offset=0
 for(const row of rows){starts.push(offset);offset+=row.length+1}
 starts.push(text.length) // A missing final paragraph is anchored at EOF.
 return {rows,starts}
}
// Paragraph ids refer to the bilingual baseline. A draft paragraph may occupy
// multiple physical rows (detached notes), or none (a pending deletion).
function blocks(edits,view,count){
 const byId=new Map()
 for(const e of edits){
  const {id}=e
  if(!Number.isSafeInteger(id)||id<1||id>count)return null
  // Older reviews contain no block data. Only use their original 1:1 layout.
  const block=e.block===undefined&&view.rows.length===count?{start:id-1,end:id}:e.block
  if(!block||!Number.isSafeInteger(block.start)||!Number.isSafeInteger(block.end)||
     block.start<0||block.end<block.start||block.end>view.rows.length)return null
  const prior=byId.get(id)
  if(prior&&(prior.start!==block.start||prior.end!==block.end))return null
  byId.set(id,block)
 }
 const ordered=new Map([...byId].sort(([a],[b])=>a-b))
 let cursor=0
 for(const {start,end} of ordered.values()){
  if(start<cursor)return null
  cursor=end
 }
 return ordered
}
function translatedAnchor(e,from,to,{start,end}){
 const source=from.rows.slice(start,end).join('\n')
 const relative=e.offset-from.starts[start]
 if(!Number.isSafeInteger(e.offset)||relative<0||typeof e.draft!=='string'||
    relative+e.draft.length>source.length||!source.startsWith(e.draft,relative)||
    source!==to.rows.slice(start,end).join('\n'))return null
 return {...e,offset:to.starts[start]+relative}
}
function keepPicks(picks,edits){
 return Object.fromEntries(edits.filter(e=>Object.hasOwn(picks||{},e.key)).map(e=>[e.key,picks[e.key]]))
}
function expired(task,doc,message){
 return {id:task.id,thread:task.thread,phase:'failed',rev:doc.rev,message}
}
export function continueReview(task,old,doc){
 if(task.rev===doc.rev)return task
 if(task.rev!==old.rev||old.rev>doc.rev||!sameEdition(old,doc))
  return expired(task,doc,'同步基稿已经变化。旧建议未写入，请核对最新版本。')
 const from=lines(old.text),to=lines(doc.text)
 const layout=blocks(task.edits,from,old.baseline.split('\n').length)
 if(!layout||from.rows.length!==to.rows.length)
  return expired(task,doc,'段落结构发生变化，无法安全定位原建议。中文草稿已保留，请重新提交。')
 const unsafe=new Set(),kept=[]
 for(const e of task.edits){
  const block=layout.get(e.id),{start,end}=block
  // A zero-row gap has no text of its own to compare. Require both boundaries.
  const shifted=start===end&&(from.rows[start-1]!==to.rows[start-1]||from.rows[start]!==to.rows[start])
  const current=!shifted&&translatedAnchor(e,from,to,block)
  if(!current)unsafe.add(e.id)
  else kept.push(current)
 }
 // An edit to a paragraph invalidates *all* its remaining alternatives, even
 // when some strings still match. Context can change the meaning of a choice.
 const edits=kept.filter(e=>!unsafe.has(e.id))
 if(!edits.length)return expired(task,doc,'所有待审段落都有新编辑，旧建议已停用。中文草稿已保留，请按最新内容重新提交。')
 const skipped=[...new Set([...(task.skipped||[]),...unsafe])]
 return {...task,rev:doc.rev,edits,skipped,continued:true,picks:keepPicks(task.picks,edits),
  message:skipped.length?'保留未变段落的建议，另有 '+skipped.length+' 段需要重新提交。':'已保留未变段落的建议。新编辑只保存在中文稿中。'}
}

export function canChoose(e,v){
 return v==='accept'||v==='undo'||(e.alternatives||[]).some((_,i)=>v===(i===0?'B':i===1?'C':'alt:'+i))
}

// The compare-and-set check applies only to the keys in this gesture. A batch
// either succeeds as a whole or leaves every previous selection untouched.
export function changePicks(task,patch){
 if(!Array.isArray(patch)||!patch.length||patch.length>task.edits.length)throw Error('请选择有效的审核项')
 const edits=new Map(task.edits.map(e=>[e.key,e])),keys=new Set(),picks={...task.picks}
 for(const {key,from,to} of patch){
  const e=edits.get(key)
  if(!e||keys.has(key)||(to!==null&&to!=='wait'&&!canChoose(e,to)))throw Error('存在无效或重复选项')
  keys.add(key)
  const value=Object.hasOwn(picks,key)?picks[key]:null
  if(value!==from&&value!==to)throw Error('另一窗口刚改了同一处选择。已保留对方的决定，请刷新核对。')
  if(to===null)delete picks[key]
  else picks[key]=to
 }
 if(isDeepStrictEqual(task.picks||{},picks))return task
 return {...task,picks,pickRev:(task.pickRev||0)+1}
}

export function checkAdoption(task,choices,stamp){
 if(stamp!==undefined&&stamp!==(task.pickRev||0))throw Error('审核选择已更新，请核对后再应用')
 if(!choices||!Object.keys(choices).length)throw Error('请先选择修改')
 const edits=new Map(task.edits.map(e=>[e.key,e]))
 for(const [key,v] of Object.entries(choices)){
  const e=edits.get(key)
  if(!e||!canChoose(e,v))throw Error('请选择有效的审核项')
  if((task.pickRev||stamp!==undefined)&&task.picks?.[key]!==v)throw Error('选择与已同步的审核记录不符')
 }
}

// sync.py reconstructs the source edition plus the accumulated decisions. Never
// publish its whole Chinese draft over text typed after the request.
export function compose(task,doc,candidate,choices){
 const open=new Map(task.edits.filter(e=>!Object.hasOwn(choices,e.key)).map(e=>[e.key,e.id]))
 let rest=candidate.edits.filter(e=>open.has(e.key))
 if(rest.length!==open.size||new Set(rest.map(e=>e.key)).size!==open.size||
    rest.some(e=>e.id!==open.get(e.key)))throw Error('审核项与提交记录不一致')
 const physical=task.edits.some(e=>e.block!==undefined)
 if(task.continued||physical){
  const selected=new Set(task.edits.filter(e=>Object.hasOwn(choices,e.key)).map(e=>e.id))
  const before=lines(doc.text),made=lines(candidate.text)
  const base=doc.baseline.split('\n'),newBase=candidate.baseline.split('\n')
  const original=blocks(task.edits,before,base.length),result=blocks(candidate.edits,made,base.length)
  const invalid=()=>{throw Error('段落结构有变化，请重新核对')}
  if(!original||!result||newBase.length!==base.length)invalid()
  const returned=new Map(candidate.edits.map(e=>[e.key,e]))
  for(const e of task.edits){
   const next=returned.get(e.key)
   if((physical&&(!next?.block||next.id!==e.id))||
      !translatedAnchor(e,before,before,original.get(e.id)))invalid()
  }
  for(let i=0;i<base.length;i++){
   if(!selected.has(i+1)&&base[i]!==newBase[i])throw Error('检测到选择范围外的基稿修改，已停止')
  }
  // Only splice blocks touched by this gesture. Unrelated rows (including
  // newly typed text and skipped paragraphs) always come from the live draft.
  const merged=[]
  let cursor=0,shift=0
  for(const [id,{start,end}] of original){
   const next=result.get(id)??(!physical&&made.rows.length===base.length?{start:id-1,end:id}:null)
   if(!next||next.start!==start+shift)invalid()
   if(!selected.has(id)){
    if(next.end!==end+shift)invalid()
    continue
   }
   merged.push(before.rows.slice(cursor,start),made.rows.slice(next.start,next.end))
   cursor=end
   shift=next.end-end
  }
  if(before.rows.length+shift!==made.rows.length)invalid()
  merged.push(before.rows.slice(cursor))
  const text=merged.flat().join('\n'),now=lines(text)
  rest=rest.map(e=>translatedAnchor(e,made,now,result.get(e.id)))
  if(rest.some(e=>!e))throw Error('余下建议无法安全定位，未写入')
  if(candidate.text!==text)candidate={...candidate,text}
 }
 return {candidate,rest,picks:keepPicks(task.picks,rest)}
}
