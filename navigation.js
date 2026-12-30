// Inlined in the same document as the manuscript. No controls or overlays
// become descendants of the editable article or the compiled page lists.
;(()=>{
 const clamp=(n,min,max)=>Math.max(min,Math.min(n,max))
 function outline(nodes){
  const items=[]
  let offset=0,chapter=0,row=0
  for(const node of nodes){
   const line=node.textContent
   if(node.dataset?.extension){
    items.push({type:'extra',title:line.split('\n')[0],extra:node.dataset.extension,node,chapter})
    continue
   }
   if(++row<=2){offset+=line.length+1;continue}
   const caption=captionInfo(line)
   if(caption){
    items.push({type:'media',...caption,node,offset,chapter})
   }else if(line==='摘要'||heading.test(line)){
    chapter=line==='摘要'?1:chapter+1
    items.push({type:'section',title:line,node,offset,chapter})
   }else if(/^\d+\.\d+　/.test(line)){
    items.push({type:'sub',title:line,node,offset,chapter})
   }
   offset+=line.length+1
  }
  return items
 }
 // Template widths are in letter-page points. Figures precede their captions,
 // tables follow them. Only an interior hit away from mapped text can open one.
 function exhibitBox(item,rows,ratio){
  if(!rows.length||!(ratio>0))return
  const [page,x]=rows[0]
  const center=x<306?177.66:434.34
  const width=Math.min(237.24,438.048*ratio),height=width/ratio
  const table=item.kind==='table'
  const edge=table?Math.max(...rows.map(r=>r[2]))+8:Math.min(...rows.map(r=>r[2]))-8
  return {page,x0:center-width/2,x1:center+width/2,y0:table?edge:edge-height,y1:table?edge+height:edge}
 }
 const style=document.createElement('style')
 style.textContent=`
 #outlineToggle{display:grid;place-items:center;padding:6px;background:none;color:var(--paper-muted)}
 #outlineToggle[aria-expanded=true]{background:var(--paper-tint);color:var(--paper-ink)}
 #workspace>#paperOutline{flex:0 0 clamp(218px,19vw,290px);background:#fafafb;display:flex;flex-direction:column;min-height:0;padding:10px 8px;gap:10px;overflow:hidden}
 #paperOutline button,.paperExhibit button{display:flex;align-items:center;justify-content:center;gap:6px;border:0;font:13px/1.5 system-ui;color:var(--paper-muted);padding:5px 7px;background:none;border-radius:7px}
 #paperOutline button:hover,.paperExhibit button:hover{background:#eaeaec;color:var(--paper-ink)}
 #paperOutline .outlineTabs,.paperExhibit .exhibitBar{display:flex;align-items:center;gap:3px}
 #paperOutline .outlineTabs [aria-pressed=true]{background:#e9e9ec;color:var(--paper-ink);font-weight:550}
 #paperOutline .outlineTabs button:last-child{margin-left:auto}
 #paperOutline input{min-width:0;width:100%;border:1px solid var(--paper-line);border-radius:8px;padding:7px 9px;font:13px system-ui}
 #paperOutline .outlineList{overflow:auto;min-height:0;overscroll-behavior:contain}
 #paperOutline .outlineList>button{width:100%;justify-content:flex-start;text-align:left;padding:7px 10px;overflow-wrap:anywhere;color:#27272a}
 #paperOutline .outlineList>.outline-sub{padding-left:24px;font-weight:400;color:var(--paper-muted)}
 #paperOutline .outlineList>.outline-section{font-weight:560}
 #paperOutline .outlineList>[aria-current=true]{background:#e2edfa;color:#18569e}
 #paperOutline .outlineList>div{padding:8px 0;border-bottom:1px solid var(--paper-line)}
 #paperOutline .outlineList .outlineMedia{display:grid;width:100%;text-align:left;grid-template-columns:56px 1fr;gap:10px;color:var(--paper-ink)}
 #paperOutline img{border:1px solid var(--paper-line);border-radius:4px;object-fit:contain;background:white;width:56px;height:50px}
 #paperOutline .outlineMedia span{overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere;font-size:12px}
 #paperOutline .outlineMedia strong{display:block;font-size:13px}
 #paperOutline .outlineList .outlineLocate{font-size:12px;padding:3px 7px;margin-left:auto}
 .paperExhibit{position:fixed;z-index:9;display:flex;flex-direction:column;overflow:hidden;background:white;border:1px solid var(--paper-line);border-radius:14px;box-shadow:var(--paper-shadow);width:min(43vw,590px);height:min(51dvh,490px);min-width:min(280px,95vw);min-height:min(155px,85dvh);max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);resize:both}
 .paperExhibit .exhibitBar{border-bottom:1px solid var(--paper-line);padding:6px 8px;cursor:grab;touch-action:none;user-select:none}
 .paperExhibit .exhibitBar:active{cursor:grabbing}
 .paperExhibit .exhibitBar strong{flex:1;color:var(--paper-ink);font-weight:570;font-size:13px;white-space:nowrap;padding-left:5px}
 .paperExhibit .exhibitBar button{padding:4px 6px;font-variant-numeric:tabular-nums}
 .paperExhibit .exhibitBar [aria-pressed=true]{background:#e2edfa;color:#18569e}
 .paperExhibit .exhibitScroll{min-height:0;flex:1;overflow:auto;overscroll-behavior:contain;background:white;display:flex;padding:5px}
 .paperExhibit img{border:none;width:100%;height:auto;flex:none;align-self:flex-start;margin:auto;user-select:none}
 .paperExhibit .exhibitCaption{border-top:1px solid var(--paper-line);color:var(--paper-muted);font:12px/1.55 system-ui;overflow:auto;overflow-wrap:anywhere;max-height:25%;padding:7px 17px 8px 12px}
 .paperExhibit.minimized{resize:none;height:auto!important;min-height:0;width:auto!important}
 .paperExhibit.minimized :is(.exhibitScroll,.exhibitCaption,.scale){display:none}
 article .caption:before{cursor:zoom-in}
 @media(max-width:940px){
  #workspace>#paperOutline{position:absolute;z-index:8;inset:0 auto 0 0;width:min(83vw,275px);box-shadow:var(--paper-shadow)}
  #workspace{position:relative}
  .paperExhibit{width:min(460px,90vw);height:42dvh}
 }
 `
 document.head.append(style)
 const toggle=document.createElement('button')
 toggle.id='outlineToggle';toggle.title='大纲与图表'
 toggle.setAttribute('aria-label',toggle.title);toggle.setAttribute('aria-expanded','false')
 toggle.setAttribute('aria-controls','paperOutline')
 toggle.innerHTML='<svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="1.5" y="2" width="15" height="14" rx="3"/><path d="M7 2v14M3.5 6h1.6M3.5 9h1.6"/></svg>'
 directory.before(toggle)
 const nav=document.createElement('nav')
 nav.id='paperOutline';nav.hidden=true;nav.setAttribute('aria-label','论文大纲与图表')
 nav.innerHTML='<div class="outlineTabs"><button aria-pressed="true">大纲</button><button aria-pressed="false">图表</button><button aria-label="关闭大纲">✕</button></div><input type="search" aria-label="搜索大纲与图表" placeholder="搜索章节"><div class="outlineList"></div>'
 const workspace=$('#workspace')
 workspace.prepend(nav)
 const [chapters,media,close]=nav.querySelectorAll('button'),search=nav.querySelector('input'),list=nav.lastChild
 const narrow=matchMedia('(max-width:940px)')
 let items=[],figures=false,marks=[],frame
 const cards=new Set()
 function setOpen(open){
  const spot=!main.hidden&&main.scrollTop?editorSpot():null
  nav.hidden=!open;toggle.setAttribute('aria-expanded',String(open))
  if(spot)editorReveal(spot)
  if(open)renderList()
 }
 toggle.onclick=()=>setOpen(nav.hidden)
 close.onclick=()=>{setOpen(false);toggle.focus()}
 nav.onkeydown=e=>{if(e.key==='Escape'&&!search.value)close.click()}
 function selectTab(isMedia){
  figures=isMedia;search.value='';search.placeholder=figures?'搜索图表':'搜索章节'
  chapters.setAttribute('aria-pressed',String(!figures));media.setAttribute('aria-pressed',String(figures))
  list.scrollTop=0;renderList()
 }
 chapters.onclick=()=>selectTab(false);media.onclick=()=>selectTab(true)
 search.oninput=()=>{list.scrollTop=0;renderList()}
 function button(parent,label,fn,cls=''){
  const b=document.createElement('button')
  b.textContent=label;b.className=cls;b.onclick=fn
  parent.append(b)
  return b
 }
 function renderList(){
  const query=search.value.toLowerCase().replace(/\s/g,''),scroll=list.scrollTop
  list.replaceChildren();marks=[]
  for(const item of items){
   if(figures!==(item.type==='media'))continue
   if(query&&!((item.label||'')+item.title).toLowerCase().replace(/\s/g,'').includes(query))continue
   if(!figures){
    const btn=button(list,item.title,()=>jump(item),'outline-'+item.type)
    marks.push({item,btn})
    continue
   }
   const row=document.createElement('div')
   const btn=button(row,'',()=>openCard(item),'outlineMedia')
   const img=new Image(),text=document.createElement('span'),title=document.createElement('strong')
   img.alt='';img.src=assets[item.key][0]
   title.textContent=item.label;text.append(title,item.title)
   btn.title='悬浮查看 '+item.label+'　'+item.title;btn.append(img,text)
   const locate=button(row,'定位原文 ↗',()=>jump(item),'outlineLocate')
   locate.setAttribute('aria-label','定位'+item.label+'原文')
   list.append(row)
  }
  if(!list.childElementCount)list.textContent=query?'未找到匹配项':figures?'这篇论文没有图表':'没有可显示的章节'
  list.scrollTop=scroll;updateCurrent()
 }
 function updateCurrent(){
  if(nav.hidden||figures)return
  let selected
  if(!main.hidden){
   const y=main.getBoundingClientRect().top+main.clientHeight/3
   for(const mark of marks){
    const node=mark.item.node
    if(node.getBoundingClientRect().top<=y)selected=mark
   }
  }else if(!right.hidden){
   const spot=previewSpot()
   const page=+right.querySelector('input').value
   for(const mark of marks){
    const {offset,extra}=mark.item
    if(offset<=spot?.offset||extra&&cache?.extra?.[extra]===page)selected=mark
   }
  }else if(!left.hidden){
   const page=+left.querySelector('input').value
   for(const mark of marks)if(mark.item.type!=='sub'&&(mark.item.extra?enExtra[mark.item.extra]:en[mark.item.chapter])<=page)selected=mark
  }
  for(const mark of marks)mark.btn.setAttribute('aria-current',String(mark===selected))
 }
 workspace.addEventListener('scroll',e=>{
  if(nav.hidden||figures||nav.contains(e.target)||frame)return
  frame=requestAnimationFrame(()=>{frame=null;updateCurrent()})
 },true)
 function jump(item){
  if(composing||blocked||working||switching||active||refreshing)return msg('请先完成当前编辑，再定位原文')
  if(narrow.matches)setOpen(false)
  const {node,chapter,offset,extra}=item
  const text=get(),id=offset==null?undefined:sourceRow(baseline,text,offset)
  current=chapter
  if(!main.hidden){
   const target=node
   main.scrollTop+=target.getBoundingClientRect().top-main.getBoundingClientRect().top-24
  }
  if(!right.hidden){
   if(cache?.text!==text)return msg('中文稿已更新，请等重新编译后再定位')
   const y=item.kind==='figure'?right.clientHeight*.56:48
   if(extra||offset==null||!previewReveal({offset,y})){
    right.go(cache.extra?.[extra]||cache.starts[chapter]||1)
   }
  }
  if(!left.hidden){
   const rows=englishLocations[id]
   if(rows?.length){
    const [page,x,y]=rows[0],img=left.lastChild.children[page],k=img.offsetWidth/612
    left.scrollToPoint(img.offsetLeft+x*k-26,img.offsetTop+y*img.offsetHeight/792-(item.kind==='figure'?left.clientHeight*.56:48))
    flashLines(left,rows)
   }else left.go(enExtra[extra]||en[chapter]||1)
  }
  if(id)window.jumpEnglishDraft?.(id)
  for(const mark of marks)mark.btn.setAttribute('aria-current',String(mark.item===item))
 }
 function createCard(){
  const root=document.createElement('div')
  root.className='paperExhibit';root.setAttribute('role','region')
  root.innerHTML='<div class="exhibitBar"><strong></strong></div><div class="exhibitScroll" tabindex="0"><img draggable="false"></div><div class="exhibitCaption"></div>'
  document.body.append(root)
  const [bar,view,caption]=root.children,img=view.firstChild,title=bar.firstChild
  const card={root,pinned:false,raise,load,dispose}
  let zoom=1,drag,src
  function raise(){
   for(const c of cards)c.root.style.zIndex=c===card?'11':'9'
  }
  function move(x,y){
   root.style.left=clamp(x,8,innerWidth-root.offsetWidth-8)+'px'
   root.style.top=clamp(y,8,innerHeight-root.offsetHeight-8)+'px'
  }
  function layout(){
   move(root.offsetLeft,root.offsetTop)
   if(view.clientWidth&&view.clientHeight&&img.naturalWidth&&img.naturalHeight){
    const fit=Math.min(view.clientWidth-10,(view.clientHeight-10)*img.naturalWidth/img.naturalHeight)
    img.style.width=Math.max(1,fit*zoom)+'px'
   }
  }
  const resize=new ResizeObserver(layout)
  resize.observe(view);resize.observe(root)
  window.addEventListener('resize',layout)
  img.onload=layout
  function load(item){
   card.key=item.key
   title.textContent=item.label
   if(caption.textContent!==item.title)caption.textContent=item.title
   img.alt=item.label;root.setAttribute('aria-label',item.label+' 悬浮对照')
   const next=assets[item.key][0]
   if(next!==src){
    src=next;img.src=src
    zoom=1;percent.textContent='适应'
    view.scrollTop=0;view.scrollLeft=0
   }
  }
  function dispose(){
   resize.disconnect();window.removeEventListener('resize',layout)
   cards.delete(card);root.remove()
  }
  function tool(name,text,fn,cls){
   const b=button(bar,text,fn,cls)
   b.title=name;b.setAttribute('aria-label',name)
   return b
  }
  function setZoom(next,ev){
   const rect=view.getBoundingClientRect(),before=img.getBoundingClientRect()
   const x=ev?.clientX??(rect.left+view.clientWidth/2),y=ev?.clientY??(rect.top+view.clientHeight/2)
   const u=clamp((x-before.left)/(before.width||1),0,1),v=clamp((y-before.top)/(before.height||1),0,1)
   zoom=clamp(next,1,6);percent.textContent=zoom===1?'适应':Math.round(zoom*100)+'%'
   layout()
   const after=img.getBoundingClientRect()
   view.scrollLeft+=after.left+u*after.width-x;view.scrollTop+=after.top+v*after.height-y
  }
  tool('缩小','−',()=>setZoom(zoom/1.3),'scale')
  const percent=tool('适应窗口','适应',()=>setZoom(1),'scale')
  tool('放大','＋',()=>setZoom(zoom*1.3),'scale')
  const pin=tool('固定本图，下一张另开窗口','固定',()=>{
   card.pinned=!card.pinned;pin.textContent=card.pinned?'已固定':'固定'
   pin.title=card.pinned?'取消固定':'固定本图，下一张另开窗口'
   pin.setAttribute('aria-pressed',String(card.pinned));pin.setAttribute('aria-label',pin.title)
  })
  pin.setAttribute('aria-pressed','false')
  function minimize(small){
   root.classList.toggle('minimized',small)
   fold.textContent=small?'□':'▁';fold.title=small?'展开':'收起';fold.setAttribute('aria-label',fold.title)
  }
  const fold=tool('收起','▁',()=>minimize(!root.classList.contains('minimized')))
  card.expand=()=>minimize(false)
  tool('关闭图表','✕',dispose)
  root.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();dispose()}})
  view.addEventListener('wheel',e=>{
   if(!e.ctrlKey&&!e.metaKey)return
   e.preventDefault();setZoom(zoom*Math.exp(-Math.sign(e.deltaY)*.12),e)
  },{passive:false})
  root.addEventListener('pointerdown',raise)
  bar.onpointerdown=e=>{
   if(e.button!==0||e.target.closest('button'))return
   e.preventDefault()
   drag={id:e.pointerId,x:e.clientX-root.offsetLeft,y:e.clientY-root.offsetTop}
   bar.setPointerCapture(e.pointerId)
  }
  bar.onpointermove=e=>{if(drag?.id===e.pointerId)move(e.clientX-drag.x,e.clientY-drag.y)}
  bar.onlostpointercapture=()=>drag=null
  const step=cards.size*28
  const x=nav.hidden?16:nav.getBoundingClientRect().right+8
  move(x+step,workspace.getBoundingClientRect().top+12+step)
  cards.add(card)
  return card
 }
 function openCard(item){
  if(narrow.matches)setOpen(false)
  const all=Array.from(cards)
  const card=all.find(c=>c.key===item.key)||all.find(c=>!c.pinned)||createCard()
  card.expand();card.load(item);card.raise()
 }
 // Keep the open plates current when the active edition or caption changes.
 // Store no paper content or image data outside the page.
 let regions,revision
 function sync(mutations=[]){
  const next=outline(a.childNodes)
  regions=null
  // Plain text input usually only shifts offsets. Keep the current buttons
  // (and their thumbnail images) while updating their targets in-place.
  if(!mutations.some(m=>m.type==='attributes')&&next.length===items.length&&
   next.every((t,i)=>t.node===items[i].node&&t.title===items[i].title&&t.key===items[i].key&&t.type===items[i].type)){
   next.forEach((t,i)=>Object.assign(items[i],t))
   return
  }
  items=next
  for(const c of cards){
   const item=items.find(t=>t.key===c.key)
   if(item)c.load(item);else c.dispose()
  }
  if(!nav.hidden)renderList()
 }
 new MutationObserver(sync).observe(a,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['style']})
 sync()
 a.addEventListener('click',e=>{
  if(composing||!getSelection().isCollapsed)return
  const item=items.find(t=>t.type==='media'&&t.node===e.target)
  if(!item)return
  const rect=e.target.getBoundingClientRect(),height=parseFloat(getComputedStyle(e.target,'::before').height)
  if(e.clientY>=rect.top&&e.clientY<rect.top+height)openCard(item)
 })
 function mediaRegions(){
  if(regions&&revision===cache&&regions.english===englishLocations)return regions
  const cn=[],en=[],text=get()
  for(const item of items){
   if(item.type!=='media')continue
   const ratio=assets[item.key][1]
   const enRows=englishLocations[sourceRow(baseline,text,item.offset)]||[]
   const cnRows=[]
   if(cache?.text===text){
    const end=item.offset+item.node.textContent.length
    cache.map.forEach((points,page)=>{
     for(const [x,y,k] of points)if(k>=item.offset&&k<end)cnRows.push([page,x,y])
    })
   }
   for(const [list,rows] of [[cn,cnRows],[en,enRows]]){
    const box=exhibitBox(item,rows,ratio)
    if(box)list.push({item,...box})
   }
  }
  revision=cache
  return regions={cn,en,english:englishLocations}
 }
 for(const pane of [left,right]){
  pane.addEventListener('pointerdown',e=>{
   const img=e.target
   if(img.tagName!=='IMG'||e.button!==0||!e.isPrimary||composing||working||blocked||switching||refreshing||active)return
   if(pane===right&&hit(e))return
   const pg=Number(img.dataset.pg),rect=img.getBoundingClientRect()
   const x=(e.clientX-rect.left)*612/rect.width,y=(e.clientY-rect.top)*792/rect.height
   const matches=mediaRegions()[pane===left?'en':'cn'].filter(b=>b.page===pg&&x>b.x0&&x<b.x1&&y>b.y0&&y<b.y1)
   if(matches.length!==1)return
   if(pane===left&&Object.values(englishLocations).some(lines=>lines.some(([p,l,t,r,b])=>p===pg&&x>=l&&x<=r&&y>=t&&y<=b)))return
   e.preventDefault();e.stopImmediatePropagation();openCard(matches[0].item)
  },true)
 }
})()
