// No queue, manuscript, submissions, or TeX process. Exercise the real Python
// alignment, sentence assembly and offset code with a tiny in-memory filesystem.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {root,python,runtimeEnv} from '../runtime.mjs'
import {continueReview,compose} from '../review-state.mjs'

const {regular,bridge}=JSON.parse(execFileSync(python,['-B','-c',String.raw`
import sys,json,sync
from unittest.mock import patch
from intent import inputs,resolve
from protocol import normalize
sync.m={i:('rows.tex',i) for i in range(1,128)}
class Path:
 def __init__(self,name=''):self.name=name
 def __truediv__(self,child):return Path(self.name+'/'+child)
 def exists(self):return self.name in files
 def read_bytes(self):return files[self.name]
 def write_bytes(self,data):files[self.name]=data
 def read_text(self):return self.read_bytes().decode()
 def write_text(self,text):self.write_bytes(text.encode())
def fixture(scoped):
 global files
 files={}
 sync.job=Path()
 base=[f'第{i}段。' for i in range(1,128)]
 base[14]='甲句。乙句。'
 raw=base.copy()
 source={i:('First. Second.' if i==15 else f'Line {i}.') for i in sync.m}
 if scoped:
  del raw[9]
  raw.insert(6,'单独说明')
 else:
  raw[12]='改第13段。'
  raw[14]='改甲。改乙。'
  raw[15]=''
  for i in [127,11,9]:del raw[i-1]
  raw.insert(7,'𠮷（修改上一段）')
 doc=dict(text='\n'.join(raw),baseline='\n'.join(base),rev=1,englishJob='demo')
 if scoped:
  changes=[dict(inputs(dict(id=i,before=base[i-1],after=base[i-1],english=source[i])),draftRow=raw.index(base[i-1])) for i in (8,13)]
  sync.dump(sync.job/'scope.json',dict(type='text',ids=[8,13]))
  sync.dump(sync.job/'draft.json',doc)
 else:
  with patch.object(sync,'original_line',lambda _,i:source[i]):
   changes=sync.prepare(doc)
  assert [c['id'] for c in changes]==[7,9,11,13,15,16,127]
 tasks=[];edits=[]
 for c in changes:
  i=c['id'];delete=not c['after']
  for part in ([1,2] if i==15 else [None]):
   key='k'+str(i)+(str(part) if part else '')
   tasks.append(dict(id=i,key=key,action='delete' if delete else 'edit',goal='test',
     **{name:prefix+str(part) if part else '*' for name,prefix in [('old','Z'),('draft','D'),('source','E')]}))
   edits.append(dict(key=key,versions=[dict(title='选择',chinese='' if delete else f'选𠮷{key}。',english='' if delete else f'Chosen {key}.')]))
 answer=normalize(changes,resolve(changes,tasks,dict(edits=edits)))
 sync.dump(sync.job/'changes.json',changes)
 sync.dump(sync.job/'reply.json',dict(edits=answer))
 def render(choices=None):
  tex={}
  for i in source:
   f,n=sync.m[i]
   tex.setdefault(f,['']*150)[n-1]=source[i]
  for f,rows in tex.items():(sync.job/'english'/f).write_text('\n'.join(rows))
  sys.argv=['sync.py','apply' if choices is None else 'select']
  sync.dump(sync.job/'choices.json',choices or {})
  with patch.object(sync,'copy_source'),patch.object(sync,'build_english'):
   sync.apply()
  return sync.read(sync.job/'candidate.json')
 initial=render()
 if scoped:
  return dict(doc=doc,initial=initial,next=render(dict(k8='accept')))
 a=dict(k13='accept')
 assert render(dict(a,k9='wait'))==render(a)
 b=dict(a,k7='accept',k151='accept')
 c=dict(b,k9='undo',k11='accept')
 d=dict(c,k152='undo',k127='undo',k16='undo')
 return dict(doc=doc,initial=initial,a=render(a),b=render(b),c=render(c),d=render(d))
print(json.dumps(dict(regular=fixture(False),bridge=fixture(True))))
`],{cwd:root,env:runtimeEnv(),encoding:'utf8'}))

const task=f=>({id:'job',rev:1,phase:'ready',edits:f.initial.edits,
 picks:Object.fromEntries(f.initial.edits.map(e=>[e.key,'wait'])),pickRev:1})
const item=(job,key)=>job.edits.find(e=>e.key===key)
const anchors=(doc,job)=>{
 for(const e of job.edits){
  const {start,end}=e.block,rows=doc.text.split('\n')
  assert(start>=0&&start<=end&&end<=rows.length)
  const prefix=Math.min(doc.text.length,rows.slice(0,start).reduce((n,r)=>n+r.length+1,0))
  const block=rows.slice(start,end).join('\n')
  assert.equal(e.offset,prefix+Array.from(block).slice(0,e.position).join('').length)
  assert(doc.text.startsWith(e.draft,e.offset))
 }
}

