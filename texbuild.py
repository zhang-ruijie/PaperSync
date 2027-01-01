"""Shared portable typesetting and rasterization for generated trusted projects."""
import os
from pathlib import Path
import re
import shutil
import subprocess

PREAMBLE = r"""\documentclass[letterpaper,10pt,twocolumn]{article}
\usepackage[letterpaper,margin=0.82in,columnsep=0.27in]{geometry}
\usepackage[UTF8,scheme=plain,fontset=none]{ctex}
\IfFontExistsTF{Cambria}{\setmainfont{Cambria}}{}
% Select an installed CJK face. A standalone font may also be on OPENTYPEFONTS.
\newif\ifpaperfont
\newcommand{\trycjk}[1]{%
  \ifpaperfont\else
    \IfFontExistsTF{#1}{%
      \setCJKmainfont[AutoFakeBold=2,AutoFakeSlant=.2]{#1}%
      \setCJKsansfont[AutoFakeBold=2]{#1}%
      \setCJKmonofont{#1}%
      \paperfonttrue
    }{}%
  \fi}
\trycjk{NotoSansCJKsc-Regular.otf}
\trycjk{FandolSong-Regular.otf}
\trycjk{Noto Serif CJK SC}
\trycjk{Noto Sans CJK SC}
\trycjk{Source Han Serif SC}
\trycjk{Songti SC}
\trycjk{SimSun}
\trycjk{Microsoft YaHei}
\trycjk{PingFang SC}
\ifpaperfont\else
  \PackageError{PaperSync}{Chinese font not found}{Install Noto Sans CJK SC.}
\fi
\usepackage{graphicx}
\setlength{\emergencystretch}{2em}
\date{}
"""


def xelatex():
    return os.environ.get('PAPERSYNC_XELATEX') or shutil.which('xelatex') or 'xelatex'


def compile_tex(folder, stem, engine='xelatex'):
    if engine not in ('xelatex','pdflatex'):
        raise ValueError('只支持 XeLaTeX 或 pdfLaTeX')
    exe = xelatex() if engine=='xelatex' else (os.environ.get('PAPERSYNC_PDFLATEX') or shutil.which('pdflatex') or 'pdflatex')
    args = [exe, '-no-shell-escape', '-interaction=batchmode',
            '-halt-on-error', '-file-line-error', stem + '.tex']
    env = dict(os.environ, openin_any='p', openout_any='p')
    fonts = os.environ.get('PAPERSYNC_FONTS_DIR')
    if fonts:
        env['OPENTYPEFONTS'] = Path(fonts).resolve().as_posix() + os.pathsep + env.get('OPENTYPEFONTS', '')
    for _ in range(2):
        subprocess.run(args, cwd=folder, check=True, env=env,
                       stdout=subprocess.DEVNULL, timeout=65)


def render(pdf, prefix, *, thumbnail=False):
    """Write one PNG thumbnail or a numbered JPEG page sequence."""
    import pypdfium2

    with pypdfium2.PdfDocument(pdf) as doc:
        count = len(doc)
        if not count or (thumbnail and count != 1):
            raise ValueError('图片文件必须是单页 PDF')
        width = max(2, len(str(count)))
        for i in range(count):
            page = doc[i]
            try:
                w, h = page.get_size()
                if min(w, h) <= 0:
                    raise ValueError('PDF 页面尺寸无效')
                bitmap = page.render(scale=(1350 if thumbnail else 1900) / max(w, h))
                try:
                    image = bitmap.to_pil().convert('RGB')
                    if thumbnail:
                        image.save(prefix.with_suffix('.png'))
                    else:
                        image.save(prefix.with_name(f'{prefix.name}-{i+1:0{width}d}.jpg'), quality=91)
                finally:
                    bitmap.close()
            finally:
                page.close()
    return count


def build_english(target, pages, engine='xelatex'):
    # A first edition may have pre-rendered pages under template/. Later jobs
    # keep them beside the immutable source directory, never inside it.
    if target != pages:
        for stale in target.glob('p-*.jpg'):
            stale.unlink()
    compile_tex(target, 'main', engine)
    return render(target/'main.pdf', pages/'p')


def page_numbers(aux):
    source = Path(aux).read_text(encoding='utf-8')
    return [int(x) for x in re.findall(
        r'\\contentsline\s*\{section\}.*?\}\{(\d+)\}\{', source)]


def copy_source(source, target):
    if source.is_symlink() or not source.is_dir() or any(
        p.is_symlink() or (hasattr(p, 'is_junction') and p.is_junction()) or
        not (p.is_dir() or p.is_file()) for p in source.rglob('*')
    ):
        raise ValueError('不能复制链接、挂载点或特殊文件')
    shutil.copytree(source, target)
