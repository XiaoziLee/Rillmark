"""Optional 100 MiB launch measurements in the diskless Ubuntu test guest."""
import hashlib
import json
from functools import lru_cache
import math
from pathlib import Path
import re


SCRIPT = Path(__file__).parent / "guest/linux-startup.sh"
MIB = 1 << 20
SIZE = 100 * MIB
ROWS = {
    "100MiB.md": "一条中文测试段落和 **Markdown**，速度与能量。\n\n",
    "100MiB-single-line.md": "汉字 **长行** 速度👩🏽‍💻 与公式 $x^2$ ",
}
PARAGRAPHS, SINGLE = ROWS
MODES = {"both": (PARAGRAPHS, SINGLE), "paragraphs": (PARAGRAPHS,), "single": (SINGLE,)}
NATIVE = ("main", "session", "event-loop", "window", "webview", "ready", "document")
WEB = ("bootstrap", "module-bytes", "module-request", "script", "script-end",
       "module-ready", "editor-start", "status", "draw", "hooks")


def block(name):
    # Match tests/startup.py and tests/startup_probe.py. Repeating on the
    # guest keeps both the initramfs and the host's generator bounded.
    row = ROWS[name].encode()
    return (row * (MIB // len(row))).ljust(MIB, b" ")


@lru_cache(maxsize=2)
def digest(name):
    chunk = block(name)
    checksum = hashlib.sha256()
    for _ in range(100):
        checksum.update(chunk)
    return checksum.hexdigest()


def require(ok, why):
    if not ok:
        raise ValueError("Ubuntu startup: " + why)


def plan(mode, rounds):
    require(type(mode) is str and mode in MODES and type(rounds) is int and 1 <= rounds <= 3,
            "invalid sample plan")
    return MODES[mode]


def script(mode, rounds):
    names = " ".join(plan(mode, rounds))
    return f"names='{names}'\nrounds={rounds}\n" + SCRIPT.read_text()


def spec(mode, rounds):
    return {"mode": mode, "rounds": rounds, "script_sha256": hashlib.sha256(script(mode, rounds).encode()).hexdigest(),
            "samples": {name: digest(name) for name in MODES[mode]}}


def unique_pairs(pairs):
    data = dict(pairs)
    require(len(data) == len(pairs), "duplicate JSON field")
    return data


def stamp(value):
    return type(value) in (int, float) and 0 <= value <= 300_000 and math.isfinite(value)


def phases(lines, reply):
    # Rust Instant and performance.now() have distinct origins. Only
    # validate relative ordering within each of the two series.
    native = {}
    for line in lines:
        match = re.fullmatch(r"rillmark ([a-z-]+) ([0-9]+\.[0-9]{3})", line)
        require(match, "malformed native marker")
        key, value = match[1], float(match[2])
        require(key not in native and stamp(value), "duplicate or invalid native timestamp")
        native[key] = value
    # Older builds lack this pair. The WebView can initiate navigation
    # inside its constructor, before the builder returns to the host.
    bridge = ("editor-request", "ready-ipc")
    if any(key in native for key in bridge):
        require(all(key in native for key in ("window", *bridge, "ready"))
                and native["window"] <= native[bridge[0]] <= native[bridge[1]] <= native["ready"],
                "incomplete or inverted WebView markers")
    keys = [key for key in native if key != "blank-frame" and key not in bridge]
    require(keys[:len(NATIVE)] == list(NATIVE), "incomplete or reordered native timestamps")
    require(list(native.values()) == sorted(native.values()), "non-monotonic native clock")
    if "blank-frame" in native:
        require(native["ready"] <= native["blank-frame"], "unexpected initial blank frame")
    tail = keys[len(NATIVE):]
    if reply.get("skipped") == "hidden":
        require(tail in (["content-hidden", "occluded"], ["content-visible", "occluded"], ["occluded"])
                and set(reply) == {"skipped", "large", "loaded", "name"}, "invalid hidden receipt")
        return {"visible": False, "skipped": "hidden"}
    require(tail == ["content-visible", "file-frame"] and list(native)[-1] == "file-frame",
            "missing visible file frame")
    require(set(reply) == {"elapsed_ms", "web_phases_ms", "large", "loaded", "name"}
            and stamp(reply["elapsed_ms"]) and reply["elapsed_ms"] + 0.001 >= native["file-frame"],
            "invalid elapsed time")
    web = reply["web_phases_ms"]
    require(type(web) is dict and web.keys() == set(WEB) and all(stamp(x) for x in web.values())
            and all(web[a] <= web[b] for a, b in zip(WEB, WEB[1:])), "invalid WebView phases")
    return {"visible": True, "elapsed_ms": reply["elapsed_ms"], "phases_ms": native, "web_phases_ms": web}


def report(output, mode, rounds, acceleration):
    names = plan(mode, rounds)
    require(acceleration in ("hvf", "tcg"), "unknown acceleration")
    rows = iter(line for line in output.splitlines() if line.startswith(("RILLMARK_", "rillmark ", "{"))
                and not line.startswith("RILLMARK_KERNEL "))

    def expect(text):
        require(next(rows, None) == text, "missing or unexpected " + text.split()[0])

    expect("RILLMARK_USER 1000")
    for name in names:
        expect(f"RILLMARK_INPUT {name} {SIZE} {digest(name)}")
    reports = []
    last = 0
    for index in range(1, rounds + 1):
        for name in names:
            expect(f"RILLMARK_LAUNCH {index} {name}")
            events = []
            line = next(rows, "")
            while line.startswith("rillmark "):
                events.append(line)
                line = next(rows, "")
            reply = json.loads(line, object_pairs_hook=unique_pairs)
            require(isinstance(reply, dict) and reply.get("name") == name
                    and reply.get("loaded") is True and reply.get("large") is True, "wrong or unloaded document")
            result = phases(events, reply)
            rss = re.fullmatch(r"RILLMARK_VMHWM ([1-9]\d*) ([1-9]\d*)", next(rows, ""))
            require(rss and int(rss[2]) <= 2304 * 1024, "missing host process high-water mark")
            real = re.fullmatch(r"RILLMARK_REAL (\d+\.\d{2}) (\d+\.\d{2}) 0", next(rows, ""))
            require(real, "missing lifetime or nonzero program exit")
            start, stop = (int(t.replace(".", "")) * 10 for t in real.groups())
            require(last <= start < stop, "overlapping or negative process interval")
            last = stop
            expect(f"RILLMARK_UNCHANGED {name} {SIZE} {digest(name)}")
            result.update(name=name, size=SIZE, sha256=digest(name), round=index,
                          acceleration=acceleration, display="Xvfb", first_launch=not reports,
                          file_cache="ramfs", application_cache="reused" if reports else "fresh")
            if result["visible"]:
                require(result["elapsed_ms"] <= stop - start + 10, "frame falls outside process lifetime")
                result.update(process_ms=stop-start, host_sampled_hwm_bytes=int(rss[2])*1024,
                              host_samples=int(rss[1]))
            reports.append(result)
    expect("RILLMARK_EXIT 0")
    require(next(rows, None) is None, "trailing protocol data")
    return reports
