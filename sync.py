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


def selected_heading_delete(scope,c,parts):
 # Only the outer heading may disappear. Never exempt nested TeX or math.
 if not scope or scope.get('type')!='text' or len(parts)!=1:return False
 part=parts[0]
 if part.get('action')!='delete' or part['original']!=c['english']:return False
 if not re.fullmatch(r'\\(?:subsection|subsubsection)\*?\{[^\\{}$%#&^_~\r\n]+\}',c['english']):return False
 from boundaries import selection
 span=selection(scope,c)
 return bool(span and span[1:]==('','') and all(
  v['english']==v['chinese']=='' for v in [part,*part['alternatives']]))

def check_markup(before,after):
 def protected(s):
  return re.findall(r'\\(?:[a-zA-Z]*cite\w*|[a-zA-Z]*ref|label|url|input|includegraphics|begin|end)\*?\s*(?:\[[^\]]*\]\s*)*\{[^}]+\}|\\\(.*?\\\)|\\[a-zA-Z]+|\\.|\$(?:\\.|[^$\\])*\$|[{}%#&$]',s)
 if protected(after)!=protected(before) or '^^' in after or re.search(r'\\(?:input|write|open|read|special|def|catcode|csname|include)',after):
  raise ValueError('LaTeX 命令、引用或公式发生变化，停止写入')


# A reviewed deletion may consume inline notation, never references or arbitrary TeX.
_INLINE = re.compile(r'\$(?:\\.|[^$\\\n])+\$|\\\(.+?\\\)')
_MATH_COMMANDS=set(('frac dfrac tfrac sqrt left right sum prod int lim log exp ln min max mathcal mathbb '
 'mathrm mathbf mathit boldsymbol operatorname text overline bar hat tilde vec dot ddot '
 'alpha beta gamma delta epsilon varepsilon theta lambda mu pi rho sigma tau phi omega Delta Sigma '
 'ell in notin le leq ge geq neq approx equiv to mapsto mid cdot times pm div infty '
 'quad qquad big Big bigl bigr Bigl Bigr partial nabla vert Vert lvert rvert lVert rVert '
 'dots cdots ldots subset subseteq cup cap forall exists').split())

def safe_math(expr):
 if not expr.strip() or any(k in expr for k in ('^^','%','#','$','\n','\r','\0')):return False
 plain=re.sub(r'\\(?:[A-Za-z]+|[,;!:\{\}| \\])',lambda m:'' if (len(m[0])==2 and not m[0][1].isalpha()) or m[0][1:] in _MATH_COMMANDS else '\\',expr)
 if '\\' in plain or not re.fullmatch(r'[\w\s+\-=/.,:;!?<>()\[\]{}^|*~&]+',plain or ' '):return False
 depth=0
 for c in plain:
  depth+=(c=='{')-(c=='}')
  if depth<0:return False
 return depth==0

def math_plain(text):
 def strip(m):
  raw=m[0]
  expr=raw[1:-1] if raw.startswith('$') else raw[2:-2]
  if '&' in expr or not safe_math(expr):raise ValueError('不支持此数学命令')
  return ''
 return _INLINE.sub(strip,text)

def reviewed_markup(before,after,delete=False,math=False):
 try:return check_markup(before,after)
 except ValueError:
  if not (delete or math):raise
 if math and not ('$' in before or r'\(' in before) and re.search(r'[_^=]',before):
  if (safe_math(before) and safe_math(after) and before.count('&')==after.count('&')
      and before.count(r'\\')==after.count(r'\\')):return
 check_markup(math_plain(before),math_plain(after))
 if delete and not math and after:raise ValueError('仅授权删除')

def math_permission(scope,c,part):
 if not (job/'v3').exists():return False,False
 if scope:
  if not scope.get('selection'):return False,False
  intent=scope.get('permissions',{}).get(str(c['id']),{})
  instruction=scope.get('instruction','') if len(scope['ids'])==1 else ''
  return bool(intent.get('delete') or re.match(r'^(?:请)?(?:删除|删掉|删去)',instruction)),bool(intent.get('math'))
 delta=''.join(part['draft'][i:j] for op,_,_,i,j in difflib.SequenceMatcher(None,part['before'],part['draft'],autojunk=False).get_opcodes() if op!='equal')
 return (not part['draft'].strip() or bool(re.search(r'删掉|删除|删去|去掉|移除',delta))),False


BREAK='⟦P⟧'

