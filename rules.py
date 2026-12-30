import json,re,sys
from pathlib import Path
def rules(text,items):
 if not isinstance(items,list) or len(items)>150:raise ValueError('请提供 1 至 150 条规则')
 hits=[];used=[]
 for n,r in enumerate(items):
  a,b=r['old'],r['new'];kind=r.get('kind','术语')
  if not isinstance(a,str) or not isinstance(b,str) or not a.strip() or a==b or any(x in a+b for x in '\n\r\0'):raise ValueError('请检查第 %d 条规则'%(n+1))
  for match in re.finditer(re.escape(a),text):
   x,y=match.span()
   if 'offset' in r and r['offset']!=x:continue
   if any(x<hi and lo<y for lo,hi in used):raise ValueError('规则命中同一处，请合并重叠替换')
   used.append((x,y))
   hits.append(dict(id=len(hits),rule=n,old=a,new=b,kind=kind,offset=x,context=text[max(0,x-20):x],suffix=text[y:y+20],line=text[:x].count('\n')+1))
   if len(hits)>3000:raise ValueError('匹配过多，请缩小范围')
 if not hits:raise ValueError('未找到匹配项')
 return sorted(hits,key=lambda h:h['offset'])
if __name__=='__main__':
 root=Path(__file__).resolve().parent
 d=json.loads((root/'paper.json').read_text(encoding='utf-8'))
 items=json.load(sys.stdin)
 if len(sys.argv)>1 and str(d["rev"])!=sys.argv[1]:sys.exit("草稿已更新，请重新读取")
 batch={'rev':d['rev'],'items':items,'hits':rules(d['text'],items)}
 p=root/'batch.json';tmp=p.with_suffix('.tmp')
 tmp.write_text(json.dumps(batch,ensure_ascii=False),encoding='utf-8');tmp.replace(p)
 print(len(batch['hits']))
