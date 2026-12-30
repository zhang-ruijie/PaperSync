"""Run with python3 -B tests/guards.py. No paper or submissions are written."""
import json
from pathlib import Path
import sys
import unittest
import tempfile

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
from merge import merge
from intent import inputs, resolve
from protocol import normalize
from review import checked,assemble
from sync import mapping,original_line,check_markup,review_offsets
from project import generate, media_file, chinese_number

def run(after,action,old,draft,source,english,chinese,original='Alpha. Beta.',chat=False):
    c=inputs(dict(id=9,before='甲。乙。',after=after,english=original))
    if chat:c['draftRow']=8
    tasks=[dict(key='test',action=action,id=9,old=old,draft=draft,source=source,goal='test')]
    answer=dict(edits=[dict(key='test',versions=[dict(title='候选',english=english,chinese=chinese)])])
    parts=checked(c,normalize([c],resolve([c],tasks,answer))[0]['sentences'])
    return assemble(c,parts,{'test':'accept'})[1:]

class Guards(unittest.TestCase):
    def test_merge(self):
        for left,right in [('Aef','AbcXdef'),('AbcXdef','Aef')]:
            with self.assertRaises(ValueError):merge(['Abcdef'],[left],[right])
        self.assertEqual(merge(['甲乙丙丁'],['甲新乙丙丁'],['甲乙丙末']),['甲新乙丙末'])
    def test_scope(self):
        for args in [('甲。乙。不要整段改','edit','Z2','D2:D3','E1','New.','新乙。'),
                     ('甲。乙。扩写整段','rewrite','*','*','*','Alpha. Beta. Gamma.','甲。乙。丙。'),
                     ('甲。乙。改整段','rewrite','Z2','D2:D3','E2','New.','新乙。'),
                     ('甲。乙。','edit','Z1','D1','E1','New.','新甲。')]:
            with self.assertRaises(ValueError):run(*args)
    def test_insert_erase(self):
        self.assertEqual(run('甲。乙。只在最后加一句','insert','Z2+','D3','E2+','Gamma.','丙。'),('甲。乙。丙。','Alpha. Beta. Gamma.'))
        self.assertEqual(run('甲。乙。这里删掉上句','delete','Z2','D2:D3','E2','',''),('甲。','Alpha.'))
        self.assertEqual(run('甲。乙。','insert','Z1+','D1+','E1+','Gamma.','丙。',chat=True),('甲。丙。乙。','Alpha. Gamma. Beta.'))
    def test_duplicate_sentence(self):
        self.assertEqual(run('甲。新乙。','edit','Z2','D2','E2','Beta.','新乙。','Alpha. Alpha.'),('甲。新乙。','Alpha. Beta.'))
    def test_highlight(self):
        rows=[dict(id=2,position=2)]
        review_offsets([dict(id=2)],rows,['甲𠮷','𠮷乙甲'])
        self.assertEqual(rows[0]['offset'],7)
    def test_mappings(self):
        items=json.loads((root/'examples/reading.json').read_bytes())
        with tempfile.TemporaryDirectory() as td:
            src=Path(td)/'template'
            text=generate(items,root,src)
            rows=mapping(src)
            self.assertEqual(set(rows),set(range(1,len(text.splitlines())+1))-{3})
            for i in rows:
                s=original_line(src,i,rows)
                check_markup(s,s)
            self.assertTrue(original_line(src,6,rows).startswith(r'\section{'))
            info=json.loads((src/'mapping.json').read_bytes())
            info['rows'][0]['file']='../outside.tex'
            (src/'mapping.json').write_bytes(json.dumps(info).encode())
            with self.assertRaises(ValueError):mapping(src)

    def test_plain_text_import(self):
        items=json.loads((root/'examples/reading.json').read_bytes())
        items=[i for i in items if i['kind']!='keywords']
        items[0]['en']=r'50% & \input{foo}'
        with tempfile.TemporaryDirectory() as td:
            src=Path(td)/'template'
            text=generate(items,root,src)
            self.assertEqual(text.splitlines()[4],'关键词')
            self.assertIn(r'50\% \& \textbackslash{}input\{foo\}',(src/'front.tex').read_text(encoding='utf-8'))
            self.assertNotIn(5,mapping(src))
            for name in ('../file.pdf',r'c:\\file.pdf','out.tex','CON.pdf'):
                with self.assertRaises(ValueError):media_file(Path(td),name)
            self.assertEqual([chinese_number(n) for n in (1,10,11,20,99)],['一','十','十一','二十','九十九'])
    def test_tex(self):
        for change in [r'\input{test}', r'\cite{new}',r'$2$',r'\ref{b}',r'\write18{x}','a%']:
            with self.assertRaises(ValueError):check_markup('x',change)
        check_markup(r'Example \cite{old}.',r'Another example \cite{old}.')
if __name__=='__main__':unittest.main()
