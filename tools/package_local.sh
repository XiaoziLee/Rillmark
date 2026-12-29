#!/bin/sh
# Local distribution after building the macOS and Web versions.
set -eu
cd "$(dirname "$0")/.."
bundle=dist/Rillmark.app
binary="$bundle/Contents/MacOS/Rillmark"
codesign --verify --deep --strict "$bundle"
python3 -B tools/mac_runtime.py "$bundle"
lipo "$binary" -verify_arch arm64 x86_64
cmp dist/THIRD-PARTY-NOTICES.txt "$bundle/Contents/Resources/THIRD-PARTY-NOTICES.txt"
ditto -c -k --keepParent "$bundle" dist/Rillmark-macOS-universal.zip
unzip -tq dist/Rillmark-macOS-universal.zip
python3 - <<'PY'
from pathlib import Path
import zipfile
dist=Path('dist')
binary='Rillmark.app/Contents/MacOS/Rillmark'
with zipfile.ZipFile(dist/'Rillmark-macOS-universal.zip') as archive:
    assert archive.read(binary)==(dist/binary).read_bytes()
page=(dist/'index.html').read_bytes()
assert (dist/binary).read_bytes().count(page)==2, 'Mac universal slices must embed the current Web editor'
with zipfile.ZipFile(dist/'Rillmark-Web.zip','w',compression=zipfile.ZIP_DEFLATED) as web:
    for file in ['index.html','THIRD-PARTY-NOTICES.txt']:
        web.write(dist/file,file)
    for file in ['数学排版.md','公式与图表.md', '图标与像素.md','media/Rillmark.png']:
        web.write(Path('docs')/file, '示例/'+file)
with zipfile.ZipFile(dist/'Rillmark-Web.zip') as web:
    assert web.testzip() is None
    assert web.read('index.html')==page
print('Both Mac slices and offline Web archive match dist/index.html')
PY
