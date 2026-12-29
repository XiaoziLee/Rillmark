"""D06. Print and convert the same offline manuscript. Run after bash build.sh --preview."""
from argparse import ArgumentParser
from base64 import b64decode
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile
import json
import os
import shutil
import subprocess
import sys

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
BROWSER = ('node', 'tests/bench/combined-export.mjs')
LINK = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'


def run(*args, capture=False, cwd=ROOT, **settings):
    env = dict(os.environ, CARGO_BUILD_JOBS='1', RILLMARK_ENGINE='chromium', RILLMARK_PREVIEW='1',
               RILLMARK_PDF_CHECK='1')
    env.pop('RILLMARK_TEST_CHAPTER', None)
    env.update(settings)
    return subprocess.run(args, cwd=cwd, check=True, timeout=300, env=env,
                          stdout=subprocess.PIPE if capture else None).stdout


def body(xml):
    visible = ''.join(xml.itertext())
    for label in ('三角形测量记录', '两条直角边', '勾股定理', '核验结果与图中标注一致'):
        assert label in visible, label
    assert '$$' not in visible and 'flowchart LR' not in visible


def table(xml, row, cell):
    rows = [[''.join(c.itertext()).strip() for c in r if c.tag.split('}')[-1] in cell]
            for r in xml.findall('.//{*}' + row)]
    assert rows == [['项目', '长度（厘米）'], ['短边', '3'], ['长边', '4'], ['斜边', '5']], rows


def pictures(root, ext, images):
    job = json.loads((root / (ext + '.json')).read_text(encoding='utf-8'))
    assert job['format'] == ext and job['text'].encode() == (root / 'sample.md').read_bytes()
    assert not job.get('settings') and not job.get('cover')
    assert len(job['diagrams']) == 1 and len(images) == 2
    source = Image.open(root / 'triangle.png').convert('RGBA')
    actual = Image.open(BytesIO(images[0])).convert('RGBA')
    assert source.size == actual.size == (860, 320)
    assert source.tobytes() == actual.tobytes()
    assert b64decode(job['diagrams'][0]['png'], validate=True) == images[1]


def docx(root):
    with ZipFile(root / 'diagrams.docx') as book:
        doc = ET.fromstring(book.read('word/document.xml'))
        rel = ET.fromstring(book.read('word/_rels/document.xml.rels'))
        body(doc)
        table(doc, 'tr', ['tc'])
        for tag, count in [('tbl', 1), ('oMath', 2), ('oMathPara', 1), ('rad', 1), ('sSup', 2)]:
            assert len(doc.findall('.//{*}' + tag)) == count, tag
        targets = {r.get('Id'): r.get('Target') for r in rel if r.get('Type').endswith('/image')}
        assert len(targets) == 2 and all(r.get('TargetMode') != 'External' for r in rel)
        images = []
        for drawing in doc.findall('.//{*}inline'):
            key = drawing.find('.//{*}blip').get(LINK)
            path = targets[key]
            assert path.startswith('media/') and path.endswith('.png')
            png = book.read('word/' + path)
            images.append(png)
            w, h = Image.open(BytesIO(png)).size
            rect = drawing.find('{*}extent')
            x, y = int(rect.get('cx')), int(rect.get('cy'))
            assert 0 < x <= 5.401 * 914400 and 0 < y <= 7.201 * 914400
            assert abs(x / y - w / h) < .001
        pictures(root, 'docx', images)


def epub(root):
    with ZipFile(root / 'diagrams.epub') as book:
        chapter = ET.fromstring(book.read('EPUB/text/ch001.xhtml'))
        package = ET.fromstring(book.read('EPUB/content.opf'))
        body(chapter)
        table(chapter, 'tr', ['td', 'th'])
        for tag, count in [('table', 1), ('msqrt', 1), ('msup', 2), ('script', 0)]:
            assert len(chapter.findall('.//{*}' + tag)) == count, tag
        equations = chapter.findall('.//{http://www.w3.org/1998/Math/MathML}math')
        assert [eq.get('display') for eq in equations] == ['inline', 'block']
        manifest = {item.get('href'): item for item in package.findall('.//{*}item')}
        page = manifest['text/ch001.xhtml']
        assert 'mathml' in page.get('properties', '').split()
        assert page.get('id') in [item.get('idref') for item in package.findall('.//{*}itemref')]
        images = []
        for element in chapter.findall('.//{*}img'):
            src = element.get('src')
            assert src.startswith('../media/') and manifest[src[3:]].get('media-type') == 'image/png'
            assert 'max-width:100%' in element.get('style') and element.get('alt')
            images.append(book.read('EPUB/' + src[3:]))
        pictures(root, 'epub', images)
        for name in book.namelist():
            path = Path(name)
            if name.startswith('EPUB/') and '..' not in path.parts and path.suffix in ('.png', '.css', '.xhtml'):
                target = root / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(book.read(name))
    run(*BROWSER, RILLMARK_TEST_OFFICE=str(root), RILLMARK_TEST_CHAPTER=str(root / 'EPUB/text/ch001.xhtml'))