def draft_blocks(d,groups=None):
 # Each logical paragraph owns zero or more consecutive physical draft rows.
 # [] (removed) and [''] (present but empty) must stay distinct during review.
 a=d['baseline'].split('\n');raw=d['text'].split('\n')
 blocks=[[line] for line in raw]
 if raw!=a:
  for op,i,j,k,l in reversed(difflib.SequenceMatcher(None,a,raw,autojunk=False).get_opcodes()):
   if op=='replace' and j-i!=l-k:
    rows=read(template/'mapping.json')['rows'][i:j]
    if len(rows)==j-i and all(r['kind']=='paragraph' for r in rows) and len({r['file'] for r in rows})==1:
     source=(template/rows[0]['file']).read_text('utf8').splitlines()
     if isinstance(m,NativeRows):
      if any(y['start']<x['end'] or m.files[x['file']][x['end']:y['start']].strip() for x,y in zip(rows,rows[1:])):
       raise ValueError('不能跨越 LaTeX 结构合并段落')
     elif any(y['line']<=x['line'] or any(s.strip() for s in source[x['line']:y['line']-1]) for x,y in zip(rows,rows[1:])):
      raise ValueError('不能跨越 LaTeX 结构合并段落')
     if groups is not None:groups[i+1]=j-i
     blocks[k:l]=[raw[k:l]]+[[] for _ in range(j-i-1)]
     continue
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
 groups={}
 a=d['baseline'].split('\n');blocks=draft_blocks(d,groups)
 b=['\n'.join(block) for block in blocks]
 changes=[]
 skip=0
 for i,(old,new) in enumerate(zip(a,b),1):
  if i<=skip:continue
  n=groups.get(i,1)
  skip=i+n-1
  old='\n'.join(a[i-1:skip])
  if old==new:continue
  if i not in m:raise ValueError('摘要标记、关键词或公式变动需要人工核对。')
  en=' '.join(original_line(template,t) for t in range(i,skip+1))
  c=inputs(dict(id=i,before=old,after=new,english=en,contextBefore=a[i-2][-450:] if i>1 else '',contextAfter=a[skip][:450] if skip<len(a) else ''))
  if i in groups:
   count=sum(bool(s.strip()) for s in blocks[i-1])
   if not count:raise ValueError('拆分后正文为空')
   c['layout']=dict(rows=n,paragraphs=count,rule=f'作为一个 edit 任务，old、draft、source 均用 *。保留未修改内容，合并或拆分为 {count} 段，英文和中文候选各用 {count-1} 个 ⟦P⟧ 分隔段落，不写实际换行。')
  changes.append(c)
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

def remap(target,edits):
 info=read(target/'mapping.json')
 rows=info['rows']
 for i,(n,paragraphs) in sorted(edits.items(),reverse=True):
  first,last=rows[i-1],rows[i+n-2]
  path=target/first['file']
  lines=path.read_text('utf8').splitlines(keepends=True)
  start,end=first['line']-1,last['line']
  replacement=('\n\n'.join(paragraphs)+'\n').splitlines(True)
  lines[start:end]=replacement
  path.write_bytes(''.join(lines).encode())
  for r in rows[i+n-1:]:
   if r.get('file')==first['file']:r['line']+=len(replacement)-(end-start)
  rows[i-1:i+n-1]=[dict(first,line=start+1+2*k) for k in range(len(paragraphs))]
 dump(target/'mapping.json',info)

def verify_layout(c,text):
 order=c.get('layout',{}).get('order')
 if not order:return check_markup(c['english'],text)
 parts=text.split(BREAK)
 if len(parts)!=len(order):raise ValueError('重排段落数量不符')
 for group,part in zip(order,parts):
  old=' '.join(m.get_text(j) for j in group)
  if len(group)>1:
   old=re.sub(r'(?<= )\\paragraph\{[^{}]*\}\s*','',old)
  check_markup(old,part)


