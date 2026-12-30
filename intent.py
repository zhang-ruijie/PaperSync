"""Resolve model-selected bilingual spans against immutable input; no intent inference."""
import json,re,hashlib
from review import zh,en

def inputs(c):
 result={k:c[k] for k in ('id','before','after','english','contextBefore','contextAfter') if k in c}
 for k,prefix,lines in [('old','Z',zh(c['before'])),('draft','D',zh(c['after'])),('source','E',en(c['english']))]:
  result[k]={prefix+str(i+1):s for i,s in enumerate(lines)}
 return result

def span(spec,prefix,n):
 if spec=='*':return 0,n
 if spec=='^':return 0,0
 m=re.fullmatch(prefix+r'([1-9]\d*)(?:(\+)|:'+prefix+r'([1-9]\d*))?',spec)
 if not m:raise ValueError('范围格式错误')
 i=int(m[1]);j=int(m[3] or i)
 if not 1<=i<=j<=n:raise ValueError('定位越界')
 return (i if m[2] else i-1),j

def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def read(path):return json.loads(path.read_text(encoding='utf-8'))
def verify_intent(job,audit):
 if not (job/'proposal.json').is_file() or digest(job/'proposal.json')!=audit.get('sha256'):raise ValueError('审查提案与交付稿不一致')
 plan=read(job/'intent.json')
 if plan.get('clarify'):raise ValueError(plan['clarify'])
 if not plan.get('planner','').strip() or plan['planner'].strip()==audit['reviewer'].strip():raise ValueError('意图分析和复核必须独立')
 for key,name in [('requestSha256','request.txt'),('intentSha256','intent.json')]:
  if audit.get(key)!=digest(job/name):raise ValueError('审查后提交或意图发生变化')
 sealed=read(job/'v3')
 required={'draft.json','thread','request.txt'}
 if (job/'scope.json').exists():required.add('scope.json')
 if (job/'changes.json').exists():required.add('changes.json')
 if not required.intersection({'scope.json','changes.json'}) or set(sealed)!=required or not all(digest(job/name)==value for name,value in sealed.items()):raise ValueError('原始提交被修改')
 tasks=plan['tasks']
 if not tasks or len(set(t['key'] for t in tasks))!=len(tasks) or not all(t['goal'].strip() and re.fullmatch('[A-Za-z0-9_-]+',t['key']) for t in tasks):raise ValueError('任务缺失或重复')
 if (job/'scope.json').exists():
  scope=read(job/'scope.json')
  if scope['type']=='text' and set(scope['ids'])!={t['id'] for t in tasks}:raise ValueError('对话授权范围不匹配')
  if scope['type']=='section' and (len(tasks)!=1 or tasks[0]['action']!='section' or tasks[0]['id']!=scope['id']):raise ValueError('章节授权不匹配')
 return tasks

def seal(job):
 files=['draft.json','request.txt','thread','changes.json','scope.json']
 (job/'v3').write_text(json.dumps({f:digest(job/f) for f in files if (job/f).exists()}))

def resolve(changes,tasks,answer):
 if any(t['key'] in {'constructor','toString','__proto__','prototype'} for t in tasks):raise ValueError('无效任务标识')
 if set(answer)!={'edits'} or sorted(e['key'] for e in answer['edits'])!=sorted(t['key'] for t in tasks):raise ValueError('提案与授权任务不一致')
 if set(c['id'] for c in changes)!=set(t['id'] for t in tasks):raise ValueError('段落范围不符')
 replies={e['key']:e for e in answer['edits']}
 for c in changes:
  z,d,s=zh(c['before']),zh(c['after']),en(c['english'])
  c['units']=[];c['sentences']=s
  a=b=h=0;anchors=set()
  for t in tasks:
   if c['id']!=t['id']:continue
   i,j=span(t['old'],'Z',len(z));k,l=span(t['draft'],'D',len(d));x,y=span(t['source'],'E',len(s))
   action=t['action']
   if (x,y) in anchors:raise ValueError('同一位置重复写入，请合并后重新审查')
   anchors.add((x,y))
   if 'draftRow' not in c and z[i:j]==d[k:l]:
    raise ValueError('没有对应草稿改动，请将相关批注纳入授权范围')
   if i<a or k<b or x<h or z[a:i]!=d[b:k]:raise ValueError('范围重叠或遗漏草稿差异')
   if action not in ('rewrite','insert','edit','delete'):raise ValueError('未知意图')
   if (action=='insert')!=(i==j) or (i==j)!=(x==y):raise ValueError('插入与替换位置不匹配')
   if action=='rewrite':
    if (i,j,k,l,x,y)!=(0,len(z),0,len(d),0,len(s)):raise ValueError('整段意图不能只操作局部')
    c.update(whole=True,instruction=t['goal'])
   u=dict(key=t['key'],span=[i,j,k,l],before=''.join(z[i:j]),draft=''.join(d[k:l]),sentence=i+1,goal=t['goal'],action=action,enSpan=(x,y))
   c['units'].append(u)
   e=replies[t['key']]
   if not isinstance(e.get('versions'),list) or not e['versions']:raise ValueError('缺少候选版本')
   if set(e)!={'key','versions'}:raise ValueError('写作阶段不能更换范围')
   e['source']=''.join(s[x:y])
   if x==y:e['after']=s[x-1] if x else ''
   if action=='delete' and (len(e['versions'])!=1 or any(e['versions'][0][key] for key in ('english','chinese'))):raise ValueError('删除应返回空文本')
   if action!='delete' and any(not v['english'].strip() for v in e['versions']):raise ValueError('未授权删除')
   a,b,h=j,l,y
  if z[a:]!=d[b:]:raise ValueError('存在未处理的稿件差异')
 return answer

def artifact_hash(job,figure=False):
 # The signed-off text and the files subsequently displayed must stay together.
 pages=sorted(job.glob('p-*.jpg'))
 paths=([job/'before.png',job/'after.png'] if figure else [job/'candidate.json'])+[job/'cn'/'cn.pdf',*pages]
 if not (job/'english'/'main.tex').is_file() or not pages:raise ValueError('双语候选稿不完整')
 paths+=sorted((job/'english').rglob('*'))
 data=hashlib.sha256()
 for p in paths:
  if p.is_symlink():raise ValueError('候选稿不支持链接文件')
  if p.is_dir():continue
  data.update(str(p.relative_to(job)).encode()+b'\0'+digest(p).encode())
 return data.hexdigest()

def confirm(job):
 from protocol import verify
 verify(job)
 ready=read(job/'ready.json')
 if ready.get('artifacts')!=artifact_hash(job) or ready['candidate']!=digest(job/'candidate.json'):raise ValueError('候选稿已变化')
