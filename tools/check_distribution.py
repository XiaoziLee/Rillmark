"""Check all local desktop and Web packages against one editor, then write SHA256SUMS."""
import hashlib
import io
from pathlib import Path
import runpy
import struct
import tarfile
from types import SimpleNamespace
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
NOTICES = 'THIRD-PARTY-NOTICES.txt'
deb = SimpleNamespace(**runpy.run_path(str(ROOT/'tools/deb_layout.py')))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def contents_of_deb(path, *, metadata=None):
    with path.open('rb') as stream:
        require(stream.read(8) == b'!<arch>\n', 'Bad Debian archive')
        for name in ['debian-binary', 'control.tar.gz', 'data.tar.gz']:
            header = stream.read(60)
            require(header[:16].rstrip() == name.encode(), 'Wrong ar member')
            size = int(header[48:58])
            body = stream.read(size)
            require(len(body) == size, 'Truncated archive')
            if name == 'control.tar.gz':
                with tarfile.open(fileobj=io.BytesIO(body), mode='r:gz') as control:
                    require(control.getnames() == ['./control'] and control.getmembers()[0].isfile(),
                            'Unexpected Debian control files')
                    text = control.extractfile('./control').read()
                    release = deb.version(text)
                    if metadata is not None:
                        for key, value in metadata.items():
                            prefix = (key+': ').encode()
                            fields = [line[len(prefix):] for line in text.splitlines() if line.startswith(prefix)]
                            require(fields == [value.encode()], 'Unexpected Debian field '+key)
            stream.read(size % 2)
        require(not stream.read(1), 'Unexpected trailing payload')
    with tarfile.open(fileobj=io.BytesIO(body), mode='r:gz') as archive:
        files = {}
        for item in archive:
            if item.isdir():
                continue
            name = item.name.removeprefix('./')
            require(item.isfile() and name not in files, 'Unexpected Debian file type or duplicate')
            if name in (deb.NOTICES, deb.COPYRIGHT):
                require((item.mode, item.uid, item.gid) == (0o644, 0, 0), 'Linux notice permissions')
            files[name] = archive.extractfile(item).read()
        deb.check_notices(files, release)
        return files


def check_pe(image, machine):
    require(image[:2] == b'MZ', 'Missing PE image')
    offset, = struct.unpack_from('<I', image, 60)
    require(image[offset:offset+4] == b'PE\0\0', 'Invalid PE signature')
    require(struct.unpack_from('<H', image, offset+4)[0] == machine, 'Mismatched PE target')


def check_editor(binary, editor, copies=1):
    require(editor and binary.count(editor) == copies, 'Different or missing editor')


def embedded_setup(setup, machine, portable):
    check_pe(setup, machine)
    with ZipFile(portable) as win:
        for name in win.namelist():
            data = win.read(name)
            require(data and data in setup, f'Stale setup payload: {name}')


def verify_addons():
    import vsix
    name = 'Rillmark-VSCode-Cursor.vsix'
    require((DIST/name).read_bytes() == vsix.build(), 'Stale editor extension')
    packages = [name]
    for arch, machine in [('x64', 0x8664), ('arm64', 0xaa64)]:
        setup = f'Rillmark-Windows-{arch}-Setup.exe'
        embedded_setup((DIST/setup).read_bytes(), machine, DIST/f'Rillmark-Windows-{arch}.zip')
        packages.append(setup)
    return packages


def verify():
    editor = (DIST/'index.html').read_bytes()
    licenses = (DIST/NOTICES).read_bytes()
    require(licenses, 'Missing notices')
    for name in ['GUST-FONT-LICENSE.txt','README-Latin-Modern-Math.txt','MANIFEST-Latin-Modern-Math.txt']:
        text = (ROOT/'assets/lm-math'/name).read_text(encoding='utf-8').encode()
        require(text in licenses, 'Missing Latin Modern notice: ' + name)
    packages = ['index.html', NOTICES, 'Rillmark-Web.zip', 'Rillmark-macOS-universal.zip']
    with ZipFile(DIST/packages[2]) as web:
        require(web.testzip() is None, 'Corrupt Web archive')
        require(web.read('index.html') == editor and web.read(NOTICES) == licenses, 'Web mismatch')
        for name in ['数学排版.md','公式与图表.md', '图标与像素.md', 'media/Rillmark.png']:
            require(web.read('示例/'+name) == (ROOT/'docs'/name).read_bytes(), 'Stale example')
    with ZipFile(DIST/packages[3]) as mac:
        binary = 'Rillmark.app/Contents/MacOS/Rillmark'
        require(mac.testzip() is None, 'Corrupt Mac archive')
        require(mac.read(binary) == (DIST/binary).read_bytes(), 'Stale Mac bundle')
        require(mac.read('Rillmark.app/Contents/Resources/'+NOTICES) == licenses, 'Mac notices')
        check_editor(mac.read(binary), editor, 2)
    for arch, machine in [('x64', 0x8664), ('arm64', 0xaa64)]:
        packages.append(f'Rillmark-Windows-{arch}.zip')
        with ZipFile(DIST/packages[-1]) as win:
            require(win.testzip() is None and win.read(NOTICES) == licenses, 'Windows archive')
            for name in ['Rillmark.exe', 'libunwind.dll', 'WebView2Loader.dll']:
                check_pe(win.read(name), machine)
            check_editor(win.read('Rillmark.exe'), editor)
    for arch, machine in [('amd64', 62), ('arm64', 183)]:
        packages.append(f'Rillmark-Ubuntu-24.04-{arch}.deb')
        files = contents_of_deb(DIST/packages[-1])
        binary = files['usr/bin/rillmark']
        require(binary.startswith(b'\x7fELF\x02\x01'), 'Expected ELF64 little endian')
        require(struct.unpack_from('<H', binary, 18)[0] == machine, 'Mismatched ELF target')
        require(files['usr/share/doc/rillmark/'+NOTICES] == licenses, 'Linux notices')
        check_editor(binary, editor)
    return packages


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--extras', action='store_true', help='Also require VSIX and Windows installers')
    parser.add_argument('--linux-archives', action='store_true', help='Check matching Ubuntu tarballs')
    args = parser.parse_args()
    names = verify()
    if args.extras:
        names.extend(verify_addons())
    if args.linux_archives:
        import linux_archive
        names.extend(linux_archive.build(ROOT, verify=True))
    lines = [hashlib.sha256((DIST/name).read_bytes()).hexdigest()+'  '+name for name in names]
    (DIST/'SHA256SUMS').write_bytes(('\n'.join(lines)+'\n').encode())
    print('Verified six desktop binaries, Web archive and third-party notices.')
