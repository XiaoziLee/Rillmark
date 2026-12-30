"""Mac rendered-view scroll fixture and an independent byte oracle."""
from pathlib import Path
import hashlib
import json
import math
import subprocess

MIB = 1024**2
TOKEN = '👩🏽‍💻'.encode()
INSERTS = ('**甲🌿**', '**乙🍁**', '**丙🌾**')
TAIL = '末尾保留 e\u0301 🌱 无换行'.encode()
PROSE = ('相机的快门保持打开，感光元件接收光线。'
         '将曝光时间从 1/100 秒延长到 1/50 秒，传感器接收的光能约为原来的两倍。').encode()
STAGES = ('before', 'edited', 'undo', 'redo')


def chapter(first):
    rows = bytearray()
    for i in range(1024):
        eol = b'\n\n' if i % 3 == 0 else b'\r\n\r\n'
        start = b'\xef\xbb\xbf' if first and i == 0 else b''
        if i % 16 == 0:
            start += f'## 第 {i//16+1} 组测量\r\n\r\n$$\nE=\\frac{{1}}{{2}}mv^2\n$$\n\n'.encode()
        marker = 'R' if first else 'S'
        start += f'{marker}{i:04} x'.encode() + TOKEN + ' **曝光** $x^2$ 标记 e\u0301，'.encode()
        repeat, left = divmod(1024-len(start)-len(eol), len(PROSE))
        rows += start + PROSE*repeat + b'i'*left + eol
    assert len(rows) == MIB
    return bytes(rows)


def blocks(mib, edited=()):
    if type(mib) is not int or mib < 2:
        raise ValueError('sample must span at least two MiB')
    head = chapter(True)
    for row, insert in zip(edited, INSERTS):
        prefix = f'R{row:04} x'.encode()
        if head.count(prefix + TOKEN) != 1:
            raise ValueError(f'no unique source at row {row}')
        head = head.replace(prefix + TOKEN, prefix + insert.encode())
    yield head
    body = chapter(False)
    for i in range(1, mib):
        # Different chapter numbers expose dropped or repeated MiB regions.
        block = body.replace(b'S0000 x', f'T{i:04} x'.encode(), 1)
        if i == mib-1:
            block = block[:-len(TAIL)] + TAIL
        yield block


def callback_times(stats):
    """Milliseconds to the first visible rAF callback, before display presentation."""
    values = stats.get('frameDelays')
    if not isinstance(values, list) or len(values) != stats['frames'] or any(
            type(v) not in (int, float) or not math.isfinite(v) or v < 0 for v in values):
        raise ValueError('invalid scroll callback samples')
    if not values:
        return None
    samples = sorted(values)
    size = len(samples)
    return dict(count=size, p50=samples[math.ceil(size*.5)-1],
                p95=samples[math.ceil(size*.95)-1], maximum=samples[-1])


def check_result(output, controlled):
    reports = [line.removeprefix('rendered complete ') for line in output.splitlines()
               if line.startswith('rendered complete ')]
    if len(reports) != 1:
        raise ValueError('missing or ambiguous rendered scroll report')
    stats = json.loads(reports[0])
    steps, frames, manual = stats['steps'], stats['frames'], stats['manual']
    if steps < 100 or (frames, manual) != ((0, steps) if controlled else (steps, 0)):
        raise ValueError('incorrect rendered frame evidence')
    a, b, c = stats['rows']
    if not (210 <= a < b < 1024 and b >= 407 and 0 <= c <= 140 and len(set(stats['windows'])) >= 3):
        raise ValueError('did not traverse enough distinct read windows')
    return stats['rows'], callback_times(stats)


def check_bytes(path, mib, edited):
    digest = hashlib.sha256()
    with path.open('rb') as file:
        for i, expected in enumerate(blocks(mib, edited)):
            actual = file.read(len(expected))
            if actual != expected:
                offset = next((n for n, pair in enumerate(zip(expected, actual)) if pair[0] != pair[1]), len(actual))
                raise ValueError(f'{path.name} differs in block {i} at byte {offset}')
            digest.update(actual)
        if file.read(1):
            raise ValueError(f'{path.name} has unexpected trailing bytes')
    return digest.hexdigest()


def run_rendered(exe: Path, work: Path, env, mib, controlled):
    path = work / 'one.md'
    with path.open('wb') as file:
        for block in blocks(mib):
            file.write(block)
    assert path.stat().st_size == mib*MIB
    print('fixture rendered', mib, flush=True)
    run = subprocess.run([exe, '--new-window', 'one.md'], cwd=work, env=env, timeout=210,
                         text=True, check=True, stdout=subprocess.PIPE)
    print(run.stdout, flush=True)
    rows, timings = check_result(run.stdout, controlled)
    if timings is not None:
        print('scroll to callback ms', json.dumps(timings), flush=True)
    observed = [line.split()[2] for line in run.stdout.splitlines() if line.startswith('rendered bytes ')]
    if observed != list(STAGES):
        raise ValueError('incomplete save sequence')
    for stage, edited in zip(STAGES, [[], rows, rows[:2], rows]):
        snapshot = work / f'{stage}.bin'
        digest = check_bytes(snapshot, mib, edited)
        print('verified', mib, 'MiB', stage, digest, flush=True)
        snapshot.unlink()
    if check_bytes(path, mib, rows) != digest:
        raise ValueError('last write disagrees with final receipt')
