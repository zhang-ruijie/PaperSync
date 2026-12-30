"""Browser folder and ZIP inputs, using only temporary, synthetic data."""
import base64
import io
import json
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import library_files as lib

MAIN = br"""\documentclass{article}
\begin{document}
\input{sub/intro}
\end{document}"""
INTRO = b'% \\documentclass{article}\n\\section{Intro}\nHello.'


def file(name, raw=MAIN):
    return {'path': name, 'data': base64.b64encode(raw).decode('ascii')}


def archive(entries):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for name, data in entries:
            z.writestr(name, data)
    return file('source.zip', buf.getvalue())


class UploadTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.incoming = self.base/'upload.json'
        self.target = self.base/'sources'

    def write(self, *files):
        self.incoming.write_bytes(json.dumps({'files': files}, ensure_ascii=False).encode())

    def cli(self):
        return subprocess.run(
            [sys.executable, '-X', 'utf8', '-B', str(ROOT/'library_files.py'),
             str(self.incoming), str(self.target)], capture_output=True, encoding='utf-8',
            cwd=self.base, timeout=10)

    def reject(self, *files):
        self.write(*files)
        with self.assertRaises((OSError, ValueError, zipfile.BadZipFile)):
            lib.unpack(self.incoming, self.target)
        self.assertFalse(self.target.exists())
        self.assertEqual(list(self.base.iterdir()), [self.incoming])

    def test_folder(self):
        self.write(file('文章/chapter.tex', INTRO), file('文章/main.tex'), file('文章/alt.tex'),
                   file('文章/figures/f.png', b'\x89PNG'), file('文章/.DS_Store', b'ignored'))
        p = self.cli()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(json.loads(p.stdout), {'mains': ['文章/main.tex', '文章/alt.tex']})
        self.assertEqual((self.target/'文章/figures/f.png').read_bytes(), b'\x89PNG')
        self.assertFalse((self.target/'文章/.DS_Store').exists())
        # Retrying into an existing destination must leave its files untouched.
        self.write(file('文章/main.tex', b'changed'))
        self.assertNotEqual(self.cli().returncode, 0)
        self.assertEqual((self.target/'文章/main.tex').read_bytes(), MAIN)

    def test_zip(self):
        self.write(archive([('My paper/', b''), ('__MACOSX/._meta', b'ignored'),
                            ('My paper/paper.tex', MAIN), ('My paper/sub/intro.tex', INTRO)]))
        result = lib.unpack(self.incoming, self.target)
        self.assertEqual(result, {'mains': ['My paper/paper.tex']})
        self.assertFalse((self.target/'__MACOSX').exists())
        self.assertEqual((self.target/'My paper/sub/intro.tex').read_bytes(), INTRO)

    def test_paths_and_aliases(self):
        for name in ('../escape.tex', 'a/../../escape.tex', '/tmp/escape.tex', 'C:/doc.tex',
                     r'..\escape.tex', 'a//b.tex', 'a/./b.tex', 'CON.tex', 'aux /b.tex',
                     'sub/f:meta.tex', 'doc.tex ', 'main.tex', 'MAIN.tex'):
            with self.subTest(name=name):
                self.reject(file('main.tex'), file(name))
        self.reject(file('é/main.tex'), file('e\u0301/main.tex'))
        self.reject(file('sub'), file('sub/main.tex'))
        self.reject(file('sub/a.tex'), file('sub'))
        self.reject(archive([('main.tex', MAIN), ('../escape.tex', b'')]))
        self.reject(archive([('main.tex', MAIN), ('MAIN.tex', MAIN)]))

    def test_links_and_limits(self):
        link = zipfile.ZipInfo('link')
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        self.reject(archive([('main.tex', MAIN), (link, b'../dest')]))
        with patch.object(lib, 'FILE_LIMIT', 1):
            self.reject(file('main.tex'), file('intro.tex', INTRO))
            self.reject(archive([('main.tex', MAIN), ('intro.tex', INTRO)]))
        with patch.object(lib, 'UPLOAD_LIMIT', len(MAIN)):
            self.reject(file('main.tex'), file('blob', b'x'))
        with patch.object(lib, 'EXPANDED_LIMIT', len(MAIN)+10):
            self.reject(archive([('main.tex', MAIN), ('data', b'0'*10000)]))

    def test_invalid(self):
        self.reject({'path': 'main.tex', 'data': '%%%'})
        self.reject(file('bad.zip', b'invalid'))
        self.reject(file('article.tex', INTRO))
        self.reject(file('article.tex', b'\\\\documentclass{article}'))
        self.reject(file('section.tex', b'\\section{A}'))
        p = self.cli()
        self.assertNotEqual(p.returncode, 0)
        self.assertIn('主文件', p.stderr)
        self.assertNotIn('Traceback', p.stderr)


if __name__ == '__main__':
    unittest.main()
