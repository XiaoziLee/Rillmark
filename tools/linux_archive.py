"""Portable Ubuntu directories from the same two verified builds as the DEBs."""
import argparse
from contextlib import nullcontext
import hashlib
import io
from pathlib import Path
import runpy
import tarfile
import tempfile
import tomllib

from check_distribution import contents_of_deb, check_editor, require, NOTICES, ROOT

builder = runpy.run_path(str(ROOT/'tests/linux-package.py'))
ICON = 'usr/share/icons/hicolor/scalable/apps/local.rillmark.editor.svg'
ARCHES = ('amd64', 'arm64')


def layout(arch, version, binary, deps, icon, notices):
    require(arch in ARCHES and binary and icon and notices, 'Incomplete Ubuntu archive')
    runtime = sorted({builder['PROVIDERS'][name] for name in deps} | {'libx11-6'})
    packages = ', '.join(runtime)
    guide = f"""Rillmark {version} · Ubuntu 24.04 · {arch}

在解压后的目录运行 ./rillmark，或执行 ./rillmark "/path/to/笔记.md"。
正常运行需要桌面会话和系统提供的 GTK 3、WebKitGTK 4.1 等依赖。
所需的软件包为 {packages}。
如需自动安装依赖、应用菜单和文件管理器集成，请使用同架构的 DEB 版。

无需管理员权限。解压版仍使用当前用户的设置、最近文件和恢复目录。
请勿用多个版本同时修改同一篇文稿。删除程序目录前请先移出自己的文件。
"""
    return {
        'Rillmark/rillmark': (0o755, binary),
        'Rillmark/Rillmark.svg': (0o644, icon),
        'Rillmark/README.txt': (0o644, guide.encode()),
        'Rillmark/'+NOTICES: (0o644, notices),
    }


def check_archive(data, entries):
    expected = dict(entries)
    seen_root = False
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
        for item in archive:
            require(item.uid == item.gid == 0 and item.mtime == 0, 'Unexpected ownership or time')
            if item.isdir():
                require(item.name == './Rillmark' and not seen_root and item.mode == 0o755,
                        'Unexpected directory')
                seen_root = True
                continue
            name = item.name.removeprefix('./')
            require(item.isfile() and name in expected, 'Unexpected entry '+name)
            mode, payload = expected.pop(name)
            require(item.mode == mode and item.size == len(payload) and
                    archive.extractfile(item).read() == payload, 'Archive mismatch '+name)
    require(seen_root and not expected, 'Incomplete archive')


def expected_files(root, arch, version):
    dist = root/'dist'
    deb = dist/f'Rillmark-Ubuntu-24.04-{arch}.deb'
    files = contents_of_deb(deb, metadata={
        'Package': 'rillmark', 'Architecture': arch, 'Version': version,
    })
    binary = files['usr/bin/rillmark']
    check_editor(binary, (dist/'index.html').read_bytes())
    deps = builder['inspect_elf'](binary, arch)
    notices = (dist/NOTICES).read_bytes()
    icon = (root/'mac/mark.svg').read_bytes()
    require(files['usr/share/doc/rillmark/'+NOTICES] == notices and files[ICON] == icon,
            'DEB notices or icon differ from this checkout')
    return layout(arch, version, binary, deps, icon, notices)


def build(root, verify=False):
    version = tomllib.loads((root/'native/Cargo.toml').read_text())['package']['version']
    names = []
    target = root/'dist'
    staging = nullcontext(target) if verify else tempfile.TemporaryDirectory(dir=target)
    with staging as work:
        for arch in ARCHES:
            entries = expected_files(root, arch, version)
            name = f'Rillmark-Ubuntu-24.04-{arch}.tar.gz'
            path = Path(work)/name
            if not verify:
                path.write_bytes(builder['compress'](entries))
            check_archive(path.read_bytes(), entries)
            names.append(name)
        if not verify:
            for name in names:
                (Path(work)/name).replace(target/name)
    return names


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    for item in build(args.root.resolve(), args.verify):
        print(hashlib.sha256((args.root/'dist'/item).read_bytes()).hexdigest(), item)
