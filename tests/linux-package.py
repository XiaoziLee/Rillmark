"""Check both ELF binaries and build local, script-free Ubuntu packages."""
import argparse
import gzip
import hashlib
import io
import os
from pathlib import Path
import re
import runpy
import struct
import subprocess
import tarfile
import tempfile
import tomllib

PROJECT = Path(__file__).resolve().parents[1]
notice_paths = runpy.run_path(str(PROJECT / "tools/deb_layout.py"))["notice_paths"]
ARCHES = {
    "amd64": ("x86_64", 62, "/lib64/ld-linux-x86-64.so.2"),
    "arm64": ("aarch64", 183, "/lib/ld-linux-aarch64.so.1"),
}
DESKTOP = """[Desktop Entry]
Type=Application
Name=Rillmark
Comment=Edit Markdown documents
Comment[zh_CN]=编辑 Markdown 文稿
Exec=/usr/bin/rillmark -- %F
Icon=local.rillmark.editor
Terminal=false
Categories=Utility;TextEditor;
MimeType=text/markdown;text/plain;
Actions=NewDocument;NewWindow;

[Desktop Action NewDocument]
Name=New Blank Document
Name[zh_CN]=新建空白文稿
Exec=/usr/bin/rillmark --new

[Desktop Action NewWindow]
Name=New Window (Startup Preferences)
Name[zh_CN]=新建窗口（按启动偏好）
Exec=/usr/bin/rillmark
""".encode("utf-8")
# Match Ubuntu Noble package names, including t64 transitions.
PROVIDERS = {
    "ld-linux-x86-64.so.2": "libc6 (>= 2.39)",
    "ld-linux-aarch64.so.1": "libc6 (>= 2.39)",
    "libc.so.6": "libc6 (>= 2.39)", "libm.so.6": "libc6 (>= 2.39)",
    "libgcc_s.so.1": "libgcc-s1", "libgtk-3.so.0": "libgtk-3-0t64",
    "libgdk-3.so.0": "libgtk-3-0t64", "libgdk_pixbuf-2.0.so.0": "libgdk-pixbuf-2.0-0",
    "libwebkit2gtk-4.1.so.0": "libwebkit2gtk-4.1-0",
    "libjavascriptcoregtk-4.1.so.0": "libjavascriptcoregtk-4.1-0",
    "libglib-2.0.so.0": "libglib2.0-0t64", "libgio-2.0.so.0": "libglib2.0-0t64",
    "libgobject-2.0.so.0": "libglib2.0-0t64", "libgmodule-2.0.so.0": "libglib2.0-0t64",
    "libsoup-3.0.so.0": "libsoup-3.0-0", "libatk-1.0.so.0": "libatk1.0-0t64",
    "libwayland-client.so.0": "libwayland-client0", "libX11.so.6": "libx11-6",
    "libdbus-1.so.3": "libdbus-1-3", "libharfbuzz.so.0": "libharfbuzz0b",
    "libpango-1.0.so.0": "libpango-1.0-0", "libpangocairo-1.0.so.0": "libpangocairo-1.0-0",
    "libcairo.so.2": "libcairo2", "libcairo-gobject.so.2": "libcairo-gobject2",
    "libz.so.1": "zlib1g",
}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def inspect_elf(binary, arch):
    """Parse ELF64 section tables on the build host without running ldd."""
    _, machine, interpreter = ARCHES[arch]
    check(binary[:6] == b"\x7fELF\x02\x01", "Expected little-endian ELF64")
    kind, cpu = struct.unpack_from("<HH", binary, 16)
    check((kind, cpu) == (3, machine), f"Expected a {arch} PIE")
    table = struct.unpack_from("<Q", binary, 40)[0]
    size, count, names = struct.unpack_from("<HHH", binary, 58)
    rows = [struct.unpack_from("<IIQQQQIIQQ", binary, table + i * size) for i in range(count)]

    def content(row):
        return binary[row[4]:row[4] + row[5]]

    strings = content(rows[names])
    sections = {strings[r[0]:].split(b"\0", 1)[0]: content(r) for r in rows}
    check(sections[b".interp"] == interpreter.encode() + b"\0", "Unexpected loader")
    tags = list(struct.iter_unpack("<QQ", sections[b".dynamic"]))
    check(not any(key in [15, 29] for key, _ in tags), "Embedded runtime search path")
    dynstr = sections[b".dynstr"]
    libs = {dynstr[v:].split(b"\0", 1)[0].decode() for tag, v in tags if tag == 1}
    check({"libgtk-3.so.0", "libwebkit2gtk-4.1.so.0", "libc.so.6"} <= libs, "Missing desktop library")
    check(libs <= set(PROVIDERS), f"Unmapped libraries: {libs - set(PROVIDERS)}")
    glibc = max(tuple(map(int, pair)) for pair in re.findall(rb"GLIBC_(\d+)\.(\d+)", dynstr))
    check(glibc <= (2, 39), "Requires glibc newer than Ubuntu Noble")
    return libs


def compress(entries):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        # Include the package-specific directories even on a minimal system.
        dirs = {path for name in entries for path in Path(name).parents if path != Path(".")}
        for directory in sorted(dirs):
            info = tarfile.TarInfo("./" + str(directory))
            info.type = tarfile.DIRTYPE
            info.mode = 0o755
            info.uname = info.gname = "root"
            tar.addfile(info)
        for name, (mode, payload) in entries.items():
            info = tarfile.TarInfo("./" + name)
            info.mode, info.size = mode, len(payload)
            info.uname = info.gname = "root"
            tar.addfile(info, io.BytesIO(payload))
    return gzip.compress(buffer.getvalue(), compresslevel=6, mtime=0)


