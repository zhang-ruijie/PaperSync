"""Stable editable spans for an imported UTF-8 document, independent of OS EOLs."""
from collections import defaultdict
import difflib
from hashlib import sha256
import json
from pathlib import Path
import re


def relative(name):
    """Only literal, project-relative names portable between POSIX and Windows."""
    if not isinstance(name, str) or not name:
        raise ValueError('缺少项目内的文件名')
    while name.startswith('./'):
        name = name[2:]
    for part in name.split('/'):
        if (not re.fullmatch(r'[\w-][\w .-]*', part)
                or part.endswith(('.', ' '))
                or re.match(r'^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)', part, re.I)):
            raise ValueError(f'不支持动态路径、绝对路径、隐藏文件或目录穿越，无法读取 {name!r}')
    return name


def child(base, name):
    name = relative(name)
    path = Path(base)
    for part in name.split('/'):
        path = path/part
        if path.is_symlink() or (hasattr(path, 'is_junction') and path.is_junction()):
            raise ValueError('不允许源文件或目录链接')
    if path.resolve() != Path(base).resolve()/name:
        raise ValueError('源文件必须位于当前项目内')
    return path


COMMENT = re.compile(r'\\.|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?')


def without_comments(raw):
    return COMMENT.sub(lambda m: '' if m[0].startswith('%') else m[0], raw)


def logical(raw):
    # The editor, selection guards and sentence protocol use a single line.
    return re.sub(r'[ \t]*(?:\r\n?|\n)[ \t]*', ' ', without_comments(raw))


def splice(raw, text):
    """Reuse the exact original whitespace, including soft breaks, in equal runs."""
    old = logical(raw)
    if text == old:
        return raw
    # Hidden comments must survive byte-for-byte. Attach them to the
    # preceding character and reject any revision which would remove them.
    comments = [m for m in COMMENT.finditer(raw) if m[0].startswith('%')]
    clean, offsets, pos = [], [0], 0
    for comment in comments:
        clean.append(raw[pos:comment.start()])
        offsets.extend(range(pos+1,comment.start()+1))
        offsets[-1] = pos = comment.end()
    clean.append(raw[pos:])
    offsets.extend(range(pos+1,len(raw)+1))
    boundaries = [0]
    for match in re.finditer(r'[ \t]*(?:\r\n?|\n)[ \t]*|.', ''.join(clean)):
        boundaries.append(offsets[match.end()])
    # Anchor prefix and suffix before matching. Even very repetitive tails
    # retain their exact original bytes after a small edit at the beginning.
    left = tail = 0
    limit = min(len(old),len(text))
    while left < limit and old[left] == text[left]:
        left += 1
    while tail < limit-left and old[-tail-1] == text[-tail-1]:
        tail += 1
    result = [raw[:boundaries[left]]]
    a, b = old[left:len(old)-tail], text[left:len(text)-tail]
    for op, i, j, k, l in difflib.SequenceMatcher(None, a, b).get_opcodes():
        result.append(raw[boundaries[left+i]:boundaries[left+j]] if op == 'equal' else b[k:l])
    result.append(raw[boundaries[len(old)-tail]:])
    rendered = ''.join(result)
    if [m[0] for m in COMMENT.finditer(rendered) if m[0].startswith('%')] != [m[0] for m in comments]:
        raise ValueError('修改会删除或移动行内注释，请缩小修改范围')
    if logical(rendered) != text:
        raise ValueError('换行与空白字符无法无损对齐')
    return rendered



