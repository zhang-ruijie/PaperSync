import hashlib,json,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from sync import reviewed_markup,place_figure,mapping
from boundaries import validate

class RevisionTests(unittest.TestCase):
 def test_authorized_math(self):
  old=r'Here $t_j^M$ denotes token $j$ of $M$.'
  with self.assertRaises(ValueError):reviewed_markup(old,'')
  reviewed_markup(old,'',delete=True)
  reviewed_markup(r'Use $x$.',r'Use $\frac{x}{y}$.',math=True)
  for tex in [r'\input{x}',r'\write18{foo}',r'\cite{abc}',r'\ref{a}',r'\label{b}',r'\includegraphics{a}',r'\def\x{1}',r'\begin{equation}',r'\end{document}']:
   with self.assertRaises(ValueError):reviewed_markup(old+tex,'',delete=True)
   with self.assertRaises(ValueError):reviewed_markup('$a$','$'+tex+'$',math=True)
  with self.assertRaises(ValueError):reviewed_markup(r'$x$\cite{a}',r'$y$\cite{b}',math=True)

 def test_figure(self):
  with tempfile.TemporaryDirectory() as tmp:
   p=Path(tmp)
   cap=r'\caption{A $t$}'
   tex='\\begin{figure}[!htbp]\n'+cap+'\n\\end{figure}\nLater'
   name='paper.tex'
   (p/name).write_bytes(tex.encode())
   rows=[dict(kind=kind,file=name,start=tex.index(t),end=tex.index(t)+len(t),line=line) for t,kind,line in [(cap,'caption',2),('Later','paragraph',4)]]
   (p/'mapping.json').write_text(json.dumps(dict(format='latex',sourceHashes={name:hashlib.sha256(tex.encode()).hexdigest()},rows=rows)))
   place_figure(p,1,'图 2 标题','bottom')
   self.assertEqual((p/name).read_bytes().decode(),tex.replace('[!htbp]','[!b]'))
   self.assertEqual(mapping(p).get_text(2),'Later')
   with self.assertRaises(ValueError):place_figure(p,2,'图 2 标题','top')
   self.assertEqual(mapping(p).get_text(1),cap)

 def test_gap(self):
  old='甲中间乙'
  scope=dict(selection=dict(lang='zh',parts=[dict(row=0,id=1,start=0,end=4,text=old,segments=[dict(start=0,end=1),dict(start=3,end=4)])]))
  c=dict(id=1,draftRow=0,before=old,after=old,english='A',sentences=['A'])
  part=dict(key='a',span=[0,1,0,1],start=0,end=1,alternatives=[],english='B',chinese='丙中间丁')
  validate(scope,c,[part])
  with self.assertRaises(ValueError):validate(scope,c,[dict(part,chinese='丙改动丁')])

if __name__=='__main__':unittest.main()
