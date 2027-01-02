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


def read_pdf(path, numbered=False):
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
                content=line[0]
                if numbered:
                    content=re.sub(r'^\d{3,4}\s+|(?<=\ufffe)\d{3,4}\s+|\s+\d{3,4}$',lambda m:' '*len(m[0]),content)

                for j in range(line.start(), line.end()):
                    key = normalize(content[j-line.start()])
                    if not key:
                        continue
                    x, b, r, t = text.get_charbox(j)
                    chars.extend(key)
                    boxes.extend([(page_no, 612*x/w, 792*(1-t/h),
                                   612*r/w, 792*(1-b/h))] * len(key))
                heading = re.fullmatch(r'(?:[IVX]+\.|[A-Z]\.|\d+(?:\.\d+)*)\s+(.+)', content.strip())
                if heading:
                    headings[normalize(heading[1])].append(range(first, len(chars)))
            text.close()
            page.close()
    return ''.join(chars), boxes, headings


WIDTH = 16


def anchors(s):
    for i in range(len(s) - WIDTH + 1):
        yield s[i:i+WIDTH]


def aligned(s, doc, index, coverage=.8):
    """Return *both* normalized indices. Gaps must not shift later words."""
    if len(s) < WIDTH:
        return []
    pos = doc.find(s)
    if pos >= 0:
        return list(enumerate(range(pos, pos+len(s)))) if doc.find(s, pos+1) < 0 else []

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
        if hits and start+delta <= hits[-1][1]:
            return []
        hits.extend((k, k+delta) for k in range(start, end))
    return hits if len(hits) >= coverage * len(s) else []


def match(s, doc, index):
    return [j for _, j in aligned(s, doc, index)]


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


# Mask control words rather than shortening the string: PDF matching removes
# punctuation and expands ligatures, but JS selection offsets refer to raw TeX.
_TEX = re.compile(
    r'\\(?:cite\w*|eqref|ref|label|[cC]ref|autoref|pageref|href)\*?'
    r'(?:\s*\[[^\]]*\])*\s*\{[^}]*\}|\\[a-zA-Z]+')
_STOP = re.compile(r"""[.!?]+[}\])"'”’]*\s+""")
_ABBREV = re.compile(
    r'\b(?:figs?|secs?|eqs?|refs?|tab|no|vol|ch|dr|mr|mrs|ms|prof|vs|e\.g|i\.e|et\s+al)\.$',
    re.I)
_WORD = re.compile(
    r"(?:[A-Za-z]\.){2,}|[^\W_]+(?:[-‐‑’'][^\W_]+|(?<=\d)[.,](?=\d)[^\W_]+)*")


def visible_source(source):
    return _TEX.sub(lambda m: ' ' * len(m[0]), source)


def source_glyphs(visible):
    # One Unicode code point may produce several searchable glyphs (e.g. ﬁ).
    chars, offsets = [], []
    for i, char in enumerate(visible):
        key = normalize(char)
        if key:
            chars.append(key)
            offsets.extend([i] * len(key))
    return ''.join(chars), offsets


def sentence_ranges(source):
    # Ignore stops inside citation keys and commands, *without* swallowing
    # commands beginning the next sentence. Keep whitespace on the left.
    masked = _TEX.sub(lambda m: '\u2060' * len(m[0]), source)
    start = 0
    for stop in _STOP.finditer(masked):
        if stop.end() == len(source):
            break
        if stop[0].startswith('.'):
            prefix = masked[max(start, stop.start()-32):stop.start()+1]
            # A numbered lead-in such as '\textbf{Q1.} How ...' belongs
            # with its question even though there is a period in the label.
            if re.fullmatch(r'\s*\\(?:textbf|emph)\{[A-Z]{1,4}\d+\.\}\s*',
                            source[start:stop.end()]):
                continue
            if _ABBREV.search(prefix) or re.search(r'\b(?:[A-Z]\.)+$', prefix):
                continue
        yield start, stop.end()
        start = stop.end()
    if start < len(source):
        yield start, len(source)


def sentences(source, visible, offsets, pairs, boxes):
    """Map each exact source slice to its own matched PDF lines and words."""
    units = [0]
    for char in source:
        units.append(units[-1] + 1 + (ord(char) > 0xffff))
    pdf_at = defaultdict(list)
    for local, pdf_index in pairs:
        pdf_at[offsets[local]].append(pdf_index)

    def bounds(lo, hi):
        return rectangles((j for i in range(lo, hi) for j in pdf_at.get(i, ())), boxes)

    result = []
    for lo, hi in sentence_ranges(source):
        tokens = []
        for word in _WORD.finditer(visible, lo, hi):
            term = unicodedata.normalize('NFKC', word[0])
            # A word split across lines has one hit target per physical line.
            for rect in bounds(*word.span()):
                tokens.append([term, *rect])
        result.append(dict(text=source[lo:hi], start=units[lo], end=units[hi],
                           boxes=bounds(lo, hi), tokens=tokens))
    return result


def locate(source, path, detail=False):
    rows = mapping(source)
    submission = getattr(rows,'info',{}).get('submission',False)
    doc, boxes, headings = read_pdf(path,getattr(rows,'info',{}).get('numberedLines',False))
    lines = {}
    for i in rows:
        try:
            lines[i] = original_line(source, i, rows)
        except (OSError, ValueError, IndexError):
            # A missing source or unsupported caption must not disable the
            # rest of the read-only index. Publication still validates all rows.
            continue
    visible = {i: visible_source(s) for i, s in lines.items()}
    glyphs = {i: source_glyphs(s) for i, s in visible.items()}
    texts = {i: pair[0] for i, pair in glyphs.items()}
    counts = Counter(texts.values())
    unique = Counter(key for s in texts.values() for key in anchors(s))
    index = {}
    for pos, key in enumerate(anchors(doc)):
        if unique[key] == 1:
            index[key] = pos if key not in index else None
    result, details = {}, {}
    for i, s in texts.items():
        if not s or counts[s] > 1:
            continue
        if re.match(r'\s*\\(?:sub)?section\{', lines[i]) and len(headings[s]) == 1:
            indices = headings[s][0]
            # The rendered heading includes a generated section number.
            pairs = list(enumerate(indices[-len(s):]))
        else:
            pairs = aligned(s, doc, index, .62 if submission and len(s)>50 else .8)
            if submission and not pairs and len(s)>=40 and doc.count(s[:32])==1:
                start=doc.index(s[:32])
                pairs=list(enumerate(range(start,start+32)))
            indices = [j for _, j in pairs]
        rows = rectangles(indices, boxes)
        if rows:
            result[i] = rows
            if detail:
                details[i] = sentences(lines[i], visible[i], glyphs[i][1], pairs, boxes)
    return {'locations': result, 'sentences': details} if detail else result


if __name__ == '__main__':
    print(json.dumps(locate(Path(sys.argv[1]), Path(sys.argv[2]),
                            detail=sys.argv[3:] == ['--detail']), separators=(',', ':')))