def ar_member(name, payload):
    # See deb(5). Keep the mandatory ar members ordered and use short names.
    header = f"{name:<16}{0:<12}{0:<6}{0:<6}{'100644':<8}{len(payload):<10}`\n".encode()
    check(len(header) == 60, "Invalid ar member")
    return header + payload + (b"\n" if len(payload) % 2 else b"")


def payload(binary, version):
    icon = (PROJECT / "mac/mark.svg").read_bytes()
    notices = (PROJECT / "dist/THIRD-PARTY-NOTICES.txt").read_bytes()
    check(notices, "Third-party notices must be generated before packaging")
    # Ubuntu Base filters ordinary documentation but retains copyright.
    # Both locations are regular files so filtering one cannot break the other.
    return {
        **{path: (0o644, notices) for path in notice_paths(version)},
        "usr/bin/rillmark": (0o755, binary),
        "usr/share/applications/local.rillmark.editor.desktop": (0o644, DESKTOP),
        "usr/share/icons/hicolor/scalable/apps/local.rillmark.editor.svg": (0o644, icon),
    }


def package(arch, version, binary, deps):
    files = payload(binary, version)
    needed = ", ".join(sorted({PROVIDERS[name] for name in deps} | {"libx11-6"}))
    control = f"""Package: rillmark
Version: {version}
Section: editors
Priority: optional
Architecture: {arch}
Installed-Size: {sum((len(v[1]) + 1023) // 1024 for v in files.values())}
Maintainer: Rillmark local build <local@localhost.invalid>
Depends: {needed}
Recommends: xdg-desktop-portal, xdg-desktop-portal-gtk, libglib2.0-bin, xdg-utils
Description: Rillmark Markdown editor
 Desktop application for local Markdown documents. Ubuntu 24.04 build.
""".encode()
    return (b"!<arch>\n" + ar_member("debian-binary", b"2.0\n")
            + ar_member("control.tar.gz", compress({"control": (0o644, control)}))
            + ar_member("data.tar.gz", compress(files)))


def verify_deb(file, binary, version, arch):
    def member(name):
        return subprocess.check_output(["tar", "xOf", file, name])

    check(member("debian-binary") == b"2.0\n", "Invalid Debian package marker")
    with tarfile.open(fileobj=io.BytesIO(member("control.tar.gz")), mode="r:gz") as meta:
        desc = meta.extractfile("./control").read().decode().splitlines()
        check("Architecture: " + arch in desc and "Version: " + version in desc, "Wrong metadata")
        check(meta.getnames() == ["./control"], "Unexpected maintainer script")
    with tarfile.open(fileobj=io.BytesIO(member("data.tar.gz")), mode="r:gz") as data:
        expected = payload(binary, version)
        for item in data:
            check((item.uid, item.gid) == (0, 0), "Wrong file ownership")
            if item.isdir():
                check(item.mode == 0o755, "Wrong directory permissions")
                continue
            name = item.name.removeprefix("./")
            check(item.isfile() and name in expected, f"Unexpected file {name}")
            mode, original = expected.pop(name)
            check(item.mode == mode and data.extractfile(item).read() == original, f"Wrong payload {name}")
        check(not expected, "Missing package contents")


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("sysroot", type=Path)
    cli.add_argument("--dest", type=Path, default=PROJECT / "dist")
    args = cli.parse_args()
    version = tomllib.loads((PROJECT / "native/Cargo.toml").read_text())["package"]["version"]
    html = (PROJECT / "dist/index.html").read_bytes()
    check(len(html) > 100_000, "Missing editor")
    rust = ["rustc", "+1.99.1"]
    prefix = Path(subprocess.check_output(rust + ["--print", "sysroot"], text=True).strip())
    host = re.search(r"^host: (.+)$", subprocess.check_output(rust + ["-vV"], text=True), re.M)[1]
    objcopy = prefix / "lib/rustlib" / host / "bin/rust-objcopy"
    args.dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.dest) as temp:
        for arch, (cpu, _, _) in ARCHES.items():
            src = args.sysroot / "cargo-target" / (cpu + "-unknown-linux-gnu") / "release/rillmark-native"
            exe = Path(temp) / arch
            subprocess.run([objcopy, "--strip-unneeded", src, exe], check=True,
                           env=dict(os.environ, DYLD_LIBRARY_PATH=str(prefix / "lib")))
            binary = exe.read_bytes()
            deps = inspect_elf(binary, arch)
            lib = args.sysroot / ("root-" + arch) / "usr/lib" / (cpu + "-linux-gnu")
            for name in deps:
                check((lib / name).is_file(), f"Unresolved system dependency {name}")
            check(html in binary, "Embedded editor out of date, rebuild Linux targets first")
            output = Path(temp) / f"Rillmark-Ubuntu-24.04-{arch}.deb"
            output.write_bytes(package(arch, version, binary, deps))
            verify_deb(output, binary, version, arch)
            print(arch, version, "ELF64", sorted(deps))
        check(html == (PROJECT / "dist/index.html").read_bytes(), "Editor changed while packaging")
        for output in sorted(Path(temp).glob("*.deb")):
            print(hashlib.sha256(output.read_bytes()).hexdigest(), output.name)
            output.replace(args.dest / output.name)


if __name__ == "__main__":
    main()
