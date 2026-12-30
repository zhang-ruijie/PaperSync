"""Stage browser-selected LaTeX sources in a new, private directory. No TeX runs here."""
import base64
import binascii
import io
import json
from pathlib import Path
import re
import shutil
import stat
import sys
import unicodedata
import zipfile
import zlib

UPLOAD_LIMIT = 40 * 1024**2
EXPANDED_LIMIT = 120 * 1024**2
FILE_LIMIT = 1500
DEVICES = re.compile(r'^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)', re.I)
TOKENS = re.compile(r'%|\\(?:documentclass\b|begin\s*\{\s*document\s*\}|.)')


def parts_for(name):
    # Check the raw name before Path or ZipInfo can normalize separators or dots.
    if not isinstance(name, str) or len(name) > 1024 or re.search(r'[\x00-\x1f\x7f\\:*?"<>|]', name):
        raise ValueError('工程中存在无效路径')
    parts = name.split('/')
    if len(parts) > 48 or any(
        not p or p.endswith(('.', ' ')) or len(p.encode('utf-8')) > 255 or DEVICES.match(p)
        for p in parts
    ):
        raise ValueError('工程中存在不安全或不兼容的路径')
    return parts


def uploads(items):
    if not isinstance(items, list) or not 1 <= len(items) <= FILE_LIMIT:
        raise ValueError('请选择 1 至 1500 个文件')
    total = 0
    for item in items:
        if not isinstance(item, dict) or not isinstance(item.get('data'), str):
            raise ValueError('上传文件格式错误')
        name = item.get('path')
        parts_for(name)
        try:
            raw = base64.b64decode(item['data'], validate=True)
        except (binascii.Error, ValueError):
            raise ValueError('上传内容损坏，请重新选择文件') from None
        total += len(raw)
        if total > UPLOAD_LIMIT:
            raise ValueError('上传文件合计不能超过 40 MiB')
        if len(items) == 1 and name.lower().endswith('.zip'):
            yield from archive(io.BytesIO(raw))
        else:
            yield name, len(raw), io.BytesIO(raw)


def archive(source):
    with zipfile.ZipFile(source) as z:
        count = size = 0
        for entry in z.infolist():
            name = entry.orig_filename
            folder = entry.is_dir()
            parts_for(name[:-1] if folder else name)
            kind = stat.S_IFMT(entry.external_attr >> 16)
            if kind not in (0, stat.S_IFDIR if folder else stat.S_IFREG) or entry.external_attr & 0x400:
                raise ValueError('ZIP 不允许包含链接或特殊文件')
            if folder:
                continue
            count += 1
            size += entry.file_size
            if count > FILE_LIMIT or size > EXPANDED_LIMIT:
                raise ValueError('ZIP 解包后最多允许 1500 个文件、120 MiB')
            if entry.flag_bits & 1 or entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                raise ValueError('请使用未加密的普通 ZIP 或 Deflate 压缩包')
            with z.open(entry) as stream:
                yield name, entry.file_size, stream


def main_rank(path):
    # Ignore commented examples and escaped commands. A wrapper may include
    # the preamble or document body from a separate file.
    cls = document = False
    try:
        with path.open(encoding='utf-8-sig') as source:
            for line in source:
                for match in TOKENS.finditer(line):
                    token = match[0]
                    if token == '%':
                        break
                    if token == r'\documentclass':
                        cls = True
                    elif token.startswith(r'\begin'):
                        document = True
                if cls and document:
                    return 0
    except UnicodeDecodeError:
        return None
    return 1 if document else 2 if cls else None


def unpack(upload, destination):
    if upload.stat().st_size > 64 * 1024**2:  # Base64, filenames and JSON framing
        raise ValueError('上传数据过大')
    payload = json.loads(upload.read_bytes())
    if not isinstance(payload, dict):
        raise ValueError('上传内容格式错误')
    names, candidates = {}, []
    destination.mkdir(mode=0o700, exist_ok=False)
    try:
        for name, size, stream in uploads(payload.get('files')):
            parts = parts_for(name)
            if any(p in ('__MACOSX', '.DS_Store', '.git') or p.startswith('._') for p in parts):
                continue
            # Reject case and Unicode aliases, including parent directories.
            for i in range(len(parts)):
                prefix = '/'.join(parts[:i+1])
                key = unicodedata.normalize('NFC', prefix).casefold()
                if names.setdefault(key, prefix) != prefix:
                    raise ValueError('工程中存在重复或大小写冲突的路径')
            path = destination.joinpath(*parts)
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open('xb') as output:
                remaining = size
                while remaining:
                    chunk = stream.read(min(remaining, 256 * 1024))
                    if not chunk:
                        raise ValueError('文件内容不完整')
                    output.write(chunk)
                    remaining -= len(chunk)
                if stream.read(1):
                    raise ValueError('文件大小不符')
            if path.suffix.lower() == '.tex':
                rank = main_rank(path)
                if rank is not None:
                    candidates.append((rank, path.name.lower() != 'main.tex', len(parts), name))
        if not candidates:
            raise ValueError('未找到可用的 UTF-8 LaTeX 主文件，请检查 .tex 文件')
        return {'mains': [item[-1] for item in sorted(candidates)]}
    except Exception:
        # This invocation exclusively created the directory above.
        shutil.rmtree(destination)
        raise


if __name__ == '__main__':
    try:
        if len(sys.argv) != 3:
            raise ValueError('缺少上传文件或目标目录')
        result = unpack(Path(sys.argv[1]), Path(sys.argv[2]))
        print(json.dumps(result, ensure_ascii=False))
    except (json.JSONDecodeError, UnicodeError, zipfile.BadZipFile, zlib.error, NotImplementedError,
            RecursionError, EOFError):
        sys.exit('文件或 ZIP 格式错误，请重新选择')
    except (FileExistsError, NotADirectoryError, IsADirectoryError):
        sys.exit('文件或目录重复，请检查工程路径')
    except OSError:
        sys.exit('无法写入工程目录，请检查路径和剩余空间')
    except ValueError as error:
        sys.exit(str(error))
