"""Collect third-party notices from the locked Web and desktop dependency graphs."""
from collections import defaultdict
from html.parser import HTMLParser
import json
from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[1]
LICENSES = ROOT / "tools/licenses"
OUTPUT = ROOT / "dist/THIRD-PARTY-NOTICES.txt"
TOOLCHAIN = "+1.99.1"
TARGETS = ["wasm32-unknown-unknown"] + [
    f"{arch}-{platform}" for arch in ["x86_64", "aarch64"]
    for platform in ["apple-darwin", "unknown-linux-gnu", "pc-windows-msvc", "pc-windows-gnullvm"]
]
# These published crates omit the workspace's license. Match the source
# revision recorded by Cargo; a version bump must not silently reuse a notice.
UPSTREAM = {
    "ae42d22078b98549e987d2f03d12df7b984fde47": ("alloc-stdlib.txt", "LICENSE"),
    "edc2caf886175ccaebe86078c9cfe1ae2a187328": ("webview2-rs.txt", "LICENSE"),
    "dffa41a8a46d3f5565eefbff2de57d38d399f158": ("webview2-rs.txt", "LICENSE"),
    "967839058e85bce488483799ce3c185c40dda556": ("math-core.txt", "LICENSE"),
    "cc80e4a0a90d499b677fdf7743699b4b3a43a989": ("dlopen2.txt", "LICENSE"),
    "b4167b582b2f75f9a1be75495c41b765344fd03c": ("objc2.md", "LICENSE.md"),
    "8852b424193ca41602281b3d7540d7c8ed51e49a": ("objc2.md", "LICENSE.md"),
    "d7d2fa23ceaa5e6096c923b081040e5d81b3b9df": ("objc2.md", "LICENSE.md"),
    "7b1abfd750a2cacaea71d6a56ecfb83cb7de560b": ("objc2.md", "LICENSE.md"),
    "8d214f5477365ffcbcbb7de058c86ed9a518efb7": ("objc2.md", "LICENSE.md"),
}
LOADER = "1.0.3800.47"


def crates():
    packages = {}
    platforms = defaultdict(set)
    graphs = [(target, "Cargo.toml" if target.startswith("wasm") else "native/Cargo.toml")
              for target in TARGETS]
    graphs.append(("wasm32-unknown-unknown", "tools/wasm-unpack/Cargo.toml"))
    for target, manifest in graphs:
        info = json.loads(subprocess.check_output([
            "cargo", TOOLCHAIN, "metadata", "--locked", "--format-version", "1",
            "--manifest-path", manifest, "--filter-platform", target
        ], cwd=ROOT))
        for pkg in info["packages"]:
            if not pkg["source"]:
                continue
            key = (pkg["name"], pkg["version"])
            packages[key] = pkg
            platforms[key].add(target)
    for key in sorted(packages):
        yield packages[key], platforms[key]


def documents(pkg):
    folder = Path(pkg["manifest_path"]).parent
    files = set()
    for item in folder.iterdir():
        if item.name.upper().startswith(("LICENSE", "LICENCE", "COPYING", "COPYRIGHT", "NOTICE")):
            files.update(item.rglob("*") if item.is_dir() else [item])
    if pkg.get("license_file"):
        files.add(folder / pkg["license_file"])
    emitted = False
    for file in sorted(files):
        if file.is_file() and file.stat().st_size:
            yield file.relative_to(folder).as_posix(), file.read_text(encoding="utf-8")
            emitted = True
    if not emitted:
        revision = json.loads((folder / ".cargo_vcs_info.json").read_bytes())["git"]["sha1"]
        if revision not in UPSTREAM:
            raise ValueError(f"No packaged license for {pkg['name']} {pkg['version']} at {revision}")
        local, original = UPSTREAM[revision]
        source = f"{pkg['repository']}/blob/{revision}/{original}"
        yield source, (LICENSES / local).read_text(encoding="utf-8")
    if pkg["name"] == "webview2-com-sys":
        for arch in ("x64", "arm64"):
            if LOADER.encode("utf-16-le") not in (folder / arch / "WebView2Loader.dll").read_bytes():
                raise ValueError(f"Check {arch} WebView2Loader.dll version and license")
        source = f"https://www.nuget.org/packages/Microsoft.Web.WebView2/{LOADER}/License"
        yield "WebView2Loader.dll " + source, (LICENSES / f"WebView2Loader-{LOADER}.txt").read_text(
            encoding="utf-8")


class PlainText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, text):
        self.parts.append(text)

    def handle_endtag(self, tag):
        if tag in {"p", "td", "li", "tr", "pre", "h1", "h2", "h3", "h4"}:
            self.parts.append("\n")


def standard_library():
    sysroot = subprocess.check_output(["rustc", TOOLCHAIN, "--print", "sysroot"], text=True).strip()
    folder = Path(sysroot) / "share/doc/rust"
    parser = PlainText()
    parser.feed((folder / "COPYRIGHT-library.html").read_text(encoding="utf-8"))
    parser.close()
    yield "Rust 1.99.1 / COPYRIGHT-library.html", "".join(parser.parts)
    for name in ("MIT.txt", "Apache-2.0.txt", "LLVM-exception.txt"):
        yield "Rust 1.99.1 / " + name, (folder / "licenses" / name).read_text(encoding="utf-8")


def collect():
    # Index exact duplicate texts together. Version and file origin remain
    # visible even when several crates ship the same license verbatim.
    bodies = {}
    index = ["Rillmark · Third-party notices",
             "Includes build dependencies. Individual distributions use a subset.",
             "Targets: " + ", ".join(TARGETS), ""]

    def record(origin, text):
        if not text.strip():
            raise ValueError(f"Empty notice {origin}")
        ref = bodies.setdefault(text, len(bodies) + 1)
        index.append(f"  [{ref}] {origin}")

    math_path = ROOT / "assets/lm-math"
    index.extend(["Latin Modern Math 1.959", "  https://ctan.org/pkg/lm-math",
                  "  https://mirrors.ctan.org/fonts/lm-math.zip"])
    for name in ["GUST-FONT-LICENSE.txt", "README-Latin-Modern-Math.txt", "MANIFEST-Latin-Modern-Math.txt"]:
        record("Latin Modern Math / " + name, (math_path / name).read_text(encoding="utf-8"))
    index.extend(["", "Rich 14.2.0    MIT (emoji alias data, adapted)",
                  "  https://github.com/Textualize/rich/blob/v14.2.0/rich/_emoji_codes.py"])
    record("Rich / LICENSE", (ROOT / "assets/emoji/LICENSE").read_text(encoding="utf-8"))
    index.extend(["", "reveal.js 6.0.2    MIT (offline presentations)",
                  "  https://registry.npmjs.org/reveal.js/-/reveal.js-6.0.2.tgz"])
    record("reveal.js / LICENSE", (ROOT / "native/src/convert/reveal/LICENSE").read_text(encoding="utf-8"))
    for origin, text in standard_library():
        record(origin, text)
    for pkg, targets in crates():
        name, version = pkg["name"], pkg["version"]
        index.extend(["", f"{name} {version}    {pkg['license'] or 'See license file'}",
                      f"  https://crates.io/crates/{name}/{version}",
                      "  " + ", ".join(sorted(targets))])
        for origin, text in documents(pkg):
            record(origin, text)
    for text, ref in bodies.items():
        index.extend(["", "=" * 70, f"[{ref}]", text])
    return "\n".join(index)


if __name__ == "__main__":
    result = collect()
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_bytes(result.encode("utf-8"))
    print(OUTPUT)