def ordered_layout(rows, i, order, parts):
    """Move intact equation environments with their bodies; never accept raw wrappers."""
    n=sum(map(len,order))
    if (len(parts)!=len(order) or not all(order) or
        sorted(j for group in order for j in group)!=list(range(i,i+n))):
        raise ValueError('重排必须覆盖连续段落且不能重复')
    name=rows[i][0]
    src=rows.files[name]
    spans={}
    cursor=None
    for j in range(i,i+n):
        row=rows.info['rows'][j-1]
        if row['kind']!='paragraph' or row['file']!=name:
            raise ValueError('不能跨文件或章节重排')
        a,b=row['start'],row['end']
        opening=re.search(r'\\begin\{equation\}\s*(?:\\begin\{aligned\}\s*)?$',src[:a])
        closing=re.match(r'\s*(?:\\end\{aligned\}\s*)?\\end\{equation\}',src[b:])
        if bool(opening)!=bool(closing):raise ValueError('公式环境不完整')
        left=opening.start() if opening else a
        right=b+closing.end() if closing else b
        if cursor is not None and (left<cursor or src[cursor:left].strip()):
            raise ValueError('重排跨越未授权的 LaTeX 内容')
        if j==i:first=left
        cursor=right
        spans[j]=(src[left:a],src[a:b],src[b:right])
    raw=src[first:cursor]
    if without_comments(raw)!=raw:raise ValueError('重排区域包含注释')
    text=''
    new=[]
    for group,part in zip(order,parts):
        pre,body,post=spans[group[0]]
        if any(spans[j][0] for j in group):
            if len(group)!=1 or logical(body)!=part:raise ValueError('公式内容必须原样保留')
        else:body=part
        if text:text+='\n\n'
        text+=pre
        new.append(dict(rows.info['rows'][group[0]-1],start=len(text),end=len(text)+len(body),line=text.count('\n')))
        text+=body+post
    return first,cursor,text,new

class NativeRows(dict):
    """Expose the legacy (file, line) view plus exact character intervals."""
    def __init__(self, source, info):
        super().__init__()
        self.source = Path(source)
        self.info = info
        self.files = {}
        self.order = defaultdict(list)
        for name, expected in info['sourceHashes'].items():
            if not name.endswith('.tex') or name != relative(name):
                raise ValueError('英文段落映射无效')
            raw = child(source, name).read_bytes()
            if sha256(raw).hexdigest() != expected:
                raise ValueError(f'{name} 已被外部修改，请重新核对段落映射')
            self.files[name] = raw.decode('utf-8')
        for i, row in enumerate(info['rows'], 1):
            if row['kind'] == 'marker':
                continue
            name, start, end = row['file'], row['start'], row['end']
            if (name not in self.files or type(start) is not int or type(end) is not int
                    or not 0 <= start <= end <= len(self.files[name])):
                raise ValueError('英文段落定位失败')
            self[i] = (name, row['line'])
            self.order[name].append((start, end, i))
        for ranges in self.order.values():
            ranges.sort()
            if any(a[1] > b[0] for a,b in zip(ranges, ranges[1:])):
                raise ValueError('英文段落区间相互重叠')

    def get_text(self, i):
        row = self.info['rows'][i-1]
        return logical(self.files[row['file']][row['start']:row['end']])

    def patch_copy(self, target, changes, layouts=None, orders=None):
        """Apply all changes in one pass so later spans never use stale offsets."""
        info = json.loads(json.dumps(self.info))
        moved = {}
        layouts = layouts or {}
        changes = dict(changes)
        for name, ranges in self.order.items():
            ranges = list(ranges)
            for i,(n,parts) in sorted(layouts.items(),reverse=True):
                if self[i][0] != name: continue
                pos = next(j for j,t in enumerate(ranges) if t[2]==i)
                group = ranges[pos:pos+n]
                if [t[2] for t in group] != list(range(i,i+n)):
                    raise ValueError('英文段落顺序不连续')
                start,end=group[0][0],group[-1][1]
                if orders and i in orders:
                    start,end,changes[i],moved[i]=ordered_layout(self,i,orders[i],parts)
                    ranges[pos:pos+n]=[(start,end,i)]
                    continue
                raw = self.files[name][start:end]
                if any(self.files[name][x[1]:y[0]].strip() for x,y in zip(group,group[1:])):
                    raise ValueError('不能跨越 LaTeX 结构合并段落')
                if without_comments(raw) != raw:
                    raise ValueError('含注释段落不能直接合并或拆分')
                ranges[pos:pos+n]=[(start,end,i)]
                changes[i]='\n\n'.join(parts)
            if not any(i in changes for _, _, i in ranges):
                continue
            path = child(target, name)
            source = self.files[name]
            if path.read_bytes() != source.encode('utf-8'):
                raise ValueError('英文底稿已变化')
            cursor = offset = 0
            line = 1
            chunks = []
            for start, end, i in ranges:
                prefix, raw = source[cursor:start], source[start:end]
                offset += len(prefix)
                line += prefix.count('\n')
                if i in changes:
                    raw = changes[i] if i in layouts else splice(raw, changes[i])
                info['rows'][i-1].update(line=line, start=offset, end=offset+len(raw))
                offset += len(raw)
                line += raw.count('\n')
                chunks.extend([prefix, raw])
                cursor = end
            raw = (''.join(chunks) + source[cursor:]).encode('utf-8')
            path.write_bytes(raw)
            info['sourceHashes'][name] = sha256(raw).hexdigest()
        for i,(n,parts) in sorted(layouts.items(),reverse=True):
            row=info['rows'][i-1]
            if i in moved:
                for t in moved[i]:
                    t['start']+=row['start']
                    t['end']+=row['start']
                    t['line']+=row['line']
                info['rows'][i-1:i-1+n]=moved[i]
                continue
            pos=row['start']
            new=[]
            for k,part in enumerate(parts):
                new.append(dict(row,start=pos,end=pos+len(part),line=row['line']+2*k))
                pos+=len(part)+2
            info['rows'][i-1:i-1+n]=new
        (target/'mapping.json').write_bytes(json.dumps(info, indent=2).encode('utf-8'))


