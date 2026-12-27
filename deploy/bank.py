"""Verified Release installer. Called by reader.py after enforcing CPU and RAM limits."""
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
from urllib.request import urlopen

TAG = 'media-ff2df52d195c3789c87d'
BASE_URL = f'https://github.com/daichengze35-design/PaperShore/releases/download/{TAG}'
INDEX = 'papershore-index.json.gz'
INDEX_SHA256 = 'a71a7edd69efab5d57bf21fa92056004abc83c76e8c6dd3fc14c3d527efe9733'
PUBLIC_ROOTS = {'data', 'pages', 'resources', 'reprints'}
MEDIA_TYPES = {'.pdf', '.webp', '.png', '.jpg', '.jpeg', '.doc', '.docx', '.gif', '.json', '.gz'}
SCORING = {'standards.sqlite3', 'biology-standards.sqlite3', 'chemistry-standards.sqlite3',
           'history-standards.sqlite3', 'short-questions.json'}


def safe_path(base, name):
    parts = name.split('/')
    if any(not s or s.startswith('.') or s.endswith((' ', '.')) or '\\' in s or ':' in s or '\x00' in s for s in parts):
        raise ValueError('Invalid path')
    path = base.joinpath(*parts)
    if path.resolve() != path:
        raise ValueError('Symbolic links are not supported')
    return path


def download(name, directory):
    if directory is not None:
        return safe_path(directory, name).open('rb')
    return urlopen(f'{BASE_URL}/{name}', timeout=90)


def read_index(raw):
    if hashlib.sha256(raw).hexdigest() != INDEX_SHA256:
        raise ValueError('Release index checksum mismatch')
    index = json.loads(gzip.decompress(raw))
    if index['format'] != 1 or not index['parts']:
        raise ValueError('Unsupported data release')
    return index['parts']


def verified(path, size, digest):
    if not path.is_file() or path.stat().st_size != size:
        return False
    with path.open('rb') as src:
        return hashlib.file_digest(src, 'sha256').hexdigest() == digest


def put_media(source, dest, size, digest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix='.part-', dir=dest.parent)
    sha, copied = hashlib.sha256(), 0
    try:
        with os.fdopen(fd, 'wb') as target:
            while chunk := source.read(min(1024 * 1024, size - copied + 1)):
                copied += len(chunk)
                if copied > size:
                    raise ValueError('Unexpected media size')
                sha.update(chunk)
                target.write(chunk)
        if copied != size or sha.hexdigest() != digest:
            raise ValueError(f'Incorrect media checksum: {dest.name}')
        os.replace(temp_name, dest)
    finally:
        Path(temp_name).unlink(missing_ok=True)


def unpack_part(stream, part, dest):
    with tarfile.open(fileobj=stream, mode='r|') as archive:
        members = iter(archive)
        for name, size, digest in part:
            member = next(members, None)
            if member is None or not member.isfile() or member.name != name or member.size != size:
                raise ValueError('Release archive does not match the manifest')
            path = safe_path(dest, name)
            rel_root = name.split('/')[0]
            if not ((rel_root in PUBLIC_ROOTS and path.suffix.lower() in MEDIA_TYPES)
                    or (rel_root == 'scoring' and name[8:] in SCORING)):
                raise ValueError('Unexpected data type')
            with archive.extractfile(member) as source:
                put_media(source, path, size, digest)
        if next(members, None) is not None:
            raise ValueError('Unexpected extra file in the release archive')


def install(dest, directory=None):
    if dest.exists() or not dest.parent.is_dir():
        raise ValueError('Choose a new media directory under an existing parent')
    stage = dest.with_name(f'.papershore-{TAG}.partial')
    if stage.resolve() != stage:
        raise ValueError('Unsafe staging directory')
    resume = stage.exists()
    if resume:
        raw = safe_path(stage, INDEX).read_bytes()
    else:
        with download(INDEX, directory) as stream:
            raw = stream.read(8 * 1024**2)
    parts = read_index(raw)
    if not resume:
        stage.mkdir(mode=0o700)
        (stage / INDEX).write_bytes(raw)
    pending = []
    for i, part in enumerate(parts, 1):
        if not resume or not all(verified(safe_path(stage, n), s, h) for n, s, h in part):
            pending.append((i, part))
    needed = sum(s for _, part in pending for _, s, _ in part)
    if shutil.disk_usage(dest.parent).free < needed + 256 * 2**20:
        raise ValueError('Insufficient disk space. Reserve 17 GiB on first run.')
    for index, part in pending:
        filename = f'papershore-media-{index:03d}.tar'
        sys.stderr.write(f'[{index}/{len(parts)}] {filename}\n')
        with download(filename, directory) as stream:
            unpack_part(stream, part, stage)
    if dest.exists():
        raise FileExistsError('Media destination already exists')
    stage.rename(dest)


def public_files(media, verify=False):
    parts = read_index(safe_path(media, INDEX).read_bytes())
    files = set()
    for part in parts:
        for name, size, digest in part:
            if verify and not verified(safe_path(media, name), size, digest):
                raise ValueError(f'Incorrect or missing file: {name}')
            if name.split('/')[0] in PUBLIC_ROOTS:
                files.add(name)
    return files
