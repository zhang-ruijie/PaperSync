"""Only known inline markup may reach XeLaTeX in the Chinese preview."""
from importlib.util import find_spec
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from compile import build
from inline_tex import render_inline
from latex_import import visible
from sections import plain_tex
from texbuild import xelatex

FORMULA = r'$\frac{\alpha_{i+1}}{\sqrt{x^2+y^2}} \leq \beta$'
OTHER = r'\(x_i^2 = \sum_{j=1}^{n} y_j\)'
INVALID = [r'$\input{foo}$', r'$x^^41$', r'$x^$', r'$\frac{1}$', r'$x^2^3$',
           r'$x_1_2$', r'$x%$', r'$\write18{x}$', r'$\unknown$', r'$x}$',
           r'$\csname abc\endcsname$', r'$\alphaOther$', r'$x&y$', '$$x$$',
           r'\textbf{\input}', r'\emph{^^7b}', r'\(x^{2\)', r'\(\def\x\)',
           '$' + '{'*30 + '1' + '}'*30 + '$']


class Inline(unittest.TestCase):
    def test_formula(self):
        self.assertEqual(render_inline(FORMULA), r'\('+FORMULA[1:-1]+r'\)')
        self.assertEqual(render_inline(OTHER), OTHER)
        self.assertEqual(render_inline(r'\textbf{A & B}'), r'\textbf{A \& B}')
        self.assertEqual(render_inline(r'\emph{强调}'), r'\emph{强调}')
        sample = 'A '+FORMULA+' and '+OTHER+r' \textbf{bold}.'
        self.assertEqual(visible(sample), sample)

    def test_literal(self):
        for text in INVALID:
            with self.subTest(text=text):
                self.assertEqual(render_inline(text),plain_tex(text))

    @unittest.skipUnless(shutil.which(xelatex()) and find_spec('pypdfium2') and find_spec('PIL'),
                         'XeLaTeX and preview dependencies required')
    def test_compile(self):
        with tempfile.TemporaryDirectory() as td:
            src = Path(td)
            (src/'mapping.json').write_bytes(json.dumps({'sections':1}).encode())
            draft = '\n'.join(['标题','作者','摘要',FORMULA,'关键词','一　引言',OTHER,
                               r'\emph{强调}与\textbf{加粗}',*INVALID])
            build(draft,src,src/'out',[])
            self.assertTrue((src/'out/cn.pdf').exists())
            tex = (src/'out/cn.tex').read_text(encoding='utf-8')
            self.assertIn(render_inline(FORMULA),tex)
            self.assertNotIn(r'\input{foo}',tex)
            self.assertNotIn('^^',tex)


if __name__=='__main__':
    unittest.main()
