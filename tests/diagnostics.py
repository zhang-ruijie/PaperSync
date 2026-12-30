"""Chinese preview diagnostics, only writing temporary candidate files."""
import json
import os
from pathlib import Path
import subprocess
import shutil
from importlib.util import find_spec
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from diagnostics import preflight, tex_error
from texbuild import xelatex
from project import generate


class Diagnostics(unittest.TestCase):
    def test_preflight(self):
        lines = ['标题', '作者', '摘 要：', '正文', '关键词　测试']
        problem = preflight(lines)
        self.assertEqual(problem['row'], 3)
        self.assertEqual(problem['fix'], {'before': '摘 要：', 'after': '摘要'})
        lines[2] = '摘要'
        self.assertIsNone(preflight(lines))
        self.assertEqual(preflight(lines + ['关键词'])['row'], 6)
        self.assertEqual(preflight(lines + ['测试\x00'])['row'], 6)
        self.assertNotIn('fix', preflight(lines[:2] + lines[3:]))
        self.assertNotIn('fix', preflight(lines[:4]))
        lines[4] = ' 关 键词　测试'
        self.assertEqual(preflight(lines)['fix']['after'], '关键词　测试')

    def test_log(self):
        error = tex_error('./cn.tex:123: Undefined control sequence.\nl.123 SECRET', {123: 7})
        self.assertEqual((error['code'], error['row']), ('tex', 7))
        self.assertNotIn('SECRET', str(error))
        self.assertNotIn('row', tex_error('./other.tex:123: Undefined control sequence.', {123: 7}))
        self.assertEqual(tex_error('! Package fontspec Error: test', {})['code'], 'font')
        self.assertEqual(tex_error("! LaTeX Error: File 'foo.sty' not found", {})['code'], 'package')

    def compile(self, text, out, source):
        return subprocess.run(
            [sys.executable, '-B', ROOT/'compile.py'], input=text.encode(), capture_output=True,
            env=dict(os.environ, PYTHONUTF8='1', PAPER_OUT=str(out), PAPER_EN=str(source), PAPER_SECTIONS='[]'),
            timeout=150)

    def test_candidate(self):
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp)
            source = out/'template'
            sample = generate(json.loads((ROOT/'examples/reading.json').read_bytes()), ROOT, source)
            draft = sample.replace('\n摘要\n', '\n摘要：\n', 1)
            bad = self.compile(draft, out/'bad', source)
            self.assertNotEqual(bad.returncode, 0)
            error = json.loads((out/'bad'/'diagnostic.json').read_text(encoding='utf-8'))
            self.assertEqual(error['code'], 'marker')
            self.assertFalse((out/'bad'/'cn.pdf').exists())
            if not (shutil.which(xelatex()) and find_spec('pypdfium2') and find_spec('PIL')):
                return
            lines = draft.split('\n')
            lines[error['row']-1] = error['fix']['after']
            corrected = '\n'.join(lines)
            self.assertEqual(corrected, sample)
            result = self.compile(corrected, out/'ok', source)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue((out/'ok'/'cn.pdf').exists())
            self.assertEqual((out/'ok'/'text.txt').read_text(encoding='utf-8'), corrected)


if __name__ == '__main__':
    unittest.main()
