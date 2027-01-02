"""Build the Chinese PDF in an isolated folder using only escaped input."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

from diagnostics import abort, issue, preflight, tex_error
from project import chinese_number
from sections import count_sections, render_section, validate_sections
from inline_tex import render_inline
from texbuild import PREAMBLE, compile_tex, page_numbers, render

ROOT = Path(__file__).resolve().parent
HEADING = re.compile(r'^([一二三四五六七八九十]+)　(.+)$')
SUBHEADING = re.compile(r'^\d+\.\d+　(.+)$')
MEDIA = re.compile(r'^([图表]) (\d+)　(.+)$')
HEADER = PREAMBLE + r"""
\renewcommand{\abstractname}{摘要}
\renewcommand{\figurename}{图}
\renewcommand{\tablename}{表}
\renewcommand{\thesection}{\chinese{section}}
\renewcommand{\thesubsection}{\arabic{section}.\arabic{subsection}}
\begin{document}
"""


def wide_assets(src):
    """Mirror only the float width, never the English template's TeX."""
    wide = set()
    for section in (src/'sections').glob('*.tex'):
        if section.is_symlink() or section.resolve().parent != src.resolve()/'sections':
            continue
        text = section.read_text(encoding='utf-8')
        for kind, body in re.findall(r'\\begin\{(figure|table)\*\}(.*?)\\end\{\1\*\}', text, re.S):
            wide.update(re.findall(r'\{figures/(' + kind + r'-\d+\.pdf)\}', body))
    return wide


