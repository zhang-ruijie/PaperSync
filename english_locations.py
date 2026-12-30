"""Locate mapped English source lines in an existing PDF, without running TeX."""
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
import sys
import unicodedata

import pypdfium2 as pdf
from sync import mapping, original_line


def normalize(s):
    # Expand ligatures and ignore line-end hyphens, but keep numbers in results.
    return re.sub('[^a-z0-9]', '', unicodedata.normalize('NFKC', s).lower())


def read_pdf(path):
    chars, boxes = [], []
    headings = defaultdict(list)
    with pdf.PdfDocument(path) as doc:
        for page_no in range(len(doc)):
            page = doc[page_no]
            w, h = page.get_size()
            text = page.get_textpage()
            # Use PDFium character indices throughout. Text offsets can differ.
            raw = ''.join(chr(pdf.raw.FPDFText_GetUnicode(text, j))
                          for j in range(text.count_chars()))
            # A float on the next page must not complete a word at a page break.
            chars.append('|')
            boxes.append(None)
            raw = re.sub(r'\[[0-9, –-]+\]', lambda m: ' ' * len(m[0]), raw)
            for line in re.finditer(r'[^\r\n]+', raw):
                first = len(chars)
                for j in range(line.start(), line.end()):
                    key = normalize(raw[j])
                    if not key:
                        continue
                    x, b, r, t = text.get_charbox(j)
                    chars.extend(key)
                    boxes.extend([(page_no, 612*x/w, 792*(1-t/h),
                                   612*r/w, 792*(1-b/h))] * len(key))
                heading = re.fullmatch(r'(?:[IVX]+\.|[A-Z]\.|\d+(?:\.\d+)*)\s+(.+)', line[0])
                if heading:
                    headings[normalize(heading[1])].append(range(first, len(chars)))
            text.close()
            page.close()
    return ''.join(chars), boxes, headings


WIDTH = 16


def anchors(s):
    for i in range(len(s) - WIDTH + 1):
        yield s[i:i+WIDTH]


def match(s, doc, index):
    if len(s) < WIDTH:
        return []
    pos = doc.find(s)
    if pos >= 0:
        return range(pos, pos+len(s)) if doc.find(s, pos+1) < 0 else []

    # Equations, floats at a page break and references interrupt the stream.
    # Extend unique exact matches, never highlight the intervening PDF content.
    hits = []
    end = 0
    for j, key in enumerate(anchors(s)):
        pos = index.get(key)
        if j < end or pos is None:
            continue
        start, delta = j, pos-j
        while start > end and start+delta > 0 and s[start-1] == doc[start+delta-1]:
            start -= 1
        end = j+WIDTH
        while end < len(s) and end+delta < len(doc) and s[end] == doc[end+delta]:
            end += 1
        if hits and start+delta <= hits[-1]:
            return []
        hits.extend(range(start+delta, end+delta))
    return hits if len(hits) >= .8 * len(s) else []


def rectangles(indices, boxes):
    rows = []
    for i in indices:
        page, x, y, r, b = boxes[i]
        if not (0 <= x < r <= 612 and 0 <= y < b <= 792):
            continue
        if rows:
            p, left, top, right, bottom = rows[-1]
            if p == page and left <= x and abs(y+b-top-bottom) < max(9, bottom-top):
                rows[-1] = [p, left, min(top,y), max(right,r), max(bottom,b)]
                continue
        rows.append([page, x, y, r, b])
    return [[p, *(round(v, 2) for v in rect)] for p, *rect in rows]


def locate(source, path):
    doc, boxes, headings = read_pdf(path)
    lines = {}
    rows = mapping(source)
    for i in rows:
        try:
            lines[i] = original_line(source, i, rows)
        except (OSError, ValueError, IndexError):
            # A missing source or unsupported caption must not disable the
            # rest of the read-only index. Publication still validates all rows.
            continue
    tex = re.compile(r'\\(?:cite\w*|eqref|ref|label)\{[^}]*\}|\\[a-zA-Z]+')
    texts = {i: normalize(tex.sub('', s)) for i, s in lines.items()}
    counts = Counter(texts.values())
    unique = Counter(key for s in texts.values() for key in anchors(s))
    index = {}
    for pos, key in enumerate(anchors(doc)):
        if unique[key] == 1:
            index[key] = pos if key not in index else None
    result = {}
    for i, s in texts.items():
        if not s or counts[s] > 1:
            continue
        if re.match(r'\s*\\(?:sub)?section\{', lines[i]):
            indices = headings[s][0] if len(headings[s]) == 1 else match(s, doc, index)
        else:
            indices = match(s, doc, index)
        rows = rectangles(indices, boxes)
        if rows:
            result[i] = rows
    return result


if __name__ == '__main__':
    print(json.dumps(locate(Path(sys.argv[1]), Path(sys.argv[2])), separators=(',', ':')))
