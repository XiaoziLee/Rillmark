"""Independent byte model for native-window continuous scrolling tests."""
import hashlib

PREFIX = b'\xef\xbb\xbf' + b'x' * 4096
TOKEN = '👩🏽‍💻'.encode()
EXTRA = '紧接着输入🌿'.encode()


def write_sample(path, tail, mib, single):
    """Use only with private test files. Keep memory bounded regardless of length."""
    if type(mib) is not int or mib < 1 or path == tail:
        raise ValueError('invalid sample')
    suffix = '末尾 e\u0301 🌿\r\n未换行'.encode()
    block = bytearray(b'x' * 1048576)
    start = b'y' * 75000 + '末尾\r\n混合\r换行\n\n'.encode() + '正文🌏\r\n\n'.encode() * 70000
    block[:len(start)] = start
    block[-4:] = b'\r\n\r\n'
    if single:
        # One space per original CR or LF. All marker offsets, UTF-8 byte
        # boundaries and the total source length stay identical in both runs.
        table = bytes.maketrans(b'\r\n', b'  ')
        block = block.translate(table)
        suffix = suffix.translate(table)
    size = mib * 1048576
    expected = hashlib.sha256(PREFIX + EXTRA)
    with path.open('wb') as note, tail.open('wb') as reference:
        note.write(PREFIX + TOKEN)
        pending = size - len(PREFIX + TOKEN) - len(suffix)
        for i in range(mib):
            block[50000:50008] = f'{i:08d}'.encode()
            data = block[:min(len(block), pending)]
            data.decode('utf-8')
            note.write(data)
            reference.write(data)
            expected.update(data)
            pending -= len(data)
        note.write(suffix)
        reference.write(suffix)
        expected.update(suffix)
    if pending or path.stat().st_size != size or tail.stat().st_size != size-len(PREFIX + TOKEN):
        raise OSError('truncated native test fixture')
    return expected.digest()
