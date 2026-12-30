"""Listing parser tests. No project, file discovery or TeX engine required."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from listing_assets import listing_assets


WRAPPER = r'\newcommand{\snippet}[2]{' + '\x01'*7 + r'''
  \textbf{#1}
  \lstinputlisting[style=test,caption={#1}]{folder/#2.txt}
}
'''


class ListingAssets(unittest.TestCase):
    def test_direct(self):
        text = r'\lstinputlisting[style=test]{folder/name.txt} \lstinputlisting {two.txt}'
        self.assertEqual(listing_assets(text+text), ['folder/name.txt','two.txt'])
        self.assertEqual(listing_assets(r'\\lstinputlisting{ignored.txt}'), [])

    def test_local_wrapper(self):
        self.assertEqual(listing_assets(WRAPPER), [])
        text = WRAPPER + r'\snippet{Nested {title}}{one} \lstinputlisting{a.txt} \snippet{Two}{two}'
        self.assertEqual(listing_assets(text), ['folder/one.txt','a.txt','folder/two.txt'])
        self.assertEqual(listing_assets(
            r'\newcommand{\code}[1]{\lstinputlisting{#1}} \code{a/b.txt}'),['a/b.txt'])

    def test_paths(self):
        for bad in ('../bad.txt', '/bad.txt', '.git/bad.txt', 'x/../bad.txt', 'C:/bad.txt',
                    'x/*.txt', r'folder\bad.txt', 'unsafe.py', 'NUL.txt', r'\name.txt', '#2.txt'):
            with self.subTest(path=bad), self.assertRaises(ValueError):
                listing_assets(r'\lstinputlisting{'+bad+'}')
        for bad in ('../escape', '/escape', r'\jobname', 'a/../b', '#1', '*', 'x{y}', ''):
            with self.subTest(arg=bad), self.assertRaises(ValueError):
                listing_assets(WRAPPER+r'\snippet{title}{'+bad+'}')

    def test_dynamic(self):
        for text in (r'\lstinputlisting\myfile',r'\lstinputlisting{unclosed.txt',
                     r'\lstinputlisting[mathescape=true]{a.txt}',
                     WRAPPER.replace('#2.txt','#3.txt'),WRAPPER.replace('#2.txt','#1#2.txt'),
                     WRAPPER+r'\snippet{title}',WRAPPER.replace('#2.txt',r'\prefix#2.txt')):
            with self.subTest(text=text), self.assertRaises(ValueError):
                listing_assets(text)


if __name__ == '__main__':
    unittest.main()
