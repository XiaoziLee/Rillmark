"""Local Mac launch probe. Creates only synthetic Markdown inside a temporary folder."""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse, json, subprocess, time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("rounds", type=int, nargs="?", default=1, choices=range(1,26))
parser.add_argument("--arch", choices=["arm64", "x86_64"], help="run a specific Mac slice, including Rosetta on Apple Silicon")
parser.add_argument("--extended", action="store_true",
                    help="add a single 100 MiB line and measure native process peak RSS on macOS")
parser.add_argument("--system-path", action="store_true",
                    help="limit the child PATH to macOS system directories and reject visible Node.js tools")
parser.add_argument("--app", type=Path, default=Path("dist/Rillmark.app"), help="extracted Mac app to measure")
args = parser.parse_args()
exe = (args.app / "Contents/MacOS/Rillmark").resolve(strict=True)
env = None
if args.system_path:
    from startup_probe import system_path_env
    env = system_path_env()
extended = args.extended
n = args.rounds
arch = args.arch
launcher = ["/usr/bin/arch", "-"+arch] if arch else []
with TemporaryDirectory(prefix="rillmark-") as folder:
    # Keep every input on the same temporary volume. Launch probes measure
    # WebView readiness and reading, independently of Desktop consent dialogs.
    small = Path(folder) / '动能与速度.md'
    small.write_bytes(Path('docs/动能与速度.md').read_bytes())
    files = [None, small]
    line = "一条中文测试段落和 **Markdown**，速度与能量。\n\n".encode()
    # Repeat full UTF-8 lines and fill any remainder with ASCII.
    chunk = (line * (1048576//len(line))).ljust(1048576, b' ')
    for size in [1, 100, 1024]:
        path = Path(folder)/f'{size}MiB.md'
        with path.open('wb') as handle:
            for _ in range(size):
                handle.write(chunk)
        files.append(path)
    if extended:
        from startup_probe import single_line, launch
        path = Path(folder)/'100MiB-single-line.md'
        single_line(path, 100)
        files.append(path)
    for i in range(n):
        for path in files:
            args = launcher + [exe, '--measure-startup'] + ([path] if path else [])
            started = time.monotonic()
            try:
                timeout = 45 if arch=='x86_64' else 15
                if extended:
                    reply, wall, rss = launch(args, timeout, env=env)
                else:
                    reply = subprocess.run(args,check=True,capture_output=True,timeout=timeout,env=env)
                    wall = (time.monotonic()-started)*1000
            except subprocess.TimeoutExpired as err:
                print(json.dumps(dict(timeout=True, name=path.name if path else '未命名.md',
                    phases=(err.stderr or b'').decode(errors='replace').splitlines(),
                    reply=(err.stdout or b'').decode(errors='replace')),ensure_ascii=False),flush=True)
                raise
            result = json.loads(reply.stdout)
            if env is not None:
                result['system_path'] = env['PATH']
            if extended:
                result.update(round=i+1, host_peak_rss_bytes=rss)
            if arch:
                result['architecture'] = arch
            if 'error' in result:
                raise RuntimeError((result['error'], reply.stderr.decode(errors='replace')))
            result['process_ms'] = round(wall,3)
            records = [row.split() for row in reply.stderr.decode(errors='replace').splitlines()
                       if row.startswith('rillmark ')]
            if records:
                phases = {key:float(ms) for _,key,ms in records}
                result['phases_ms'] = phases
                assert phases['main'] <= phases['window'] <= phases['webview'] <= phases['ready']
                if 'editor-request' in phases or 'ready-ipc' in phases:
                    assert len(records) == len(phases), "duplicate startup marker"
                    assert phases['window'] <= phases['editor-request'] <= phases['ready-ipc'] <= phases['ready']
                if 'session' in phases:  # older releases have fewer markers
                    native = ('main', 'session', 'event-loop', 'menu', 'window', 'tab-button', 'webview', 'ready')
                    assert all(phases[a] <= phases[b] for a,b in zip(native, native[1:]))
                    if result.get('skipped') != 'hidden':
                        # performance.now() has its own origin. Compare page
                        # milestones only with other marks from the same page.
                        page = result['web_phases_ms']
                        web = ('bootstrap', 'module-bytes', 'module-request', 'script', 'script-end',
                               'module-ready', 'editor-start', 'status', 'draw', 'hooks')
                        assert page.keys() == set(web)
                        assert all(0 <= page[a] <= page[b] for a,b in zip(web, web[1:]))
                if result.get('skipped')=='hidden':
                    assert 'elapsed_ms' not in result and 'occluded' in phases
                elif path:
                    assert phases['ready'] <= phases['document'] <= phases['file-frame']
                else:
                    assert phases['ready'] <= phases['blank-frame']
            assert result['loaded']==bool(path)
            if path:
                assert result['name']==path.name
                assert result['large']==(path.stat().st_size>2*1048576)
            print(json.dumps(result,ensure_ascii=False),flush=True)
