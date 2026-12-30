import re,json,difflib
from pathlib import Path
def zh(s):
 parts=[];start=depth=0
 for i,c in enumerate(s):
  if c in '（(':depth+=1
  if c in '）)':depth=max(0,depth-1)
  if not depth and c in '。！？':
   parts.append(s[start:i+1]);start=i+1
 if start<len(s):
  if parts and s[start:].strip().startswith(('（','(')):parts[-1]+=s[start:]
  else:parts.append(s[start:])
 for i in range(1,len(parts)):
  note=re.match(r'^（[^（）]*(?:请|这里|这句|改写|我觉得|重写|帮我|改一下)[^（）]*）',parts[i])
  if note:
   parts[i-1]+=note[0];parts[i]=parts[i][len(note[0]):]
 return [p for p in parts if p]
def en(s):
 if not s:return []
 out=[];pos=0
 for m in re.finditer(r'[.!?]\s+(?=[A-Z\\])',s):
  if re.search(r'(?:Fig|Sec|Dr|Prof|al|Eq|e\.g|i\.e)\.$',s[:m.start()+1]):continue
  out.append(s[pos:m.end()]);pos=m.end()
 out.append(s[pos:]);return out
def units(c):
 a,b=zh(c['before']),zh(c['after'])
 ops=[]
 for op,i,j,k,l in difflib.SequenceMatcher(None,a,b,autojunk=False).get_opcodes():
  if op=='equal':continue
  # Keep a rewrite together when there is no reliable sentence alignment.
  close=lambda x,y:difflib.SequenceMatcher(None,x,y,autojunk=False).ratio()>=.65
  if j-i==l-k and all(close(x,y) for x,y in zip(a[i:j],b[k:l])):
   ops.extend((i+t,i+t+1,k+t,k+t+1) for t in range(j-i))
  else:ops.append((i,j,k,l))
 return [dict(key=str(c['id'])+'-'+str(n),span=[i,j,k,l],before=''.join(a[i:j]),draft=''.join(b[k:l]),sentence=i+1) for n,(i,j,k,l) in enumerate(ops)]
def enrich(c):
 c['units']=units(c);c['sentences']=en(c['english'])
 scope=r'(?:整段|这一整段|这一段|这段|整个段落|这个一段'+(r'|abstract|摘要' if c['id']==4 else '')+')'
 action=r'(?:重写|重新写|改写|重构|润色|重新改|加长|扩写|扩展|扩充|写长|精简|缩短|压缩|翻倍)'
 # Authority comes only from added instructions, never from text already in the manuscript.
 directives=[c['after'][k:l] for op,i,j,k,l in difflib.SequenceMatcher(None,c['before'],c['after'],autojunk=False).get_opcodes() if op in ('insert','replace')]
 gap=r'[^。！？；（）()\n]{0,48}'
 pattern=re.compile(scope+gap+action+'|'+action+gap+scope,re.I)
 negative=re.compile(r'不要|不是|不必|无需|不需|不用|不想|不应|不能|别|不允许|不希望|禁止|避免|勿|不重写|不改写|不润色|不对|仅改|只改')
 local=re.compile(r'这句|那句|[一二三四五六七八九十百几两首末尾上下前后0123456789]句|开头|结尾|标题|措辞|[一二三四五六七八九十几两前后0123456789]个?词|半段|部分|段末|段尾|末尾|追加|另加|补一句|加一句|最后一句|后面|只在|只需|仅在|原文不动|保留原文')
 def requests_whole(note):
  if negative.search(note) or local.search(note):return False
  # Do not promote “重写这段第一句” to approval of the whole paragraph.
  return any(pattern.search(clause) and not local.search(clause)
             for clause in re.split(r'[。！？；（）()\n]',note))
 if any(requests_whole(note) for note in directives):
  c['whole']=True
  c['instruction']=[t for t in directives if requests_whole(t)]
  c['units']=[dict(key=str(c['id'])+'-0',span=[0,len(zh(c['before'])),0,len(zh(c['after']))],before=c['before'],draft=c['after'],sentence=1)]
 return c
