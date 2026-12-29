"""Offline check from the file picker through Rust, Pandoc and W3C EPUBCheck."""
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_STORED
import argparse
import os
import struct
import subprocess

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('engine', choices=('chromium', 'webkit', 'firefox'))
parser.add_argument('epubcheck', type=Path, help='Path to a local W3C EPUBCheck JAR')
parser.add_argument('--java', default='java', help='JVM executable')
args = parser.parse_args()


def run(*argv, **extra):
    env = dict(os.environ, CARGO_BUILD_JOBS='2')
    env.pop('RILLMARK_TEST_BOOK', None)
    env.pop('RILLMARK_VIEW_BOOK', None)
    env.update(extra)
    subprocess.run(argv, cwd=ROOT, check=True, timeout=240, env=env)


def inspect(book, root):
    with ZipFile(book) as z:
        first = z.infolist()[0]
        assert first.filename == 'mimetype' and first.compress_type == ZIP_STORED
        assert not first.extra and z.read(first) == b'application/epub+zip'
        assert z.testzip() is None and len(z.namelist()) == len(set(z.namelist()))
        opf = ET.fromstring(z.read('EPUB/content.opf'))
        assert opf.find('.//{*}title').text == '第一章 & 欢迎'
        for key, expected in (('creator', '小白 & 小黑'), ('publisher', '新园出版社'),
                              ('language', 'zh-Hans'), ('rights', '保留权利'), ('date', '2024-02-29')):
            assert opf.find(f'.//{{*}}{key}').text == expected
        title = ET.fromstring(z.read('EPUB/text/title_page.xhtml'))
        assert title.find('.//{*}p[@class="subtitle"]').text == '图文 <样例>'
        sheet = z.read('EPUB/styles/stylesheet1.css').decode()
        assert sheet.endswith('h1{color:#244789;}\np{text-indent:2em;}\n')
        manifest = {m.get('id'): m for m in opf.findall('.//{*}item')}
        cover, = [m for m in manifest.values() if 'cover-image' in m.get('properties', '').split()]
        assert cover.get('media-type') == 'image/png'
        assert opf.find('.//{*}meta[@name="cover"]').get('content') == cover.get('id')
        file = z.read('EPUB/' + cover.get('href'))
        assert file.startswith(b'\x89PNG\r\n\x1a\n') and struct.unpack('>II', file[16:24]) == (1600, 2400)
        assert b'private-author' not in file and b'Exif' not in file
        order = [manifest[i.get('idref')].get('href') for i in opf.findall('.//{*}itemref')]
        assert order[0] == 'text/rillmark-cover.xhtml' and order[-2:] == ['text/ch001.xhtml', 'text/ch002.xhtml']
        assert 'nav.xhtml' in order
        page = ET.fromstring(z.read('EPUB/' + order[0]))
        assert page.find('.//{*}img').get('src') == '../' + cover.get('href')
        assert len([m for m in manifest.values() if m.get('media-type') == 'image/png']) == 2
        for name in z.namelist():
            assert '秘密照片'.encode() not in z.read(name)
            assert '私人文件.css'.encode() not in z.read(name)
            assert '作者草稿'.encode() not in z.read(name)
            if not name.startswith('EPUB/') or not name.endswith(('.xhtml', '.css', '.png')):
                continue
            assert '..' not in PurePosixPath(name).parts and '\\' not in name and ':' not in name
            target = root / name
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(z.read(name))


with TemporaryDirectory(prefix='epub-test-', dir=ROOT / 'target') as folder:
    base = Path(folder)
    test = ('node', 'tests/run.cjs', '--preview', '--engine=' + args.engine, 'epub-cover')
    run(*test, RILLMARK_TEST_BOOK=folder)
    run('cargo', '+1.99.1', 'test', '--offline', '--locked', '--manifest-path', 'native/Cargo.toml',
        '--lib', '--quiet', '--', '--ignored', '--exact', 'convert::epub::cover::tests::render_book_fixture',
        RILLMARK_TEST_BOOK=folder)
    book = base / 'book.epub'
    inspect(book, base)
    run(args.java, '-jar', args.epubcheck.resolve(), '--failonwarnings', book)
    run(*test, RILLMARK_VIEW_BOOK=folder)
    print(args.engine, 'EPUBCheck, cover art, chapter navigation and offline diagram tests passed')
