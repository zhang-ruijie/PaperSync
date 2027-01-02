"""Synthetic submission build and native paragraph remapping."""
from pathlib import Path
import json
import os
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from latex_import import initialize
from latex_source import NativeRows

SOURCE = r"""\documentclass{article}
\title{Test}
\author{Anonymous}
\begin{document}
\maketitle
\section{Example}
First short paragraph.

Second short paragraph.

A citation \cite{example}.
\bibliographystyle{plain}
\bibliography{sample}
\end{document}
"""


class Submission(unittest.TestCase):
    @unittest.skipUnless(shutil.which('pdflatex') and shutil.which('bibtex'), 'TeX tools unavailable')
    def test_build_and_layout(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, PAPERSYNC_SUBMISSION='1'):
            root = Path(tmp)
            main = root/'main.tex'
            main.write_text(SOURCE, encoding='utf8')
            (root/'sample.bib').write_text(
                '@misc{example, title={Synthetic entry}, year={2000}}', encoding='utf8')
            initialize(main, root=root, engine='pdflatex')
            src = root/'template'
            self.assertEqual((src/'paper.pdf').read_bytes(), (src/'main.pdf').read_bytes())
            self.assertIn('example', (src/'paper.bbl').read_text())
            self.assertTrue(list(src.glob('p-*.jpg')))

            def mapped():
                return NativeRows(src, json.loads((src/'mapping.json').read_bytes()))

            rows = mapped()
            i = next(k for k in rows if rows.get_text(k).startswith('First'))
            parts = [rows.get_text(i), rows.get_text(i+1)]
            rows.patch_copy(src, {}, {i: (2, [' '.join(parts)])})
            self.assertEqual(mapped().get_text(i), ' '.join(parts))
            mapped().patch_copy(src, {}, {i: (1, parts)})
            restored = mapped()
            self.assertEqual(dict(rows), dict(restored))
            self.assertEqual([rows.get_text(k) for k in rows], [restored.get_text(k) for k in restored])


if __name__ == '__main__':
    unittest.main()
