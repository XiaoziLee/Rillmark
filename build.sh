#!/bin/sh
set -eu
cd "$(dirname "$0")"
cargo +1.99.1 build --locked --lib --release --target wasm32-unknown-unknown
cargo +1.99.1 build --manifest-path tools/wasm-unpack/Cargo.toml --locked --release --target wasm32-unknown-unknown
output=dist/index.html
if [ "${1:-}" = --preview ]; then output=target/preview/index.html; fi
mkdir -p "$(dirname "$output")"
python3 - "$output" <<'PY'
import re, sys, zlib
from pathlib import Path
from base64 import b64encode
from runpy import run_path
from tempfile import NamedTemporaryFile
p=Path('ui')
page=(p/'index.html').read_text()
version=re.search(r'^version = "([0-9]+\.[0-9]+\.[0-9]+)"$',Path('Cargo.toml').read_text(),re.M)
if not version:
    raise ValueError('Missing release version')
page=page.replace('__RILLMARK_VERSION__',version[1])
page=page.replace('__RILLMARK_ICON__',b64encode(Path('assets/Rillmark-64.png').read_bytes()).decode('ascii'))
wasm=Path('target/wasm32-unknown-unknown/release/rillmark.wasm').read_bytes()
for suffix in ('css','js'):
    assets='\n'.join(f.read_text() for f in sorted(p.glob('*.'+suffix)))
    page=page.replace('/*'+suffix+'*/',assets)
unpack=Path('tools/wasm-unpack/target/wasm32-unknown-unknown/release/rillmark_unpack.wasm').read_bytes()
compressed=zlib.compress(wasm,9)
if max(len(wasm),len(compressed))>16*1024*1024:
    raise ValueError('Editor exceeds the offline decoder limit')
page=page.replace('__WASM__',b64encode(compressed).decode('ascii'))
page=page.replace('__CORE_SIZE__',str(len(wasm)))
page=page.replace('__UNPACK__',b64encode(unpack).decode('ascii'))
page=page.replace('/*math-font*/',run_path('assets/lm-math/embed.py')['stylesheet']())
# Parallel preview builds must never leave a partially written document
# visible to a reader already running its regression suite.
dest=Path(sys.argv[1])
with NamedTemporaryFile(mode='w',encoding='utf-8',dir=dest.parent,delete=False) as stage:
    stage.write(page)
temp=Path(stage.name)
try:
    temp.chmod(0o644)
    temp.replace(dest)
finally:
    temp.unlink(missing_ok=True)
PY
echo "$output"
