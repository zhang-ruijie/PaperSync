"""Stage one replacement PDF in a new candidate without publishing it."""
import os
import sys
import json
import re
import uuid
import shutil
import subprocess
from pathlib import Path

from intent import artifact_hash
from texbuild import build_english, copy_source, render

root = Path(__file__).resolve().parent
jobs = root/'submissions'
name, path, title, rev = sys.argv[1:]
d = json.loads((root/'paper.json').read_bytes())
if (str(d['rev']) != rev or not re.fullmatch(r'(?:figure|table)-[1-9][0-9]*\.pdf', name)
        or not (root/'template/figures'/name).is_file()):
    sys.exit('图片或稿件版本不匹配')
if not Path(path).is_file() or Path(path).is_symlink():
    sys.exit('请选择普通 PDF 文件')
pending = root/'figure.json'
if pending.exists() and json.loads(pending.read_bytes())['rev'] == d['rev']:
    sys.exit('已有待审核图片')
src = jobs/d['englishJob']/'english' if d.get('englishJob') else root/'template'
job = jobs/str(uuid.uuid4())
target = job/'english'
copy_source(src, target)
pdf = target/'figures'/name
shutil.copyfile(path, pdf)
env = dict(os.environ, PAPER_SECTIONS=json.dumps(d.get("sections", [])),
           PAPER_EN=str(target), PAPER_OUT=str(job/'cn'))
render(src/'figures'/name, job/'before', thumbnail=True)
render(pdf, job/'after', thumbnail=True)
shutil.copyfile(job/'after.png', target/'assets'/(pdf.stem+'.png'))
build_english(target, job)
subprocess.run([sys.executable, str(root/'compile.py')], input=d['text'].encode(),
               cwd=target, env=env, check=True, timeout=150, stdout=subprocess.DEVNULL)
if json.loads((root/'paper.json').read_bytes())['rev'] != d['rev']:
    sys.exit('编译期间稿件已更新')
tmp = job/'proposal.json'
tmp.write_text(json.dumps(dict(id=job.name, name=name, title=title, rev=d['rev'],
                               artifacts=artifact_hash(job, figure=True))), encoding='utf-8')
tmp.replace(pending)
print(job.name)
