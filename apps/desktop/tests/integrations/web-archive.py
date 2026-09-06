"""Audit the actual published tar format independently of the host's tar extraction."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import tarfile

root = Path(__file__).resolve().parents[4]
manifest = json.loads((root / 'release/web/web-app.json').read_text())
archive = root / 'release/web/tylina-web.tar.gz'
assert archive.stat().st_size == manifest['archive']['bytes']
digest = hashlib.sha256()
with archive.open('rb') as file:
    for chunk in iter(lambda: file.read(1024 * 1024), b''):
        digest.update(chunk)
checksum = digest.hexdigest()
assert checksum == manifest['archive']['sha256']

files = 0
size = 0
with tarfile.open(archive, 'r:gz') as entries:
    for entry in entries:
        path = PurePosixPath(entry.name)
        assert not path.is_absolute() and '..' not in path.parts, entry.name
        assert all(not part.startswith('._') and part != '.DS_Store' for part in path.parts), entry.name
        assert not any(key.startswith(('LIBARCHIVE.xattr.', 'SCHILY.xattr.')) for key in entry.pax_headers), entry.name
        assert entry.isfile() or entry.isdir(), entry.name
        if entry.isfile():
            files += 1
            size += entry.size
assert files == manifest['files'], (files, manifest['files'])
assert size == manifest['uncompressedBytes'], (size, manifest['uncompressedBytes'])
print(f'PASS: portable Web archive, {files} files, {size} bytes, SHA-256 {checksum}')