def proof(root, name):
    pdf = str(root / (name + '.pdf'))
    fonts = run('pdffonts', pdf, capture=True)
    (root / (name + '-fonts.txt')).write_bytes(fonts)
    rows = fonts.decode().splitlines()[2:]
    assert rows and all(r.split()[-5] == 'yes' for r in rows), rows
    text = run('pdftotext', '-layout', pdf, '-', capture=True).decode()
    plain = ''.join(text.split())
    assert all(x in plain for x in ['三角形测量记录', '勾股定理', '短边', '长度', '核验结果']), plain
    run('pdftoppm', '-scale-to', '1260', '-png', pdf, str(root / name))
    pages = sorted(root.glob(name + '-*.png'))
    assert len(pages) == 1, pages
    image = Image.open(pages[0]).convert('RGB')
    check_chinese_ink(image, pdf)
    bbox = ImageChops.difference(image, Image.new('RGB', image.size, 'white')).getbbox()
    assert min(bbox[0], bbox[1], image.width - bbox[2], image.height - bbox[3]) > 8, bbox
    colors = image.getcolors(image.width * image.height)
    assert sum(n for n, (r, g, b) in colors if r > 140 and g < 125 and b < 70) > 250
    assert sum(n for n, (r, g, b) in colors if r < 75 and g < 145 and b > 110) > 250
    print(name, 'page', image.size, 'ink bounds', bbox, 'font records', len(rows))


def check_chinese_ink(image, pdf):
    # A missing CJK font can yield a correctly extractable but invisible
    # Chinese title in LibreOffice. Check rasterized ink at Poppler's words.
    xml = ET.fromstring(run('pdftotext', '-bbox', pdf, '-', capture=True))
    page = xml.find('.//{*}page')
    sx = image.width / float(page.get('width'))
    sy = image.height / float(page.get('height'))
    seen = ''
    for word in page.findall('.//{*}word'):
        label = (word.text or '').strip()
        if not label or not all('\u4e00' <= ch <= '\u9fff' for ch in label):
            continue
        seen += label
        coords = [round(float(word.get(k)) * scale) for k, scale in
                  [('xMin', sx), ('yMin', sy), ('xMax', sx), ('yMax', sy)]]
        area = image.crop(coords).convert('L')
        ink = sum(area.histogram()[:192])
        assert ink >= max(4, .02 * area.width * area.height), (
            'Missing visible Chinese ink. Check the renderer CJK fonts.', label, coords, ink)
    assert '三角形测量记录' in seen and '短边' in seen, seen


def office_proof(root):
    # Use a separate profile and a short temporary path. In particular,
    # headless macOS builds can stall when launched in a Desktop directory.
    mac = sys.platform == 'darwin'
    with TemporaryDirectory(prefix='book-', dir='/private/tmp' if mac else None) as temp:
        work = Path(temp)
        profile = work / 'profile'
        profile.mkdir()
        shutil.copyfile(root / 'diagrams.docx', work / 'diagrams.docx')
        settings = dict(HOME=str(profile), XDG_CONFIG_HOME=str(profile / 'config'),
                        XDG_CACHE_HOME=str(profile / 'cache'), SAL_USE_VCLPLUGIN='svp')
        if mac:
            settings.update(TMPDIR='/private/tmp', TEMP='/private/tmp', TMP='/private/tmp')
            # The headless renderer may not read macOS mobile font assets.
            # Local configuration for this one process, no font copying.
            if 'FONTCONFIG_FILE' not in os.environ:
                fonts = ET.Element('fontconfig')
                ET.SubElement(fonts, 'dir').text = '/System/Library/Fonts'
                for pingfang in Path('/System/Library/AssetsV2').glob(
                        'com_apple_MobileAsset_Font*/*/AssetData/PingFang.ttc'):
                    ET.SubElement(fonts, 'dir').text = str(pingfang.parent)
                ET.SubElement(fonts, 'cachedir').text = str(profile / 'cache')
                config = profile / 'fonts.conf'
                ET.ElementTree(fonts).write(config, encoding='utf-8', xml_declaration=True)
                settings.update(FONTCONFIG_FILE=str(config), FONTCONFIG_PATH=str(profile))
        run('soffice', '-env:UserInstallation=' + profile.as_uri(), '--headless', '--invisible',
            '--norestore', '--nodefault', '--nofirststartwizard', '--convert-to', 'pdf',
            '--outdir', temp, 'diagrams.docx', cwd=work, **settings)
        shutil.copyfile(work / 'diagrams.pdf', root / 'diagrams.pdf')
    proof(root, 'diagrams')


def check(root, render_docx):
    run(*BROWSER, RILLMARK_TEST_OFFICE=str(root), RILLMARK_PDF_OUTPUT=str(root))
    run('cargo', '+1.99.1', 'test', '--offline', '--locked', '--manifest-path', 'native/Cargo.toml',
        '--lib', '--quiet', '--', '--ignored', '--exact', 'convert::figures::tests::render_office_fixture',
        RILLMARK_TEST_OFFICE=str(root))
    docx(root)
    epub(root)
    proof(root, 'sample')
    if render_docx:
        office_proof(root)
    print('Markdown SHA-256', sha256((root / 'sample.md').read_bytes()).hexdigest())
    print('Review the page PNGs visually. DOCX raster proof', 'included' if render_docx else 'skipped')


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, help='Keep proof files in a NEW directory')
    parser.add_argument('--render-docx', action='store_true', help='Render DOCX through headless LibreOffice')
    args = parser.parse_args()
    if args.out:
        folder = args.out.resolve()
        folder.mkdir(parents=True)
        check(folder, args.render_docx)
    else:
        with TemporaryDirectory(prefix='combined-', dir=ROOT / 'target') as folder:
            check(Path(folder), args.render_docx)
