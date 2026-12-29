"""Build an offline VSIX from four fixed extension files. No marketplace calls."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import xml.etree.ElementTree as et
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'extensions/vscode'
DEST = ROOT / 'target/extensions/Rillmark-VSCode-Cursor.vsix'
FILES = ('package.json', 'extension.js', 'launch.js', 'README.md')


def envelope(package):
    root = et.Element('PackageManifest', Version='2.0.0',
                      xmlns='http://schemas.microsoft.com/developer/vsx-schema/2011')
    metadata = et.SubElement(root, 'Metadata')
    et.SubElement(metadata, 'Identity', Language='zh-CN', Id=package['name'],
                  Version=package['version'], Publisher=package['publisher'])
    et.SubElement(metadata, 'DisplayName').text = package['displayName']
    et.SubElement(metadata, 'Description', {'xml:space': 'preserve'}).text = package['description']
    et.SubElement(metadata, 'Categories').text = ','.join(package['categories'])
    props = et.SubElement(metadata, 'Properties')
    for name, value in [('Engine', package['engines']['vscode']), ('ExtensionKind', 'ui'),
                        ('ExecutesCode', 'true'), ('EnabledApiProposals', '')]:
        et.SubElement(props, 'Property', Id='Microsoft.VisualStudio.Code.'+name, Value=value)
    et.SubElement(et.SubElement(root, 'Installation'), 'InstallationTarget',
                  Id='Microsoft.VisualStudio.Code')
    et.SubElement(root, 'Dependencies')
    assets = et.SubElement(root, 'Assets')
    for kind, path in [('Microsoft.VisualStudio.Code.Manifest', 'package.json'),
                       ('Microsoft.VisualStudio.Services.Content.Details', 'README.md')]:
        et.SubElement(assets, 'Asset', Type=kind, Path='extension/'+path, Addressable='true')
    return et.tostring(root, encoding='utf-8', xml_declaration=True)


def content_types():
    root = et.Element('Types', xmlns='http://schemas.openxmlformats.org/package/2006/content-types')
    for ext, kind in [('vsixmanifest','text/xml'), ('js','application/javascript'),
                      ('json','application/json'), ('md','text/markdown')]:
        et.SubElement(root, 'Default', Extension=ext, ContentType=kind)
    return et.tostring(root, encoding='utf-8', xml_declaration=True)


def build():
    items = {'extension/'+name: (SRC / name).read_bytes() for name in FILES}
    items['extension.vsixmanifest'] = envelope(json.loads(items['extension/package.json']))
    items['[Content_Types].xml'] = content_types()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as archive:
        for key in sorted(items):
            entry = zipfile.ZipInfo(key, date_time=(2026,1,1,0,0,0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, items[key], compress_type=zipfile.ZIP_DEFLATED)
    return buf.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, default=DEST)
    path = parser.parse_args().out
    if path.suffix.lower() != '.vsix':
        parser.error('Expected a .vsix destination')
    data = build()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    print(hashlib.sha256(data).hexdigest(), path)
