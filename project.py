"""Initialize an isolated, editable bilingual project from plain-text JSON."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

from sections import plain_tex, section_name
from texbuild import PREAMBLE, build_english, render

ROOT = Path(__file__).resolve().parent
KINDS = {'title', 'author', 'abstract', 'keywords', 'section', 'subsection',
         'paragraph', 'figure', 'table'}


def chinese_number(n):
    if not 1 <= n <= 99:
        raise ValueError('章节数量须在 1 到 99 之间')
    digits = '〇一二三四五六七八九'
    tens, units = divmod(n, 10)
    return ((digits[tens] if tens > 1 else '') + ('十' if tens else '') +
            (digits[units] if units else ''))


def parse(items):
    if not isinstance(items, list) or len(items) < 4:
        raise ValueError('需要标题、作者、摘要和至少一个章节')
    result = []
    for n, item in enumerate(items, 1):
        if not isinstance(item, dict) or item.get('kind') not in KINDS:
            raise ValueError(f'第 {n} 项类型无效')
        fields = {'kind', 'en', 'zh'}
        if item['kind'] in ('figure', 'table'):
            fields.add('file')
            if 'width' in item:
                fields.add('width')
                if item['width'] not in ('column', 'full'):
                    raise ValueError(f'第 {n} 项的 width 仅支持 column 或 full')
        if set(item) != fields:
            raise ValueError(f'第 {n} 项字段应为 {", ".join(sorted(fields))}')
        for key in fields:
            value = item[key]
            if (not isinstance(value, str) or not value.strip() or
                    re.search(r'[\x00-\x1f\x7f-\x9f\u2028\u2029]', value)):
                raise ValueError(f'第 {n} 项的 {key} 需要单行文字')
        result.append({key: value.strip() for key, value in item.items()})
    kinds = [item['kind'] for item in result]
    if kinds[:3] != ['title', 'author', 'abstract']:
        raise ValueError('前三项必须依次为 title、author、abstract')
    first = 4 if kinds[3] == 'keywords' else 3
    if kinds[first:first+1] != ['section'] or any(
        k in ('title', 'author', 'abstract', 'keywords') for k in kinds[first:]):
        raise ValueError('正文应从 section 开始。标题、作者、摘要和关键词只能出现在文首。')
    if first == 3:
        result.insert(3, {'kind': 'keywords', 'zh': '', 'en': ''})
    return result


def media_file(folder, name):
    if (not re.fullmatch(r'[\w-][\w. -]*\.pdf', name, re.I) or
            re.match(r'^(con|prn|aux|nul|com\d|lpt\d)\.', name, re.I)):
        raise ValueError('图表必须是 JSON 同目录的 PDF 文件名')
    source = folder/name
    if not source.is_file() or source.is_symlink() or source.resolve().parent != folder:
        raise ValueError('图表文件不存在或为链接')
    return source


def write_text(path, content):
    path.write_bytes(content.encode('utf-8'))


def generate(items, folder, target):
    """Only static commands and escaped user strings enter the generated TeX."""
    for subdir in ('sections', 'figures', 'assets'):
        (target/subdir).mkdir(parents=True)
    zh, rows, files = [], [], {}
    main = [PREAMBLE, r'\begin{document}', r'\input{front}']
    chapter = subsection = 0
    media = {'figure': 0, 'table': 0}
    current = files['front.tex'] = []

    def emit(kind, chinese, english, **attrs):
        name = section_name(chapter) + '.tex' if chapter else 'front.tex'
        zh.append(chinese)
        current.append(english)
        rows.append(dict(kind=kind, file=name, line=len(current), **attrs))

    for item in parse(items):
        kind, cn, en = item['kind'], item['zh'], plain_tex(item['en'])
        if kind in ('title', 'author'):
            emit(kind, cn, '\\' + kind + '{' + en + '}')
        elif kind == 'abstract':
            current.extend([r'\maketitle', r'\begin{abstract}'])
            rows.append({'kind': 'marker'})
            zh.append('摘要')
            emit(kind, cn, en)
            current.append(r'\end{abstract}')
        elif kind == 'keywords':
            if cn:
                emit(kind, '关键词　' + cn, r'\noindent\textbf{Keywords.} ' + en)
            else:
                zh.append('关键词')
                rows.append({'kind': 'marker'})
        elif kind == 'section':
            chapter += 1
            subsection = 0
            name = section_name(chapter)
            current = files[name + '.tex'] = []
            main.append(r'\input{' + name + '}')
            emit(kind, chinese_number(chapter) + '　' + cn, r'\section{' + en + '}')
        elif kind == 'subsection':
            subsection += 1
            emit(kind, f'{chapter}.{subsection}　' + cn, r'\subsection{' + en + '}')
        elif kind == 'paragraph':
            if re.match(r'^(摘要$|关键词|[一二三四五六七八九十]+　|\d+\.\d+　|[图表] \d+　)', cn):
                raise ValueError('正文开头与排版标记重复，请修改中文段落的开头')
            emit(kind, cn, en)
        elif kind in media:
            media[kind] += 1
            num = media[kind]
            stem = f'{kind}-{num}'
            source = media_file(folder, item['file'])
            pdf = target/'figures'/(stem + '.pdf')
            shutil.copyfile(source, pdf)
            render(pdf, target/'assets'/stem, thumbnail=True)
            title = ('图' if kind == 'figure' else '表') + f' {num}　' + cn
            image = r'\includegraphics[width=\linewidth,height=.65\textheight,keepaspectratio]{figures/' + stem + '.pdf}'
            env = kind + '*' if item.get('width') == 'full' else kind
            current.append(r'\begin{' + env + r'}[htbp]\centering')
            if kind == 'figure':
                current.append(image)
            emit(kind, title, r'\caption{' + en + '}', asset=stem)
            if kind == 'table':
                current.append(image)
            current.append(r'\end{' + env + '}')
        current.append('')
    main.append(r'\end{document}')
    for filename, lines in files.items():
        write_text(target/filename, '\n'.join(lines) + '\n')
    write_text(target/'main.tex', '\n'.join(main) + '\n')
    write_text(target/'mapping.json', json.dumps({'sections': chapter, 'rows': rows}, indent=2))
    return '\n'.join(zh)


def initialize(path, root=ROOT):
    path = Path(path).resolve(strict=True)
    items = json.loads(path.read_text(encoding='utf-8-sig'))
    target, sample = root/'template', root/'sample.txt'
    if any(os.path.lexists(p) for p in (target, sample, root/'paper.json', root/'.papersync-history.git')):
        raise ValueError('项目已有稿件，请改用新目录')
    with tempfile.TemporaryDirectory(prefix='.init-', dir=root) as td:
        stage = Path(td)
        src = stage/'template'
        text = generate(items, path.parent, src)
        if len(text) > 150000:
            raise ValueError('稿件超过 15 万字预览上限')
        write_text(stage/'sample.txt', text)
        build_english(src, src)
        src.rename(target)
        try:
            (stage/'sample.txt').rename(sample)
        except OSError:
            target.rename(src)
            raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--init', type=Path, required=True, metavar='MANUSCRIPT.json')
    args = parser.parse_args()
    try:
        initialize(args.init)
    except Exception as error:
        parser.exit(1, f'PaperSync: {error}\n')