def build_copy(target, pages):
    """Run the configured toolchain on a disposable copy, retaining only known display outputs."""
    import tempfile
    from texbuild import build_english
    with tempfile.TemporaryDirectory(dir=target.parent, prefix='.native-') as folder:
        work = Path(folder)/'source'
        work.mkdir()
        info = json.loads(child(target, 'mapping.json').read_bytes())
        # Only copy the explicit dependency graph into the build directory.
        for name, expected in {**info['sourceHashes'], **info['assetHashes']}.items():
            if not name.endswith(('.tex','.sty','.cls','.png','.jpeg','.jpg','.pdf','.bbl','.bib','.bst','.txt')):
                raise ValueError('未知项目资源')
            source = child(target, name)
            if not source.is_file() or source.stat().st_nlink != 1:
                raise ValueError('无法读取项目资源')
            data = source.read_bytes()
            if sha256(data).hexdigest() != expected:
                raise ValueError(f'{name} 在编译之前已发生变化')
            dest = child(work, name)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        if info.get('submission') and info.get('engine') == 'pdflatex':
            import os, subprocess, shutil
            from texbuild import render
            latex = ['pdflatex','-no-shell-escape','-interaction=nonstopmode','-halt-on-error','-jobname=paper','main.tex']
            bibliography = info.get('bibtex', True)
            passes = (latex, ['bibtex','paper'], latex, latex, latex) if bibliography else (latex, latex)
            for cmd in passes:
                run = subprocess.run(cmd, cwd=work, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                     stderr=subprocess.STDOUT, timeout=50,
                                     env=dict(os.environ, openin_any='p', openout_any='p'))
                if run.returncode:
                    raise ValueError(run.stdout[-800:].decode('utf8','replace'))
            for suffix in ('pdf','aux'):
                shutil.copyfile(work/('paper.'+suffix),work/('main.'+suffix))
            count = render(work/'paper.pdf', work/'p')
            for name in (['paper.pdf','paper.bbl'] if bibliography else ['paper.pdf']):
                (work/name).replace(target/name)
        else:
            count = build_english(work, work, info.get('engine','xelatex'))
        if target != pages:
            for stale in target.glob('p-*.jpg'):
                stale.unlink()
        names = ['main.pdf', 'main.aux'] + [
            'p-' + str(i+1).zfill(max(2, len(str(count)))) + '.jpg' for i in range(count)]
        for name in names:
            path = child(work, name)
            if name == 'main.aux' and not path.exists():
                (target/name).unlink(missing_ok=True)
                continue
            if not path.is_file() or path.stat().st_nlink != 1:
                raise ValueError('编译结果异常')
            path.replace((pages if name.endswith('.jpg') else target)/name)
        if target != pages:
            for path in target.glob('p-*.jpg'):
                path.unlink()
