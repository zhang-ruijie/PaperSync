"""Report the first actionable Chinese preview error, without exposing TeX logs."""
import json
import os
from pathlib import Path
import re


def issue(code, message, hint, row=None):
    detail = dict(code=code, message=message, hint=hint)
    if row:
        detail['row'] = row
    return detail


def abort(detail):
    if os.getenv('PAPER_OUT'):
        out = Path(os.environ['PAPER_OUT'])
        out.mkdir(exist_ok=True)
        (out/'diagnostic.json').write_text(json.dumps(detail, ensure_ascii=False), encoding='utf-8')
    raise SystemExit(detail['message'] + '。' + detail['hint'])


def preflight(lines):
    if len(lines) < 2:
        return issue('front', '缺少标题或作者行', '将标题和作者分别放在开头两行。', 1)
    for i, line in enumerate(lines, 1):
        control = re.search(r'[\x00-\x08\x0b-\x1f\x7f]', line)
        if control:
            return issue('control', '段落中有不可打印的控制字符',
                         f'检查第 {control.start()+1} 个字符（U+{ord(control[0]):04X}），删除后重新输入。', i)
    markers = {'摘要': [], '关键词': []}
    for i, line in enumerate(lines[2:], 3):
        key = '关键词' if line.startswith('关键词') else line
        if key in markers:
            markers[key].append(i)
            if len(markers[key]) > 1:
                return issue('duplicate', f'出现第二处“{key}”标记',
                             '检查这里是否误用了排版标记。保留一组摘要和关键词。', i)
    abstract, keywords = markers.values()
    if abstract and keywords and abstract[0] > keywords[0]:
        return issue('order', '关键词出现在摘要之前', '将“关键词”一行放到摘要正文后。', keywords[0])
    if not abstract and not keywords:
        return issue('marker', '未识别摘要和关键词标记', '请在摘要正文前后分别保留“摘要”和“关键词”两行。', 3)
    if abstract and keywords:
        return
    # Offer only whitespace/punctuation normalization of one unambiguous marker.
    key = '关键词' if abstract else '摘要'
    hint = '在摘要正文后另起一行，以“关键词”开头。' if abstract else '在作者和摘要正文之间单独写一行“摘要”。'
    detail = issue('marker', f'未识别“{key}”标记', hint)
    possible = []
    for i, line in enumerate(lines[2:], 3):
        if abstract and i > abstract[0]:
            m = re.fullmatch(r'\s*关\s*键\s*词(.*)', line)
            if m:
                possible.append((i, key + m[1]))
        elif keywords and i < keywords[0] and re.fullmatch(r'\s*摘\s*要\s*[:：]?\s*', line):
            possible.append((i, key))
    if len(possible) == 1:
        row, after = possible[0]
        detail.update(row=row, fix=dict(before=lines[row-1], after=after))
    elif len(lines) >= 3:
        # The missing line itself has no coordinates. Point to its boundary.
        detail['row'] = next((i for i, line in enumerate(lines, 1)
                              if re.match('一　', line)), abstract[0]) if abstract else 3
    return detail


def tex_error(log, origins):
    # With -file-line-error, only trust locations in our generated cn.tex.
    error = re.search(r'^(?:(?:\./)?cn\.tex:(\d+):|!)\s*(.*)', log, re.M)
    row = origins.get(int(error[1])) if error and error[1] else None
    message = log[error.start():error.start()+450] if error else log[-450:]
    if 'Chinese font not found' in message or 'fontspec' in message or 'cannot be found' in message and 'font' in message:
        return issue('font', '排版字体不可用', '请检查 ctex 和中文字体，可安装 Noto Sans CJK SC。')
    missing = re.search(r"File [\x60'\"]([^'\"]+?)['\"] not found", message)
    if missing:
        name = Path(missing[1]).name
        if name.endswith(('.sty', '.cls')):
            return issue('package', '缺少 LaTeX 依赖', f'检查 TeX 环境中是否包含 {name}。')
        return issue('asset', '找不到排版文件', f'检查项目中的 {name}，确认图片和附录文件齐全。', row)
    if 'Missing $' in message or 'Undefined control sequence' in message:
        return issue('tex', '公式或排版命令无法识别', '检查最近改动的公式、图注和特殊符号，必要时对照历史版本。', row)
    if 'capacity exceeded' in message or 'Dimension too large' in message:
        return issue('size', '内容超出排版容量', '请检查长段落或无法换行的内容，尝试分段后再编译。', row)
    return issue('compile', 'XeLaTeX 未能生成中文稿', '请检查最近改动的内容。如果反复失败，可在当前对话中请求排查。', row)
