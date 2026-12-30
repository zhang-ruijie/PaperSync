// Embedded in the editor. Only the explicit acceptance button edits the draft.
;(()=>{
 const style=document.createElement('style')
 style.textContent=`
 #compileIssue{display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding:10px 14px;border-top:1px solid var(--paper-line);background:white;font:13px/1.55 system-ui;color:var(--paper-ink);max-height:35dvh;overflow:auto}
 #compileIssue>div{flex:1 1 270px;overflow-wrap:anywhere}
 #compileIssue strong{color:#9b490b;font-weight:600}
 #compileIssue p{margin:2px 0 0;color:var(--paper-muted)}
 #compileIssue pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:5px 0}
 #compileIssue button{padding:6px 10px;font-size:13px;color:inherit;background:white;border:1px solid var(--paper-line);border-radius:8px}
 #compileIssue button:hover{background:var(--paper-tint)}
 #compileIssue button.ready{background:#202124;color:white}
 #compileIssue button:last-child{border:0;font-size:16px}
 `
 document.head.append(style)
 const panel=document.createElement('div')
 panel.id='compileIssue';panel.hidden=true
 $('#workspace').after(panel)
 let ticket=0
 const busy=()=>working||switching||refreshing||saving||blocked||composing||active
 window.showCompileError=detail=>{
  const id=++ticket
  panel.replaceChildren();panel.hidden=!detail
  if(!detail)return
  const {row,fix}=detail,text=get(),stamp=rev,lines=text.split('\n')
  const located=Number.isInteger(row)&&row>0&&row<=lines.length
  const offset=located?lines.slice(0,row-1).reduce((sum,line)=>sum+line.length+1,0):0
  const box=document.createElement('div'),title=document.createElement('strong')
  const hint=document.createElement('p'),preview=document.createElement('pre')
  title.textContent=(located?'中文第 '+row+' 段 · ':'中文编译 · ')+detail.message
  hint.textContent=detail.hint
  box.setAttribute('role','status');box.append(title,hint,preview);panel.append(box)
  function button(label,fn){
   const b=document.createElement('button')
   b.textContent=label;b.onclick=fn;panel.append(b);return b
  }
  function valid(){
   if(id!==ticket)return false
   if(stamp!==rev||text!==get()){
    hint.textContent='草稿已更新，请重新编译以核对当前位置。'
    preview.textContent=''
    return false
   }
   if(busy()){hint.textContent='请先结束正在进行的编辑或保存。';return false}
   return true
  }
  if(located)button('定位原文',async()=>{
   if(!valid())return
   if(mode!=='edit')await change('edit',dual)
   if(mode!=='edit'||!valid())return
   const target=caretFor(offset)
   if(!target)return
   a.focus({preventScroll:true})
   getSelection().collapse(...target)
   const block=[...a.childNodes].filter(n=>!n.dataset?.extension)[row-1]
   block?.scrollIntoView?.({block:'center'})
  })
  if(located&&lines[row-1].trim()&&window.askCompileQuestion)button('请 Codex 分析',()=>{
   if(!valid())return
   // Open the normal question composer. The user can check the excerpt and
   // change the question before sending anything to the conversation.
   window.askCompileQuestion(offset,offset+lines[row-1].length,
    '中文第 '+row+' 段附近编译失败，提示“'+detail.message+'”。请分析可能原因，给出最小修正建议，保留正文含义。仅回答，不改稿。')
  })
  if(located&&fix&&fix.before===lines[row-1]&&typeof fix.after==='string'&&!/[\r\n]/.test(fix.after)){
   const proposal=lines.slice()
   proposal[row-1]=fix.after
   const candidate=proposal.join('\n')
   let verified=false
   const repair=button('验证修正',async()=>{
    if(!valid())return
    if(verified){
     if(mode!=='edit')await change('edit',dual)
     if(mode!=='edit'||!valid())return
     replaceDoc({rev,baseline,text:candidate})
     changed();window.showCompileError(null)
     await change('cn',dual)
     return
    }
    repair.disabled=true
    preview.textContent='原文  「'+fix.before+'」\n修正  「'+fix.after+'」'
    hint.textContent='正在试编译修正后的副本，中文稿未更改。'
    try{
     const result=await call({preview:true,source:candidate,rev:stamp})
     if(!valid())return
     if(!result.images?.length){
      hint.textContent='试编译未通过，中文稿未更改。'+(result.diagnostic?.message||'')
      return
     }
     verified=true;repair.textContent='采用修正';repair.className='ready'
     hint.textContent='试编译通过。采用后只更新这一行中文并重新预览。'
    }catch{hint.textContent='暂时无法验证，中文稿未更改。'}
    finally{repair.disabled=false}
   })
  }
  button('重新编译',()=>{if(!busy())return change('cn',dual)})
  button('×',()=>window.showCompileError(null)).setAttribute('aria-label','关闭编译提示')
 }
})()