def place_figure(target,i,caption,placement):
 from hashlib import sha256
 from latex_source import child
 spec={'top':'!t','bottom':'!b','near':'!htbp','page':'p','auto':'htbp'}[placement]
 number=re.match(r'^图\s*([1-9]\d*)(?!\d)',caption)
 if not number:raise ValueError('请在图片图注中选择图片位置')
 rows=mapping(target)
 info=read(target/'mapping.json')
 name,line=rows[i]
 path=child(target,name)
 raw=path.read_bytes().decode('utf-8')
 if isinstance(rows,NativeRows):
  row=info['rows'][i-1]
  if row['kind']!='caption':raise ValueError('所选内容不是图注')
  pos=row['start']
 else:
  pos=sum(map(len,raw.splitlines(keepends=True)[:line-1]))
 if not raw[pos:].lstrip().startswith(r'\caption{'):raise ValueError('无法确认图片图注')
 pattern=r'(?m)^[ \t]*\\(begin|end)\{(figure\*?|table\*?)\}(\[[!htbpH]+\])?'
 marks=list(re.finditer(pattern,raw))
 before=[m for m in marks if m.start()<pos]
 after=[m for m in marks if m.start()>pos]
 if not before or not after:raise ValueError('未找到完整图片环境')
 start,end=before[-1],after[0]
 if (start[1]!='begin' or end[1]!='end' or not start[2].startswith('figure') or
     start[2]!=end[2] or raw[start.end():end.start()].count(r'\caption{')!=1 or
     (not start[3] and raw[start.end():].lstrip().startswith('['))):
  raise ValueError('图片环境不明确，无法单独调整')
 if start[2]=='figure*' and placement=='bottom':raise ValueError('跨栏图不支持页底，请选页顶或浮动页')
 lo=start.start(3) if start[3] else start.end()
 text=raw[:lo]+'['+spec+']'+raw[start.end():]
 if isinstance(rows,NativeRows):
  delta=len(text)-len(raw)
  for record in info['rows']:
   if record.get('file')!=name or 'start' not in record:continue
   if record['start']>=start.end():
    record['start']+=delta;record['end']+=delta
   elif record['end']>lo:raise ValueError('图片位置与原文映射重叠')
  info['sourceHashes'][name]=sha256(text.encode()).hexdigest()
 info.setdefault('previewLayout',{}).setdefault('placements',{})['figure-'+number[1]+'.pdf']=spec
 path.write_bytes(text.encode())
 dump(target/'mapping.json',info)
 mapping(target)

