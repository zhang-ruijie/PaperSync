"""Import a trusted local LaTeX article. Inspection never compiles TeX.

The dependency reader supports literal paths, not macro expansion. The checks
guard against common mistakes and unsafe commands. They cannot sandbox TeX.
"""
import argparse
import json
from hashlib import sha256
import os
from pathlib import Path
import re
import sys
import shutil
import subprocess
import tempfile

from latex_source import build_copy, child, relative, logical
from project import chinese_number, write_text
from inline_tex import fragments

ROOT = Path(__file__).resolve().parent
COMMAND = re.compile(r'\\([A-Za-z@]+|.)|\x01+|\$\$|\r?\n[ \t]*\r?\n')
HAZARD = re.compile(
    r'\^\^|\\(?:write(?:18)?|immediate|openin|openout|read|readline|inputlineno|'
    r'write18|special|directlua|latelua|csname|catcode|scantokens|everyjob|'
    r'pdfobj|pdfextension|pdfximage|pdfshellescape|newwrite|newread|endlinechar|'
    r'InputIfFileExists|IfFileExists|verbatiminput|lstinputlisting|import|subimport|'
    r'includeonly|usemintedstyle|inputminted|writefile|newenvironmentfile)(?![a-zA-Z@])'
    r'|\\begin\s*\{(?:filecontents\*?|minted|VerbatimOut)\}')
DEPENDENCIES = {
    'includegraphics': ('.pdf', '.png', '.jpeg', '.jpg'),
    'bibliography': ('.bib',), 'addbibresource': ('.bib',),
    'bibliographystyle': ('.bst',), 'documentclass': ('.cls',),
    'usepackage': ('.sty',), 'RequirePackage': ('.sty',), 'LoadClass': ('.cls',)
}
COMMENT = re.compile(r'\\.|%[^\r\n]*')


def distribution_copy(name, raw):
    """Allow bundled TeX Live classes only when the installed bytes match."""
    if not re.fullmatch(r'[\w][\w.-]*\.(?:cls|sty|bst)', name):
        return False
    kpsewhich = shutil.which('kpsewhich')
    if not kpsewhich:
        return False
    try:
        # Keep the lookup outside both the incoming project and this checkout.
        with tempfile.TemporaryDirectory() as work:
            def locate(arg):
                result = subprocess.check_output([kpsewhich, arg], cwd=work, timeout=5,
                                                 stderr=subprocess.DEVNULL, text=True).strip()
                if not result or not Path(result).is_absolute():
                    raise ValueError
                return Path(result).resolve(strict=True)
            root = locate('-var-value=TEXMFDIST')
            installed = locate(name)
            return (installed.is_relative_to(root) and installed.name == name
                    and installed.stat().st_size == len(raw) and installed.read_bytes() == raw)
    except (ValueError, OSError, subprocess.SubprocessError):
        return False


def unsupported(name, text, raw):
    if '\x00' in text or '\x01' in text:
        return True
    scan = masked(text)
    if name.endswith('.bbl'):
        # Standard generated bibliography helpers for URL style and hyphenation.
        scan = re.sub(r'\\csname\s+(?:url@samestyle|l@#1)\\endcsname\b', '', scan)
    if name.endswith('.tex'):
        # The dependency pass also checks every listing's literal target.
        scan = re.sub(r'\\lstinputlisting(?![a-zA-Z@])', '', scan)
    return bool(HAZARD.search(scan)) and not distribution_copy(name, raw)


def masked(text):
    # Keep original coordinates. Escaped percent signs remain ordinary text.
    return COMMENT.sub(lambda m: '\x01'*len(m[0]) if m[0].startswith('%') else m[0], text)


def group(text, pos, opening='{', closing='}'):
    if text[pos:pos+1] != opening:
        raise ValueError('需要显式的 LaTeX 参数，文件名请用花括号包围')
    p, depth = pos+1, 1
    while p < len(text):
        if text[p] == '\\':
            p += 2
            continue
        if text[p] == opening:
            depth += 1
        elif text[p] == closing:
            depth -= 1
            if not depth:
                return text[pos+1:p], p+1
        p += 1
    raise ValueError('LaTeX 参数未闭合')


def argument(text, start):
    p = re.compile(r'\*?[\s\x01]*').match(text, start).end()
    while text[p:p+1] == '[':
        _, p = group(text, p, '[', ']')
        p = re.compile(r'[\s\x01]*').match(text, p).end()
    return group(text, p)


def visible(value):
    return re.sub(r'\s+', ' ', ''.join(
        part if inline else visible_plain(part)
        for inline, part in fragments(value))).strip()


