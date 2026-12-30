"""Tiny inline grammar for the Chinese preview. Everything else is literal."""
import re

from sections import plain_tex

# Match complete candidates before parsing. Native import uses the same boundaries
# to avoid stripping braces from formulas when producing placeholder text.
INLINE = re.compile(
    r'(?<!\\)(?:\$\$[^$\n]*\$\$|\$[^$\n]*\$|\\\([^\n]*?\\\)|'
    r'\\(?:emph|textbf)\{[^{}\n]*\})')
SYMBOLS = frozenset("""
    alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota
    kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon
    phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
    times cdot div pm mp le ge leq geq neq approx sim equiv to rightarrow leftarrow
    in notin subset subseteq cap cup forall exists sum prod int infty partial nabla
    sin cos tan log ln exp min max lim dots ldots cdots
""".split())
ARITY = {'frac':2, 'sqrt':1, 'mathrm':1, 'mathbf':1}
TOKEN = re.compile(r'\\[A-Za-z]+|[0-9A-Za-z .,:=+*/()<>!|_{}^-]')


def fragments(value):
    pos = 0
    for match in INLINE.finditer(value):
        yield False, value[pos:match.start()]
        yield True, match[0]
        pos = match.end()
    yield False, value[pos:]


def valid_math(expr):
    if not expr.strip() or len(expr)>512 or '^^' in expr:
        return False
    tokens = TOKEN.findall(expr)
    if ''.join(tokens) != expr:
        return False
    tokens = [t for t in tokens if t != ' ']
    pos = 0

    def atom(depth):
        nonlocal pos
        if pos >= len(tokens) or depth > 16:
            raise ValueError
        token = tokens[pos]
        pos += 1
        if token == '{':
            sequence(depth+1)
            if pos >= len(tokens) or tokens[pos] != '}':
                raise ValueError
            pos += 1
        elif token.startswith('\\'):
            name = token[1:]
            if name not in SYMBOLS and name not in ARITY:
                raise ValueError
            for _ in range(ARITY.get(name,0)):
                if pos >= len(tokens) or tokens[pos] != '{':
                    raise ValueError
                atom(depth+1)
        elif token in ('}','_','^'):
            raise ValueError

    def sequence(depth):
        nonlocal pos
        start = pos
        while pos < len(tokens) and tokens[pos] != '}':
            atom(depth)
            seen = set()
            while pos < len(tokens) and tokens[pos] in ('_','^'):
                if tokens[pos] in seen:
                    raise ValueError
                seen.add(tokens[pos])
                pos += 1
                atom(depth+1)
        if start == pos:
            raise ValueError

    try:
        sequence(0)
        return pos == len(tokens)
    except ValueError:
        return False


def render_inline(value):
    parts = []
    for candidate, raw in fragments(value):
        if candidate:
            style = re.fullmatch(r'\\(emph|textbf)\{([^{}\\]*)\}',raw)
            if style and '^^' not in raw:
                parts.append('\\'+style[1]+'{'+plain_tex(style[2])+'}')
                continue
            expr = raw[1:-1] if raw.startswith('$') else raw[2:-2]
            if raw.startswith(('$',r'\(')) and valid_math(expr):
                parts.append(r'\(' + expr + r'\)')
                continue
        parts.append(plain_tex(raw))
    return ''.join(parts)
