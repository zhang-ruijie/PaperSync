from pathlib import Path
import sys,json,re,os
from texbuild import build_english,copy_source
from latex_source import NativeRows,build_copy
root=Path(__file__).resolve().parent
job=Path(sys.argv[2]) if __name__=='__main__' else None
template=Path(os.environ.get("PAPER_EN",root/"template"))
def read(p):return json.loads(p.read_bytes())
def dump(p,d):p.write_bytes(json.dumps(d,ensure_ascii=False,indent=2).encode('utf-8'))
def mapping(source=template):
 path=source/'mapping.json'
 if not path.exists():return {}
 info=read(path)
 if info.get('format')=='latex':return NativeRows(source,info)
 rows=info['rows']
 result={};seen=set()
 for i,row in enumerate(rows,1):
  if row['kind']=='marker':continue
  name,n=row['file'],row['line']
  if (not re.fullmatch(r'(?:front|sections/[0-9]{2})\.tex',name)
      or type(n)!=int or n<1 or (name,n) in seen):
   raise ValueError('英文段落映射无效')
  file=source/name
  if file.is_symlink() or file.resolve()!=source.resolve()/name:
   raise ValueError('英文段落不允许链接文件')
  result[i]=(name,n);seen.add((name,n))
 return result
m=mapping()
from review import checked,assemble,selected,zh as sentences_zh
from intent import inputs
import difflib

def original_line(source, i, rows=None):
 rows=m if rows is None else rows
 if isinstance(rows,NativeRows):
  if source!=rows.source:rows=mapping(source)
  return rows.get_text(i)
 f,l=rows[i]
 return (source/f).read_bytes().decode('utf-8').splitlines()[l-1]

def check_markup(before,after):
 def protected(s):
  return re.findall(r'\\(?:[a-zA-Z]*cite\w*|[a-zA-Z]*ref|label|url|input|includegraphics|begin|end)\*?\s*(?:\[[^\]]*\]\s*)*\{[^}]+\}|\\\(.*?\\\)|\\[a-zA-Z]+|\\.|\$(?:\\.|[^$\\])*\$|[{}%#&$]',s)
 if protected(after)!=protected(before) or '^^' in after or re.search(r'\\(?:input|write|open|read|special|def|catcode|csname|include)',after):
  raise ValueError('LaTeX 命令、引用或公式发生变化，停止写入')

def draft_blocks(d):
 # Each logical paragraph owns zero or more consecutive physical draft rows.
 # [] (removed) and [''] (present but empty) must stay distinct during review.
 a=d['baseline'].split('\n');raw=d['text'].split('\n')
 blocks=[[line] for line in raw]
 if len(raw)!=len(a):
  for op,i,j,k,l in reversed(difflib.SequenceMatcher(None,a,raw,autojunk=False).get_opcodes()):
   if op=='delete' and all(t in m for t in range(i+1,j+1)):blocks[k:l]=[[] for _ in range(j-i)]
   elif op=='replace' and j-i==1 and l-k>1 and i+1 in m:blocks[k:l]=[raw[k:l]]
   elif op=='insert' and i in m:blocks[k-1:l]=[raw[k-1:l]]
   elif op=='insert' and i+1 in m:blocks[k:l+1]=[raw[k:l+1]]
 if len(a)!=len(blocks) or [s for block in blocks for s in block]!=raw:
  raise ValueError('段落数发生变化，需先核对段落映射。中文草稿已保留。')
 b=['\n'.join(block) for block in blocks]
 if any(op not in ('equal','replace') or y-x!=v-u for op,x,y,u,v in difflib.SequenceMatcher(None,a,b,autojunk=False).get_opcodes()):raise ValueError('段落顺序变化，需人工核对。')
 return blocks

def prepare(d):
 a=d['baseline'].split('\n');b=['\n'.join(block) for block in draft_blocks(d)]
 changes=[]
 for i,(old,new) in enumerate(zip(a,b),1):
  if old==new:continue
  if i not in m:raise ValueError('摘要标记、关键词或公式变动需要人工核对。')
  en=original_line(template,i)
  changes.append(inputs(dict(id=i,before=old,after=new,english=en,contextBefore=a[i-2][-450:] if i>1 else '',contextAfter=a[i][:450] if i<len(a) else '')))
 if not changes:raise ValueError('没有待同步的中文修改')
 dump(job/'changes.json',changes);dump(job/'draft.json',d)
 return changes