let job=task(regular),doc=regular.doc
const original=doc.text
assert.deepEqual(item(job,'k7').block,{start:6,end:8})
assert.deepEqual(item(job,'k9').block,{start:9,end:9})
assert.deepEqual(item(job,'k16').block,{start:14,end:15})
assert.equal(item(job,'k127').offset,doc.text.length)
anchors(doc,job)
const updated=text=>({...doc,text,rev:doc.rev+1})
const unrelated=updated('手写𠮷'+original)
const note=continueReview(job,doc,updated(original.replace('上一段','另一个段落')))
assert.deepEqual(note.skipped,[7])
assert.deepEqual(continueReview(job,doc,updated(original.replace('改乙','新乙'))).skipped,[15])
assert.deepEqual(continueReview(job,doc,updated(original.replace('第8段','第8段新增内容'))).skipped,[9])
assert.equal(continueReview(job,doc,updated(original+'\n多一行')).phase,'failed')
const legacy={...job,edits:job.edits.map(({block,...e})=>e)}
assert.equal(continueReview(legacy,doc,unrelated).phase,'failed')
assert.equal(compose(job,doc,regular.a,{k13:'accept'}).candidate.text,original.replace('改第13段。','选𠮷k13。'))
job=continueReview(job,doc,unrelated)
doc=unrelated
assert.deepEqual(job.skipped,[])
anchors(doc,job)
for(const bad of [{start:7,end:8},{start:6,end:999},{start:6,end:-1},null]){
 const candidate=structuredClone(regular.b)
 item(candidate,'k7').block=bad
 assert.throws(()=>compose(job,doc,candidate,{k7:'accept',k151:'accept',k13:'accept'}))
}
console.log('PASS detached note, deleted row vs empty row, EOF, UTF-16 offsets, ambiguous and invalid layouts')

function publish(result,choices,expected){
 const {candidate,rest,picks}=compose(job,doc,result,choices)
 assert.equal(candidate.text,expected)
 assert.equal(candidate.baseline.split('\n').length,127)
 assert.deepEqual(rest.map(e=>e.key),job.edits.filter(e=>!Object.hasOwn(choices,e.key)).map(e=>e.key))
 assert.deepEqual(picks,Object.fromEntries(rest.map(e=>[e.key,'wait'])))
 doc={...doc,rev:doc.rev+1,text:candidate.text,baseline:candidate.baseline,englishJob:'next'+doc.rev}
 job={...job,rev:doc.rev,edits:rest,picks}
 anchors(doc,job)
}
publish(regular.a,{k13:'accept'},doc.text.replace('改第13段。','选𠮷k13。'))
assert.equal(item(job,'k9').block.start,9)
const local=updated(doc.text.replace('选𠮷k13。','本地再次编辑。'))
job=continueReview(job,doc,local)
doc=local
publish(regular.b,{k7:'accept',k151:'accept'},doc.text
 .replace('第7段。\n𠮷（修改上一段）','选𠮷k7。').replace('改甲。','选𠮷k151。'))
assert.equal(item(job,'k9').block.start,8)
publish(regular.c,{k9:'undo',k11:'accept'},doc.text.replace('第8段。\n第10段。','第8段。\n第9段。\n第10段。\n'))
assert.equal(doc.baseline.split('\n')[10],'')
assert.equal(doc.baseline.split('\n')[8],'第9段。')
publish(regular.d,{k152:'undo',k16:'undo',k127:'undo'},doc.text.replace('改乙。\n\n','乙句。\n第16段。\n')+'\n第127段。')
assert.equal(job.edits.length,0)
assert.equal(doc.text.split('\n').length,127)
assert.equal(doc.text,doc.baseline.replace('选𠮷k13。','本地再次编辑。').replace('第1段。','手写𠮷第1段。'))
console.log('PASS four partial adoptions preserve unrelated edits, detached rows, deletion decisions and remaining anchors')

const chat=task(bridge)
assert.deepEqual(item(chat,'k8').block,{start:8,end:9})
const live={...bridge.doc,rev:2,text:bridge.doc.text+'尾注'}
const carried=continueReview(chat,bridge.doc,live)
assert.deepEqual(carried.skipped,[])
const approved=compose(carried,live,bridge.next,{k8:'accept'})
assert.equal(approved.candidate.text,live.text.replace('第8段。','选𠮷k8。'))
anchors(approved.candidate,{edits:approved.rest})
console.log('PASS conversation draftRow differs from paragraph id despite unchanged total row count')
