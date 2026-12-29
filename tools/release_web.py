"""Stage the files used by browser regressions from one local Git revision."""
from pathlib import Path
import argparse
import base64
import hashlib
import io
import re
import subprocess
import tarfile
import tempfile
import zlib


def embedded(page: bytes) -> bytes:
    match = re.search(rb"const bytes = readModule\('([a-zA-Z0-9+/=]+)'\)", page)
    if not match:
        raise ValueError('No offline core in the supplied HTML')
    module = base64.b64decode(match[1], validate=True)
    # Accept older uncompressed releases as well as the current single-file page.
    size = re.search(rb"return await unpackModule\(bytes,([0-9]+)\)", page)
    if size:
        expected = int(size[1])
        if not 0 < expected <= 16 * 1024 * 1024:
            raise ValueError('Offline core size out of bounds')
        codec = zlib.decompressobj()
        try:
            module = codec.decompress(module, expected + 1)
        except zlib.error as err:
            raise ValueError('Invalid compressed offline core') from err
        if len(module) != expected or not codec.eof or codec.unused_data:
            raise ValueError('Offline core length or trailer mismatch')
    if not module.startswith(b'\0asm\x01\0\0\0'):
        raise ValueError('Missing WebAssembly header')
    return module


def verify_version(page: bytes, manifest: bytes) -> None:
    # Releases through 0.14 did not include an About dialog or version tag.
    if b'name="application-version"' not in page:
        return
    actual = re.search(rb'<meta name="application-version" content="([^"]+)">', page)
    expected = re.search(rb'^version = "(\d+\.\d+\.\d+)"$', manifest, re.M)
    if not actual or not expected or actual[1] != expected[1]:
        raise ValueError('Packaged About version does not match the manifest')


def stage(revision: str, digest: str) -> Path:
    git = ['git', 'rev-parse', '--verify', '--end-of-options', revision+'^{commit}']
    commit = subprocess.check_output(git, text=True).strip()
    page = Path('dist/index.html').read_bytes()
    if hashlib.sha256(page).hexdigest() != digest:
        raise ValueError('The built editor does not match this release')
    core = embedded(page)
    snapshot = subprocess.check_output(['git','archive','--format=tar',commit,
        'Cargo.toml','package.json','tests','ui','assets','docs','extensions'])
    out = Path(tempfile.mkdtemp(dir='target', prefix='release-'+commit[:10]+'-'))
    with tarfile.open(fileobj=io.BytesIO(snapshot)) as archive:
        archive.extractall(out, filter='data')
    verify_version(page, (out/'Cargo.toml').read_bytes())
    (out/'dist').mkdir()
    (out/'dist/index.html').write_bytes(page)
    dest = out/'target/wasm32-unknown-unknown/release/rillmark.wasm'
    dest.parent.mkdir(parents=True)
    dest.write_bytes(core)
    return out


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('revision')
    parser.add_argument('sha256')
    args = parser.parse_args()
    print(stage(args.revision, args.sha256))