def visible_plain(value):
    value = re.sub(r'\\label\s*\{[^}]*\}', '', value)
    value = re.sub(r'\\(?:[a-zA-Z]*cite\w*|[a-zA-Z]*ref)\{([^}]+)\}', r'[\1]', value)
    value = re.sub(r'\\(?:and\b|\\)', ' ', value)
    value = re.sub(r'\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?(?=\s*\{)', '', value)
    value = re.sub(r'\\([%&#_$])', r'\1', value)
    return value.replace('{', '').replace('}', '').replace('~',' ')


class Article:
    def __init__(self, main):
        main = Path(main).absolute()
        if main.is_symlink() or main.suffix.lower() != '.tex':
            raise ValueError('请选择本地的主 .tex 文件')
        self.folder = main.parent.resolve(strict=True)
        self.main = relative(main.name)
        self.files, self.rows = {}, []
        self.hashes, self.preamble = {}, {}
        self.images = ['']
        self.size = 0
        self.in_doc = self.abstract = self.finished = self.appendices = False
        self.walk(self.main, 'main.tex')
        if not self.finished or 'title' not in self.preamble:
            raise ValueError('需要包含标题和 document 环境的完整 LaTeX 文章')
        if not any(r['kind']=='section' for r in self.rows):
            raise ValueError('需要至少一个可识别的 section 章节')
        self.rows = [self.preamble[k] for k in ('title','author') if k in self.preamble] + self.rows

    def add(self, name, dest):
        if name in self.files:
            raise ValueError(f'重复引用或循环依赖 {name}')
        path = child(self.folder, name)
        if not path.is_file() or path.stat().st_nlink != 1:
            raise ValueError(f'找不到项目文件或遇到硬链接 {name}')
        self.size += path.stat().st_size
        if len(self.files) >= 500 or self.size > 128*1024**2:
            raise ValueError('项目超过 500 个文件或 128 MiB')
        if dest.lower() in {n.lower() for n in self.files} or re.fullmatch(r'(?:main\.pdf|p-\d+\.jpg)', dest, re.I):
            raise ValueError(f'文件与编译输出重名 {dest}')
        raw = path.read_bytes()
        self.files[dest] = raw
        if dest.endswith(('.tex','.sty','.cls','.bbl','.bst','.bib')):
            text = raw.decode('utf-8')
            if unsupported(dest, text, raw):
                raise ValueError(f'{name} 含不支持的 I/O、动态命令或控制字符')
            if dest.endswith('.tex'):
                self.hashes[dest] = sha256(raw).hexdigest()
            return text

    def asset(self, command, value):
        kinds = DEPENDENCIES[command]
        image = command == 'includegraphics'
        for requested in ([value] if image else value.split(',')):
            name = relative(requested.strip())
            suffixes = ('',) if name.endswith(kinds) else kinds
            found = False
            for prefix in (self.images if image else ['']):
                for suffix in suffixes:
                    file = relative(prefix+name+suffix)
                    if child(self.folder, file).is_file():
                        if file not in self.files:
                            self.add(file, file)
                        found = True
                        break
                if found:
                    break
            if image and not found:
                raise ValueError(f'找不到支持的本地图像 {name}')
        if command in ('bibliography', 'addbibresource'):
            bbl = str(Path(self.main).with_suffix('.bbl'))
            if 'main.bbl' not in self.files and child(self.folder, bbl).is_file():
                self.add(bbl, 'main.bbl')

    def include(self, text, pos, editable=True):
        filename, end = argument(text, pos)
        filename = relative(filename.strip())
        if not filename.endswith('.tex'):
            filename += '.tex'
        self.walk(filename, filename, editable)
        return end

    def opaque(self, text, pos, env):
        # Keep floats, equations, lists and references intact, including
        # nested environments and files used only by the non-editable block.
        depth = 1
        for token in COMMAND.finditer(text, pos):
            cmd = token[1]
            if cmd in ('input','include'):
                self.include(text, token.end(), False)
            elif cmd in ('begin','end'):
                key, end = argument(text, token.end())
                if key == env:
                    depth += 1 if cmd == 'begin' else -1
                    if not depth:
                        return token.start(), end
        raise ValueError(f'环境未闭合 {env}')

    def walk(self, name, dest, editable=True):
        raw = self.add(name, dest)
        text = masked(raw)
        if r'\lstinputlisting' in text:
            from listing_assets import listing_assets
            for filename in listing_assets(text):
                name = relative(filename)
                if not name.endswith('.txt'):
                    raise ValueError('代码清单仅支持项目内的 .txt 文件')
                if name not in self.files:
                    self.add(name, name)
        # Discover dependencies inside opaque floats as well as editable text.
        for token in COMMAND.finditer(text):
            cmd = token[1]
            if cmd in ('input','include') and not editable:
                self.include(text, token.end(), False)
            elif cmd in DEPENDENCIES:
                self.asset(cmd, argument(text, token.end())[0])
            elif cmd == 'graphicspath':
                value, _ = argument(text, token.end())
                for part in re.findall(r'\{([^{}]+)\}', value):
                    if part not in ('./', '.'):
                        self.images.append(relative(part.rstrip('/'))+'/')

        if not editable:
            return

        def emit(start, end, kind=None, display=None):
            if self.appendices:
                return
            if kind is None:
                if not self.in_doc:
                    return
                kind = 'abstract' if self.abstract else 'paragraph'
            while start < end and raw[start].isspace():
                start += 1
            while end > start and (raw[end-1].isspace() or text[end-1] == '\x01'):
                end -= 1
            if start == end:
                return
            value = logical(raw[start:end])
            if display is not None:
                display = re.sub(r'\x01+(?:(?:\r\n?|\n)[ \t]*)?', '', display)
            plain = visible(display if display is not None else value)
            if not plain:
                return
            row = dict(kind=kind,file=dest,line=raw.count('\n',0,start)+1,
                       start=start,end=end,en=value,plain=plain)
            if kind in ('title','author'):
                if kind in self.preamble:
                    raise ValueError('暂不支持多个独立的 title 或 author 命令')
                self.preamble[kind] = row
            else:
                self.rows.append(row)

        cursor = pos = 0
        while match := COMMAND.search(text, pos):
            cmd, pos = match[1], match.end()
            if cmd in ('title','author','section','subsection','keywords'):
                display, pos = argument(text, pos)
                emit(cursor, match.start())
                emit(match.start(), pos, cmd, display)
            elif cmd in ('appendices', 'appendix'):
                emit(cursor, match.start())
                self.appendices = True
            elif cmd in ('input','include'):
                emit(cursor, match.start())
                pos = self.include(text, pos, not self.appendices)
            elif cmd in ('begin','end'):
                env, pos = argument(text, pos)
                emit(cursor, match.start())
                if env == 'document':
                    self.in_doc = cmd == 'begin'
                    if not self.in_doc:
                        self.finished = True
                        break
                elif env == 'abstract':
                    self.abstract = cmd == 'begin'
                elif cmd == 'begin':
                    close, end = self.opaque(text, pos, env)
                    if env in ('IEEEkeywords','keywords'):
                        emit(pos, close, 'keywords')
                    pos = end
            elif cmd in ('label','bibliography','bibliographystyle','addbibresource','includegraphics','lstinputlisting'):
                emit(cursor, match.start())
                _, pos = argument(text, pos)
            elif cmd in ('maketitle','par','clearpage','newpage','tableofcontents','printbibliography'):
                emit(cursor, match.start())
            elif cmd == '[' or match[0] == '$$':
                emit(cursor, match.start())
                end = r'\]' if cmd == '[' else '$$'
                pos = text.find(end, pos)
                if pos < 0:
                    raise ValueError('行间公式未闭合')
                pos += 2
            elif cmd is None:
                if match[0].startswith('\x01') and text[cursor:match.start()].strip():
                    continue
                emit(cursor, match.start())
            else:
                continue
            cursor = pos
        if not self.finished:
            emit(cursor, len(text))

    def inspect(self):
        return [dict(kind=r['kind'], en=r['en'], zh='') for r in self.rows]