def checked(c,reply):
 items=c['units'];src=c['sentences']
 if [e.get('key') for e in reply]!=[u['key'] for u in items]:raise ValueError('句子标识不匹配')
 chunks=[];end=0
 for u,e in zip(items,reply):
  i,j=e['start'],e['end']
  if c.get('whole') and (i!=0 or j!=len(src) or e['english'].strip()==c['english'].strip() or e['chinese'].strip()==c['after'].strip()):raise ValueError('整段改写未完成，请重新提交')
  if chunks and (i,j)==(chunks[-1]['start'],chunks[-1]['end']) and e['english'].strip()==chunks[-1]['english']:
   prev=chunks[-1]
   if prev['span'][1]!=u['span'][0] or prev['span'][3]!=u['span'][2]:raise ValueError('跨越未修改的句子')
   prev['span'][1]=u['span'][1];prev['span'][3]=u['span'][3]
   for k in ['before','draft','chinese']:prev[k]+=u[k] if k in u else e[k]
   prev['grouped']=True
   continue
  if type(i)!=int or type(j)!=int or not 0<=i<=j<=len(src) or i<end:raise ValueError('英文范围重叠或越界，请合并关联句后再提交')
  end=j
  if not all(isinstance(e[x],str) and not re.search(r'[\0\n-\r\x1c-\x1e\x85\u2028\u2029]',e[x]) for x in ('english','chinese')):raise ValueError('候选句格式无效')
  old=''.join(src[i:j])
  if i==j and u['before']:raise ValueError('缺少英文对应句')
  if u.get('action')!='delete' and u['draft'].strip() and not e['chinese'].strip():raise ValueError('中文回译为空')
  if u.get('action')!='delete' and u['draft'].strip() and not e['english'].strip():raise ValueError('英文候选为空')
  if not u['draft'] and u.get('action')!='insert' and (e['english'] or e['chinese']):raise ValueError('删除建议应为空')
  chunks.append({**u,'english':e['english'].strip(),'chinese':e['chinese'],'original':old.strip(),'start':i,'end':j,'id':c['id'],'grouped':j-i>1 or u['span'][1]-u['span'][0]>1 or u['span'][3]-u['span'][2]>1})
 for item in chunks:
  linked=[e for e in reply if e['start']==item['start'] and e['end']==item['end']]
  i,j,k,l=item['span']
  item['kind']='删除' if not item['draft'] else '新增' if not item['before'] else '拆句' if j-i<l-k else '合并' if j-i>l-k else '整段重写' if j-i>1 and item['before']==c['before'] else '连贯改写' if j-i>1 else '局部修改'
  if c.get('whole'):item['kind']='整段重写'
  if item.get('action')=='delete':item['kind']='删除'
  if item.get('action')=='insert':item['kind']='新增'
  item['title']=str(linked[0].get('title') or '').strip()[:40]
  if len({len(e.get('alternatives',[])) for e in linked})>1:raise ValueError('关联改动的候选数量不一致')
  item['alternatives']=[]
  for alts in zip(*(e.get('alternatives',[]) for e in linked)):
   if any(a['english']!=alts[0]['english'] for a in alts):raise ValueError('关联句方案不一致')
   v={'english':alts[0]['english'].strip(),'chinese':''.join(a['chinese'] for a in alts)}
   if re.search(r'[\0\n-\r\x1c-\x1e\x85\u2028\u2029]',v['english']+v['chinese']) or (item['draft'].strip() and not all(v.values())):raise ValueError('备选译文格式无效')
   v['title']=str(alts[0].get('title') or '').strip()[:40]
   item['alternatives'].append(v)
 return chunks
def selected(u,code):
 if code=='accept':return u
 i={'B':0,'C':1}.get(code)
 if i is None and re.fullmatch(r'alt:[0-9]+',code):i=int(code[4:])
 if i is None or i>=len(u['alternatives']):raise ValueError('方案不存在')
 return u['alternatives'][i]
def assemble(c,rows,choices):
 before=zh(c['before']);draft=zh(c['after']);english=c['sentences'].copy()
 for u in reversed(rows):
  decision=choices.get(u['key'],'wait')
  i,j,k,l=u['span'];x,y=u['start'],u['end']
  if decision not in ('wait','undo'):
   u=selected(u,decision)
   before[i:j]=draft[k:l]=[u['chinese']]
   old=''.join(english[x:y]);new=u['english']
   # Keep existing boundary spaces and indentation, including after adjacent edits.
   if new:
    prefix=old[:len(old)-len(old.lstrip())]
    suffix=old[len(old.rstrip()):]
    if x==y:
     if x and english[x-1] and not english[x-1][-1].isspace():prefix=' '
     if x<len(english) and english[x] and not english[x][0].isspace():suffix=' '
    new=prefix+new.strip()+suffix
   english[x:y]=[new]
  elif decision=='undo':draft[k:l]=[u['before']]
 result=''.join(english)
 if rows and result!=c['english'] and not c['english'].endswith(' '):result=result.rstrip(' ')
 return ''.join(before),''.join(draft),result
