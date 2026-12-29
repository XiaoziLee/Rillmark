"""Compare first status formatting or dense range planning in hidden WKWebViews."""
import argparse
from hashlib import sha256
import json
import math
import os
from pathlib import Path
from statistics import median
import subprocess
from tempfile import TemporaryDirectory
import time


ROOT = Path(__file__).resolve().parents[2]
ORIGINAL = """const documentStats = (() => {
  const box = $('#count'), format = n => n.toLocaleString('zh-CN');
"""
PHASES = [
    ("status", "S0", "S8"),
    ("blank layout", "connected", "forceLayout"),
    ("load layout", "receive", "laidOut"),
    ("activate", "laidOut", "active"),
    ("input handler", "active", "input"),
    ("connected to input", "connected", "input"),
    ("script to input", "start", "input"),
]


def variants(page, flow_before=None):
    """Measure first invocations only. Fail if any instrumentation site moved."""
    if flow_before:
        before = flow_before.read_text()
        candidate = (ROOT / "ui/flow.js").read_text()
        connection = "    call = connect(instance.exports);"
        if page.count(connection) != 1:
            raise ValueError("Cannot find the Rust bridge")
        page = page.replace(connection, connection + """
    const invoke = call;
    __times.rangeCalls=0;
    __times.rangeMs=0;
    call=request=>{
      if(request.op!=='streamRanges')return invoke(request);
      const t=performance.now(),answer=invoke(request);
      __times.rangeCalls++;
      __times.rangeMs+=performance.now()-t;
      return answer;
    };""")
    else:
        before = ORIGINAL
        candidate = (ROOT / "ui/stats.js").read_text().split("  const source = ()")[0]
    token = candidate if candidate in page else before
    if not candidate or not before or page.count(token) != 1:
        raise ValueError("Expected exactly one copy of the tested module")
    for site, replacement in [
        ("    start();\n", "    __m('connected');start();\n"),
        ("function status(){", "function status(){\n  if(!('S0' in __times))__m('S0');"),
        ("  hooks.status.forEach(fn=>fn());", "  hooks.status.forEach(fn=>fn());if(!('S8' in __times))__m('S8');"),
        ("    document.body.dataset.ready='true';",
         "    document.body.dataset.ready='true';active.field.getBoundingClientRect();__m('forceLayout');"),
    ]:
        if page.count(site) != 1:
            raise ValueError(f"Missing or ambiguous marker {site!r}")
        page = page.replace(site, replacement)
    a, b = page.replace(token, before), page.replace(token, candidate)
    if a == b or a.replace(before, candidate) != b:
        raise ValueError("Unexpected variant differences")
    return {"A": a, "B": b}


def load():
    top = subprocess.check_output(["top", "-l", "1", "-n", "0", "-stats", "cpu"], text=True)
    return {"load": os.getloadavg(), "date": time.strftime("%F %T %Z"),
            "cpu": top.split("CPU usage: ")[-1].splitlines()[0]}


def digest(text):
    return sha256(text.encode("utf-8")).hexdigest()


def shapes(paged):
    return ('page-rows', 'page-line') if paged else ('small', 'dense')


def measure(page, rounds, flow_before=None, paged=False):
    pages = variants(page, flow_before)
    results = {"source": digest(page), "variants": {k: digest(v) for k, v in pages.items()}, "series": []}
    if paged:
        results["paged"] = True
    if flow_before:
        results["flow"] = [digest(flow_before.read_text()), digest((ROOT / "ui/flow.js").read_text())]
    with TemporaryDirectory() as scratch:
        here = Path(scratch)
        for label, content in pages.items():
            (here / f"{label}.html").write_text(content)
        app = here / "probe"
        subprocess.run(["swiftc", "-swift-version", "6", "-module-cache-path", here / "cache",
                        Path(__file__).with_suffix(".swift"),
                        "-o", app], check=True)
        for reverse in [False, True]:
            batch = {"before": load(), "runs": []}
            for i in range(rounds):
                for j, size in enumerate(shapes(paged)):
                    for kind in ("BA" if (i + j + reverse) % 2 else "AB"):
                        raw = subprocess.check_output([app, here / f"{kind}.html", size], timeout=25)
                        sample = json.loads(raw)["sample"]
                        batch["runs"].append(dict(sample, size=size, version=kind, round=i))
                        time.sleep(.18)
            batch["after"] = load()
            results["series"].append(batch)
    return results


