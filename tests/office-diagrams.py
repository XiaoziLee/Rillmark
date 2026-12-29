"""Offline DOCX / EPUB checks. Run after bash build.sh --preview."""
from base64 import b64decode
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile
import json
import os
import struct
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
if ENGINE not in ('chromium', 'webkit', 'firefox'):
    raise SystemExit('Expected chromium, webkit or firefox')


def run(*args, **settings):
    env = dict(os.environ, CARGO_BUILD_JOBS='2')
    env.pop('RILLMARK_TEST_CHAPTER', None)
    env.pop('RILLMARK_TEST_OFFICE', None)
    env.update(settings)
    subprocess.run(args, cwd=ROOT, check=True, timeout=240, env=env)


def expected(root, ext):
    job = json.loads((root / (ext + '.json')).read_text(encoding='utf-8'))
    assert job['format'] == ext and len(job['diagrams']) == 2
    return [b64decode(figure['png'], validate=True) for figure in job['diagrams']]


def docx(root):
    with ZipFile(root / 'diagrams.docx') as book:
        doc = ET.fromstring(book.read('word/document.xml'))
        rel = ET.fromstring(book.read('word/_rels/document.xml.rels'))
        targets = {r.get('Id'): r.get('Target') for r in rel if r.get('Type').endswith('/image')}
        assert len(targets) == 2
        assert all(r.get('TargetMode') != 'External' for r in rel)
        images = doc.findall('.//{*}inline')
        for image, original in zip(images, expected(root, 'docx'), strict=True):
            blip = image.find('.//{*}blip')
            rid = blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
            path = targets[rid]
            assert path.startswith('media/') and path.endswith('.png')
            assert book.read('word/' + path) == original
            w, h = struct.unpack('>II', original[16:24])
            rect = image.find('{*}extent')
            x, y = int(rect.get('cx')), int(rect.get('cy'))
            assert 0 < x < 5.41 * 914400 and 0 < y < 7.21 * 914400
            assert abs(x / y - w / h) < .001
        body = ''.join(doc.itertext())
        assert '文稿示例' in body and 'bad unsupported syntax' in body and 'graph LR' not in body


def epub(root):
    with ZipFile(root / 'diagrams.epub') as book:
        chapter = ET.fromstring(book.read('EPUB/text/ch001.xhtml'))
        package = ET.fromstring(book.read('EPUB/content.opf'))
        images = [f.get('href') for f in package.findall('.//{*}item') if f.get('media-type') == 'image/png']
        assert len(images) == 2
        for image, original in zip(chapter.findall('.//{*}img'), expected(root, 'epub'), strict=True):
            href = image.get('src')
            assert href.startswith('../media/') and href[3:] in images
            assert book.read('EPUB/' + href[3:]) == original
            assert 'max-width:100%' in image.get('style')
        for n in book.namelist():
            path = Path(n)
            if n.startswith('EPUB/') and '..' not in path.parts and path.suffix in ('.css', '.xhtml', '.png'):
                target = root / n
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(book.read(n))
        return root / 'EPUB/text/ch001.xhtml'


with TemporaryDirectory(prefix='diagram-check-', dir=ROOT / 'target') as folder:
    base = Path(folder)
    cmd = ('node', 'tests/run.cjs', '--preview', '--engine=' + ENGINE, 'convert-diagrams')
    run(*cmd, RILLMARK_TEST_OFFICE=folder)
    run('cargo', '+1.99.1', 'test', '--offline', '--locked', '--manifest-path', 'native/Cargo.toml',
        '--lib', '--quiet', '--', '--ignored', '--exact', 'convert::figures::tests::render_office_fixture',
        RILLMARK_TEST_OFFICE=folder)
    docx(base)
    run(*cmd, RILLMARK_TEST_CHAPTER=str(epub(base)))
    print(ENGINE, 'PNG contents, package relationships, geometry and offline EPUB presentation passed')