def paired(article, path):
    if path is None:
        return [row['plain'] for row in article.rows]
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise ValueError('请选择真实的译文文件')
    expected = [row['kind'] for row in article.rows]
    if path.suffix.lower() == '.tex':
        secondary = Article(path)
        if [r['kind'] for r in secondary.rows] != expected:
            raise ValueError('两份 TeX 的段落结构不同，请使用 --inspect 输出的 JSON 逐段配对')
        values = [r['plain'] for r in secondary.rows]
    elif path.suffix.lower() == '.json':
        pairs = json.loads(path.read_text(encoding='utf-8-sig'))
        if not isinstance(pairs, list) or len(pairs) != len(expected):
            raise ValueError('译文与原稿段落数量不符')
        values = []
        for index, (source, pair) in enumerate(zip(article.rows, pairs), 1):
            if (not isinstance(pair, dict) or pair.get('kind') != source['kind']
                    or pair.get('en') != source['en']):
                raise ValueError(f'译文第 {index} 项与英文原稿不符，请只填写 zh 字段')
            values.append(pair.get('zh'))
    elif path.suffix.lower() == '.txt':
        values = path.read_text(encoding='utf-8-sig').splitlines()
    else:
        raise ValueError('译文必须是 .tex、.txt 或 .json 文件')
    if len(values) != len(expected):
        raise ValueError('译文与原稿段落数量不符，每个可编辑段落应对应一行')
    if any(not isinstance(v, str) or not v.strip() or
           re.search(r'[\x00-\x1f\x7f-\x9f\u2028\u2029]', v) for v in values):
        raise ValueError('每个译文段落必须是非空单行纯文本')
    return [v.strip() for v in values]


