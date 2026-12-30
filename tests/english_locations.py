"""Run with the same Python runtime as locate.py (pypdfium2 required)."""
import json
from pathlib import Path
import subprocess
import tempfile
import shutil
from uuid import uuid4
from PIL import Image
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from english_locations import match, normalize
from sync import mapping
from project import initialize
from texbuild import xelatex, build_english, page_numbers
from sections import apply_sections
from compile import build


def run(source, pdf):
    raw = subprocess.check_output([sys.executable, '-B', ROOT/'english_locations.py',
                                   source, pdf])
    return {int(k): v for k, v in json.loads(raw).items()}


class Locations(unittest.TestCase):
    def test_ambiguous_and_incomplete(self):
        phrase = normalize('A signiﬁcant dif-\nference of 1.25')
        self.assertEqual(phrase, 'asignificantdifferenceof125')
        self.assertFalse(match(phrase, phrase + '|' + phrase, {}))
        self.assertFalse(match('short', 'short', {}))
        self.assertFalse(match(phrase, phrase[:16], {phrase[:16]: 0}))

    def check_rectangles(self, locations):
        seen = {}
        for key, rows in locations.items():
            self.assertTrue(rows)
            for page, x, y, r, b in rows:
                self.assertTrue(0 <= x < r <= 612 and 0 <= y < b <= 792)
                for other, l, t, right, bottom in seen.setdefault(page, []):
                    overlap = min(b, bottom)-max(y, t) > 2 and min(r, right)-max(x, l) > 2
                    self.assertFalse(overlap, (page, key, other))
                seen[page].append((key, x, y, r, b))

    @unittest.skipUnless(shutil.which(xelatex()), 'Requires XeLaTeX')
    def test_template(self):
        with tempfile.TemporaryDirectory(prefix='PaperSync demo ') as tmp:
            folder = Path(tmp)
            initialize(ROOT/'examples/reading.json', folder)
            src = folder/'template'
            hits = run(src, src/'main.pdf')
            self.assertLessEqual({4, 6, 7}, set(hits))
            self.assertLessEqual(set(hits), set(mapping(src)))
            self.check_rectangles(hits)
            with self.assertRaises(ValueError):
                initialize(ROOT/'examples/reading.json', folder)


    @unittest.skipUnless(shutil.which(xelatex()), 'Requires XeLaTeX')
    def test_media_and_new_section(self):
        with tempfile.TemporaryDirectory(prefix='PaperSync chapter ') as tmp:
            folder = Path(tmp)
            items = json.loads((ROOT/'examples/reading.json').read_bytes())
            Image.new('RGB', (360, 100), 'lightblue').save(folder/'example.pdf')
            for kind in ('figure', 'table'):
                items.append(dict(kind=kind, file='example.pdf', en='Sample caption.', zh='图表标题。'))
            path = folder/'paper-input.json'
            path.write_bytes(json.dumps(items).encode())
            initialize(path, folder)
            src = folder/'template'
            for key in ('figure-1', 'table-1'):
                self.assertTrue((src/'assets'/(key+'.png')).exists())
                self.assertTrue((src/'figures'/(key+'.pdf')).exists())
            text = (folder/'sample.txt').read_text(encoding='utf-8')
            self.assertIn('图 1　图表标题。', text)
            self.assertIn('表 1　图表标题。', text)
            extra = dict(id=str(uuid4()), title='新节', englishTitle='New section', after=2,
                         paragraphs=[dict(chinese='新增文字。',english='New paragraph.')])
            candidate = folder/'candidate'
            shutil.copytree(src, candidate)
            apply_sections(candidate, [extra])
            apply_sections(candidate, [extra])
            build_english(candidate, folder)
            self.assertEqual(len(page_numbers(candidate/'main.aux')), 4)
            info = build(text, candidate, folder/'cn', [extra])
            self.assertEqual(len(info['sections']), 3)
            self.assertEqual(set(info['extraSections']), {extra['id']})


if __name__ == '__main__':
    unittest.main()
