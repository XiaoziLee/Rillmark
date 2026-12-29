"""Exercise overlapping offline writes of the preview and continuous reads."""
from pathlib import Path
from subprocess import Popen, run
from time import monotonic, sleep

preview = Path("target/preview/index.html")
command = ["bash", "build.sh", "--preview"]
run(command, check=True)
start = monotonic()
jobs = [Popen(command) for _ in range(3)]
reads = 0
while any(proc.poll() is None for proc in jobs):
    with preview.open("rb") as stream:
        assert stream.read(64).lower().lstrip().startswith(b"<!doctype html>")
        stream.seek(-256, 2)
        assert b"</html>" in stream.read().lower()
    sleep(0.002)
    reads += 1
    assert monotonic()-start < 120
assert all(proc.wait() == 0 for proc in jobs)
assert reads
print(f"{reads} consistent preview reads during three rebuilds")