def checked_runs(data):
    """The paired wins below are meaningful only for intact counterbalanced runs."""
    paged = data.get("paged", False)
    if paged and "flow" not in data:
        raise ValueError("Missing flow instrumentation")
    series = data["series"]
    if len(series) != 2 or len(series[0]["runs"]) != len(series[1]["runs"]):
        raise ValueError("Expected two equal batches")
    rows = []
    for batch, sample in enumerate(series):
        runs = sample["runs"]
        if not runs or len(runs) % 4:
            raise ValueError("Incomplete round")
        for index, row in enumerate(runs):
            trial, offset = divmod(index, 4)
            size = shapes(paged)[offset // 2]
            version = "AB"[(trial + offset // 2 + offset % 2 + batch) % 2]
            if (row["round"], row["size"], row["version"]) != (trial, size, version):
                raise ValueError("Unexpected variant, order or pairing")
            rows.append(row)
    if any(x["hidden"] is not True for x in rows):
        raise ValueError("Do not combine visible and hidden WKWebView measurements")
    for entry in rows:
        expected = 65536 if paged else {"small": 40, "dense": 1048568}[entry["size"]]
        if entry["bytes"] != expected:
            raise ValueError("Synthetic document size mismatch")
        clock = entry["clock"]
        marks = [clock[k] for k in ("start", "connected", "S0", "S8", "forceLayout",
                                    "receive", "laidOut", "active", "input")]
        if not all(math.isfinite(t) for t in marks) or marks != sorted(marks):
            raise ValueError("Invalid measurement clock")
        if "flow" in data:
            calls, duration = clock["rangeCalls"], clock["rangeMs"]
            if (type(calls) is not int or calls < 0 or bool(calls) != (entry["size"] != "small")
                    or not 0 <= duration <= clock["input"] - clock["connected"]):
                raise ValueError("Invalid range-plan counters")
    return rows


def summary(data):
    rows = checked_runs(data)
    labels = shapes(data.get("paged", False))
    if "flow" in data:
        for size in labels:
            if size == "small":
                continue
            for version in "AB":
                scans = [x["clock"] for x in rows if x["version"] == version and x["size"] == size]
                print(size, version, "range calls", [r["rangeCalls"] for r in scans],
                      "median ms", round(median(r["rangeMs"] for r in scans), 3))
    for size in ("all", *labels):
        for label, start, end in PHASES:
            if (size == "all") != (end in ("S8", "forceLayout")):
                continue
            a, b = [
                [round(x["clock"][end] - x["clock"][start], 3) for x in rows
                 if x["version"] == version and size in ("all", x["size"])]
                for version in "AB"
            ]
            if not a or len(a) != len(b):
                raise ValueError("Incomplete pair")
            print(f"{size:5} {label:20} {median(a):6g} -> {median(b):6g} ms   "
                  f"B faster in {sum(y < x for x, y in zip(a, b))}/{len(a)} pairs")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--page", type=Path, default=ROOT / "target/preview/index.html")
    parser.add_argument("--flow-before", type=Path,
                        help="Compare a prior flow.js against the current one, keeping the same formatter")
    parser.add_argument("--paged", action="store_true", help="Compare just the initial 64 KiB of long prose and a single line")
    parser.add_argument("--rounds", type=int, choices=range(1, 21), default=3)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true", help="Validate variant construction without running the browser")
    mode.add_argument("--summary", type=Path, help="Summarize recorded data without invoking a browser")
    mode.add_argument("--output", type=Path, help="Run a new experiment and save to a new JSON file")
    args = parser.parse_args()
    if args.paged and not args.flow_before:
        parser.error("--paged requires --flow-before")
    if args.summary:
        summary(json.loads(args.summary.read_text()))
    elif args.check:
        for label, content in variants(args.page.read_text(), args.flow_before).items():
            print(label, digest(content))
    else:
        if args.output.exists():
            parser.error("Choose a new output path")
        data = measure(args.page.read_text(), args.rounds, args.flow_before, args.paged)
        with args.output.open("x") as out:
            json.dump(data, out, ensure_ascii=False, indent=2)
        summary(data)


if __name__ == "__main__":
    main()