def layout(article, zh=None):
    rows, text = [], []
    chapter = sub = 0
    values = paired(article, zh)
    pairs = list(zip(article.rows, values))

    def marker(value):
        rows.append({'kind':'marker'})
        text.append(value)

    def append(row, value):
        if row['kind'] in ('abstract','paragraph') and re.match(
                r'^(摘要$|关键词|[一二三四五六七八九十]+　|\d+\.\d+　|[图表] \d+　)', value):
            raise ValueError('正文开头与排版标记冲突，请提供其他译文')
        rows.append({k:v for k,v in row.items() if k not in ('en','plain')})
        text.append(value)

    for kind in ('title', 'author'):
        if pairs and pairs[0][0]['kind'] == kind:
            append(*pairs.pop(0))
        else:
            marker('')
    marker('摘要')
    if not pairs or pairs[0][0]['kind'] != 'abstract':
        marker('')
    while pairs and pairs[0][0]['kind'] == 'abstract':
        append(*pairs.pop(0))
    if pairs and pairs[0][0]['kind'] == 'keywords':
        row, value = pairs.pop(0)
        append(row, '关键词　'+value)
    else:
        marker('关键词')
    for row, value in pairs:
        kind = row['kind']
        if kind == 'section':
            chapter += 1
            sub = 0
            value = chinese_number(chapter)+'　'+value
        elif kind == 'subsection':
            sub += 1
            value = f'{chapter}.{sub}　'+value
        elif kind != 'paragraph':
            raise ValueError('摘要和关键词须位于正文之前')
        append(row, value)
    info = dict(format='latex', translated=zh is not None, sections=chapter,
                rows=rows, sourceHashes=article.hashes,
                assetHashes={key: sha256(value).hexdigest()
                             for key, value in article.files.items() if key not in article.hashes})
    return info, '\n'.join(text)


def initialize(path, zh=None, root=ROOT, engine='xelatex'):
    target, sample = root/'template', root/'sample.txt'
    if any(os.path.lexists(p) for p in (target, sample, root/'paper.json', root/'.papersync-history.git')):
        raise ValueError('项目已有稿件，请改用新目录')
    article = Article(path)
    info, text = layout(article, zh)
    info['engine'] = engine
    if engine == 'pdflatex' and os.getenv('PAPERSYNC_SUBMISSION') == '1':
        info['submission'] = True
        info['numberedLines'] = os.getenv('PAPERSYNC_NUMBERED_LINES') == '1'
        info['bibtex'] = any(re.search(rb'\\bibliography\s*\{', article.files[name])
                             for name in article.hashes)
        if 'main.bbl' in article.files and not info['bibtex']:
            raise ValueError('预编译 main.bbl 请使用默认导入模式')
    if len(text)>150000:
        raise ValueError('稿件超过 15 万字预览上限')
    with tempfile.TemporaryDirectory(prefix='.init-', dir=root) as td:
        stage = Path(td)
        src = stage/'template'
        src.mkdir()
        for name, raw in article.files.items():
            dest = child(src, name)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(raw)
        write_text(src/'mapping.json', json.dumps(info, indent=2))
        write_text(stage/'sample.txt', text)
        if not info.get('bibtex') and 'main.bbl' not in article.files and any(
                re.search(rb'\\(?:bibliography|addbibresource)\s*\{', article.files[name])
                for name in article.hashes):
            print('PaperSync: 未找到预编译 .bbl。不会自动调用 BibTeX 或 Biber，参考文献可能缺失。', file=sys.stderr)
        build_copy(src, src)
        src.rename(target)
        try:
            (stage/'sample.txt').rename(sample)
        except OSError:
            target.rename(src)
            raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    command = parser.add_mutually_exclusive_group(required=True)
    command.add_argument('--inspect', type=Path)
    command.add_argument('--init', type=Path)
    parser.add_argument('--zh', type=Path)
    parser.add_argument('--engine',choices=('xelatex','pdflatex'),default='xelatex')
    args = parser.parse_args()
    try:
        if args.inspect:
            if args.zh:
                parser.error('--zh is used with --init')
            print(json.dumps(Article(args.inspect).inspect(), ensure_ascii=False, indent=2))
        else:
            initialize(args.init, args.zh, engine=args.engine)
    except Exception as exc:
        parser.exit(1, f'PaperSync: {exc}\n')
