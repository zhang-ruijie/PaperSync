"""Exercise the importer and native source round trip on synthetic data only."""
from importlib.util import find_spec
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from latex_import import Article, layout, initialize, unsupported, distribution_copy
from latex_source import splice, logical
import sync
from intent import resolve
from protocol import normalize
from texbuild import xelatex
from compile import build


MAIN = r"""\documentclass[twocolumn]{article}
\title{A small {study}}
\author{A. Writer}
\date{}
\begin{document}
\maketitle
\begin{abstract}
A simple
abstract.
\end{abstract}
% \input{not-a-dependency}
\input{sections/intro}
\include{sections/results}
\begin{thebibliography}{9}
\bibitem{ref} A. Writer.
\end{thebibliography}
\end{document}
"""
INTRO = r"""\section{Introduction}\label{sec:intro}
The first
    paragraph cites~\cite{ref} with $x=3$. % leave this alone

\begin{equation}
\alpha=7
\end{equation}
This paragraph stays byte-identical.
"""
RESULTS = r"""\section{Results}
\subsection{Checks}
Here is a result.
"""
ZH = ['小型研究','作者','一个简单的摘要。','引言','第一段。','这一段保持不变。',
      '结果','检查','这里有一条结果。']


class ImportTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.src = self.root/'论文 source'
        (self.src/'sections').mkdir(parents=True)
        self.main = self.src/'paper.tex'
        self.main.write_bytes(MAIN.encode())
        self.intro = self.src/'sections/intro.tex'
        self.intro.write_bytes(INTRO.replace('\n','\r\n').encode())
        (self.src/'sections/results.tex').write_bytes(RESULTS.encode())
        (self.src/'other.tex').write_bytes(b'not a dependency')
        (self.src/'other.txt').write_bytes(b'not a dependency')
        self.zh = self.root/'translation.json'
        pairs = Article(self.main).inspect()
        self.assertEqual(len(pairs),len(ZH))
        for row, value in zip(pairs, ZH):
            row['zh'] = value
        self.zh.write_bytes(json.dumps(pairs).encode())

    def test_inspect_and_pair(self):
        a = Article(self.main)
        self.assertEqual(set(a.files),{'main.tex','sections/intro.tex','sections/results.tex'})
        self.assertEqual(a.inspect()[2],dict(kind='abstract',en='A simple abstract.',zh=''))
        self.assertIn(r'paragraph cites~\cite{ref} with $x=3$.',a.inspect()[4]['en'])
        info, fallback = layout(a)
        self.assertFalse(info['translated'])
        self.assertIn('一　Introduction',fallback)
        mapped, text = layout(a,self.zh)
        self.assertTrue(mapped['translated'])
        self.assertEqual(mapped['sections'],2)
        self.assertEqual(text.splitlines()[:7],['小型研究','作者','摘要','一个简单的摘要。','关键词','一　引言','第一段。'])
        txt = self.root/'translated.txt'
        txt.write_bytes('\n'.join(ZH).encode())
        self.assertEqual(layout(a,txt)[1],text)
        paired = self.src/'translated.tex'
        paired.write_bytes(MAIN.replace('A small {study}', '标题').encode())
        self.assertTrue(layout(a,paired)[1].startswith('标题\n'))
        self.zh.write_bytes(self.zh.read_bytes().replace(b'Introduction',b'Stale'))
        with self.assertRaises(ValueError):
            layout(a,self.zh)

    def test_opaque_blocks_and_wraps(self):
        text = r"""\begin{itemize}
\item One
\begin{itemize}\item Nested\end{itemize}
\item Last
\end{itemize}
\begin{figure}\input{drawing}\end{figure}
"""
        (self.src/'drawing.tex').write_bytes(b'Keep this figure only in English.')
        self.intro.write_bytes((INTRO + text).encode())
        article = Article(self.main)
        self.assertIn('drawing.tex',article.files)
        self.assertEqual(len(article.inspect()),len(ZH))
        raw = 'First word.' + '\r\n  Another sentence in a long paragraph.'*20
        self.assertEqual(splice(raw, logical(raw).replace('First','Second')),raw.replace('First','Second'))
        raw = 'Original % annotation\r\n  paragraph and 50\\% accuracy.'
        self.assertEqual(logical(raw),'Original paragraph and 50\\% accuracy.')
        self.assertEqual(splice(raw,logical(raw).replace('Original','New')),raw.replace('Original','New'))
        with self.assertRaises(ValueError):
            splice(raw,'Rewrite.')

    def test_appendix_and_assets(self):
        main=MAIN.replace(r'\end{document}',r'\appendices\input{supplement}\end{document}')
        self.main.write_bytes(main.encode())
        supplement = r"""\section{Code}
\newcommand{\snippet}[2]{%
 \textbf{#1}
 \lstinputlisting[style=example]{samples/#2.txt}}
\snippet{Input}{one}
"""
        (self.src/'supplement.tex').write_bytes(supplement.encode())
        folder = self.src/'samples'
        folder.mkdir()
        (folder/'one.txt').write_bytes(b'fixture')
        (folder/'two.txt').write_bytes(b'private')
        article=Article(self.main)
        self.assertIn('samples/one.txt',article.files)
        self.assertNotIn('samples/two.txt',article.files)
        self.assertEqual(len(article.rows),len(ZH))
        self.assertFalse(unsupported('main.bbl',r'\csname url@samestyle\endcsname',b''))
        self.assertTrue(unsupported('main.bbl',r'\csname openout\endcsname',b''))
        self.assertTrue(unsupported('main.tex',r'\csname url@samestyle\endcsname',b''))

    def test_bundled_class(self):
        installed=self.root/'texmf'
        installed.mkdir()
        src=installed/'example.cls'
        raw=br'\csname helper\endcsname'
        src.write_bytes(raw)
        def lookup(args,**_):
            return str(installed if args[1].startswith('-var') else src)
        with patch('latex_import.shutil.which',return_value='kpsewhich'), \
                patch('latex_import.subprocess.check_output',side_effect=lookup):
            self.assertTrue(distribution_copy('example.cls',raw))
            self.assertFalse(distribution_copy('example.cls',raw+b'!'))
            self.assertFalse(distribution_copy('example.tex',raw))
            src=self.root/'example.cls'
            src.write_bytes(raw)
            self.assertFalse(distribution_copy('example.cls',raw))

    @unittest.skipUnless(shutil.which('pdflatex') and find_spec('pypdfium2') and find_spec('PIL'),
                         'pdfLaTeX and preview libraries required')
    def test_pdftex(self):
        initialize(self.main,self.zh,self.root,engine='pdflatex')
        src=self.root/'template'
        self.assertEqual(sync.mapping(src).info['engine'],'pdflatex')
        self.assertTrue((src/'main.pdf').is_file())

    def test_reject_unsafe(self):
        for expr in (r'\input{../bad}',r'\input{/tmp/abs}',r'\input{\dynamic}',
                     r'\input{paper}',r'\write18{x}',r'\input{C:/bad.tex}',
                     r'\input{file.txt}',r'\openin0=other.txt',r'\includegraphics{../file}'):
            self.main.write_bytes(MAIN.replace(r'\input{sections/intro}',expr).encode())
            with self.subTest(expr=expr), self.assertRaises((ValueError,OSError)):
                Article(self.main)
        try:
            (self.src/'linked.tex').symlink_to(self.intro)
        except OSError:
            return
        self.main.write_bytes(MAIN.replace('sections/intro','linked').encode())
        with self.assertRaises(ValueError):
            Article(self.main)

    def test_roundtrip(self):
        with patch('latex_import.build_copy'):
            initialize(self.main,self.zh,self.root)
        source = self.root/'template'
        self.assertEqual((source/'main.tex').read_bytes(),self.main.read_bytes())
        self.assertFalse((source/'other.tex').exists())
        rows = sync.mapping(source)
        self.assertEqual(sync.original_line(source,7,rows),Article(self.main).inspect()[4]['en'])
        target = self.root/'target'
        shutil.copytree(source,target)
        rows.patch_copy(target,{7:'This is a much longer replacement.',8:'Updated.'})
        after = sync.mapping(target)
        self.assertEqual(sync.original_line(target,8,after),'Updated.')
        self.assertEqual(sync.original_line(target,7,after),'This is a much longer replacement.')
        self.assertEqual((target/'main.tex').read_bytes(),self.main.read_bytes())
        (target/'main.tex').write_bytes(b'externally modified')
        with self.assertRaises(ValueError):
            sync.mapping(target)
        for old in (r'\citep[see]{a}',r'$x=3$',r'\(x=3\)'):
            with self.assertRaises(ValueError):
                sync.check_markup(old,old.replace('a','b').replace('3','4'))

    @unittest.skipUnless(shutil.which(xelatex()) and find_spec('pypdfium2') and find_spec('PIL'),
                         'XeLaTeX and preview libraries required')
    def test_real_compile_and_sync(self):
        initialize(self.main,self.zh,self.root)
        source = self.root/'template'
        self.assertTrue((source/'main.pdf').is_file())
        self.assertFalse((source/'main.log').exists())
        original = (self.root/'sample.txt').read_text(encoding='utf-8')
        draft = original.replace('第一段。','修改后的第一段。')
        job = self.root/'job'
        job.mkdir()
        with patch.multiple(sync,template=source,m=sync.mapping(source),job=job), \
                patch.object(sys,'argv',['sync.py','apply']):
            changes = sync.prepare(dict(text=draft,baseline=original,rev=0))
            self.assertEqual([c['id'] for c in changes],[7])
            tasks = [dict(id=7,key='edit',action='edit',old='*',draft='*',source='*',goal='test')]
            new = changes[0]['english'].replace('first','revised first')
            answer = dict(edits=[dict(key='edit',versions=[dict(title='test',english=new,chinese='修改后的第一段。')])])
            sync.dump(job/'reply.json',dict(edits=normalize(changes,resolve(changes,tasks,answer))))
            sync.dump(job/'changes.json',changes)
            sync.apply()
        target = job/'english'
        self.assertTrue((job/'p-01.jpg').is_file())
        self.assertEqual((target/'main.tex').read_bytes(),self.main.read_bytes())
        self.assertEqual((target/'sections/intro.tex').read_bytes(),self.intro.read_bytes().replace(b'first',b'revised first'))
        self.assertEqual((source/'sections/intro.tex').read_bytes(),self.intro.read_bytes())
        self.assertEqual(sync.original_line(target,7,sync.mapping(target)),new)
        self.assertEqual(sync.read(job/'candidate.json')['text'],draft)
        self.assertEqual(len(build(draft,target,job/'cn',[])['sections']),2)


if __name__=='__main__':
    unittest.main()
