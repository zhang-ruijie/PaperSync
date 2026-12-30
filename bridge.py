"""Stage one reviewed change request from a conversation or section form."""
import sys,os,json,uuid,subprocess
from pathlib import Path
from intent import inputs,seal
import sync
from sections import count_sections
from boundaries import selection
from style import reference
root=Path(__file__).resolve().parent
jobs=root/'submissions'
def read(p):return json.loads(p.read_bytes())
def write(p,x):
 t=p.with_suffix('.tmp');t.write_bytes(json.dumps(x,ensure_ascii=False).encode('utf-8'));t.replace(p)
def begin(d,scope):
 if scope['rev']!=d['rev'] or not scope['instruction'].strip():raise ValueError('请核对稿件版本和要求')
 job=jobs/str(uuid.uuid4())
 style=reference(scope.pop('styleRev',None))
 src=jobs/d['englishJob']/'english' if d.get('englishJob') else root/'template'

 if scope['type']=='section':
  if isinstance(sync.m,sync.NativeRows):raise ValueError('导入的 LaTeX 工程暂不支持自动增改章节结构')
  old=next((s for s in d.get('sections',[]) if s['id']==scope.get('id')),None)
  if scope.get('id') and not old:raise ValueError('找不到目标章节')
  if old:scope.update({k:old[k] for k in ['id','after','englishTitle','title']})
  else:scope['id']=str(uuid.uuid4())
  if type(scope['after']) is not int or not 1<=scope['after']<=count_sections(src) or not all(scope[k].strip() for k in ('title','englishTitle')):raise ValueError('请提供插入位置及双语标题')
  payload=dict(scope=scope,previous=old)
 elif scope['type']=='text':
  base=d['baseline'].split('\n');draft=d['text'].split('\n');changes=[]
  import difflib
  match={a+i:b+i for a,b,n in difflib.SequenceMatcher(None,base,draft,autojunk=False).get_matching_blocks() for i in range(n)}
  for i in sorted(set(scope['ids'])):
   if type(i)!=int or i not in sync.m or i-1 not in match:raise ValueError('目标段落有未提交的编辑或不支持该段，请先核对')
   old=base[i-1];en=sync.original_line(src,i)
   c=inputs(dict(id=i,english=en,before=old,after=old))
   c['draftRow']=match[i-1]
   selection(scope,c)
   if 'englishDrafts' in scope:
    target=scope['englishDrafts'][str(i)]
    if target.strip()==en.strip() or not target.strip():raise ValueError('英文正文未变更或为空')
    sync.check_markup(en,target)
   changes.append(c)
  if not changes:raise ValueError('授权范围为空')

  payload=dict(scope=scope,changes=changes)
 else:raise ValueError('未知修改类型')
 jobs.mkdir(exist_ok=True,mode=0o700)
 job.mkdir(mode=0o700)
 write(job/'draft.json',d)
 if scope['type']=='text':
  write(job/'changes.json',changes);(job/'v2').touch()
 write(job/'scope.json',scope)
 (job/'thread').write_text(os.environ['CODEX_THREAD_ID'])
 (job/'request.txt').write_text((root/'REVISION.md').read_text(encoding='utf-8')+style+'\n全文可只读查阅 draft.json 和 '+str(src)+'。\n'+json.dumps(payload,ensure_ascii=False),encoding='utf-8')
 seal(job)
 return job
def document():
 if (root/'paper.json').exists():return read(root/'paper.json')
 text=(root/'sample.txt').read_text(encoding='utf-8').strip()
 return dict(rev=0,text=text,baseline=text,notes=[])
def finish(d,job):
 if not (job/'v3').is_file():raise ValueError('缺少 v3 任务信息')
 scope=read(job/'scope.json')
 if d!=read(job/'draft.json') or (job/'thread').read_text()!=os.environ['CODEX_THREAD_ID']:raise ValueError('版本或会话已变更')
 env=dict(os.environ,PAPER_EN=str(jobs/d['englishJob']/'english' if d.get('englishJob') else root/'template'),PAPER_SECTIONS=json.dumps(d.get('sections',[])))
 if scope['type']=='section':cmd=[sys.executable,str(root/'structure.py'),str(job)]
 else:cmd=[sys.executable,str(root/'sync.py'),'apply',str(job)]
 subprocess.run(cmd,env=env,check=True,stdout=subprocess.DEVNULL,timeout=260)
 c=read(job/'candidate.json')
 if scope['type']=='text':
  subprocess.run([sys.executable,str(root/'compile.py')],env=dict(env,PAPER_EN=str(job/'english'),PAPER_OUT=str(job/'cn')),input=c['text'].encode(),check=True,stdout=subprocess.DEVNULL,timeout=150)
 if document()!=d:raise ValueError('编译期间草稿已更新')
 from intent import digest,artifact_hash
 write(job/'ready.json',dict(rev=d['rev'],id=job.name,scope=scope,candidate=digest(job/'candidate.json'),artifacts=artifact_hash(job)))
if __name__=='__main__':
 try:
  d=document()
  if sys.argv[1]=='begin':print(begin(d,json.load(sys.stdin)))
  elif sys.argv[1]=='begin-id':print(begin(d,json.load(sys.stdin)).name)
  elif sys.argv[1]=='finish':finish(d,jobs/str(uuid.UUID(sys.argv[2])))
  else:raise ValueError('未知操作')
 except Exception as exc:sys.exit(str(exc))
