// Coordinates in this file are UTF-16 offsets into the exact editor strings.
// Sentence numbers belong to the *published* pair. Never count a new note as
// a sentence in that pair, even when the note spans several draft lines.
function chineseRanges(line){
 const ranges=[]
 let start=0
 function add(end){
  if(line.slice(start,end).trim())ranges.push({start,end,text:line.slice(start,end)})
  start=end
 }
 for(const match of line.matchAll(/[。！？!?]+[”’」』）)]*|\.(?=\s+[A-Z]|$)/gu))add(match.index+match[0].length)
 add(line.length)
 return ranges
}
function sharedWords(text){
 const out=[]
 for(const m of text.matchAll(/[A-Za-z0-9]+(?:[-‐‑’'][A-Za-z0-9]+|(?<=\d)[.,](?=\d)\d+)*/g)){
  const key=m[0].toLowerCase().replace(/[‐‑]/g,'-').replace(/,/g,'')
  if(key.length>1||/\d/.test(key))out.push({key,start:m.index,end:m.index+m[0].length})
 }
 return out
}
function pairSentences(zh,en){
 // Monotone alignment with gaps. Compare relative lengths, and penalize
 // separating a number or Latin term which occurs in just one sentence per side.
 const n=zh.length,m=en.length
 if(!n||!m||n*m>16000)return []
 function features(rows){
  const terms=new Map(),lengths=[0]
  for(const [i,{text}] of rows.entries()){
   for(const {key} of sharedWords(text)){
    if(!terms.has(key))terms.set(key,i)
    else if(terms.get(key)!==i)terms.set(key,-1)
   }
   lengths.push(lengths.at(-1)+Math.max(1,text.replace(/\\[A-Za-z]+|[\s{}]/gu,'').length))
  }
  return {terms,lengths}
 }
 const a=features(zh),b=features(en),links=[]
 for(const [key,i] of a.terms){
  const j=b.terms.get(key)
  if(i>=0&&j>=0)links.push([i,j])
 }
 const ratio=b.lengths[m]/a.lengths[n]
 const cost=Array.from({length:n+1},()=>Array(m+1).fill(Infinity))
 const previous=Array.from({length:n+1},()=>[])
 cost[0][0]=0
 for(let i=0;i<=n;i++)for(let j=0;j<=m;j++){
  for(const [p,q] of [[1,1],[1,2],[2,1],[1,3],[3,1],[0,1],[1,0]]){
   if(i<p||j<q)continue
   const x=(a.lengths[i]-a.lengths[i-p])*ratio,y=b.lengths[j]-b.lengths[j-q]
   let score=cost[i-p][j-q]+(p*q?Math.abs(Math.log((x+6)/(y+6)))+.56*(p+q-2):1.65)
   for(const [u,v] of links)if((u>=i-p&&u<i)!==(v>=j-q&&v<j))score+=1.5
   if(score<cost[i][j]){
    cost[i][j]=score
    previous[i][j]=[p,q]
   }
  }
 }
 const result=[]
 for(let i=n,j=m;i||j;){
  const [p,q]=previous[i][j]
  for(let k=i-p;k<i;k++)result[k]=Array.from({length:q},(_,r)=>j-q+r)
  i-=p;j-=q
 }
 return result
}
function englishTarget(id,text,offset){
 const en=englishSentences[id],line=baseline.split('\n')[id-1]
 if(!en?.length||!line||!Number.isInteger(offset)||sourceRow(baseline,text,offset)!==id)return
 const start=text.lastIndexOf('\n',offset-1)+1,stop=text.indexOf('\n',offset)
 const draft=text.slice(start,stop===-1?undefined:stop),col=offset-start
 const point=originalOffset(line,draft,Math.min(draft.length-1,col))
 if(point==null)return
 const zh=chineseRanges(line)
 const i=zh.findIndex(r=>point<r.end)
 if(i<0)return
 const source=en.map(s=>s.text).join('')
 const word=sharedWords(line).find(w=>point>=w.start&&point<w.end)
 const links=englishLinks[id],verified=links?.length===zh.length
 let indices=verified?links[i]:null
 // A unique literal can disambiguate a split sentence or a translated list.
 if(word){
  const occurrences=[]
  for(const [j,s] of en.entries()){
   if(indices&&!indices.includes(j))continue
   for(const token of sharedWords(s.text))if(token.key===word.key)occurrences.push([j,token])
  }
  if(occurrences.length===1){
   const [j,token]=occurrences[0],s=en[j]
   const boxes=s.tokens.filter(([value])=>sharedWords(value)[0]?.key===word.key).map(t=>t.slice(1))
   if(boxes.length)return {source,start:s.start+token.start,end:s.start+token.end,boxes,word:true}
  }
 }
 if(!indices)indices=pairSentences(zh,en)[i]
 if(!indices?.length||!indices.every(j=>en[j]?.boxes.length))return
 if(indices.length===en.length&&en.length>1&&!verified)return
 // A translator may place related clauses on either side of other material.
 // Preserve separate ranges so a gap is never presented as a match.
 const spans=indices.map(j=>{
  const s=en[j]
  return {start:s.start+s.text.length-s.text.trimStart().length,end:s.start+s.text.trimEnd().length}
 })
 return {source,...spans[0],spans,boxes:indices.flatMap(j=>en[j].boxes)}
}
