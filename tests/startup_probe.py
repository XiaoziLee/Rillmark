"""Additional macOS launch fixtures and per-process RSS accounting."""
import json
import os
import shutil
from pathlib import Path
import resource
import subprocess
import sys
import time


def system_path_env():
    """Check what a launched app can resolve by name, without modifying the user's shell."""
    env = {key: value for key, value in os.environ.items()
           if not key.upper().startswith(('NODE_', 'NPM_', 'NVM_', 'ELECTRON_'))}
    env['PATH'] = '/usr/bin:/bin:/usr/sbin:/sbin'
    for tool in ('node', 'nodejs', 'npm', 'npx', 'electron'):
        found = shutil.which(tool, path=env['PATH'])
        if found:
            raise RuntimeError(f'Unexpected executable on the system test path: {found}')
    return env


def single_line(path, mib):
    # No newline, including at the 1 MiB joins. Keep the working set of the
    # generator constant and the byte count identical to the multiline case.
    row = '汉字 **长行** 速度👩🏽‍💻 与公式 $x^2$ '.encode()
    size = 1024**2
    block = (row * (size // len(row))).ljust(size, b' ')
    with path.open('xb') as target:
        for _ in range(mib):
            target.write(block)


def sample(argv, timeout):
    # Run once per fresh interpreter. RUSAGE_CHILDREN is a high-water mark
    # across reaped children; reusing the same interpreter would bias it.
    started = time.monotonic()
    reply = subprocess.run(argv, check=True, capture_output=True, timeout=timeout)
    elapsed = (time.monotonic() - started) * 1000
    rss = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    if rss <= 0:
        raise RuntimeError('missing native host memory measurement')
    return reply, elapsed, rss


def launch(argv, timeout, env=None):
    if sys.platform != 'darwin':
        raise RuntimeError('Extended launch metrics require macOS')
    # The child enforces the timeout on the application itself. Its startup,
    # parsing and shutdown do not enter the reported launch latency.
    proc = subprocess.run([sys.executable, '-B', str(Path(__file__).resolve()), str(timeout), *argv],
                          check=True, capture_output=True, env=env)
    stats = json.loads(proc.stdout)
    reply = subprocess.CompletedProcess(argv, 0, stats['out'].encode(), stats['err'].encode())
    return reply, stats['ms'], stats['rss']


if __name__ == '__main__':
    output, ms, peak = sample(sys.argv[2:], float(sys.argv[1]))
    print(json.dumps(dict(out=output.stdout.decode(), err=output.stderr.decode(), ms=ms, rss=peak)))
