import pypdfium2 as pdf,sys,json,unicodedata as u
from pathlib import Path
def norm(c):
 return u.normalize('NFKC',c).lower() if not c.isspace() else ''
def locate(folder):
 text=(folder/'text.txt').read_text(encoding='utf-8')
 doc=pdf.PdfDocument(folder/'cn.pdf')
 source=[];offset=0
 for c in text:
  source.extend((v,offset) for v in norm(c))
  offset+=1+(ord(c)>65535)
 seq=''.join(v for v,_ in source)
 pages=[];chars=[]
 for i in range(len(doc)):
  page=doc[i];tp=page.get_textpage();w,h=page.get_size();pages.append([])
  for j in range(tp.count_chars()):
   s=norm(chr(pdf.raw.FPDFText_GetUnicode(tp,j)))
   if not s:continue
   x,y,r,t=tp.get_charbox(j)
   if not 30<h-y<h-25:continue
   chars.extend((c,i,round((x+r)/2,2),round(h-(y+t)/2,2)) for c in s)
  tp.close();page.close()
 doc.close()
 string=''.join(c[0] for c in chars)
 matches={}
 for size in (14,8,5,3,2):
  keys={}
  for i in range(len(seq)-size+1):
   k=seq[i:i+size];keys[k]=i if k not in keys else None
  for i in range(len(string)-size+1):
   if i in matches and i+size-1 in matches:continue
   st=keys.get(string[i:i+size])
   if st is None:continue
   if size<5 and not any(matches.get(i+j)==st+j for j in range(-1,size+1)):continue
   for j in range(size):matches.setdefault(i+j,st+j)
 for i,(c,p,x,y) in enumerate(chars):
  if i in matches:pages[p].append([x,y,source[matches[i]][1]])
 return pages
if __name__=='__main__':
 print(json.dumps(locate(Path(sys.argv[1])),separators=(',',':')))
