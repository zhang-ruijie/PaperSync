// Sidecar drafts never enter the manuscript DOM. Reads and optimistic writes
// use the same edition as the selected PDF or adaptive Chinese document.
;(()=>{
 if(embedded&&!panelApi)return
 const css=document.createElement('style')
 css.textContent=`
 .writingBar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
 .writingBar button,#englishChange{border:0;border-radius:7px;background:#f1f2f4;color:#323336;font:500 12px system-ui;padding:6px 9px}
 .writingBar button:hover,#englishChange:hover{background:#e2e7ed}
 #enDesk{min-height:0;display:flex;flex-direction:column;background:white}
 #enDesk .writingBar{padding:5px 10px;border-bottom:1px solid var(--paper-line);font-size:12px}
 #enState{margin-right:auto;max-width:55%;color:#63646b}
 #enState[data-error]{color:#a33817}
 #enDesk .writingBar #sendEn,.writingBar .primary{background:#202124;color:white;border-radius:17px}
 #enBody{overflow:auto;overscroll-behavior:contain;padding:18px clamp(14px,3vw,50px) 40vh;color:#202124}
 #enBody>div{position:relative;margin:auto auto 9px;max-width:860px;border-left:3px solid transparent;padding:6px 10px;border-radius:3px}
 #enBody>div.modified{border-color:#377bd6;background:#f3f8ff}
 #enBody>div.conflicted{border-color:#b76521;background:#fff5e8}
 #enBody>div:focus-within{background:#f4f6f8}
 ::highlight(papersync-en-draft){background-color:#b9d9ff;color:#162c4d}
 #enBody [contenteditable]{outline:none;white-space:pre-wrap;font:17px/1.65 Georgia,serif;overflow-wrap:anywhere;min-height:28px}
 #enBody [data-heading] [contenteditable]{font:600 17px/1.5 system-ui}
 #enBody .original{font:13px/1.6 system-ui;color:#686971;white-space:pre-wrap;overflow-wrap:anywhere}
 #enBody summary{font:12px/1.5 system-ui;color:#426697;padding:4px 0;cursor:pointer}
 #enBody details button{background:white;color:#303133;border:1px solid #ddd;padding:4px 9px;font-size:12px}
 .paperMenu{min-width:206px;max-height:min(75dvh,620px)}
 #selectionBar,#writePrompt{position:fixed;z-index:30;background:white;box-shadow:var(--paper-shadow);border:1px solid var(--paper-line);padding:5px;border-radius:12px}
 #selectionBar button{background:white;padding:5px 10px;font-size:13px}
 #selectionBar button:hover{background:var(--paper-tint)}
 #writePrompt{width:min(390px,calc(100vw - 16px));padding:14px;max-height:82dvh;overflow:auto}
 #writePrompt textarea{min-height:76px;max-height:30vh;font:14px/1.55 system-ui;resize:vertical}
 #writePrompt small{display:block;margin:6px 0}
 #writingList{width:min(640px,94vw);max-height:82dvh;overflow:auto}
 #writingList h3{margin:0 auto 0 0}
 #writingList .entry{margin:12px 0 0;padding:12px 0;border-top:1px solid var(--paper-line)}
 #writingList p,#writePrompt blockquote,#writingList blockquote{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65}
 #writePrompt blockquote,#writingList blockquote{font-size:13px;border-left:3px solid #bed4f5;color:#575861;margin:9px 0;padding-left:10px;max-height:110px;overflow:auto}
 #writingList .original{color:var(--paper-muted)}
 #writingList input{accent-color:#222}
 .pages .selectedText{position:absolute;pointer-events:none;background:#78aef96e;mix-blend-mode:multiply;z-index:2}
 body.englishWriting #send{display:none}
 body.englishWriting #right img{cursor:pointer}
 @media(max-width:750px){#enBody{padding:12px 5px 40vh}#enBody [contenteditable]{font-size:15px}#enState{max-width:100%}}
 `
 document.head.append(css)
 const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n}
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;return b}
 const rpcDesk=(action,fields={})=>call({writing:{action,...fields},rev})
 const menu=$('.paperMenu'),openBtn=button('编辑英文稿',()=>enter().catch(e=>msg(e.message)))
 const libraryBtn=button('批注与问答',()=>library())
 menu.prepend(openBtn,libraryBtn)
 const enDesk=el('div'),enBody=el('div'),bar=el('div',null,'writingBar'),info=el('span')
 enDesk.id='enDesk';enBody.id='enBody';info.id='enState';enDesk.hidden=true
 const enSend=button('提交英文',submitEnglish);enSend.id='sendEn'
 const finishEn=button('返回中文',async()=>{if(await flush())window.leaveEnglish()})
 bar.append(finishEn,info,enSend);enDesk.append(bar,enBody);left.after(enDesk)
 function decorate(){
  if(!left.firstChild||left.querySelector('#englishChange'))return
  const edit=button('编辑英文',()=>openBtn.click());edit.id='englishChange'
  edit.title='编辑英文草稿，确认提交后再回译中文'
  left.firstChild.append(edit)
 }
 new MutationObserver(decorate).observe(left,{childList:true});decorate()
 let state,busy,loading,timer,ime=false,pending=new Map(),remote=false,questionCount=0
 const visible=()=>!enDesk.hidden
 const panel=id=>enBody.querySelector('[data-row="'+id+'"]')
 const value=id=>state.drafts[id]?.text??state.rows[id]
 const note=(s,bad=false)=>{info.textContent=s;info.toggleAttribute('data-error',bad)}
 function count(){
  const n=Object.keys(state.drafts).length
  enSend.textContent=n?'提交英文 · '+n:'提交英文';enSend.disabled=!n&&!pending.size
  note(n?'已存草稿 · '+n+' 段':'英文草稿 · 保留 LaTeX 标记')
  openBtn.textContent=(visible()?'返回中文':'编辑英文稿')+(n?' · '+n:'')
 }
 function setState(next){
  state=next;remote=false
  const total=state.notes.length+questionCount
  libraryBtn.textContent='批注与问答'+(total?' · '+total:'')
  if(!pending.size)count()
 }
 function markRow(id){
  const row=panel(id),draft=state.drafts[id],input=row.firstChild
  const mismatch=draft&&draft.source!==state.rows[id]
  row.classList.toggle('modified',input.textContent!==state.rows[id])
  row.classList.toggle('conflicted',!!mismatch)
  const details=row.lastChild
  details.hidden=input.textContent===state.rows[id]&&!mismatch
  details.firstChild.textContent=mismatch?'底稿已更新 · 核对差异':'查看原文或撤回'
  details.querySelector('.original').textContent=state.rows[id]
  details.querySelector('.rebase').hidden=!mismatch
 }
 function edit(id,force=false){
  clearDraftFlash()
  const row=panel(id),text=row.firstChild.textContent
  if(!force&&text===value(id)&&!busy)pending.delete(id)
  else pending.set(id,{id,from:pending.get(id)?.from??value(id),source:state.rows[id],text})
  markRow(id);note('正在编辑英文…');enSend.disabled=false
  clearTimeout(timer);if(!ime)timer=setTimeout(flush,600)
 }
 function buildRows(){
  clearDraftFlash()
  const top=enBody.scrollTop
  enBody.replaceChildren()
  for(const [key,original] of Object.entries(state.rows)){
   const id=Number(key),row=el('div'),input=el('div',value(id)),detail=el('details')
   row.dataset.row=key
   if(/^\\(?:sub)?section|^\\title/.test(original))row.dataset.heading=''
   input.contentEditable='plaintext-only';input.spellcheck=true;input.lang='en'
   input.setAttribute('aria-label','英文第 '+key+' 段');input.setAttribute('role','textbox')
   input.onbeforeinput=e=>{if(['insertLineBreak','insertParagraph'].includes(e.inputType))e.preventDefault()}
   input.onpaste=e=>{
    e.preventDefault()
    const t=e.clipboardData.getData('text/plain').replace(/[\r\n]+/g,' ')
    if(t)document.execCommand('insertText',false,t)
   }
   input.oncompositionstart=()=>{ime=true;clearDraftFlash();clearTimeout(timer)}
   input.oncompositionend=()=>{ime=false;edit(id)}
   input.oninput=()=>edit(id)
   input.onfocus=()=>{if(!focusingDraft)locateChinese(id)}
   const reset=button('撤回本段',()=>{input.textContent=state.rows[id];edit(id,true)})
   const keep=button('保留我的英文',()=>edit(id,true));keep.className='rebase'
   detail.append(el('summary'),el('p',original,'original'),reset,keep)
   row.append(input,detail);enBody.append(row);markRow(id)
  }
  enBody.scrollTop=top
 }
 async function load(force=false){
  if(loading)return loading
  const currentRev=rev
  loading=rpcDesk('get').then(data=>{
   if(currentRev!==rev||data.rev!==rev||busy||pending.size||ime)return
   const rebuild=force||!state||state.rev!==data.rev||state.stamp!==data.stamp
   setState(data)
   if(visible()&&rebuild)buildRows()
  }).finally(()=>loading=null)
  return loading
 }
 async function flush(){
  clearTimeout(timer)
  if(ime)return false
  if(busy){if(!await busy)return false;return flush()}
  if(!pending.size)return true
  const batch=Array.from(pending.values())
  busy=rpcDesk('save',{changes:batch}).then(data=>{
   for(const item of batch){
    const now=pending.get(item.id)
    if(now===item)pending.delete(item.id)
    else if(now)now.from=item.text
   }
   setState(data)
   for(const id of Object.keys(data.rows)){
    const row=panel(id)
    if(row&&!pending.has(+id)){
     if(row.firstChild.textContent!==value(id))row.firstChild.textContent=value(id)
     markRow(id)
    }
   }
   if(pending.size)timer=setTimeout(flush,350)
   return true
  }).catch(e=>{
   note(e.message,true)
   const fix=button('核对不同版本',compareDrafts)
   info.append(fix)
   return false
  }).finally(()=>busy=null)
  if(!await busy)return false
  return pending.size?flush():true
 }
 async function compareDrafts(){
  try{
   const latest=await rpcDesk('get')
   const list=showList('英文草稿冲突')
   for(const [id,item] of pending){
    const theirs=latest.drafts[id]?.text??latest.rows[id]
    const card=el('div',null,'entry'),mine=el('textarea')
    mine.value=item.text;mine.rows=4
    function resolve(text){
     panel(id).firstChild.textContent=text
     pending.set(id,{id,source:latest.rows[id],from:theirs,text})
     card.remove()
     if(!list.children.length){dialog.close();void flush()}
    }
    card.append(el('strong','第 '+id+' 段 · 当前磁盘稿'),el('p',theirs),el('small','本窗口 · 可手动合并'),mine,button('使用磁盘稿',()=>resolve(theirs)),button('保存上方内容',()=>resolve(mine.value)))
    list.append(card)
   }
  }catch(e){note(e.message,true)}
 }
 window.flushEnglish=flush
 window.addEventListener('beforeunload',e=>{if(busy||pending.size){e.preventDefault();e.returnValue=''}})
 enDesk.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.code==='KeyS'){e.preventDefault();e.stopPropagation();void flush()}})
 // Map UTF-16 offsets without inserting spans into an editable paragraph.
 function draftRange(input,source,target){
  if(!target||typeof source!=='string'||target.source!==source||input.textContent!==source)return
  const {start,end}=target
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||start>=end||end>source.length)return
  if(!source.slice(start,end).trim()||/[\uDC00-\uDFFF]/.test(source[start]+(source[end]||'')))return
  const walk=document.createTreeWalker(input,NodeFilter.SHOW_TEXT)
  const range=document.createRange()
  let pos=0
  while(walk.nextNode()){
   const node=walk.currentNode,next=pos+node.length
   if(pos<=start&&start<next)range.setStart(node,start-pos)
   if(pos<end&&end<=next){
    range.setEnd(node,end-pos)
    if(range.toString()===source.slice(start,end))return range
    return
   }
   pos=next
  }
 }
 let flashTimer,focusingDraft=false
 function clearDraftFlash(){
  clearTimeout(flashTimer)
  globalThis.CSS?.highlights?.delete('papersync-en-draft')
 }
 function scrollDraft(rect){
  const view=enBody.getBoundingClientRect(),margin=Math.min(32,view.height*.1)
  if(rect.top>=view.top+margin&&rect.bottom<=view.bottom-margin)return
  enBody.scrollTop+=rect.top-view.top-Math.max(margin,(view.height-rect.height)/3)
 }
 window.jumpEnglishDraft=function(id,target,focus=false){
  if(!visible()||ime)return false
  clearDraftFlash()
  const row=id&&panel(id)
  if(!row||state.rev!==rev||remote){
   if(arguments.length>1)msg('未能可靠定位英文草稿，已保留当前阅读位置')
   return false
  }
  const input=row.firstChild,source=state.rows[id],draft=state.drafts[id]
  const ranges=(!draft||draft.source===source)
   ?(target?.spans||[target]).map(span=>draftRange(input,source,span&&{...span,source:target.source})):[]
  const range=ranges[0]
  if(!range||ranges.some(r=>!r)){
   scrollDraft(row.getBoundingClientRect())
   if(arguments.length>1)msg(input.textContent!==source||target&&target.source!==source
    ?'英文内容已有变化，仅定位到对应段落':'未能可靠定位英文句子，仅定位到对应段落')
   return true
  }
  // Only a direct click while writing English may move the caret. Keep the
  // selection collapsed so typing cannot inadvertently replace the sentence.
  if(focus){
   focusingDraft=true
   try{
    input.focus({preventScroll:true})
    getSelection()?.collapse(range.startContainer,range.startOffset)
   }finally{focusingDraft=false}
  }
  scrollDraft(range.getBoundingClientRect())
  if(globalThis.CSS?.highlights&&typeof Highlight==='function'){
   CSS.highlights.set('papersync-en-draft',new Highlight(...ranges))
   flashTimer=setTimeout(clearDraftFlash,2800)
  }else msg('已定位英文句子，当前浏览器不支持文字高亮')
  return true
 }
 function jumpDraftAt(offset,focus=false){
  const text=get(),id=sourceRow(baseline,text,offset)
  const target=id&&typeof englishTarget==='function'?englishTarget(id,text,offset):undefined
  return window.jumpEnglishDraft(id,target,focus)
 }
 function locateChinese(id){
  if(!followOption.checked||!visible())return
  const text=get(),rows=text.split('\n'),base=baseline.split('\n')
  const i=rows.length===base.length?id-1:rows.indexOf(base[id-1])
  if(i<0||i>=rows.length)return
  const offset=rows.slice(0,i).reduce((sum,s)=>sum+s.length+1,0)
  if(sourceRow(baseline,text,offset)!==id)return
  if(mode==='cn'&&cache?.text===text)previewReveal({offset,y:right.clientHeight*.25,caret:true})
  else if(!main.hidden)editorReveal({offset,y:main.clientHeight*.25})
 }
 async function enter(){
  if(visible()){if(await flush())window.leaveEnglish();return}
  if(working||switching||blocked||composing||saving)return msg('请稍候再切换编辑语言')
  const prior=active&&readingTarget(),version=rev
  if(active)await finish()
  if(active||dirty&&!await save(false))return
  if(!dual)await change(mode==='en'?'edit':mode,true)
  if(!dual||working||switching)return
  const spot=(version===rev&&prior)||readingTarget()
  await load(true)
  if(!state||state.rev!==rev||!dual)return msg('稿件已更新，请重新打开英文编辑')
  left.hidden=true;enDesk.hidden=false;document.body.classList.add('englishWriting')
  a.contentEditable='false'
  buildRows();count()
  status('编辑英文 · 仅保存草稿，提交后回译中文')
  if(spot&&!spot.top)jumpDraftAt(spot.offset)
  else enBody.scrollTop=0
 }
 window.leaveEnglish=()=>{
  if(!visible())return
  clearDraftFlash()
  enDesk.hidden=true;left.hidden=false;document.body.classList.remove('englishWriting')
  a.contentEditable='plaintext-only';count();status('已返回中文')
 }
 right.addEventListener('pointerdown',e=>{
  if(!visible()||e.button!==0||e.target.tagName!=='IMG')return
  const h=hit(e)
  // Do not open the Chinese line editor while the English draft is active.
  e.preventDefault();e.stopImmediatePropagation()
  if(!h||!followOption.checked||ime||working||switching||blocked||refreshing||cache?.text!==get())return
  jumpDraftAt(h.offset,true)
 },true)
 a.addEventListener('click',e=>{
  if(!visible()||!followOption.checked||ime||working||switching||blocked||e.button!==0||e.detail>1)return
  if(e.target.closest('[data-extension],.caption')||!getSelection()?.isCollapsed)return
  const point=document.caretPositionFromPoint?.(e.clientX,e.clientY)
  const range=point?null:document.caretRangeFromPoint?.(e.clientX,e.clientY)
  const offset=point?editorOffset(point.offsetNode,point.offset):editorOffset(range?.startContainer,range?.startOffset)
  if(offset!=null)jumpDraftAt(offset,true)
 })
 window.writingWatch=d=>{
  if(!state||!visible()||busy||pending.size||ime||loading)return
  if(state.stamp!==d.writingStamp||state.rev!==rev){
   if(enBody.contains(document.activeElement)){
    if(!remote){clearDraftFlash();note('另一窗口已更新 · 离开本段后同步');remote=true}
    return
   }
   void load().catch(e=>note(e.message,true))
  }
 }
 const dialog=el('dialog'),tools=el('div',null,'writingBar'),promptBox=el('div')
 dialog.id='writingList';tools.id='selectionBar';promptBox.id='writePrompt'
 tools.hidden=promptBox.hidden=true
 document.body.append(dialog,tools,promptBox)
 const close=()=>dialog.close()
 let listEpoch=0
 function showList(title){
  listEpoch++;delete dialog.dataset.library
  const head=el('div',null,'writingBar'),list=el('div')
  head.append(el('h3',title),button('关闭',close));dialog.replaceChildren(head,list)
  if(!dialog.open)dialog.showModal()
  return list
 }
 async function submitEnglish(){
  if(!await flush()||!visible())return
  if(!bound)return connectCodex()
  try{
   const data=await rpcDesk('get')
   if(data.rev!==rev||data.stamp!==state.stamp){await load();return note('草稿有更新，请重新核对',true)}
   const style=await call({style:{action:'status'}})
   const list=showList('提交英文草稿 · 只回译所选段落')
   list.append(el('p','保留你的英文原句。Codex 只回译勾选段落，独立审查和编译后，等待你确认。'+(style.note?' · '+style.note:'')))
   const checks=[]
   for(const [id,d] of Object.entries(data.drafts)){
    const changed=d.source!==data.rows[id],label=el('label'),box=el('input'),block=el('div',null,'entry')
    box.type='checkbox';box.checked=!changed;box.disabled=changed
    label.append(box,' 第 '+id+' 段'+(changed?' · 英文底稿已更新，请先核对':''))
    const old=el('p',data.rows[id],'original'),after=el('p',d.text)
    block.append(label,old,after);list.append(block);checks.push({box,id:+id})
   }
   const error=el('small')
   const send=button('提交给 Codex 并等待审核',async()=>{
    send.disabled=true
    try{
     const ids=checks.filter(c=>c.box.checked).map(c=>c.id)
     if(!ids.length)throw Error('请勾选需要回译的段落')
     if(data.rev!==rev||pending.size)throw Error('稿件已变化，请重新确认')
     await rpcDesk('translate',{stamp:data.stamp,ids,styleRev:style.rev})
     close();window.leaveEnglish();status('已提交英文草稿 · 回译后待审核');await watch()
    }catch(e){error.textContent=e.message}finally{send.disabled=false}
   })
   send.className='primary';list.append(error,send)
  }catch(e){note(e.message,true)}
 }
 // Keep the user-provided quotation separate from the request, outside the
 // editable article. Offsets are always relative to the saved physical row.
 function sliceZH(text,start,end){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start===end)return
  const lo=Math.min(start,end),hi=Math.max(start,end),parts=[]
  let pos=0
  for(const [row,line] of text.split('\n').entries()){
   const a=Math.max(0,lo-pos),b=Math.min(line.length,hi-pos)
   if(b>a&&line.slice(a,b).trim())parts.push({row,start:a,end:b,id:sourceRow(baseline,text,pos),text:line.slice(a,b)})
   pos+=line.length+1
   if(pos>hi)break
  }
  return parts.length?{lang:'zh',parts}:null
 }
 function selectedText(){
  const s=getSelection()
  if(!s.rangeCount||s.isCollapsed)return
  if(visible()&&enBody.contains(s.focusNode)&&enBody.contains(s.anchorNode)){
   const range=s.getRangeAt(0),parts=[]
   for(const row of enBody.children){
    const block=row.firstChild
    if(!range.intersectsNode(block))continue
    const n=+row.dataset.row
    const p=range.cloneRange()
    if(!block.contains(range.startContainer))p.setStart(block,0)
    if(!block.contains(range.endContainer))p.setEnd(block,block.childNodes.length)
    const text=p.toString()
    if(!text.trim())continue
    const prefix=document.createRange();prefix.selectNodeContents(block);prefix.setEnd(p.startContainer,p.startOffset)
    const start=prefix.toString().length
    parts.push({row:n-1,id:n,start,end:start+text.length,text})
   }
   return parts.length?{lang:'en',parts}:null
  }
  return sliceZH(get(),editorOffset(s.anchorNode,s.anchorOffset),editorOffset(s.focusNode,s.focusOffset))
 }
 let target,origin,drag,shades=[],requestEpoch=0
 const quote=s=>s.parts.map(p=>p.text).join('\n')
 function placeNear(box,x,y){
  box.hidden=false
  const w=box.offsetWidth,h=box.offsetHeight
  box.style.left=Math.min(innerWidth-w-8,Math.max(8,x-w/2))+'px'
  box.style.top=Math.max(8,y+h+18<innerHeight?y+12:y-h-12)+'px'
 }
 function clearShades(){for(const n of shades)n.remove();shades=[]}
 function dismiss(){
  requestEpoch++;tools.hidden=promptBox.hidden=true;target=null;clearShades()
 }
 function offerTools(s,x,y){
  if(!s?.parts.length||composing||blocked||working||switching)return
  if(quote(s).length>50000)return msg('选区太长，请分段选择')
  target=s;origin={x,y};placeNear(tools,x,y)
 }
 function showPrompt(action,selection=target,preset=''){
  if(!selection)return
  if(action!=='note'&&!bound){dismiss();return connectCodex()}
  const epoch=++requestEpoch
  const isNote=action==='note',ask=action==='ask'
  tools.hidden=true
  const title=el('strong',isNote?'保存本地批注':ask?'向当前 Codex 会话提问':'修改所选内容')
  const selected=el('blockquote',quote(selection))
  const area=el('textarea'),hint=el('small'),actions=el('div',null,'writingBar')
  area.value=preset;area.maxLength=8000
  area.placeholder=isNote?'写下批注，稍后再处理':ask?'想了解这段的什么问题？':'描述修改目标，也可以指定候选数量'
  area.setAttribute('aria-label',area.placeholder)
  const send=button(isNote?'保存批注':ask?'发送问题':'提交修改并等待审核',async()=>{
   if(!area.value.trim()){area.focus();return}
   send.disabled=true
   try{
    if(active)await finish()
    if(active||composing||blocked||((dirty||saving)&&!await save(false))||!await flush())throw Error('请先保存当前草稿')
    if(epoch!==requestEpoch)return
    const response=await rpcDesk(action,{selection,message:area.value.trim(),styleRev})
    if(isNote)libraryBtn.textContent='批注与问答 · '+(response.notes.length+questionCount)
    if(epoch===requestEpoch)dismiss()
    status(isNote?'已保存 · 更多操作 → 批注与问答':ask?'已提问 · 回复见批注与问答':'已提交 · 返回后在原文审核')
    if(ask)followAnswers()
    if(!isNote)await watch()
   }catch(e){hint.textContent=e.message}finally{send.disabled=false}
  })
  send.className='primary';actions.append(button('取消',dismiss),send)
  let styleRev
  hint.textContent=isNote?'不写入正文。可从「批注与问答」转为修改要求。':ask?'只读提问，不生成修订。':'仅改选区和对应译文。此段若有未同步草稿，请先处理。'
  if(!ask&&!isNote){
   send.disabled=true
   call({style:{action:'status'}}).then(d=>{styleRev=d.rev;if(d.note)hint.textContent+=' · '+d.note;send.disabled=false}).catch(e=>hint.textContent=e.message)
  }
  promptBox.replaceChildren(title,selected,area,hint,actions)
  placeNear(promptBox,origin?.x??innerWidth/2,origin?.y??innerHeight*.35)
  area.focus({preventScroll:true})
 }
 window.askCompileQuestion=(start,end,question)=>{
  dismiss();origin=null
  showPrompt('ask',sliceZH(get(),start,end),question)
 }
 tools.onpointerdown=e=>e.preventDefault()
 tools.append(button('提问',()=>showPrompt('ask')),button('修改',()=>showPrompt('revise')),button('批注',()=>showPrompt('note')))
 document.addEventListener('pointerdown',e=>{
  if(!tools.contains(e.target)&&!promptBox.contains(e.target))dismiss()
 },true)
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(!tools.hidden||!promptBox.hidden)){dismiss();e.preventDefault()}})
 document.addEventListener('selectionchange',()=>{
  if(!tools.hidden&&!shades.length&&getSelection().isCollapsed&&document.activeElement!==field)tools.hidden=true
 })
 document.addEventListener('pointerup',e=>{
  if(e.button!==0||drag||tools.contains(e.target)||promptBox.contains(e.target)||!promptBox.hidden)return
  if(e.target===field&&active&&field.selectionEnd>field.selectionStart){
   offerTools(sliceZH(get(),active.lo+field.selectionStart,active.lo+field.selectionEnd),e.clientX,e.clientY)
  }else if(a.contains(e.target)||enBody.contains(e.target))offerTools(selectedText(),e.clientX,e.clientY)
 })
 document.addEventListener('keyup',e=>{
  if(!e.shiftKey||!(a.contains(e.target)||enBody.contains(e.target)))return
  const s=getSelection()
  if(!s.rangeCount||s.isCollapsed)return
  const r=s.getRangeAt(0).getBoundingClientRect()
  offerTools(selectedText(),r.left+r.width/2,r.bottom)
 })
 function shade(start,end){
  clearShades()
  const pages=right.lastChild
  cache.map.forEach((points,pg)=>{
   const img=pages.children[pg],scale=img.offsetWidth/612
   let line
   for(const [x,y,offset] of points){
    if(offset<start||offset>=end)continue
    if(!line||Math.abs(y-line.y)>4||x<line.x-1||x>line.last+24){
     const n=el('i',null,'selectedText');pages.append(n);shades.push(n)
     n.style.left=img.offsetLeft+(x-4)*scale+'px';n.style.top=img.offsetTop+(y-5)*scale+'px'
     n.style.height=11*scale+'px';line={x,y,n}
    }
    line.last=x;line.n.style.width=(x-line.x+9)*scale+'px'
   }
  })
 }
 // Wait for a small drag before switching from in-place typing to PDF selection.
 window.startPdfSelection=(e,h)=>{
  if(active||refreshing||!cache||cache.text!==get()||e.pointerType==='touch')return false
  drag={x:e.clientX,y:e.clientY,h,end:h,cache,pointer:e.pointerId}
  return true
 }
 document.addEventListener('pointermove',e=>{
  if(!drag||drag.pointer!==e.pointerId||drag.cache!==cache)return
  if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return
  if(!right.contains(e.target))return cancelDrag()
  const p=hit(e)
  if(!p)return
  drag.moved=true;drag.end=p
  const lo=Math.min(drag.h.offset,p.offset),hi=Math.max(drag.h.offset,p.offset)
  drag.bounds=[lo,hi+(cache.text.codePointAt(hi)>65535?2:1)]
  shade(...drag.bounds)
 })
 document.addEventListener('pointerup',e=>{
  if(!drag||drag.pointer!==e.pointerId)return
  const d=drag;drag=null
  if(!right.contains(e.target)||d.cache!==cache||mode!=='cn'||cache?.text!==get())return dismiss()
  if(!d.moved){openLine(d.h);return}
  tap=null
  offerTools(sliceZH(cache.text,...d.bounds),e.clientX,e.clientY)
 })
 function cancelDrag(){if(drag){drag=null;dismiss()}}
 window.addEventListener('pointercancel',cancelDrag)
 window.addEventListener('blur',cancelDrag)
 window.addEventListener('resize',()=>{if(!tools.hidden)dismiss();else clearShades()})
 $('#workspace').addEventListener('scroll',()=>{if(!tools.hidden&&!drag)dismiss()},true)
 let polling
 function followAnswers(){
  if(polling)return
  const check=async()=>{
   try{
    const items=await rpcDesk('questions')
    if(!items.some(q=>!q.answer)){
     clearInterval(polling);polling=null
     libraryBtn.textContent='批注与问答 · 有回复';msg('问题已回复 · 更多操作 → 批注与问答')
    }
    if(dialog.open&&dialog.dataset.library)await library(items)
   }catch{}
  }
  polling=setInterval(check,5000)
 }
 async function library(items){
  const at=listEpoch
  try{
   const [now,questions]=await Promise.all([rpcDesk('get'),items||rpcDesk('questions')])
   if(at!==listEpoch||items&&(!dialog.open||!dialog.dataset.library))return
   questionCount=questions.length
   const key=JSON.stringify(questions)
   if(items&&dialog.dataset.library===key)return
   const list=showList('批注与问答')
   dialog.dataset.library=key
   if(!now.notes.length&&!questionCount)list.append(el('p','选中中文正文或英文草稿后，可提问、修改或保存批注。'))
   for(const n of now.notes){
    const card=el('div',null,'entry'),actions=el('div',null,'writingBar')
    function reuse(kind){close();origin=null;showPrompt(kind,n.selection,n.message)}
    actions.append(button('转为修改',()=>reuse('revise')),button('提问',()=>reuse('ask')),button('删除批注',async()=>{
     if(!await confirmAction('删除这条本地批注？'))return
     try{await rpcDesk('removeNote',{id:n.id});await library()}catch(e){msg(e.message)}
    }))
    card.append(el('blockquote',quote(n.selection)),el('p',n.message),actions);list.append(card)
   }
   for(const q of questions){
    const card=el('div',null,'entry')
    card.append(el('strong',q.question),el('blockquote',q.quote),el('p',q.answer||'等待当前会话回复…'))
    list.append(card)
   }
   if(questions.some(q=>!q.answer))followAnswers()
  }catch(e){msg(e.message)}
 }
 dialog.addEventListener('close',()=>{listEpoch++;delete dialog.dataset.library})
})()
