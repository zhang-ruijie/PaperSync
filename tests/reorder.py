"""Synthetic native layout tests. No external project or TeX installation needed."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import sync


class Reorder(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.parts = ['One.', 'Two.', 'a=b', 'Three.', 'Last.']
        text = 'One.\nTwo.\n\\begin{equation}\n\\begin{aligned}\na=b\n\\end{aligned}\n\\end{equation}\nThree.\nLast.'
        raw = text.encode()
        (self.root/'main.tex').write_bytes(raw)
        rows = []
        for part in self.parts:
            start = text.index(part)
            rows.append(dict(kind='paragraph', file='main.tex', start=start,
                             end=start+len(part), line=1+text[:start].count('\n')))
        sync.dump(self.root/'mapping.json', dict(format='latex', rows=rows,
                  sourceHashes={'main.tex': sha256(raw).hexdigest()}))
        self.rows = sync.mapping(self.root)

    def test_reorder_merge_and_later_edit(self):
        parts = ['Three.', 'One and two.', 'a=b']
        self.rows.patch_copy(self.root, {5: 'After.'}, {1: (4, parts)}, {1: [[4], [1, 2], [3]]})
        result = sync.mapping(self.root)
        self.assertEqual([result.get_text(i) for i in result], parts+['After.'])
        text = result.files['main.tex']
        self.assertIn('\\begin{equation}\n\\begin{aligned}\na=b\n\\end{aligned}\n\\end{equation}', text)
        for i in result:
            self.assertEqual(text.splitlines()[result[i][1]-1], result.get_text(i))

    def test_reject_modified_equation_and_duplicate_rows(self):
        for order, parts in [
            ([[3], [1], [2]], ['a=c', 'One.', 'Two.']),
            ([[3], [1], [1]], ['a=b', 'One.', 'One.']),
            ([[1, 3], [2]], ['One.', 'Two.']),
        ]:
            with self.assertRaises(ValueError):
                self.rows.patch_copy(self.root, {}, {1: (3, parts)}, {1: order})
        self.assertEqual((self.root/'main.tex').read_bytes(), self.rows.files['main.tex'].encode())


if __name__ == '__main__':
    unittest.main()
