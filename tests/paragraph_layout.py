from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import sync

with TemporaryDirectory() as tmp:
    root=Path(tmp)
    (root/'front.tex').write_text('One.\n\nTwo.\n\nThree.\n',encoding='utf8')
    sync.dump(root/'mapping.json',dict(rows=[
        dict(kind='paragraph',file='front.tex',line=n) for n in (1,3,5)]))
    with patch.multiple(sync,template=root,m=sync.mapping(root),job=root):
        doc=dict(baseline='甲。\n乙。\n丙。',text='甲。乙。\n丙。')
        change,=sync.prepare(doc)
        assert change['english']=='One. Two.' and change['layout']['rows']==2
        change,=sync.prepare(dict(baseline=doc['baseline'],text='甲。\n乙。\n丙\n丁。'))
        assert change['layout']['paragraphs']==2
        sync.remap(root,{1:(2,['One. Two.']),3:(1,['Three.','Four.'])})
        rows=sync.mapping(root)
        assert [sync.original_line(root,i,rows) for i in rows]==['One. Two.','Three.','Four.']
