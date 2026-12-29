#!/usr/bin/env python3
"""Offline macOS system-print and PDF copy test. No physical print jobs."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import resource
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
TOOLCHAIN = "+1.99.1"


def require(value, message):
    if not value:
        raise RuntimeError(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def limits():
    # Apply only to the two hidden application runs, never to the compilers.
    size = 12 * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_FSIZE, (size, size))


def build(tmp):
    env = dict(os.environ, CARGO_BUILD_JOBS="1", CARGO_NET_OFFLINE="true")
    env["CARGO_TARGET_DIR"] = str(Path(env.get("CARGO_TARGET_DIR", tmp / "rust")).resolve())
    output = subprocess.check_output([
        "cargo", TOOLCHAIN, "build", "--release", "--offline", "--locked", "--lib",
        "--manifest-path", ROOT / "native/Cargo.toml", "--message-format=json-render-diagnostics"
    ], cwd=ROOT, env=env)
    crates = {}
    for record in output.splitlines():
        item = json.loads(record)
        if item["reason"] != "compiler-artifact":
            continue
        for path in item["filenames"]:
            if path.endswith(".rlib"):
                crates[item["target"]["name"]] = Path(path)
    # Use this build's exact artifacts. Do not select stale rlibs by glob.
    (tmp / "copy.rs").write_text("""
use rillmark_native::pdf_copy::{Plan,save_copy};
fn main() {
    let plan:Plan=serde_json::from_reader(std::io::stdin()).unwrap();
    save_copy("print.pdf".as_ref(),"copy.pdf".as_ref(),&plan).unwrap();
}
""", encoding="utf8")
    subprocess.run([
        "rustc", TOOLCHAIN, "--edition=2024", "copy.rs", "-o", "make-copy",
        "-L", f"dependency={crates['serde_json'].parent}",
        "--extern", f"serde_json={crates['serde_json']}",
        "--extern", f"rillmark_native={crates['rillmark_native']}"
    ], env=env, cwd=tmp, check=True)
    subprocess.run([
        "swiftc", "-swift-version", "6", "-module-cache-path", tmp / "swift",
        ROOT / "tests/print-pdf-copy-webkit.swift", "-o", "probe"
    ], cwd=tmp, check=True)


def verify(tmp, page):
    def run(*args, **kwargs):
        return subprocess.check_output(args, cwd=tmp, timeout=30, **kwargs)

    def render(name):
        return run("pdftoppm", "-r", "75", name)

    ordinary = run("./probe", "ordinary", page, preexec_fn=limits)
    require(json.loads(ordinary) is None, "Print recipe was enabled by default")
    recipe = run("./probe", "prepare", page, preexec_fn=limits)
    source = tmp / "print.pdf"
    before = digest(source)
    run("./make-copy", input=recipe)
    require(digest(source) == before, "Original PDF changed")
    copy = tmp / "copy.pdf"
    require(copy.read_bytes().startswith(source.read_bytes()), "Not an incremental PDF update")
    result = json.loads(run("./probe", "inspect"))
    require(result["pages"] == 3, result)
    expected = [[1, "杭州", 2], [2, "秋天的第一棵桂树", 2], [3, "树下", 2],
                [1, "苏州", 3], [2, "桂花", 3]]
    rows = result["outline"]
    require([row[:3] for row in rows] == expected, rows)
    require(all(0 < x < 612 and 0 < y <= 792 for *_, x, y in rows), rows)
    require(rows[0][4] > rows[1][4] > rows[2][4] and rows[3][4] > rows[4][4], rows)
    fields = {"Title": "稿件测试 🪐", "Author": "小赵", "Keywords": ["杭州、桂花"],
              "Creator": "本地测试", "Subject": "散文"}
    require(all(result[key] == expected for key, expected in fields.items()), result)
    require(b"urn:rillmark:print:" not in run("pdfinfo", "-url", copy), "Extra marker links")
    require(run("pdffonts", source) == run("pdffonts", copy), "Changed PDF fonts")
    require(run("pdftotext", "-layout", source, "-") == run("pdftotext", "-layout", copy, "-"),
            "Changed extracted text")
    pixels = render("ordinary.pdf")
    require(pixels and pixels == render(source) == render(copy), "Changed printed pixels at 75 dpi")
    print(json.dumps(result, ensure_ascii=False))
    print("Original intact. Identical fonts, text, and three pages of pixels at 75 dpi.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("page", type=Path, nargs="?", default=ROOT / "target/preview/index.html")
    args = parser.parse_args()
    require(sys.platform == "darwin", "Requires macOS with WKWebView and PDFKit")
    for tool in ["cargo", "rustc", "swiftc", "pdfinfo", "pdffonts", "pdftoppm", "pdftotext"]:
        require(shutil.which(tool), f"Missing {tool}")
    page = args.page.resolve(strict=True)
    print("Offline editor SHA-256", digest(page), flush=True)
    with tempfile.TemporaryDirectory(prefix="rillmark-print-") as folder:
        tmp = Path(folder)
        shutil.copyfile(page, tmp / "index.html")
        build(tmp)
        verify(tmp, tmp / "index.html")


if __name__ == "__main__":
    main()
