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
from english_locations import (aligned, anchors, match, normalize, sentences,
                               source_glyphs, visible_source)
from sync import mapping, original_line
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

    def test_utf16_and_anchors(self):
        parts = [r"Dr. Lee's ﬁrst AI-2.5B test 🧪 scored 3.14~\cite[p. 4]{hidden}.  ",
                 r"\textbf{Q1.} Can the \emph{second} test use e.g. Fig. 3?",
                 "A conclusion is recorded here."]
        parts[1] += "\r\n"
        source = ''.join(parts)
        shown = visible_source(source)
        key, offsets = source_glyphs(shown)
        split = len(normalize(visible_source(parts[0])))
        # A page break and intervening unrelated text must not shift the
        # normalized source positions or extend any box into the gap.
        doc = key[:split] + '|insertedtext|' + key[split:]
        index = {word: i for i, word in enumerate(anchors(doc))}
        pairs = aligned(key, doc, index)
        boxes = [(int(i >= split), 3*i+1, 10, 3*i+3, 16) for i in range(len(doc))]
        data = sentences(source, shown, offsets, pairs, boxes)
        self.assertEqual([d['text'] for d in data], parts)
        self.assertEqual(data[1]['start'], len(parts[0].encode('utf-16-le'))//2)
        self.assertEqual(data[0]['boxes'], [[0, 1, 10, split*3, 16]])
        self.assertEqual(data[1]['boxes'][0][:2], [1, 3*(split+14)+1])
        self.assertLess(data[1]['boxes'][-1][3], data[2]['boxes'][0][1])
        terms = {t[0] for d in data for t in d['tokens']}
        self.assertTrue({'first','AI-2.5B','3.14','Q1','second'} <= terms)
        self.assertFalse({'hidden','cite','textbf','emph'} & terms)

    def check_details(self, source, pdf, hits):
        raw = subprocess.check_output([sys.executable, '-B', ROOT/'english_locations.py',
                                       source, pdf, '--detail'])
        self.assertLess(len(raw), 10_000_000)
        data = json.loads(raw)
        self.assertEqual({int(k): v for k,v in data['locations'].items()}, hits)
        self.assertEqual(set(data['locations']), set(data['sentences']))
        rows = mapping(source)
        for key, group in data['sentences'].items():
            original = original_line(source, int(key), rows)
            encoded = original.encode('utf-16-le')
            end = 0
            self.check_rectangles({i: d['boxes'] for i, d in enumerate(group) if d['boxes']})
            for d in group:
                self.assertEqual(d['start'], end)
                end = d['end']
                self.assertEqual(encoded[2*d['start']:2*end].decode('utf-16-le'), d['text'])
                for term, page, x, y, r, b in d['tokens']:
                    self.assertTrue(term.strip())
                    self.assertTrue(any(p == page and left <= x < r <= right and top <= y < b <= bottom
                                        for p,left,top,right,bottom in d['boxes']))
            self.assertEqual(2*end, len(encoded))
        abstract = data['sentences']['4']
        self.assertGreater(len(abstract), 1)
        self.assertTrue(all(d['boxes'] and d['tokens'] for d in abstract))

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
            self.check_details(src, src/'main.pdf', hits)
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
                items.append(dict(items[-1], width='full'))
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
            chinese = (folder/'cn/cn.tex').read_text(encoding='utf-8')
            english = '\n'.join(p.read_text(encoding='utf-8') for p in (candidate/'sections').glob('*.tex'))
            for kind in ('figure', 'table'):
                for tex in (chinese, english):
                    for suffix, number in (('', 1), ('*', 2)):
                        env = '{' + kind + suffix + '}'
                        block = tex.split(r'\begin' + env, 1)[1].split(r'\end' + env, 1)[0]
                        self.assertIn(f'figures/{kind}-{number}.pdf', block)
            self.assertEqual(len(info['sections']), 3)
            self.assertEqual(set(info['extraSections']), {extra['id']})


if __name__ == '__main__':
    unittest.main()
