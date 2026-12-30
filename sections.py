"""Render added bilingual sections without changing existing manuscript blocks."""
import hashlib
import json
import os
import re
from pathlib import Path
from uuid import UUID

def section_name(n):
    if type(n) is not int or not 1 <= n <= 99:
        raise ValueError('章节序号必须在 1 到 99 之间')
    return f'sections/{n:02d}'


def count_sections(source=None):
    if source is None:
        source = Path(os.getenv('PAPER_EN', Path(__file__).resolve().parent/'template'))
    return json.loads((source/'mapping.json').read_bytes())['sections']


def validate_sections(sections, source=None):
    if not isinstance(sections, list):
        raise ValueError('新增章节必须是数组')
    total = count_sections(source) if sections else 0
    seen = set()
    for section in sections:
        if not isinstance(section, dict):
            raise ValueError('章节数据无效')
        key = section.get('id')
        if not isinstance(key, str) or str(UUID(key)) != key or key in seen:
            raise ValueError('章节 ID 无效或重复')
        seen.add(key)
        if type(section.get('after')) is not int or not 1 <= section['after'] <= total:
            raise ValueError('插入位置超出原稿章节范围')
        paragraphs = section.get('paragraphs')
        if not isinstance(paragraphs, list) or not paragraphs:
            raise ValueError('新增章节缺少正文')
        fields = [section.get('title'), section.get('englishTitle')]
        for paragraph in paragraphs:
            if not isinstance(paragraph, dict):
                raise ValueError('新增章节缺少双语段落')
            fields.extend([paragraph.get('chinese'), paragraph.get('english')])
        for s in fields:
            if not isinstance(s, str) or not s.strip() or any(ord(c) < 32 for c in s):
                raise ValueError('新增章节需填写双语纯文本，每段单独一项')
    return sections


_ESCAPES = {'\\':r'\textbackslash{}','~':r'\textasciitilde{}','^':r'\textasciicircum{}'}
_ESCAPES.update({c:'\\'+c for c in '#$%&_{}'})


def plain_tex(value):
    return ''.join(_ESCAPES.get(c,c) for c in value)


def render_section(section, lang):
    title = section['title' if lang == 'chinese' else 'englishTitle']
    return [r'\section{'+plain_tex(title)+'}'] + [
        plain_tex(p[lang]) for p in section['paragraphs']
    ]


_BEGIN = b'% PaperSync-section-begin '
_END = b'% PaperSync-section-end'
_BLOCK = re.compile(rb'^% PaperSync-section-begin ([a-f0-9]{64})\r?\n(.*?)^% PaperSync-section-end\r?\n', re.M | re.S)


def _remove_checked(match):
    if hashlib.sha256(match[2]).hexdigest().encode() != match[1]:
        raise ValueError('新增章节 LaTeX 有外部改动，停止覆盖')
    return b''


def apply_sections(target, sections):
    """Update only managed section blocks on an English candidate copy."""
    validate_sections(sections, Path(target))
    path = Path(target) / 'main.tex'
    if path.is_symlink():
        raise ValueError('不允许写入链接文件')
    source = path.read_bytes()
    body = _BLOCK.sub(_remove_checked, source)
    if _BEGIN in body or _END in body:
        raise ValueError('新增章节的边界标识损坏')
    lines = body.splitlines(keepends=True)
    for section in reversed(sections):
        anchor = ('\\input{'+section_name(section['after'])+'}').encode()
        pos = [i for i, line in enumerate(lines) if line.strip() == anchor]
        if len(pos) != 1:
            raise ValueError('章节插入位置缺失或有歧义')
        n = pos[0]
        nl = b'\r\n' if lines[n].endswith(b'\r\n') else b'\n'
        if not lines[n].endswith(nl):
            raise ValueError('章节插入位置无效')
        content = (nl*2).join(t.encode() for t in render_section(section, 'english')) + nl*2
        digest = hashlib.sha256(content).hexdigest().encode()
        lines.insert(n+1, _BEGIN + digest + nl + content + _END + nl)
    rendered = b''.join(lines)
    if rendered != source:
        path.write_bytes(rendered)
