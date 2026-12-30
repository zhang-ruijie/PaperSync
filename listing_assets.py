"""Resolve static listings references from comment-masked TeX, without I/O."""
import re

from latex_source import relative

COMMAND = re.compile(r'\\([A-Za-z@]+|.)')
SPACE = re.compile(r'[\s\x01]*')
WRAPPER = re.compile(
    r'\*?[\s\x01]*\{\\([A-Za-z]+)\}[\s\x01]*\[([1-9])\][\s\x01]*(?=\{)')
UNSAFE_OPTIONS = re.compile(r'\b(?:escapeinside|escapechar|texcl|mathescape|inputpath)\b', re.I)


def group(text, pos, opening='{', closing='}'):
    pos = SPACE.match(text, pos).end()
    if text[pos:pos+1] != opening:
        raise ValueError('代码清单需要使用显式的花括号参数')
    i, depth = pos+1, 1
    while i < len(text):
        if text[i] == '\\':
            i += 2
            continue
        if text[i] == opening:
            depth += 1
        elif text[i] == closing:
            depth -= 1
            if not depth:
                return text[pos+1:i], i+1
        elif opening == '[' and text[i] == '{':
            _, i = group(text, i)
            continue
        i += 1
    raise ValueError('代码清单参数未闭合')


def path_argument(text, pos):
    pos = SPACE.match(text, pos).end()
    if text[pos:pos+1] == '[':
        options, pos = group(text, pos, '[', ']')
        if UNSAFE_OPTIONS.search(options) or r'\lstinputlisting' in options:
            raise ValueError('不支持代码清单的动态路径或 TeX 转义选项')
    return group(text, pos)


def filename(value):
    if not value.endswith('.txt') or value != value.strip():
        raise ValueError('仅支持项目内的 .txt 代码清单')
    return relative(value)


def listing_assets(text):
    """Return ordered unique names from direct uses and simple local wrappers.

    The one placeholder in a wrapper's file argument must select a mandatory
    literal parameter. Never guess possible files from an unused declaration.
    """
    wrappers, files = {}, {}
    pos = 0
    while token := COMMAND.search(text, pos):
        name, pos = token[1], token.end()
        if name == 'newcommand':
            signature = WRAPPER.match(text, pos)
            if not signature:
                continue
            body, pos = group(text, signature.end())
            commands = [t for t in COMMAND.finditer(body) if t[1] == 'lstinputlisting']
            if not commands:
                continue
            macro, count = signature[1], int(signature[2])
            if len(commands) != 1 or macro in wrappers or macro in ('newcommand', 'lstinputlisting'):
                raise ValueError('代码清单包装命令重复或不明确')
            pattern, _ = path_argument(body, commands[0].end())
            match = re.fullmatch(r'([^#]*)#([1-9])([^#]*)', pattern)
            if not match or int(match[2]) > count or match[3][:1].isdigit():
                raise ValueError('清单路径仅支持一个明确的位置参数')
            prefix, index, suffix = match.groups()
            filename(prefix+'sample.txt'+suffix)
            wrappers[macro] = count, int(index)-1, prefix, suffix
        elif name in wrappers:
            count, index, prefix, suffix = wrappers[name]
            for n in range(count):
                value, pos = group(text, pos)
                if n == index:
                    argument = relative(value)
            files[filename(prefix+argument+suffix)] = None
        elif name == 'lstinputlisting':
            value, pos = path_argument(text, pos)
            files[filename(value)] = None
    return list(files)
