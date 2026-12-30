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

    def patch_copy(self, target, changes):
        """Apply all changes in one pass so later spans never use stale offsets."""
        info = json.loads(json.dumps(self.info))
        for name, ranges in self.order.items():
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
                    raw = splice(raw, changes[i])
                info['rows'][i-1].update(line=line, start=offset, end=offset+len(raw))
                offset += len(raw)
                line += raw.count('\n')
                chunks.extend([prefix, raw])
                cursor = end
            raw = (''.join(chunks) + source[cursor:]).encode('utf-8')
            path.write_bytes(raw)
            info['sourceHashes'][name] = sha256(raw).hexdigest()
        (target/'mapping.json').write_bytes(json.dumps(info, indent=2).encode('utf-8'))


def build_copy(target, pages):
    """Run XeLaTeX on a disposable copy, retaining only known display outputs."""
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
        count = build_english(work, work, info.get('engine','xelatex'))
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
