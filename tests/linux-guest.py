"""Run a local Rillmark DEB or portable archive in an isolated, diskless Ubuntu Noble guest."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import gzip
import hashlib
import importlib.util
import io
import json
import lzma
import os
from pathlib import Path
import re
import runpy
import stat
import struct
import subprocess
import sys
import tarfile
import tempfile
import zlib
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location("sysroot", Path(__file__).with_name("linux-sysroot.py"))
sysroot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sysroot)
deb_layout = SimpleNamespace(**runpy.run_path(str(Path(__file__).resolve().parents[1] / "tools/deb_layout.py")))
startup_probe = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name("linux-startup.py"))))

KERNEL = "linux-image-6.8.0-31-generic"
EDIT_SOURCE = Path(__file__).parent / "guest/linux-guest-edit.rs"
INK_SOURCE = Path(__file__).parent / "guest/webkit-math.rs"
INK_FIXTURE = Path(__file__).with_name("math-ink-webkit.swift")
SELECTION_SOURCE = INK_SOURCE.with_name("webkit-selection.rs")
DPKG_SOURCE = Path(__file__).parent / "guest/linux-dpkg.sh"
PORTABLE_SOURCE = Path(__file__).parent / "guest/linux-portable.sh"
DPKG_FILES = {
    "usr/bin/rillmark": 0o755,
    "usr/share/applications/local.rillmark.editor.desktop": 0o644,
    "usr/share/icons/hicolor/scalable/apps/local.rillmark.editor.svg": 0o644,
    deb_layout.NOTICES: 0o644,
}
BASE = "busybox-static libc6 libgcc-s1 libcap-ng0".split()
DESKTOP = """xvfb xkb-data x11-xkb-utils fonts-dejavu-core dbus-daemon
libglib2.0-bin libgtk-3-0t64 libwebkit2gtk-4.1-0 bubblewrap xdg-dbus-proxy
gsettings-desktop-schemas""".split()


def records(cache, arch, work):
    signed = cache / (arch + ".InRelease")
    status = subprocess.check_output(
        ["gpgv", "--keyring", cache / "archive-key.gpg", "--status-fd=1", signed],
        env={**os.environ, "GNUPGHOME": str(work)}, text=True)
    if not re.search(r"^\[GNUPG:\] VALIDSIG " + sysroot.KEY + " ", status, re.M):
        raise ValueError("Unrecognized Ubuntu signing key")
    release = signed.read_text()
    if "\nCodename: noble\n" not in release:
        raise ValueError("Expected Ubuntu Noble")
    result = {}
    for component, name in [("main", "Packages"), ("universe", "Universe")]:
        path = cache / f"{arch}.{name}.xz"
        index = f"{component}/binary-{arch}/Packages.xz"
        checksum = re.search(r"^ ([0-9a-f]{64})\s+\d+ "+re.escape(index)+"$", release, re.M)[1]
        compressed = path.read_bytes()
        if hashlib.sha256(compressed).hexdigest() != checksum:
            raise ValueError(f"Invalid signed index {path}")
        fields = re.compile(rb"^(Package|Depends|Pre-Depends|Filename|SHA256|Size|Provides): (.+)$", re.M)
        for paragraph in lzma.decompress(compressed).split(b"\n\n"):
            info = {k.decode(): v.decode() for k, v in fields.findall(paragraph)}
            if "Package" in info:
                result[info["Package"]] = info
    return result


def packages(db, desktop, dpkg=False):
    # The kernel is booted directly. No host package installation, triggers,
    # firmware, bootloader, virtual disk, guest network or shared filesystems.
    todo = BASE + (DESKTOP if desktop else [])
    seen = {KERNEL, "util-linux"}
    while todo:
        name = todo.pop()
        if name in seen:
            continue
        seen.add(name)
        for clause in db[name].get("Depends", "").split(","):
            candidates = [c.strip().split(" ")[0].split(":")[0] for c in clause.split("|")]
            if dep := next((c for c in candidates if c in db), None):
                todo.append(dep)
    if dpkg:
        # Include the official dpkg toolchain and ldconfig, plus the tools'
        # normal and early dependencies. Do not expand the existing minimal
        # desktop selection into a full Debian distribution.
        tools = set()
        todo = ["dpkg", "libc-bin"]
        while todo:
            name = todo.pop()
            if name in tools:
                continue
            tools.add(name)
            for field in ("Pre-Depends", "Depends"):
                for clause in db[name].get(field, "").split(","):
                    if not clause.strip():
                        continue
                    variants = [v.strip().split()[0].split(":")[0] for v in clause.split("|")]
                    dep = next((v for v in variants if v in db), None)
                    if not dep:
                        raise ValueError(f"Cannot provide {name} dependency {clause}")
                    todo.append(dep)
        seen.update(tools)
    return [db[p] for p in sorted(seen)]


def download(info, args):
    path = info["Filename"]
    if not path.startswith("pool/") or ".." in path.split("/"):
        raise ValueError(path)
    file = Path(args.arch) / Path(path).name
    sha = info["SHA256"]
    for base in (args.cache, args.work):
        local = base / file
        if local.exists() and sysroot.digest(local) == sha:
            return local
    if not args.fetch:
        raise FileNotFoundError(file)
    local = sysroot.get(sysroot.ARCHIVES[args.arch]+"/"+path, args.work / file, sha)
    print("verified", file, flush=True)
    return local


class Initrd:
    """Write Linux newc records, never materializing Linux paths on macOS."""
    def __init__(self, stream):
        self.stream = stream
        self.names = {}

    def write(self, name, mode, data=b"", device=(0, 0), links=1, target=None):
        if name in self.names:
            return
        if name.startswith("/") or ".." in name.split("/") or not name:
            raise ValueError(name)
        if "/" in name:
            self.write(name.rsplit("/", 1)[0], stat.S_IFDIR | 0o755)
        inode = self.names[target] if target else len(self.names)+1
        self.names[name] = inode
        path = name.encode()+b"\0"
        fields = (inode, mode, 0, 0, links, 0, len(data), 0, 0, *device, len(path), 0)
        header = b"070701"+b"".join(b"%08x" % value for value in fields)+path
        self.stream.write(header+b"\0"*(-len(header) % 4))
        self.stream.write(data)
        self.stream.write(b"\0"*(-len(data) % 4))

    def add_package(self, path, kernel):
        data = subprocess.check_output(["bsdtar", "xOf", path, "data.tar.*"])
        if data[:4] == b"\x28\xb5\x2f\xfd":
            data = subprocess.check_output(["zstd", "-dq"], input=data)
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:*") as archive:
            counts = Counter(entry.linkname for entry in archive.getmembers() if entry.islnk())
            for entry in archive:
                name = entry.name.removeprefix("./").rstrip("/")
                if not name or name.startswith(("usr/share/man/", "usr/share/doc/",
                    "usr/share/locale/", "usr/share/help/", "usr/share/info/", "usr/share/lintian/")):
                    continue
                if path.name.startswith(KERNEL+"_") and name.startswith("boot/vmlinuz-"):
                    blob = archive.extractfile(entry).read()
                    kernel.write_bytes(gzip.decompress(blob) if blob.startswith(b"\x1f\x8b") else blob)
                    continue
                if path.name.startswith("util-linux_") and name != "usr/bin/setpriv":
                    continue
                if name.split("/")[0] in ("bin","lib","lib64","sbin"):
                    name = "usr/"+name
                if entry.issym():
                    self.write(name, stat.S_IFLNK | 0o777, entry.linkname.encode())
                elif entry.islnk() and entry.linkname.removeprefix("./") in self.names:
                    self.write(name, stat.S_IFREG | (entry.mode & 0o777),
                               links=1+counts[entry.linkname], target=entry.linkname.removeprefix("./"))
                elif entry.isfile() or entry.islnk():
                    self.write(name, stat.S_IFREG | (entry.mode & 0o777), archive.extractfile(entry).read(),
                               links=1+counts[entry.name])
                elif entry.isdir():
                    self.write(name, stat.S_IFDIR | 0o755)


INIT = """#!/usr/bin/busybox sh
export PATH=/usr/bin:/usr/sbin:/bin:/sbin
/usr/bin/busybox --install -s /usr/bin
mount -t proc proc /proc
mount -t sysfs sysfs /sys
mount -t devtmpfs devtmpfs /dev
mkdir -p /dev/shm /dev/pts /tmp /run/user/1000 /home/probe /var/lib/dbus
mount -t devpts devpts /dev/pts
mount -t tmpfs tmpfs /dev/shm
chmod 1777 /dev/shm /tmp
echo RILLMARK_KERNEL "$(uname -srmo)"
echo 'root:x:0:0:root:/root:/bin/sh' >/etc/passwd
echo 'probe:x:1000:1000:probe:/home/probe:/bin/sh' >>/etc/passwd
echo 'root:x:0:' >/etc/group
echo 'probe:x:1000:' >>/etc/group
echo '127.0.0.1 localhost' >/etc/hosts
echo '879f82162a4b4341a721ea071b76c472' >/etc/machine-id
ln -s /etc/machine-id /var/lib/dbus/machine-id
export HOME=/home/probe XDG_RUNTIME_DIR=/run/user/1000
chown 1000:1000 "$HOME" "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
if [ -f /rillmark-enospc-guest ]; then
  mkdir /rillmark-quota &&
    mount -t tmpfs -o size=5m,nodev,nosuid,noexec,uid=1000,gid=1000,mode=700 \
      rillmark-quota /rillmark-quota || poweroff -f