def review_offsets(changes,rows,doc):
 # Blocks are half-open physical row intervals. Offsets are JS UTF-16 units.
 blocks=[b.split('\n') if isinstance(b,str) else b for b in doc]
 starts=[];offset=line=0
 for block in blocks:
  starts.append((line,offset))
  line+=len(block)
  offset+=sum(len(s.encode('utf-16-le'))//2+1 for s in block)
 for c in changes:
  i=c.get('draftRow',c['id']-1)
  start,prefix=starts[i]
  text='\n'.join(blocks[i])
  for item in rows:
   if item['id']!=c['id']:continue
   pos=item['position']
   if not 0<=pos<=len(text):raise ValueError('无法定位草稿所在段落')
   item['block']=dict(start=start,end=start+len(blocks[i]))
   item['offset']=min(prefix,max(0,offset-1))+len(text[:pos].encode('utf-16-le'))//2

def apply():
 changes=read(job/'changes.json');d=read(job/'draft.json')
 scoped=(job/'scope.json').exists()
 blocks=[[line] for line in d['text'].split('\n')] if scoped else draft_blocks(d)
 output=blocks.copy();base=d['baseline'].split('\n');rows=[];choices={}
 seen=set()
 if sys.argv[1]=='select':choices=read(job/'choices.json')
 if (job/'intent.json').exists() and not (job/'v3').exists():raise ValueError('缺少 v3 提交记录')
 if (job/'v3').exists() or (job/'v2').exists():
  from protocol import normalize,verify
  raw=verify(job)
  if (job/'v3').exists():
   from intent import resolve
   raw=resolve(changes,read(job/'intent.json')['tasks'],raw)
  answer=normalize(changes,raw)
 else:answer=read(job/'reply.json')['edits']
 if sorted(e['id'] for e in answer)!=[c['id'] for c in changes]:raise ValueError('返回段落与提交范围不符')
 target=job/'english';copy_source(template,target)
 native=isinstance(m,NativeRows);patches={}
 for c in changes:
  i=c['id'];e=next(x for x in answer if x['id']==i)
  row=c['draftRow'] if scoped else i-1
  if (type(row)!=int or not 0<=row<len(blocks) or row in seen or
      ('draftRow' in c)!=scoped or '\n'.join(blocks[row])!=c['after'] or
      (scoped and c['before']!=c['after'])):raise ValueError('授权段落已变化')
  seen.add(row)
  if native:src=m.get_text(i)
  else:
   f,l=m[i];p=target/f;lines=p.read_bytes().splitlines(keepends=True)
   src=lines[l-1].decode()
  if c['before']!=base[i-1]:
   raise ValueError('中文基稿已变化')
  parts=checked(c,e['sentences']);rows.extend(parts)
  if scoped:
   from boundaries import validate
   validate(read(job/'scope.json'),c,parts)
  for part in parts:
   for version in [part,*part['alternatives']]:
    check_markup(part['original'],version['english'])
  if c.get('needsReview'):
   for part in parts:part['needsReview']=True
  if sys.argv[1]!='select':choices.update({p['key']:'accept' for p in parts})
  base[i-1],cn,en=assemble(c,parts,choices)
  offset=0
  for u in parts:
   x,y,k,v=u['span']
   u['position']=len(''.join(sentences_zh(c['after'])[:k]))+offset
   decision=choices.get(u['key']) if sys.argv[1]=='select' else None
   if decision not in (None,'wait'):
    new=u['before'] if decision=='undo' else selected(u,decision)['chinese']
    offset+=len(new)-len(u['draft'])
  if src.rstrip('\r\n')!=c['english'] or any(x in en for x in '\r\n\0'):raise ValueError('原文已变化或输出包含多段')
  check_markup(c['english'],en)
  if native:patches[i]=en
  else:
   lines[l-1]=(en+src[len(c['english']):]).encode();p.write_bytes(b''.join(lines))
  # Until a decision is made, a missing paragraph occupies no draft rows.
  # Accepting its deletion creates the normal empty slot in the aligned edition.
  if blocks[row] or any(choices.get(u['key']) not in (None,'wait') for u in parts):
   output[row]=cn.split('\n')
 if native:m.patch_copy(target,patches)
 review_offsets(changes,rows,output if sys.argv[1]=='select' else blocks)
 zh=[s for block in output for s in block]
 dump(job/'candidate.json',{'text':'\n'.join(zh),'baseline':'\n'.join(base),'needsReview':any(c.get('needsReview') for c in changes),'edits':rows})
 (build_copy if native else build_english)(target,job)
if __name__=='__main__':
 try:
  if sys.argv[1]=='prepare':print(json.dumps(prepare(json.load(sys.stdin)),ensure_ascii=False))
  else:apply()
 except Exception as e:print(str(e),file=sys.stderr);sys.exit(1)
