// Local project picker for the desktop app and the browser. The host owns
// editor lifetimes. A row always opens its immutable ID, never a title or path.
function createLibrary({request,open,close}){
 const root=document.createElement('div')
 root.id='psLibrary'
 root.hidden=true
 root.lang='zh-CN'
 const icon=(path,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`
 const back=icon('M20 12H4m7-7-7 7 7 7')
 const plus=icon('M12 4v16M4 12h16')
 const up=icon('M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5')
 const book=icon('M3 4q5-1 9 2 4-3 9-2v15q-5-1-9 2-4-3-9-2ZM12 6v15',21)
 const file=icon('M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 12h8m-8 4h6',21)
 const folder=icon('M2 18V6a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 10h20',21)
 const arrow=icon('m9 6 6 6-6 6',16)
 root.innerHTML=`
 <style>
 #psLibrary{--fg:#1c1c1e;--muted:#696970;--bg:#fff;--soft:#f5f5f6;--line:#e6e6e9;--error:#b43227;--ring:#538bdc;
  position:fixed;inset:0;overflow:auto;overscroll-behavior:contain;z-index:9999;background:var(--bg);color:var(--fg);
  font:14px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;text-align:left}
 @media(prefers-color-scheme:dark){
  #psLibrary{color-scheme:dark;--fg:#eeeef0;--muted:#acacb3;--bg:#1f1f20;--soft:#2b2b2d;--line:#38383b;--error:#ffa39b;--ring:#8cb7ed}
 }
 #psLibrary[hidden],#psLibrary [hidden]{display:none!important}
 #psLibrary *{box-sizing:border-box}
 #psLibrary :is(h1,h2,p){margin:0}
 #psLibrary :is(button,input,select){font:inherit;color:inherit;min-width:0}
 #psLibrary :is(button,input,select):focus-visible{outline:2px solid var(--ring);outline-offset:2px}
 #psLibrary button{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:8px 14px;border-radius:11px;border:1px solid var(--line);background:var(--bg);cursor:pointer;font-weight:500;line-height:1.4}
 #psLibrary svg{flex:none}
 #psLibrary button:not(:disabled):hover{background:var(--soft)}
 #psLibrary button:disabled{cursor:default;opacity:.56}
 #psLibrary .primary{background:var(--fg);color:var(--bg);border-color:transparent}
 #psLibrary .primary:not(:disabled):hover{background:var(--fg);opacity:.83}
 #psLibrary .quiet{color:var(--muted);padding:6px 9px;border-color:transparent;font-size:13px}
 #psLibrary .row{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
 #psLibrary .bar{padding:13px clamp(14px,3vw,36px);border-bottom:1px solid var(--line);justify-content:space-between;min-height:58px}
 #psLibrary .brand{display:flex;align-items:center;gap:9px;font-size:16px;font-weight:650;letter-spacing:-.45px}
 #psLibrary .mark{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:var(--fg);color:var(--bg)}
 #psLibrary .body{max-width:840px;margin:clamp(28px,8vh,84px) auto;padding:0 clamp(18px,4vw,36px)}
 #psLibrary .body.detail{max-width:600px}
 #psLibrary h1{font-size:clamp(24px,4.2vw,30px);font-weight:630;line-height:1.28;letter-spacing:-.8px;margin-right:auto}
 #psLibrary h2{font-size:13px;font-weight:500;color:var(--muted);margin-right:auto}
 #psLibrary .caption{margin:34px 0 8px;border-bottom:1px solid var(--line);padding-bottom:10px}
 #psLibrary #librarySearch{padding:6px 10px;width:min(48%,220px);font-size:13px}
 #psLibrary .entry{display:flex;align-items:center;gap:15px;border:none;width:calc(100% + 24px);margin:0 -12px;padding:16px 12px;text-align:left;font-weight:400}
 #psLibrary .entry:not(:hover) + .entry:not(:hover){box-shadow:0 -1px var(--line)}
 #psLibrary .sheet{width:40px;height:44px;display:grid;place-items:center;background:var(--soft);border:1px solid var(--line);border-radius:9px;flex:none}
 #psLibrary .summary{flex:1;min-width:0}
 #psLibrary .name{display:block;font-size:15px;font-weight:550;overflow-wrap:anywhere;line-height:1.5}
 #psLibrary .meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;font-size:12px;font-variant-numeric:tabular-nums;color:var(--muted);margin-top:5px}
 #psLibrary .badge{font-size:12px;font-weight:500;color:var(--fg);background:var(--soft);padding:2px 7px;border-radius:6px}
 #psLibrary .meta time{white-space:nowrap}
 #psLibrary .empty{padding:40px 8px;display:grid;justify-items:center;text-align:center;gap:8px}
 #psLibrary .empty svg{color:var(--muted);margin-bottom:5px}
 #psLibrary .note{color:var(--muted);font-size:13px;line-height:1.65;overflow-wrap:anywhere}
 #psLibrary .status{position:sticky;bottom:8px;margin:16px 0;padding:10px 14px;border-radius:10px;background:var(--soft);color:var(--muted);overflow-wrap:anywhere}
 #psLibrary .status:empty{display:none}
 #psLibrary .status.error{color:var(--error)}
 #psLibrary .foot{display:flex;justify-content:flex-end;gap:9px;flex-wrap:wrap;margin-top:26px}
 #psLibrary .field{display:grid;gap:7px;margin-top:20px;min-width:0}
 #psLibrary :is(input:not([type=checkbox]),select){width:100%;max-width:100%;border:1px solid var(--line);background:var(--bg);padding:10px 12px;border-radius:10px}
 #psLibrary input[type=checkbox]{margin:4px 0;accent-color:var(--fg);width:16px;height:16px;flex:none}
 #psLibrary .check{display:flex;align-items:flex-start;gap:9px;cursor:pointer;margin-top:22px}
 #psLibrary .intro{margin-top:10px}
 #psLibrary .source{display:flex;width:100%;justify-content:flex-start;gap:13px;margin-top:12px;text-align:left;padding:16px}
 #psLibrary .source span{display:block;flex:1}
 #psLibrary .source .note{margin-top:3px;font-weight:400}
 #psLibrary .back{margin:0 0 22px -9px}
 #psLibrary #libraryZh::file-selector-button{font:inherit;color:inherit;border:0;border-radius:6px;background:var(--soft);padding:4px 9px;margin-right:8px;cursor:pointer}
 @media(max-width:520px){
  #psLibrary .heading h1{flex-basis:100%;margin-bottom:8px}
  #psLibrary .heading button{flex:1;padding-inline:8px}
  #psLibrary .caption{margin-top:24px}
  #psLibrary .entry{gap:10px}
  #psLibrary .entry>svg{display:none}
  #psLibrary .sheet{width:32px;height:38px}
  #psLibrary .meta{gap:5px 8px}
 }
 </style>
 <div class="row bar">
  <div class="brand"><span class="mark">${book}</span>PaperSync</div>
  <button id="libraryReturn" class="quiet" hidden>${back}返回当前论文</button>
 </div>
 <div class="body" role="main">
  <button id="libraryBack" class="quiet back" hidden>${back}论文库</button>
  <div id="libraryHome">
   <div class="row heading">
    <h1>论文库</h1>
    <button id="libraryImport">${up}导入论文</button>
    <button id="libraryNew" class="primary">${plus}新建论文</button>
   </div>
   <div class="row caption"><h2>最近打开</h2><input id="librarySearch" type="search" placeholder="搜索论文" aria-label="搜索论文" hidden></div>
   <div id="libraryList"></div>
   <button id="libraryRetry" hidden>重新加载</button>
  </div>
  <div id="libraryBlank" hidden>
   <h1>新建论文</h1><p class="note intro">从包含标题、摘要和引言的双语模板开始。</p>
   <label class="field">论文标题<input id="libraryTitle" maxlength="256" autocomplete="off" placeholder="输入中文或英文标题" required></label>
   <label class="field">英文标题（选填）<input id="libraryEnglish" maxlength="256" autocomplete="off" placeholder="English title"></label>
   <div class="foot"><button id="libraryCreate" class="primary">创建并打开</button></div>
  </div>
  <div id="librarySource" hidden>
   <h1>导入论文</h1><p class="note intro">选择本机的 LaTeX 文件，原工程会保留。最多 1,500 个文件，共 40 MiB。</p>
   <div id="libraryPick">
    <button id="libraryPickFolder" class="source">${folder}<span>选择工程文件夹<span class="note">包含主文件、子章节和图片的完整目录</span></span>${arrow}</button>
    <button id="libraryPickFile" class="source">${file}<span>选择 ZIP 或单个 .tex 文件<span class="note">有外部依赖的论文请选择整个文件夹或压缩包</span></span>${arrow}</button>
    <input id="libraryFolder" type="file" webkitdirectory multiple hidden>
    <input id="libraryFile" type="file" accept=".zip,.tex" hidden>
   </div>
   <div id="librarySettings" hidden>
    <label class="field">主文件<select id="libraryMain"></select></label>
    <label class="field">编译器<select id="libraryEngine"><option value="xelatex">XeLaTeX</option><option value="pdflatex">pdfLaTeX</option></select></label>
    <label class="field">配套中文译稿（选填）<input id="libraryZh" type="file" accept=".json,.txt,.tex"><span class="note">支持不超过 1 MiB 的 JSON、TXT 或 TeX 文件。留空时右侧先显示英文占位稿。</span></label>
    <label class="check"><input type="checkbox" id="libraryTrusted"><span>我信任此 LaTeX 工程并允许在本机编译。<span class="note">请先检查宏、文档类和依赖文件，它们可能执行代码。</span></span></label>
    <div class="foot"><button id="libraryReselect">重新选择</button><button class="primary" id="libraryCompile" disabled>导入并打开</button></div>
   </div>
  </div>
  <div class="status" role="status" aria-live="polite"></div>
 </div>`
 document.body.append(root)
 const $=selector=>root.querySelector(selector)
 const home=$('#libraryHome'),blank=$('#libraryBlank'),source=$('#librarySource')
 const list=$('#libraryList'),search=$('#librarySearch'),status=$('.status')
 const choose=$('#libraryPick'),settings=$('#librarySettings'),main=$('#libraryMain')
 const trusted=$('#libraryTrusted'),compile=$('#libraryCompile')
 let currentId,papers=[],linked,upload,busy=false
 function report(message='',error=false){
  status.classList.toggle('error',error)
  status.textContent=message
 }
 function page(view){
  for(const el of [home,blank,source])el.hidden=el!==view
  $('#libraryBack').hidden=view===home
  $('#libraryReturn').hidden=!currentId||view!==home
  $('.body').classList.toggle('detail',view!==home)
  report()
  root.scrollTop=0
 }
 async function run(message,action){
  if(busy)return
  busy=true
  const controls=root.querySelectorAll(':is(input,select,button):enabled')
  controls.forEach(el=>el.disabled=true)
  root.setAttribute('aria-busy','true')
  report(message)
  try{
   await action()
   report()
  }catch(e){
   report(e.message||'操作没有完成，请重试。',true)
  }finally{
   busy=false
   root.removeAttribute('aria-busy')
   controls.forEach(el=>el.disabled=false)
   compile.disabled=!trusted.checked
  }
 }
 const node=(tag,cls,text)=>{
  const el=document.createElement(tag)
  if(cls)el.className=cls
  if(text)el.textContent=text
  return el
 }
 const date=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
 function render(){
  const term=search.value.trim().toLowerCase()
  const names=new Map()
  for(const p of papers){
   if(!names.has(p.title))names.set(p.title,[])
   names.get(p.title).push(p.id)
  }
  list.replaceChildren()
  for(const p of papers){
   if(term&&![p.title,p.id].join(' ').toLowerCase().includes(term))continue
   const row=node('button','entry'),sheet=node('span','sheet'),info=node('span','summary'),meta=node('span','meta')
   row.dataset.paper=p.id
   sheet.innerHTML=file
   if(currentId===p.id){
    meta.append(node('span','badge','当前打开'))
    row.setAttribute('aria-current','true')
   }
   if(linked===p.id)meta.append(node('span','badge','当前会话'))
   const ids=names.get(p.title)
   if(ids.length>1){
    let n=8
    while(n<p.id.length&&ids.some(id=>id!==p.id&&id.startsWith(p.id.slice(0,n))))n++
    meta.append(node('span','',p.id.slice(0,n)))
   }
   if(p.kind==='latex')meta.append(node('span','','LaTeX'))
   meta.append(node('span','',p.rev?'第 '+p.rev+' 版':'初稿'))
   const stamp=p.updated||p.opened
   if(stamp){
    const time=node('time','',(p.updated?'修改于 ':'打开于 ')+date.format(stamp))
    time.dateTime=new Date(stamp).toISOString()
    meta.append(time)
   }
   if(p.opened)row.title='上次打开于 '+date.format(p.opened)
   info.append(node('span','name',p.title||'未命名论文'),meta)
   row.append(sheet,info)
   row.insertAdjacentHTML('beforeend',arrow)
   row.onclick=()=>run('正在打开论文…',()=>currentId===p.id?close():open(p.id))
   list.append(row)
  }
  if(!list.childElementCount){
   const empty=node('div','empty')
   empty.innerHTML=book
   empty.append(node('strong','',term?'没有匹配的论文':'还没有论文'),
    node('p','note',term?'试试其他标题或论文编号。':'导入已有 LaTeX 工程，或从新建论文开始。'))
   list.append(empty)
  }
 }
 async function refresh(){
  list.replaceChildren()
  search.hidden=true
  search.value=''
  $('#libraryRetry').hidden=true
  try{
   const result=await request({library:'list'})
   papers=result.papers
   linked=result.bound?result.linked:null
   search.hidden=papers.length<5
   render()
  }catch(e){$('#libraryRetry').hidden=false;throw e}
 }
 async function enterCreated({id}){
  upload=undefined
  report('正在打开论文…')
  try{await open(id)}
  catch(e){
   page(home)
   await refresh()
   throw Error('论文已保存，请从论文库重新打开。'+(e.message||''))
  }
 }
 async function discard(){
  const id=upload
  upload=undefined
  if(id)try{await request({library:'discard',upload:id})}catch{}
 }
 function resetPicker(){
  choose.hidden=false
  settings.hidden=true
  trusted.checked=false
  compile.disabled=true
  $('#libraryZh').value=''
  $('#libraryEngine').value='xelatex'
  main.replaceChildren()
 }
 function base64(file){
  return new Promise((resolve,reject)=>{
   const reader=new FileReader()
   reader.onerror=reader.onabort=()=>reject(Error('无法读取文件，请重新选择。'))
   reader.onload=()=>resolve(reader.result.slice(reader.result.indexOf(',')+1))
   reader.readAsDataURL(file)
  })
 }
 async function stage(selected){
  const items=selected.filter(f=>!/(^|\/)(\.git|__MACOSX|\.DS_Store)(\/|$)/.test(f.webkitRelativePath||f.name))
  if(!items.length)throw Error('请选择包含 .tex 文件的工程。')
  if(items.length>1500||items.reduce((sum,f)=>sum+f.size,0)>40*1024*1024)throw Error('请选择不超过 1,500 个文件且总大小在 40 MiB 以内的工程。')
  const files=[]
  for(const f of items)files.push({path:f.webkitRelativePath||f.name,data:await base64(f)})
  const text=JSON.stringify({files})
  try{
   for(let offset=0;offset<text.length;){
    let end=Math.min(offset+384*1024,text.length)
    // The server counts JavaScript string offsets. Keep code points intact.
    if(/[\uD800-\uDBFF]/.test(text[end-1]))end--
    report('正在准备工程… '+Math.floor(100*offset/text.length)+'%')
    const part={library:'upload',offset,chunk:text.slice(offset,end)}
    if(upload)part.upload=upload
    upload=(await request(part)).upload
    offset=end
   }
   report('正在查找主文件…')
   const {mains}=await request({library:'inspect',upload})
   if(!mains.length)throw Error('没有找到可编译的 LaTeX 主文件。')
   for(const path of mains)main.add(new Option(path,path))
   choose.hidden=true
   settings.hidden=false
  }catch(e){await discard();throw e}
 }
 async function importPaper(){
  if(!trusted.checked||!upload||!main.value)throw Error('请先选择主文件并确认工程来源可信。')
  const data={library:'import',upload,main:main.value,engine:$('#libraryEngine').value,trusted:true}
  const zh=$('#libraryZh').files[0]
  if(zh){
   const ext=zh.name.split('.').pop().toLowerCase()
   if(!['json','txt','tex'].includes(ext)||zh.size>1024*1024||!zh.size)throw Error('请使用不超过 1 MiB 的非空 JSON、TXT 或 TeX 译稿。')
   data.zh={ext,data:await base64(zh)}
  }
  await enterCreated(await request(data))
 }
 search.oninput=render
 $('#libraryRetry').onclick=()=>run('正在读取论文库…',refresh)
 $('#libraryReturn').onclick=()=>run('',close)
 $('#libraryBack').onclick=()=>run('',async()=>{await discard();page(home)})
 $('#libraryNew').onclick=()=>{
  page(blank)
  $('#libraryTitle').value=$('#libraryEnglish').value=''
  $('#libraryTitle').focus()
 }
 $('#libraryCreate').onclick=()=>run('正在创建双语模板…',async()=>{
  const title=$('#libraryTitle').value.trim(),english=$('#libraryEnglish').value.trim()
  if(!title)throw Error('请输入论文标题。')
  await enterCreated(await request({library:'create',title,english}))
 })
 blank.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('#libraryCreate').click()}
 $('#libraryImport').onclick=()=>{resetPicker();page(source)}
 for(const type of ['Folder','File']){
  const input=$('#library'+type)
  $('#libraryPick'+type).onclick=()=>input.click()
  input.onchange=()=>{
   const selected=Array.from(input.files)
   input.value=''
   if(selected.length)run('正在读取本机文件…',()=>stage(selected))
  }
 }
 $('#libraryReselect').onclick=()=>run('',async()=>{await discard();resetPicker()})
 trusted.onchange=()=>{compile.disabled=!trusted.checked}
 compile.onclick=()=>run('正在导入并编译论文…',importPaper)
 root.onkeydown=e=>{
  if(e.key!=='Escape'||e.isComposing||busy||e.target===search&&search.value)return
  if(home.hidden)$('#libraryBack').click()
  else if(currentId)$('#libraryReturn').click()
 }
 return {
  async show(id){
   if(busy)return
   currentId=id
   root.hidden=false
   page(home)
   await run('正在读取论文库…',async()=>{await discard();await refresh()})
  },
  hide(){root.hidden=true}
 }
}