fi
export USER=probe LOGNAME=probe LANG=C
if [ -f /rillmark-dpkg-guest ]; then
  /bin/sh /rillmark-dpkg-guest unpack || { echo RILLMARK_EXIT 125; poweroff -f; exit 1; }
fi
if [ -f /ink/index.html ] || [ -f /portable.tar.gz ] || { [ -x /usr/bin/rillmark ] && [ ! -e /entry.desktop ]; }; then
  /usr/bin/glib-compile-schemas /usr/share/glib-2.0/schemas
  for path in /usr/lib/*/gio/modules; do gio-querymodules "$path"; done
  export DISPLAY=:99
  Xvfb :99 -nolisten tcp -screen 0 1280x900x24 -noreset &
  n=0
  while [ ! -S /tmp/.X11-unix/X99 ] && [ "$n" -lt 20 ]; do sleep 1; n=$((n+1)); done
fi
cd "$HOME"
/usr/bin/setpriv --reuid=1000 --regid=1000 --clear-groups /bin/sh /probe
result=$?
if [ -f /rillmark-dpkg-guest ]; then
  /bin/sh /rillmark-dpkg-guest remove || result=1
fi
echo RILLMARK_EXIT "$result"
# The startup probe prints its buffered timing rows just before poweroff.
# Allow the emulated UART to drain, outside the measured process interval.
if [ -d /startup ]; then sleep 1; fi
poweroff -f
"""

TRASH_PROBE = """set -e
test "$(id -u)" = 1000
echo RILLMARK_USER "$(id -u)"
/usr/bin/rillmark-trash-test --color never --test-threads=1 --include-ignored folder::trash::linux::tests
echo RILLMARK_TRASH_OK
"""

LOCATE_PROBE = """set -e
test "$(id -u)" = 1000
echo RILLMARK_USER "$(id -u)"
export RILLMARK_TEST_BUS=disposable
dbus-run-session -- /usr/bin/rillmark-locate-test --color never --test-threads=1 --include-ignored folder::locate
echo RILLMARK_LOCATE_OK
"""

EDIT_PROBE = """set -eu
test "$(id -u)" = 1000
echo RILLMARK_USER "$(id -u)"
test "$DISPLAY" = :99
test -S /tmp/.X11-unix/X99
dbus-run-session -- /usr/bin/rillmark-edit-test
"""


def ink_fixture(source):
    # Use the very same JS body as the macOS automation, including the
    # selectors and script colors. A format change must fail visibly.
    parts = re.findall(r'webView\.callAsyncJavaScript\(#"""\n(.*?)\n\s*"""#,', source, re.S)
    if len(parts) != 1 or any(required not in parts[0] for required in (
            "18,32,64", "rgb(230,0,0)", "rgb(0,0,230)", "repeat(3,180px)/repeat(5,200px)")):
        raise ValueError("Expected the paired 15-cell WebKit math fixture")
    return parts[0].encode()


def webkit_driver(folder, paths, args, mode):
    js = folder / (mode+".js")
    if mode in ("selection", "ime"):
        xtst_stub(folder, paths)
        source, tools = SELECTION_SOURCE, getattr(args, mode+"_tools")
        case = getattr(args, "ime_case", None) or "failure"
        request = json.dumps(bool(getattr(args, "ime_save", False)))
        prefix = f"const scenario={json.dumps(case)},saveDuringPreedit={request};\n".encode() if mode == "ime" else b""
        js.write_bytes(prefix+source.with_name(f"webkit-{mode}.js").read_bytes())
    else:
        source, tools = INK_SOURCE, args.math_tools
        js.write_bytes(ink_fixture(INK_FIXTURE.read_text()))
    target = ("aarch64" if args.arch == "arm64" else "x86_64") + "-unknown-linux-gnu"
    linker = tools.resolve() / ("link-" + args.arch)
    executable = folder / (mode+"-test")
    subprocess.run(["rustc", "+1.99.1", "--edition=2024", "--target", target,
                    *(["--cfg", "ime"] if mode == "ime" else []),
                    "-C", f"linker={linker}", "-L", f"native={folder}", source, "-o", executable], check=True,
                   env={**os.environ, "RILLMARK_WEBKIT_JS": str(js.resolve())})
    return executable


def ink_page(deb, arch, html):
    release = archive_tools()
    contents = release.contents_of_deb(deb, metadata={"Package": "rillmark", "Architecture": arch})
    release.check_editor(contents["usr/bin/rillmark"], html)
    return html


def ink_png(output):
    """Recover the native image without allowing a guest-specified output path."""
    image = bytearray()
    pieces = (row for row in output.splitlines() if row.startswith("ink.png "))
    for index, row in enumerate(pieces):
        prefix = f"ink.png {index} "
        if not row.startswith(prefix) or not re.fullmatch("[0-9a-f]{2,256}", row[len(prefix):]):
            raise ValueError("Missing or invalid snapshot segment")
        image.extend(bytes.fromhex(row[len(prefix):]))
    if (not image.startswith(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"+struct.pack(">II", 1000, 540))
            or not image.endswith(b"\0\0\0\0IEND\xaeB\x60\x82")):
        raise ValueError("Expected a complete 1000×540 WebKitGTK image")
    pos = 8
    types = []
    while pos < len(image):
        size = int.from_bytes(image[pos:pos+4], "big")
        end = pos+8+size
        if end+4 > len(image) or int.from_bytes(image[end:end+4], "big") != zlib.crc32(image[pos+4:end]):
            raise ValueError("WebKitGTK snapshot checksum mismatch")
        types.append(image[pos+4:pos+8])
        pos = end+4
    if b"IDAT" not in types or types.count(b"IEND") != 1:
        raise ValueError("Missing or duplicate WebKitGTK snapshot")
    return bytes(image)


def ink_report(output):
    rows = [line for line in output.splitlines() if line.startswith("RILLMARK_INK_")]
    if (len(rows) != 5 or not re.fullmatch(r"RILLMARK_INK_WEBKIT \d+\.\d+\.\d+", rows[0])
            or rows[1] != "RILLMARK_INK_READY" or rows[4] != "RILLMARK_INK_OK"):
        raise RuntimeError("Incomplete WebKitGTK ink report")
    report = {"name": "math-ink", "webkitgtk": rows[0].split()[1]}
    for color, line in zip(["red", "blue"], rows[2:4]):
        values = json.loads(line.removeprefix("RILLMARK_INK_"+color.upper()+" "))
        if not isinstance(values, list) or len(values) != 15 or any(
                type(value) is not int or not 2 <= value <= 200*180 for value in values):
            raise RuntimeError(f"Missing or invalid {color} strokes")
        report[color] = values
    if any(r+b > 200*180 for r, b in zip(report["red"], report["blue"])):
        raise RuntimeError("Overlapping script colors")
    return [report]


def selection_report(output):
    rows = [line for line in output.splitlines() if line.startswith("RILLMARK_SELECTION_")]
    # The seventh page starts with 终点. The backward selection starts
    # just after the two leading Unicode characters and the UTF-8 BOM.
    tail = len("\r\n\r后文\n\n".encode()) + 720000 * len("尾".encode())
    original = 6*65536 + len("终点".encode()) + tail
    saved = len("\ufeff首🌿abc".encode()) + tail
    if (len(rows) != 5 or not re.fullmatch(r"RILLMARK_SELECTION_WEBKIT \d+\.\d+\.\d+", rows[0])
            or rows[1:4] != [f"RILLMARK_SELECTION_KEYS {phase}" for phase in ("type", "undo", "redo")]
            or rows[4] != f"RILLMARK_SELECTION_OK original={original} saved={saved} saves=1 mode_guards=2 backward=1 redo=1"):
        raise RuntimeError("Delayed selection input, save, view safeguards or history did not match")
    return [{"name": "delayed-selection", "webkitgtk": rows[0].split()[1],
             "original": original, "saved": saved, "saves": 1, "source_guard": True,
             "readonly_guard": True, "backward_undo": True, "redo": True}]


def ime_report(output, case="failure", *, ime_save=False):
    rows = [line for line in output.splitlines() if line.startswith("RILLMARK_IME_")]
    size = 6*65536 + len("末尾\r\n\r结尾\n\n".encode()) + 2_200_000
    failure, cancel = case == "failure", case == "cancel"
    final = size if cancel or failure else 2_200_000 + len("\ufeff前😀首\r\n\r结尾\n\n".encode())
    saves = int(ime_save and not failure)
    receipt = (f"RILLMARK_IME_OK trusted=1 composition=1 rejected={int(failure)} "
               f"candidate={'none' if cancel else 'U+9996'} dialogs={int(failure)} saves={saves} original={size}")
    if not failure:
        receipt += f" final={final}"
    if ime_save:
        receipt += " preedit_save=1"
        if saves:
            receipt += f" saved={final}"
    if (case not in ("success", "cancel", "failure") or len(rows) != 4
            or not re.fullmatch(r"RILLMARK_IME_WEBKIT \d+\.\d+\.\d+", rows[0])
            or rows[1:3] != ["RILLMARK_IME_KEYS preedit", "RILLMARK_IME_KEYS "+("cancel" if cancel else "commit")]
            or rows[3] != receipt):
        raise RuntimeError("Missing GTK preedit, selection read failure or first confirmed candidate")
    report = {"name": "selection-ime", "webkitgtk": rows[0].split()[1],
              "original": size, "final": final, "candidate": None if cancel else "首", "trusted": True,
              "case": case, "recovery": failure, "saves": saves}
    if ime_save:
        report.update(preedit_save=True, saved=final if saves else None)
    return [report]


def xtst_stub(folder, paths):
    # Pull the link stub from the same signed, hash-checked package already
    # going into this guest. Never load or install it on the host.
    deb = next(p for p in paths if p.name.startswith("libxtst6_"))
    archive = subprocess.check_output(["bsdtar", "xOf", deb, "data.tar.*"])
    library = subprocess.check_output(["bsdtar", "xOf", "-", "*libXtst.so.6.*"], input=archive)
    (folder / "libXtst.so").write_bytes(library)


def edit_driver(folder, paths, args):
    xtst_stub(folder, paths)
    target = ("aarch64" if args.arch == "arm64" else "x86_64") + "-unknown-linux-gnu"
    linker = args.edit_tools.resolve() / ("link-" + args.arch)
    executable = folder / "edit-test"
    subprocess.run(["rustc", "+1.99.1", "--edition=2024", "--target", target,
                    "-C", f"linker={linker}", "-L", f"native={folder}",
                    EDIT_SOURCE, "-o", executable], check=True)
    return executable

# The only "rillmark" on this test image is an argument recorder. Read
# the exact launcher descriptor generated by this checkout, not a user
# supplied .desktop file. This mode never installs a desktop package.
ENTRY_RECORDER = """#!/bin/sh
set -eu
test "$1" = --
case "$#" in
  1) touch "$HOME/blank.ok";;
  4) test "$2" = "$FIRST"; test "$3" = "$SECOND"; test "$4" = "$THIRD"
     touch "$HOME/multiple.ok";;
  *) exit 1;;
esac
"""

ENTRY_PROBE = """set -eu
test "$(id -u)" = 1000
echo RILLMARK_USER "$(id -u)"
export FIRST="$HOME/--new" SECOND="$HOME/笔记 100% #1.md" THIRD="$HOME/引号'和?&.txt"
touch "$FIRST" "$SECOND" "$THIRD"
dbus-run-session -- gio launch /entry.desktop
dbus-run-session -- gio launch /entry.desktop "$FIRST" "$SECOND" "$THIRD"
for n in 1 2 3 4 5 6 7 8 9 10; do
  if [ -f "$HOME/blank.ok" ] && [ -f "$HOME/multiple.ok" ]; then
    echo RILLMARK_ENTRY_OK
    exit 0
  fi
  sleep 1
done
exit 1
"""

PROBE = """set -e
test "$(id -u)" = 1000
echo RILLMARK_USER "$(id -u)"
if [ -x /usr/bin/rillmark ]; then
  test -S /tmp/.X11-unix/X99
  for name in sample.md paged.md; do
    if [ -f "/$name" ]; then
      cp "/$name" "$name"
      dbus-run-session -- /usr/bin/rillmark --measure-startup "$HOME/$name"
      cmp "/$name" "$name"
      echo RILLMARK_UNCHANGED "$name"
    fi
  done
fi
"""


def dpkg_manifest(snapshot):
    # Only Rillmark's script-free, fixed payload may be unpacked as guest
    # root. Inspect in memory; no DEB member is extracted to a host path.
    def ar(*cmd):
        return subprocess.check_output(["bsdtar", *cmd])

    if (ar("-tf", snapshot).splitlines() != [b"debian-binary", b"control.tar.gz", b"data.tar.gz"]
            or ar("-xOf", snapshot, "debian-binary") != b"2.0\n"):
        raise ValueError("Unexpected application archive")
    metadata = ar("-xOf", snapshot, "control.tar.gz")
    with tarfile.open(fileobj=io.BytesIO(metadata), mode="r:gz") as control:
        if control.getnames() != ["./control"] or not control.getmembers()[0].isfile():
            raise ValueError("Unexpected package scripts or metadata")
        release = deb_layout.version(control.extractfile("./control").read())
    data = ar("-xOf", snapshot, "data.tar.gz")
    missing = DPKG_FILES.copy()
    missing.update({name: 0o644 for name in deb_layout.notice_paths(release)})
    directories = {str(path) for name in missing for path in Path(name).parents if path != Path(".")}
    checksums = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as files:
        for member in files:
            name = member.name.removeprefix("./")
            if member.uid != 0 or member.gid != 0:
                raise ValueError("Unexpected payload ownership")
            if member.isdir() and name in directories and member.mode == 0o755:
                directories.remove(name)
                continue
            if not member.isfile() or not member.size or missing.pop(name, None) != member.mode:
                raise ValueError("Unexpected application file, type or mode")
            checksums[name] = hashlib.sha256(files.extractfile(member).read()).hexdigest()
    if missing:
        raise ValueError("Incomplete application payload")
    deb_layout.check_notices(checksums, release)
    return "".join(f"{digest}  /{name}\n" for name, digest in checksums.items()).encode("ascii")


def needs_history(version):
    if not re.fullmatch(r"[0-9]+\.[0-9]+(?:\.[0-9]+)?", version):
        raise ValueError("Unknown editing probe version")
    return tuple(map(int, version.split(".")[:2])) >= (0, 19)


def emoji_sample(limited=False):
    """The macOS continuous 4 MiB fixture, shortened only on the 5 MiB volume."""
    size = 2359296 if limited else 4194304
    prefix = b"\xef\xbb\xbf" + b"x"*4096
    token = "👩🏽‍💻".encode()
    suffix = "末尾 e\u0301 🌿\r\n未换行".encode()
    block = bytearray(b"x"*1048576)
    first = b"y"*75000 + "末尾\r\n混合\r换行\n\n".encode() + "正文🌏\r\n\n".encode()*70000
    block[:len(first)] = first
    block[-4:] = b"\r\n\r\n"
    tail = bytearray()
    for i in range(4):
        block[50000:50008] = f"{i:08d}".encode()
        tail.extend(block[:size-len(prefix+token+suffix)-len(tail)])
    tail.extend(suffix)
    tail.decode("utf-8")
    if len(prefix+token+tail) != size:
        raise ValueError("Unexpected ZWJ sample size")
    return prefix, token, bytes(tail)


def large_edit_block(index=0):
    """Unique, ordered 1 MiB blocks after the existing mixed-ending 4 MiB sample."""
    header = f"\r\nblock {index:04d}\r\n".encode()
    line = "第 **100** MiB 边界，滚动并保留原文。🌏\r\n短段落\r结尾\n\n".encode()
    tail = "\r\n末尾 e\u0301 🌿，保留未换行".encode()
    available = 1048576 - len(header) - len(tail)
    return header + (line * (available // len(line))).ljust(available, b" ") + tail


@lru_cache(maxsize=1)
def large_edit_hashes():
    prefix, token, rest = emoji_sample()
    digests = {key: hashlib.sha256(prefix+replacement+rest)
               for key, replacement in (("original", token), ("deleted", b""), ("typed", b"q"))}
    for index in range(4, 100):
        block = large_edit_block(index)
        for digest in digests.values():
            digest.update(block)
    return {name: digest.hexdigest() for name, digest in digests.items()}


def archive_tools():
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
    try:
        import linux_archive as release
        return release
    finally:
        sys.path.pop(0)


def portable_manifest(deb, arch, version, payload):
    # Never expand the tarball on the host. The only accepted layout is the
    # release builder's, including the executable and installed legal notices.
    release = archive_tools()
    files = release.contents_of_deb(deb, metadata={
        "Package": "rillmark", "Architecture": arch, "Version": version})
    binary = files["usr/bin/rillmark"]
    libs = release.builder["inspect_elf"](binary, arch)
    entries = release.layout(arch, version, binary, libs, files[release.ICON], files[deb_layout.NOTICES])
    release.check_archive(payload, entries)
    return {Path(name).name: hashlib.sha256(data).hexdigest() for name, (_, data) in entries.items()}


def build(folder, paths, args):
    # Decoding a compressed ramdisk inside TCG costs more than loading raw
    # CPIO. Build a fresh archive for every run, even when the cache is hot.
    package = {}
    with (folder / "initrd.cpio").open("wb") as out:
        image = Initrd(out)
        image.write("init", stat.S_IFREG | 0o755, INIT.encode())
        trash = getattr(args, "trash_tests", None)
        locate = getattr(args, "locate_tests", None)
        entry = getattr(args, "entry_tests", False)
        portable = getattr(args, "portable", None)
        startup = getattr(args, "startup", None)
        mode = next((name for name, tool in (("selection", "selection_tools"), ("ime", "ime_tools"),
                                             ("ink", "math_tools")) if getattr(args, tool, None)), None)
        webkit = webkit_driver(folder, paths, args, mode) if mode else None
        edit = edit_driver(folder, paths, args) if getattr(args, "edit_tools", None) else None
        selected = TRASH_PROBE if trash else LOCATE_PROBE if locate else PROBE
        if startup:
            rounds = args.startup_rounds or 1
            selected = startup_probe.script(startup, rounds)
            package["startup"] = startup_probe.spec(startup, rounds)
            for name in startup_probe.MODES[startup]:
                image.write(f"startup/{name}.block", stat.S_IFREG | 0o444, startup_probe.block(name))
        if webkit:
            selected = EDIT_PROBE.replace("rillmark-edit-test", f"rillmark-{mode}-test")
            package["fixture_sha256"] = sysroot.digest(folder / (mode+".js"))
            if mode == "ime":
                package["ime_case"] = args.ime_case or "failure"
                if getattr(args, "ime_save", False):
                    package["ime_save"] = True
            if getattr(args, "preview_page", None):
                page = args.preview_page.read_bytes()
                image.write("ink/index.html", stat.S_IFREG | 0o444, page)
                package.update(preview=True, html_sha256=hashlib.sha256(page).hexdigest())
                print("Unpackaged preview", package["html_sha256"], flush=True)
        if edit:
            selected = PORTABLE_SOURCE.read_text() if portable else EDIT_PROBE
            image.write("rillmark-edit-guest", stat.S_IFREG | 0o444)
            if getattr(args, "emoji", False):
                sample = b"".join(emoji_sample(getattr(args, "enospc", False)))
                image.write("rillmark-emoji-guest", stat.S_IFREG | 0o444, sample)
                package["emoji"] = True
            if getattr(args, "enospc", False):
                image.write("rillmark-enospc-guest", stat.S_IFREG | 0o444)
        if entry:
            selected = ENTRY_PROBE
        image.write("probe", stat.S_IFREG | 0o644, selected.encode())
        image.write("dev/console", stat.S_IFCHR | 0o600, device=(5, 1))
        for name in ("etc", "sys", "proc", "tmp", "run"):
            image.write(name, stat.S_IFDIR | 0o755)
        for name in ("lib", "lib64", "bin", "sbin"):
            image.write(name, stat.S_IFLNK | 0o777, ("usr/"+name).encode())
        for path in paths:
            image.add_package(path, folder / "vmlinuz")
        if entry:
            descriptor = runpy.run_path(str(Path(__file__).with_name("linux-package.py")))["DESKTOP"]
            image.write("entry.desktop", stat.S_IFREG | 0o644, descriptor)
            image.write("usr/bin/rillmark", stat.S_IFREG | 0o755, ENTRY_RECORDER.encode())
            package["desktop_sha256"] = hashlib.sha256(descriptor).hexdigest()
        if trash or locate or edit or webkit:
            kind = "trash" if trash else "locate" if locate else mode or "edit"
            data = (trash or locate or edit or webkit).read_bytes()
            machine = 183 if args.arch == "arm64" else 62
            if data[:6] != b"\x7fELF\x02\x01" or int.from_bytes(data[18:20], "little") != machine:
                raise ValueError("Expected a Linux ELF64 test executable for this architecture")
            image.write(f"usr/bin/rillmark-{kind}-test", stat.S_IFREG | 0o755, data)
            package[f"{kind}_tests_sha256"] = hashlib.sha256(data).hexdigest()
        if args.deb:
            # Freeze exactly the bytes under test even if dist/ is repacked.
            snapshot = folder / "application.deb"
            snapshot.write_bytes(args.deb.read_bytes())
            control = subprocess.check_output(["bsdtar", "xOf", snapshot, "control.tar.*"])
            desc = subprocess.check_output(["bsdtar", "-xOf", "-", "*control"], input=control).decode()
            if not re.search(r"^Package: rillmark$", desc, re.M) or not re.search(
                    rf"^Architecture: {args.arch}$", desc, re.M):
                raise ValueError("Unexpected application or architecture")
            package["version"] = re.search(r"^Version: (.+)$", desc, re.M)[1]
            package["sha256"] = sysroot.digest(snapshot)
            print("Rillmark", package["version"], package["sha256"], flush=True)
            if startup:
                dpkg_manifest(snapshot)
            if startup or webkit:
                page = ink_page(snapshot, args.arch, args.deb.with_name("index.html").read_bytes())
                package["html_sha256"] = hashlib.sha256(page).hexdigest()
                if webkit:
                    image.write("ink/index.html", stat.S_IFREG | 0o444, page)
            if edit and needs_history(package["version"]):
                # Minimal guests lack Ubuntu Base's /inputs/release.version.
                image.write("rillmark-history-guest", stat.S_IFREG | 0o444)
            if portable:
                if any(name in image.names for name in DPKG_FILES):
                    raise ValueError("Unexpected preinstalled Rillmark files")
                data = portable.read_bytes()
                digests = portable_manifest(snapshot, args.arch, package["version"], data)
                manifest = "".join(f"{digest}  {name}\n" for name, digest in digests.items())
                (folder / "application.tar.gz").write_bytes(data)
                package["portable_sha256"] = hashlib.sha256(data).hexdigest()
                package["binary_sha256"] = digests["rillmark"]
                image.write("portable.tar.gz", stat.S_IFREG | 0o444, data)
                image.write("portable.sha256", stat.S_IFREG | 0o444, manifest.encode())
            elif getattr(args, "dpkg", False):
                manifest = dpkg_manifest(snapshot)
                if any(file in image.names for file in (*DPKG_FILES, deb_layout.COPYRIGHT)):
                    raise ValueError("Unexpected preinstalled Rillmark files")
                image.write("rillmark.deb", stat.S_IFREG | 0o400, snapshot.read_bytes())
                image.write("rillmark.arch", stat.S_IFREG | 0o400, args.arch.encode())
                image.write("rillmark.version", stat.S_IFREG | 0o400, package["version"].encode())
                image.write("rillmark.sha256", stat.S_IFREG | 0o400, manifest)
                image.write("rillmark-deb.sha256", stat.S_IFREG | 0o400,
                            (package["sha256"] + "  /rillmark.deb\n").encode())
                image.write("rillmark-dpkg-guest", stat.S_IFREG | 0o400, DPKG_SOURCE.read_bytes())
                package["dpkg_probe_sha256"] = sysroot.digest(DPKG_SOURCE)
            else:
                image.add_package(snapshot, folder / "vmlinuz")
            sample = "# 试读文稿\r\n\r\nLocal **text**. 你好！🙂\n".encode()
            image.write("sample.md", stat.S_IFREG | 0o644, sample)
            if args.large:
                image.write("paged.md", stat.S_IFREG | 0o644, sample * 65536)
        image.write("TRAILER!!!", 0)
    print("initramfs", len(image.names), "records", flush=True)
    return package


def qemu_command(args):
    arm = args.arch == "arm64"
    serial = "ttyAMA0" if arm else "ttyS0"
    return ["qemu-system-"+("aarch64" if arm else "x86_64"), "-nodefaults",
        "-no-user-config", "-display", "none", "-serial", "stdio", "-monitor", "none",
        "-no-reboot", "-nic", "none", "-machine", "virt,gic-version=3" if arm else "q35",
        "-accel", "hvf" if args.hvf else "tcg", "-cpu", "host" if args.hvf else "max",
        "-smp", "2", "-m", "768" if args.base else "2304",
        "-kernel", "vmlinuz", "-initrd", "initrd.cpio",
        "-append", f"console={serial},115200 rdinit=/init panic=-1 loglevel=7"]


def boot(folder, args, package):
    command = qemu_command(args)
    timeout = 600 * (getattr(args, "startup_rounds", None) or 1)
    print("serial", folder / "serial.log", flush=True)
    with (folder / "serial.log").open("wb") as log:
        subprocess.run(command, cwd=folder, stdin=subprocess.DEVNULL, stdout=log,
                       stderr=subprocess.STDOUT, timeout=timeout, check=True)
    output = (folder / "serial.log").read_text(errors="replace")
    print("\n".join(line for line in output.splitlines() if
                    line.startswith(("RILLMARK_", "rillmark ", "test result:", '{"'))))
    if getattr(args, "math_tools", None) and ("ink.png 0 " in output or "RILLMARK_EXIT 0" in output.splitlines()):
        image = ink_png(output)
        (folder / "ink.png").write_bytes(image)
        package["snapshot_sha256"] = hashlib.sha256(image).hexdigest()
    history = bool(getattr(args, "edit_tools", None)) and needs_history(package["version"])
    portable = package if getattr(args, "portable", None) else None
    reports = validate(output, args, history=history, portable=portable, emoji=package.get("emoji", False))
    result = {
        "package": package, "architecture": args.arch,
        "kernel": KERNEL, "acceleration": "hvf" if args.hvf else "tcg",
        "serial_sha256": sysroot.digest(folder / "serial.log"),
        "uid": 1000, "exit": 0, "documents": reports,
    }
    (folder / "result.json").write_text(json.dumps(result, indent=2)+"\n")
    if getattr(args, "startup", None) and not all(item["visible"] for item in reports):
        raise RuntimeError("Hidden startup skipped; see result.json for details")


def validate(output, args, *, history=False, portable=None, emoji=False):
    cpu = "aarch64" if args.arch == "arm64" else "x86_64"
    if not re.search(r"^RILLMARK_KERNEL Linux 6\.8\.0-31-generic "+cpu+r"\b", output, re.M) or not all(
            marker in output.splitlines() for marker in ("RILLMARK_USER 1000", "RILLMARK_EXIT 0")):
        raise RuntimeError("guest validation failed")
    if args.base:
        return []
    if getattr(args, "startup", None):
        return startup_probe.report(output, args.startup, args.startup_rounds or 1,
                                    "hvf" if args.hvf else "tcg")
    if getattr(args, "math_tools", None):
        return ink_report(output)
    if getattr(args, "selection_tools", None):
        return selection_report(output)
    if getattr(args, "ime_tools", None):
        return ime_report(output, getattr(args, "ime_case", None) or "failure",
                          ime_save=getattr(args, "ime_save", False))
    if portable is not None:
        checks = ["rillmark: OK", "Rillmark.svg: OK", "README.txt: OK", "THIRD-PARTY-NOTICES.txt: OK"]
        events = ["RILLMARK_USER 1000", "RILLMARK_PORTABLE_ARCHIVE " + portable["portable_sha256"],
                  *checks, "RILLMARK_PORTABLE_BINARY " + portable["binary_sha256"], "RILLMARK_EDIT_OPEN",
                  "RILLMARK_EDIT_EXIT_OK", "RILLMARK_UNCHANGED sample.md", "RILLMARK_UNCHANGED paged.md",
                  *checks, "RILLMARK_PORTABLE_INTACT", "RILLMARK_EXIT 0"]
        prefixes = ("RILLMARK_PORTABLE_", "RILLMARK_EXIT ", "RILLMARK_UNCHANGED ", "RILLMARK_USER ")
        if [line for line in output.splitlines() if line in events or line.startswith(prefixes)] != events:
            raise RuntimeError("missing portable archive, edit, startup or integrity evidence")
        edit = SimpleNamespace(arch=args.arch, base=False, edit_tools=True)
        startup = SimpleNamespace(arch=args.arch, base=False, large=True)
        return validate(output, edit, history=history, emoji=emoji) + validate(output, startup)
    if getattr(args, "edit_tools", None):
        limited = getattr(args, "enospc", False)
        long_edit = getattr(args, "large_edit", False)
        if long_edit and (limited or not history or not emoji):
            raise RuntimeError("100 MiB editing requires ZWJ and saved-history checks")
        size = 2359296 if limited else 3145728
        removed = 3
        markers = []
        details = {}
        if emoji:
            prefix, token, rest = emoji_sample(limited)
            size, removed = len(prefix+token+rest), len(token)
            if long_edit:
                size += 96 * 1048576
                hashes = large_edit_hashes().copy()
            else:
                hashes = {key: hashlib.sha256(prefix+replacement+rest).hexdigest()
                          for key, replacement in (("original", token), ("deleted", b""), ("typed", b"q"))}
            details = {"emoji": token.decode(), "leading_x": 4096, "byte_offset": 4099, "sha256": hashes}
        def checksum(stage, key):
            if emoji:
                markers.append(f"RILLMARK_ZWJ {stage} leading_x=4096 offset=4099 {hashes[key]}")
        if long_edit:
            markers.append("RILLMARK_LARGE_HOME tmpfs_kib=524288")
        checksum("open", "original")
        markers.append("RILLMARK_EDIT_OPEN")
        pixels = re.search(r"^RILLMARK_SCROLL_PIXELS (\d+)$", output, re.M)
        if long_edit and pixels:
            markers.extend(["RILLMARK_LARGE_WHEEL button=5 steps=144 original=104857600", pixels[0]])
            details.update(original_bytes=size, scroll_steps=144)
        markers.append("RILLMARK_UNDO_OK")
        full = "RILLMARK_ENOSPC errno=28 partial=1310720 original=2359296 unsaved=1"
        if limited:
            markers.append(full)
        markers.append(f"RILLMARK_WRITTEN bytes={size-removed} first_difference=None")
        checksum("delete", "deleted")
        markers.extend(["RILLMARK_DELETE_OK", f"RILLMARK_WRITTEN bytes={size-removed+1} first_difference=None"])
        checksum("typed", "typed")
        markers.append("RILLMARK_CARET_OK")
        if history:
            markers.append(f"RILLMARK_REPLAY bytes={size} first_difference=None")
            checksum("undo", "original")
            markers.append(f"RILLMARK_REPLAY bytes={size-removed+1} first_difference=None")
            checksum("redo", "typed")
            markers.append("RILLMARK_HISTORY_OK")
        checksum("reopen", "typed")
        markers.extend(["RILLMARK_REOPEN_OK", "RILLMARK_EDIT_EXIT_OK"])
        prefixes = ("RILLMARK_WRITTEN", "RILLMARK_REPLAY", "RILLMARK_HISTORY", "RILLMARK_ENOSPC",
                    "RILLMARK_ZWJ", "RILLMARK_LARGE_")
        if long_edit:
            prefixes += ("RILLMARK_SCROLL_PIXELS",)
        receipts = [m for m in output.splitlines() if m in markers or m.startswith(prefixes)]
        if receipts != markers or not pixels or int(pixels[1]) <= 100:
            raise RuntimeError("offscreen deletion, saved caret or history did not match")
        return [{"name": "edge.md", "delete": True, "undo": True, "caret": True,
                 "reopened": True, "changed_pixels": int(pixels[1]), **details,
                 **({"saved_history": True} if history else {}),
                 **({"enospc_retry": True} if limited else {})}]
    if getattr(args, "entry_tests", False):
        if "RILLMARK_ENTRY_OK" not in output.splitlines():
            raise RuntimeError("launcher did not preserve the local file arguments")
        return []
    if getattr(args, "trash_tests", None):
        test = "test folder::trash::linux::tests::real_ubuntu_gio_uses_only_a_disposable_home ... ok"
        if "RILLMARK_TRASH_OK" not in output.splitlines() or test not in output.splitlines():
            raise RuntimeError("missing GIO test or no passing receipt")
        return []
    if getattr(args, "locate_tests", None):
        test = "test folder::locate::linux::tests::private_bus_selects_one_literal_file_and_falls_back_on_error ... ok"
        if "RILLMARK_LOCATE_OK" not in output.splitlines() or test not in output.splitlines():
            raise RuntimeError("missing FileManager1 private session bus test or no passing receipt")
        return []
    names = ["sample.md", "paged.md"] if args.large else ["sample.md"]
    if getattr(args, "dpkg", False):
        markers = ["RILLMARK_DPKG_UNPACKED", "RILLMARK_DPKG_FILES_OK", "RILLMARK_USER 1000"]
        markers.extend("RILLMARK_UNCHANGED " + name for name in names)
        markers.extend(["RILLMARK_DPKG_REMOVED", "RILLMARK_DPKG_CLEAN", "RILLMARK_EXIT 0"])
        if [line for line in output.splitlines() if line in markers
                or line.startswith("RILLMARK_DPKG_")] != markers:
            raise RuntimeError("missing dpkg unpack, payload or removal evidence")
    reports = [json.loads(line) for line in output.splitlines() if line.startswith('{"')]
    if len(reports) != len(names) or any(output.count("rillmark "+k+" ") != len(names)
            for k in ("content-visible", "file-frame")):
        raise RuntimeError("no confirmed visible frame")
    for name, report in zip(names, reports):
        if report.get("loaded") is not True or report.get("name") != name or "skipped" in report or (
                report.get("large") is not (name == "paged.md")):
            raise RuntimeError("incorrect document")
        if "RILLMARK_UNCHANGED "+name not in output.splitlines():
            raise RuntimeError("document contents changed")
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("work", type=Path)
    parser.add_argument("arch", choices=["amd64", "arm64"])
    parser.add_argument("--plan", action="store_true")
    parser.add_argument("--base", action="store_true")
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--build", action="store_true")
    parser.add_argument("--boot", action="store_true")
    parser.add_argument("--large", action="store_true", help="also open a >2 MiB Unicode document")
    parser.add_argument("--hvf", action="store_true", help="Apple Silicon host with arm64 guest only")
    parser.add_argument("--deb", type=Path)
    parser.add_argument("--preview-page", type=Path, help="standalone GTK page, never a DEB verification")
    parser.add_argument("--portable", type=Path,
                        help="extract a matching tar.gz as UID 1000 and run edit plus both startup probes")
    suite = parser.add_mutually_exclusive_group()
    suite.add_argument("--startup", choices=tuple(startup_probe.MODES), nargs="?", const="both",
                       help="measure 100 MiB paragraphs and/or single line inside the disposable guest")
    parser.add_argument("--startup-rounds", type=int, choices=range(1, 4),
                        help="repeat the launch plan 1 to 3 times within the same guest")
    suite.add_argument("--trash-tests", type=Path, help="test GIO trash in a disposable guest")
    suite.add_argument("--locate-tests", type=Path, help="test FileManager1 on a private session bus")
    suite.add_argument("--entry-tests", action="store_true", help="test local file arguments via gio launch")
    suite.add_argument("--dpkg", action="store_true",
                       help="unpack with Ubuntu dpkg, verify payload, run as UID 1000, then remove")
    suite.add_argument("--edit-tools", type=Path, help="use prepared Linux link tools for a DEB edit test in Xvfb")
    suite.add_argument("--math-tools", type=Path,
                       help="check the DEB's matching index.html with system WebKitGTK snapshots")
    suite.add_argument("--selection-tools", type=Path,
                       help="exercise deferred selection input with the matching page and XTest keys")
    suite.add_argument("--ime-tools", type=Path,
                       help="reject a delayed selection read while a GTK Unicode candidate is composing")
    parser.add_argument("--ime-case", choices=["failure", "success", "cancel"])
    parser.add_argument("--ime-save", action="store_true", help="request save during the first GTK preedit")
    parser.add_argument("--enospc", action="store_true",
                        help="require a failed save and retry on a fresh 5 MiB guest tmpfs")
    parser.add_argument("--emoji", action="store_true", help="check all 4096 x characters before a ZWJ emoji")
    args = parser.parse_args()
    if args.startup and (not args.deb or args.base or args.large or args.fetch):
        parser.error("--startup requires --deb, without --base, --large or --fetch")
    if args.startup_rounds and not args.startup:
        parser.error("--startup-rounds requires --startup")
    if args.portable and (not args.edit_tools or args.enospc):
        parser.error("--portable requires --edit-tools without --enospc")
    if args.enospc and not args.edit_tools:
        parser.error("--enospc requires --edit-tools")
    if args.emoji and not args.edit_tools:
        parser.error("--emoji requires --edit-tools")
    if args.dpkg and (args.base or ((args.build or args.boot) and not args.deb)):
        parser.error("--dpkg requires desktop mode and a DEB when building or booting")
    if args.hvf and args.arch != "arm64":
        parser.error("--hvf requires arm64")
    args.cache = args.cache.resolve()
    args.work = args.work.resolve()
    if args.work.is_relative_to(args.cache):
        parser.error("work directory must be separate from the read-only sysroot cache")
    if args.fetch and args.boot:
        parser.error("fetch first, then run offline without --fetch")
    probe = args.trash_tests or args.locate_tests or args.entry_tests
    if args.edit_tools and (not args.deb or args.large or args.base or args.fetch):
        parser.error("--edit-tools requires --deb, without --base, --large or --fetch")
    webkit = args.math_tools or args.selection_tools or args.ime_tools
    if args.ime_case and not args.ime_tools:
        parser.error("--ime-case requires --ime-tools")
    if args.ime_save and not args.ime_tools:
        parser.error("--ime-save requires --ime-tools")
    if args.preview_page and (not webkit or args.deb):
        parser.error("--preview-page requires a standalone GTK probe and no DEB")
    if webkit and (not (args.deb or args.preview_page) or args.large or args.base or args.fetch):
        parser.error("GTK probes require --deb or --preview-page, without --base, --large or --fetch")
    if args.portable:
        args.large = True
    if probe and (args.deb or args.large or args.base or args.fetch):
        parser.error("a native test suite runs alone, without a DEB, desktop samples or network access")
    (args.work / args.arch).mkdir(parents=True, exist_ok=True)
    db = records(args.cache, args.arch, args.work)
    selected = packages(db, not args.base, dpkg=args.dpkg)
    print(args.arch, len(selected), "packages", sum(int(p["Size"]) for p in selected)//2**20, "MiB", flush=True)
    if args.plan:
        print(" ".join(p["Package"] for p in selected))
        return
    with ThreadPoolExecutor(max_workers=6) as pool:
        paths = list(pool.map(lambda p: download(p, args), selected))
    if args.build or args.boot:
        if args.base and (args.deb or args.large):
            parser.error("base mode only tests the kernel and setpriv")
        if not args.base and not (args.deb or probe or args.preview_page):
            parser.error("desktop mode requires --deb, --trash-tests, --locate-tests or --entry-tests")
        folder = Path(tempfile.mkdtemp(prefix="probe-", dir=args.work / args.arch))
        package = build(folder, paths, args)
        if args.boot:
            boot(folder, args, package)


if __name__ == "__main__":
    main()
