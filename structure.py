"""Build a reviewed section candidate in isolation. Never edit a published draft."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from protocol import verify
from texbuild import build_english, copy_source
from sections import apply_sections, validate_sections

ROOT = Path(__file__).resolve().parent


def proposed_section(draft, scope, answer):
    if not isinstance(answer, dict) or set(answer) != {'paragraphs'}:
        raise ValueError('修订超出指定章节')
    section = {k: scope[k] for k in ('id', 'after', 'title', 'englishTitle')}
    section['paragraphs'] = answer['paragraphs']
    validate_sections([section])
    if any(set(p) != {'english', 'chinese'} for p in section['paragraphs']):
        raise ValueError('每段只能包含中英文正文')
    old = validate_sections(draft.get('sections', []))
    sections = [section if s['id'] == section['id'] else s for s in old]
    if not any(s['id'] == section['id'] for s in old):
        sections.append(section)
    return {'sections': sections, 'section': section}


def build(job):
    if not job.is_absolute() or job.is_symlink() or not job.is_dir():
        raise ValueError('无效的提交目录')
    job = job.resolve()
    names = ('draft.json', 'scope.json', 'reply.json', 'audit.json')
    if any((job/n).is_symlink() or not (job/n).is_file() for n in names):
        raise ValueError('提交或审查文件缺失')
    inputs = {n: (job/n).read_bytes() for n in names}
    draft = json.loads(inputs['draft.json'])
    answer = verify(job)
    proposal = proposed_section(draft, json.loads(inputs['scope.json']), answer)
    source = Path(os.environ['PAPER_EN'])
    if not source.is_dir() or source.is_symlink() or source.resolve() in (job, *job.parents):
        raise ValueError('无效的英文稿目录')
    if any(os.path.lexists(job/n) for n in ('english', 'cn', 'candidate.json')) or any(job.glob('p-*.jpg')):
        raise ValueError('候选稿已存在，停止覆盖')

    with tempfile.TemporaryDirectory(dir=job) as td:
        stage = Path(td)
        target = stage/'english'
        copy_source(source, target)
        main = target/'main.tex'
        previous = main.read_bytes()
        apply_sections(target, draft.get('sections', []))
        if main.read_bytes() != previous:
            raise ValueError('原有章节与英文基稿不一致，请重新核对')
        apply_sections(target, proposal['sections'])
        env = dict(os.environ, PAPER_EN=str(target), PAPER_OUT=str(stage/'cn'),
                   PAPER_SECTIONS=json.dumps(proposal['sections'], ensure_ascii=False))
        def run(*args, **kwargs):
            subprocess.run(args, env=env, cwd=target, check=True, timeout=140,
                           stdout=subprocess.DEVNULL, **kwargs)

        build_english(target, stage)
        run(sys.executable, str(ROOT/'compile.py'), input=draft['text'].encode())
        if not any(stage.glob('p-*.jpg')) or not (stage/'cn/cn.pdf').is_file():
            raise ValueError('缺少双语排版结果')
        if any((job/n).read_bytes() != data for n,data in inputs.items()) or verify(job) != answer:
            raise ValueError('修订或审查文件发生变化，请重新提交')
        (stage/'candidate.json').write_text(json.dumps(proposal, ensure_ascii=False), encoding='utf-8')
        for entry in [target, stage/'cn', *stage.glob('p-*.jpg'), stage/'candidate.json']:
            entry.rename(job/entry.name)


if __name__ == '__main__':
    try:
        build(Path(sys.argv[1]))
    except Exception as error:
        sys.exit(str(error))
