"""List direct dynamic imports from both Mac slices and the Windows and Ubuntu packages."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile

from check_distribution import check_editor, contents_of_deb
import mac_runtime


def needed(report, system, arch):
    formats = {
        ("Windows", "x86_64"): "COFF-x86-64",
        ("Windows", "aarch64"): "COFF-ARM64",
        ("Ubuntu", "x86_64"): "elf64-x86-64",
        ("Ubuntu", "aarch64"): "elf64-littleaarch64",
    }
    expected = formats[system, arch]
    for field, value in (("Arch", arch), ("Format", expected), ("AddressSize", "64bit")):
        if re.findall(rf"^{field}: (.+)$", report, re.M) != [value]:
            raise ValueError(f"Unexpected {field} for {system} {arch}")
    sections = re.findall(r"^NeededLibraries \[\n((?:  [\w.+-]+\n)+)\]$", report, re.M)
    if len(sections) != 1 or report.count("NeededLibraries [") != 1:
        raise ValueError("Incomplete dependency report")
    libs = sections[0].split()
    if system == "Windows":
        present = "webview2loader.dll" in {name.lower() for name in libs}
    else:
        present = {"libwebkit2gtk-4.1.so.0", "libjavascriptcoregtk-4.1.so.0"} <= set(libs)
    if not present:
        raise ValueError(f"Missing WebView runtime for {system} {arch}")
    return libs


def record(binary, libraries):
    libs = sorted(libraries)
    for lib in libs:
        if re.match(r"^(?:lib)?(?:node(?:js)?|electron)(?:[.-]|$)", Path(lib).name, re.I):
            raise ValueError("Review additional runtime " + lib)
    return {"binary_sha256": sha256(binary).hexdigest(), "direct_imports": libs}


def inventory(dist, readobj):
    editor = (dist / "index.html").read_bytes()
    results = {"editor_sha256": sha256(editor).hexdigest(), "images": {}}
    images = results["images"]
    path = dist / "Rillmark.app/Contents/MacOS/Rillmark"
    mac_runtime.members(path.parents[1])
    universal = path.read_bytes()
    check_editor(universal, editor, 2)
    for arch in ("x86_64", "aarch64"):
        label = "arm64" if arch == "aarch64" else arch
        report = subprocess.check_output(["/usr/bin/otool", "-arch", label, "-L", path], text=True)
        images["macOS " + label] = record(universal, mac_runtime.imports(report))

        win = "x64" if arch == "x86_64" else label
        with ZipFile(dist / f"Rillmark-Windows-{win}.zip") as archive:
            windows = archive.read("Rillmark.exe")
        linux = "amd64" if arch == "x86_64" else label
        ubuntu = contents_of_deb(dist / f"Rillmark-Ubuntu-24.04-{linux}.deb")["usr/bin/rillmark"]
        for system, target, binary in (("Windows", win, windows), ("Ubuntu", linux, ubuntu)):
            check_editor(binary, editor)
            raw = subprocess.check_output([readobj, "--needed-libs", "-"], input=binary)
            images[f"{system} {target}"] = record(binary, needed(raw.decode(), system, arch))
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path)
    parser.add_argument("--readobj", default="llvm-readobj")
    options = parser.parse_args()
    print(json.dumps(inventory(options.dist, options.readobj), indent=2))
