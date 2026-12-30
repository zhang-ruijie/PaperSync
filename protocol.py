import hashlib,json,re
from pathlib import Path
from review import zh

def verify(folder):
 raw=(folder/'reply.json').read_bytes()
 audit=json.loads((folder/'audit.json').read_text(encoding='utf-8'))
 if not (audit.get('passed') is True and audit.get('issues')==[] and isinstance(audit.get('reviewer'),str) and audit['reviewer'].strip() and audit.get('sha256')==hashlib.sha256(raw).hexdigest()):
  raise ValueError('独立审查未通过，或结果与审查版本不同')
 if (folder/'v3').exists() or (folder/'intent.json').exists():
  from intent import verify_intent
  verify_intent(folder,audit)
 return json.loads(raw)

def locate(c,u,e):
 src=c['sentences'];s=e['source'].strip()
 total=len(zh(c['before']))
 span=tuple(u['span'][:2])
 entire=span==(0,total) and u['before']==c['before']
 aligned=total==len(src)
 if s=='@paragraph':
  if not entire:raise ValueError('没有整段改写授权')
  return 0,len(src)
 if 'enSpan' in u:
  # v3 anchors are explicit, even if the same sentence occurs more than once.
  i,j=u['enSpan']
  if aligned and (i,j)!=span:raise ValueError('所选英文超出授权范围')
  if not aligned:
   if not entire and len(src)>1 and (i,j)==(0,len(src)):raise ValueError('局部修改不能替换整段英文')
   if not entire or (i,j)!=(0,len(src)):c['needsReview']=True
  return i,j
 if not s:
  if u['before'] or span[0]!=span[1]:raise ValueError('缺少英文原文')
  anchor=e['after'].strip()
  idx=[i+1 for i,t in enumerate(src) if t.strip()==anchor] if anchor else [0]
  if len(idx)!=1:raise ValueError('插入位置不唯一')
  at=idx[0]
  if aligned and span!=(at,at):raise ValueError('插入位置超出授权范围')
  if not aligned and not entire:c['needsReview']=True
  return at,at
 if not u['before'] and not entire:raise ValueError('新增不能替换原句')
 hits=[(i,j) for i in range(len(src)) for j in range(i+1,len(src)+1) if ''.join(src[i:j]).strip()==s]
 if len(hits)!=1:raise ValueError('原文引用不唯一或不匹配')
 i,j=hits[0]
 if aligned and (i,j)!=span:raise ValueError('所引英文超出授权范围')
 if not aligned:
  if not entire and len(src)>1 and (i,j)==(0,len(src)):
   raise ValueError('局部修改不能替换整段英文')
  if not entire or (i,j)!=(0,len(src)):c['needsReview']=True
 return i,j

def normalize(changes,answer):
 if set(answer)!={'edits'}:raise ValueError('未知操作')
 bykey={u['key']:c for c in changes for u in c['units']}
 groups={};seen=set()
 for e in answer['edits']:
  keys=e.get('keys',[e.get('key')])
  if not keys or len(set(keys))!=len(keys) or any(k not in bykey or k in seen for k in keys):raise ValueError('未授权或重复的改动')
  c=bykey[keys[0]];units=c['units']
  i=next(i for i,u in enumerate(units) if u['key']==keys[0])
  parts=units[i:i+len(keys)]
  if [u['key'] for u in parts]!=keys or any(a['span'][1::2]!=b['span'][::2] for a,b in zip(parts,parts[1:])):raise ValueError('不得跨越未修改内容')
  seen.update(keys)
  u=dict(parts[0]);u['span']=[u['span'][0],parts[-1]['span'][1],u['span'][2],parts[-1]['span'][3]]
  for k in ('before','draft'):u[k]=''.join(x[k] for x in parts)
  left,right=locate(c,u,e)
  vs=e['versions']
  if not vs or any(set(v)!={'title','english','chinese'} or not all(isinstance(a,str) for a in v.values()) for v in vs):raise ValueError('版本格式错误')
  for v in vs:
   if c.get('whole') and c.get('instruction'):
    for k,original in [('english',c['english']),('chinese',c['before'])]:
     old=original.strip();new=v[k].strip()
     if old and (new.startswith(old) or new.endswith(old)):
      raise ValueError('要求修改整段，不能保留原段后仅在首尾添加内容')
   if bool(v['english'].strip())!=bool(v['chinese'].strip()) or (u.get('action') not in ('delete','insert') and bool(u['draft'].strip())!=bool(v['english'].strip())):raise ValueError('双语内容不完整')
   if re.search(r'[\0\n-\r\x1c-\x1e\x85\u2028\u2029]',v['english']+v['chinese']):raise ValueError('越过段落边界')
  groups.setdefault(c['id'],[]).append((i,u,dict(key=u['key'],start=left,end=right,alternatives=vs[1:],**vs[0])))
 if seen!=set(bykey):raise ValueError('遗漏修改')
 result=[]
 for c in changes:
  ordered=sorted(groups[c['id']])
  c['units']=[u for i,u,e in ordered]
  result.append(dict(id=c['id'],sentences=[e for i,u,e in ordered]))
 return result
