import difflib,json,sys
def edits(a,b):
 return [(i,j,b[k:l]) for op,i,j,k,l in difflib.SequenceMatcher(None,a,b,autojunk=False).get_opcodes() if op!='equal']
def merge(a,b,c):
 if b==c or a==c:return b
 if b==a:return c
 runs=edits(a,b)
 for i,j,x in edits(a,c):
  if (i,j,x) in runs:continue
  for k,(s,e,y) in enumerate(runs):
   # A zero-width insertion strictly inside a deletion is also an overlap.
   if i==s or (s<i<e) or (i<s<j):
    if isinstance(a,list) and i==s and j==e==i+1 and len(x)==len(y)==1 and len(a[i])<3000:
     runs[k]=(i,j,[merge(a[i],y[0],x[0])]);break
    raise ValueError
  else:runs.append((i,j,x))
 for i,j,x in sorted(runs,reverse=True):a=a[:i]+x+a[j:]
 return a
if __name__=='__main__':
 try:print(json.dumps('\n'.join(merge(*(x.split('\n') for x in json.load(sys.stdin)))),ensure_ascii=False))
 except ValueError:print('null')