def build(text, src, out, extras):
    lines = text.split('\n')
    problem = preflight(lines)
    if problem:
        abort(problem)
    total = count_sections(src)
    wide = wide_assets(src)
    first = src/'sections'/'01.tex'
    top_figure = (first.is_file() and not first.is_symlink()
                  and first.resolve().parent == src.resolve()/'sections'
                  and re.match(r'\\section\{[^{}\n]+\}\s*\\begin\{figure\}\[!t\]\s*\\centering\s*'
                               r'\\includegraphics(?:\[[^\]]*\])?\{figures/figure-1\.pdf\}',
                               first.read_text('utf8')))
    layout = json.loads((src/'mapping.json').read_bytes()).get('previewLayout', {})
    wide.update(layout.get('wide', []))
    top_figure = layout.get('topFigure', top_figure)
    first_slot = None
    doc = [HEADER]
    origins = {}
    page_keys = []
    media_files = set()

    def append(value, row):
        origins[len(doc)] = row
        doc.append(value)

    def extra_after(n):
        for section in extras:
            if section['after'] == n:
                doc.extend(render_section(section, 'chinese'))
                page_keys.append(section['id'])

    append(r'\title{' + render_inline(lines[0]) + '}', 1)
    append(r'\author{' + render_inline(lines[1]) + '}', 2)
    doc.append(r'\maketitle')
    chapter = 0
    for row, line in enumerate(lines[2:], 3):
        heading, sub, media = HEADING.fullmatch(line), SUBHEADING.fullmatch(line), MEDIA.fullmatch(line)
        if line == '摘要':
            value = r'\begin{abstract}'
        elif line.startswith('关键词'):
            value = r'\end{abstract}'
            if line[3:].strip():
                value += '\n' + r'\noindent\textbf{关键词}　' + render_inline(line[3:].strip())
        elif heading:
            if chapter >= total or heading[1] != chinese_number(chapter + 1):
                abort(issue('order', '章节序号与原稿不符', '请检查章节序号，新增章节请使用“增改章节”。', row))
            extra_after(chapter)
            chapter += 1
            page_keys.append(None)
            value = r'\section{' + render_inline(heading[2]) + '}'
            if chapter == 1 and top_figure:
                first_slot = len(doc) + 1
        elif sub:
            value = r'\subsection{' + render_inline(sub[1]) + '}'
        elif media:
            kind = 'figure' if media[1] == '图' else 'table'
            name = kind + '-' + media[2] + '.pdf'
            path = src/'figures'/name
            if not path.is_file() or path.is_symlink() or path.resolve().parent != src.resolve()/'figures':
                abort(issue('asset', '图表源文件不可用', '请检查项目图表文件和图表编号。', row))
            if name in media_files:
                abort(issue('duplicate', '图表编号重复', '请核对图表编号。', row))
            media_files.add(name)
            image = r'\includegraphics[width=\linewidth,height=.65\textheight,keepaspectratio]{figures/' + name + '}'
            caption = r'\caption{' + render_inline(media[3]) + '}'
            body = [image, caption] if kind == 'figure' else [caption, image]
            env = kind + '*' if name in wide else kind
            value = '\n'.join([r'\begin{' + env + r'}[htbp]\centering', *body, r'\end{' + env + '}'])
            placement = layout.get('placements', {}).get(name)
            if placement in ('!t', '!b', '!htbp', 'p', 'htbp'):
                value = value.replace('[htbp]', '['+placement+']', 1)
            elif name == 'figure-1.pdf' and chapter == 1 and first_slot is not None:
                doc.insert(first_slot, value.replace('[htbp]', '[!t]', 1))
                origins = {k + int(k >= first_slot): v for k, v in origins.items()}
                origins[first_slot] = row
                continue
        else:
            value = render_inline(line)
        append(value, row)
    if chapter != total:
        abort(issue('chapter', '章节数量与原稿不一致', '请检查原有章节的序号和标题之间是否保留全角空格。'))
    extra_after(chapter)
    doc.append(r'\end{document}')
    out.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=out) as td:
        temp = Path(td)
        if media_files:
            (temp/'figures').mkdir()
            for name in media_files:
                shutil.copyfile(src/'figures'/name, temp/'figures'/name)
        (temp/'cn.tex').write_bytes('\n\n'.join(doc).encode('utf-8'))
        try:
            compile_tex(temp, 'cn')
        except FileNotFoundError:
            abort(issue('engine', '找不到 XeLaTeX', '检查 PATH 或 PAPERSYNC_XELATEX。'))
        except subprocess.TimeoutExpired:
            abort(issue('timeout', '中文编译超时', '检查最近的图表和段落，再次尝试。'))
        except subprocess.CalledProcessError:
            start, rows = 1, {}
            for i, block in enumerate(doc):
                end = start + block.count('\n') + 1
                if i in origins:
                    rows.update(dict.fromkeys(range(start, end), origins[i]))
                start = end + 1
            log = temp/'cn.log'
            abort(tex_error(log.read_text(encoding='utf-8', errors='ignore') if log.exists() else '', rows))
        pages = page_numbers(temp/'cn.aux')
        if len(pages) != len(page_keys):
            abort(issue('chapter', '无法确定章节页码', '请检查章节格式。'))
        try:
            count = render(temp/'cn.pdf', temp/'cn')
        except Exception:
            abort(issue('raster', 'PDF 已生成，预览转换失败', '请检查 pypdfium2、Pillow 和可用磁盘空间。'))
        info = dict(count=count, sections=[n for key, n in zip(page_keys, pages) if key is None],
                    extraSections={key: n for key, n in zip(page_keys, pages) if key is not None})
        (temp/'info.json').write_bytes(json.dumps(info).encode('utf-8'))
        (temp/'text.txt').write_bytes(text.encode('utf-8'))
        for f in temp.iterdir():
            if f.suffix in ('.jpg', '.log', '.json', '.txt', '.tex', '.pdf'):
                os.replace(f, out/f.name)
    return info


if __name__ == '__main__':
    try:
        extras = validate_sections(json.loads(os.getenv('PAPER_SECTIONS') or '[]'))
    except ValueError:
        abort(issue('extras', '新增章节数据不完整', '请核对新增章节的内容和位置。'))
    text = sys.stdin.buffer.read().decode('utf-8').replace('\r\n', '\n')
    if not text:
        if (ROOT/'paper.json').exists():
            text = json.loads((ROOT/'paper.json').read_bytes())['text']
        else:
            text = (ROOT/'sample.txt').read_text(encoding='utf-8')
    print(json.dumps(build(text, Path(os.getenv('PAPER_EN', ROOT/'template')),
                           Path(os.getenv('PAPER_OUT', ROOT/'compiled')), extras)))