def apply():
 changes=read(job/'changes.json');d=read(job/'draft.json')
 scoped=(job/'scope.json').exists()
 groups={};layouts={};removed=set()
 blocks=[[line] for line in d['text'].split('\n')] if scoped else draft_blocks(d,groups)
 orders={}
 for c in changes:
  if c.get('layout',{}).get('order'):
   i=c['id'];n=c['layout']['rows']
   if scoped or not isinstance(m,NativeRows) or sum(map(len,c['layout']['order']))!=n or any(i<=x['id']<i+n and x is not c for x in changes):
    raise ValueError('重排范围无效')
   blocks[i-1:i-1+n]=[sum(blocks[i-1:i-1+n],[])]+[[] for _ in range(n-1)]
   groups[i]=n;orders[i]=c['layout']['order']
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
 native=isinstance(m,NativeRows);patches={};placements=[]
 for c in changes:
  i=c['id'];e=next(x for x in answer if x['id']==i)
  row=c['draftRow'] if scoped else i-1
  if (type(row)!=int or not 0<=row<len(blocks) or row in seen or
      ('draftRow' in c)!=(scoped or bool(c.get('linkedTo'))) or
      (c.get('linkedTo') and (scoped or c['draftRow']!=i-1 or c['before']!=c['after'])) or '\n'.join(blocks[row])!=c['after'] or
      (scoped and c['before']!=c['after'])):raise ValueError('授权段落已变化')
  seen.add(row)
  if native:src=m.get_text(i)
  else:
   f,l=m[i];p=target/f;lines=p.read_bytes().splitlines(keepends=True)
   src=lines[l-1].decode()
  n=groups.get(i,1)
  if c['before']!='\n'.join(base[i-1:i-1+n]):
   raise ValueError('中文基稿已变化')
  parts=checked(c,e['sentences']);rows.extend(parts)
  scope=read(job/'scope.json') if scoped else None
  if scoped:
   from boundaries import validate
   validate(scope,c,parts)
  heading_delete=selected_heading_delete(scope,c,parts)
  for part in parts:
   for version in [part,*part['alternatives']]:
    if i in orders:verify_layout(c,version['english'])
    elif not heading_delete:
     allow_delete,allow_math=math_permission(scope,c,part)
     deleting=allow_delete and part.get('action')=='delete' and version['english']==version['chinese']==''
     reviewed_markup(part['original'],version['english'],deleting,allow_math)
  if c.get('needsReview'):
   for part in parts:part['needsReview']=True
  if sys.argv[1]!='select':choices.update({p['key']:'accept' for p in parts})
  updated,cn,en=assemble(c,parts,choices)
  if 'layout' in c:
   if len(parts)!=1 or i not in groups:raise ValueError('段落合并或拆分需作为一个整体审核')
   part=parts[0];part['position']=0
   if part['before']!=c['before'] or part['draft']!=c['after'] or part['original']!=c['english'].strip():
    raise ValueError('段落布局修改必须覆盖整个段落组')
   count=c['layout']['paragraphs']
   for v in [part,*part['alternatives']]:
    for key in ('english','chinese'):
     chunks=v[key].split(BREAK)
     if len(chunks)!=count or not all(s.strip() for s in chunks):raise ValueError('候选段落数与草稿不符')
   if choices.get(part['key'],'wait')=='wait':continue
   if choices[part['key']]=='undo':
    output[row]=c['before'].split('\n')
    continue
   if ' '.join(original_line(template,t) for t in range(i,i+n))!=c['english']:raise ValueError('英文基稿已变化')
   verify_layout(c,en)
   layouts[i]=(n,[s.strip() for s in en.split(BREAK)])
   output[row]=cn.split(BREAK)
   base[row]=updated.replace(BREAK,'\n')
   removed.update(range(row+1,row+n))
   continue
  placement=(scope or {}).get('permissions',{}).get(str(i),{}).get('placement')
  if placement and choices.get(parts[0]['key'],'wait') not in ('wait','undo'):
   placements.append((i,c['before'],placement))
  base[i-1]=updated
  offset=0
  for u in parts:
   x,y,k,v=u['span']
   u['position']=len(''.join(sentences_zh(c['after'])[:k]))+offset
   decision=choices.get(u['key']) if sys.argv[1]=='select' else None
   if decision not in (None,'wait'):
    new=u['before'] if decision=='undo' else selected(u,decision)['chinese']
    offset+=len(new)-len(u['draft'])
  if src.rstrip('\r\n')!=c['english'] or any(x in en for x in '\r\n\0'):raise ValueError('原文已变化或输出包含多段')
  if not (heading_delete and en==cn==updated==''):
   # Rebuild the protected baseline without only the approved deleted sentences.
   expected=c['sentences'].copy()
   math_edit=False
   for part in reversed(parts):
    if choices.get(part['key'],'wait') in ('wait','undo'):continue
    allow_delete,allow_math=math_permission(scope,c,part)
    math_edit|=allow_math
    if allow_delete and part.get('action')=='delete':
     expected[part['start']:part['end']]=[]
   reviewed_markup(''.join(expected),en,math=math_edit)
  if native:patches[i]=en
  else:
   lines[l-1]=(en+src[len(c['english']):]).encode();p.write_bytes(b''.join(lines))
  # Until a decision is made, a missing paragraph occupies no draft rows.
  # Accepting its deletion creates the normal empty slot in the aligned edition.
  if blocks[row] or any(choices.get(u['key']) not in (None,'wait') for u in parts):
   output[row]=cn.split('\n')
 for c in changes:
  if c.get('linkedTo'):
   parent=c['linkedTo']
   linked=[p for p in rows if p['id']==c['id']]
   if parent not in orders or not linked or any((choices.get(p['key'],'wait') not in ('wait','undo'))!=(parent in layouts) for p in linked):
    raise ValueError('公式移动与关联引用须一起接受或撤销')
 if layouts:
  if native:m.patch_copy(target,patches,layouts,orders)
  else:remap(target,layouts)
  base=[s for k,s in enumerate(base) if k not in removed]
  if len(mapping(target))!=len(m)+sum(len(ps)-n for n,ps in layouts.values()):raise ValueError('映射数量异常')
 if native and not layouts:m.patch_copy(target,patches)
 for args in placements:place_figure(target,*args)
 review_offsets(changes,rows,output if sys.argv[1]=='select' else blocks)
 zh=[s for block in output for s in block]
 dump(job/'candidate.json',{'text':'\n'.join(zh),'baseline':'\n'.join(base),'needsReview':any(c.get('needsReview') for c in changes),'edits':rows})
 (build_copy if native else build_english)(target,job)
if __name__=='__main__':
 try:
  if sys.argv[1]=='prepare':print(json.dumps(prepare(json.load(sys.stdin)),ensure_ascii=False))
  else:apply()
 except Exception as e:print(str(e),file=sys.stderr);sys.exit(1)
