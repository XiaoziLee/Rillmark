"""Lossless WOFF 1.0 container for the bundled Latin Modern Math OTF."""
from base64 import b64encode
from pathlib import Path
from struct import pack, unpack_from
from zlib import compress


def woff(raw):
    flavor, count = unpack_from('>4sH', raw)
    offset = 44 + count * 20
    directory = []
    payload = bytearray()
    tables = [unpack_from('>4sIII', raw, 12 + i * 16) for i in range(count)]
    for tag, checksum, start, length in sorted(tables, key=lambda t: t[2]):
        original = raw[start:start + length]
        block = compress(original, 9)
        if len(block) >= length:
            block = original
        entry = pack('>4sIIII', tag, offset + len(payload), len(block), length, checksum)
        directory.append(entry)
        payload.extend(block)
        payload.extend(bytes(-len(block) % 4))
    header = pack('>4s4sIHHIHHIIIII', b'wOFF', flavor, offset + len(payload),
                  count, 0, len(raw), 1, 959, 0, 0, 0, 0, 0)
    return header + b''.join(sorted(directory)) + payload


def stylesheet():
    root = Path(__file__).parent
    font = woff((root / 'latinmodern-math.otf').read_bytes())
    license_text = (root / 'GUST-FONT-LICENSE.txt').read_text(encoding='utf-8')
    css = (root / 'typeset.css').read_text(encoding='utf-8')
    return css.replace('__LICENSE__', license_text).replace('__WOFF__', b64encode(font).decode())
