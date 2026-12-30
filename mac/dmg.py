"""Wrap a verified, single-architecture Rillmark ZIP in a Finder disk image.

Use macOS with the command line tools, ds-store 1.3.4 and mac-alias 2.2.4.
Run python3 -B mac/dmg.py ARCHIVE SHA256 OUTPUT_DIRECTORY for each ZIP.
The input hash must come from the corresponding published release.
Pass --icon to refresh the Finder artwork. Only the icon and ad-hoc
signature may change. The Markdown editor must remain identical.
"""
import argparse
from contextlib import contextmanager
import hashlib
import os
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import tempfile
import zipfile

import release

APP = "Rillmark.app"
LINK = "Applications"
BACKGROUND = ".background/river.png"
ICONS = {APP: (156, 134), LINK: (484, 134)}
FILES = {f"{APP}/Contents/{name}" for name in release.MEMBERS}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def original(archive, expected):
    match = re.fullmatch(r"Rillmark-(\d+\.\d+\.\d+)-macOS-(arm64|x86_64)\.zip", archive.name)
    if not match or archive.is_symlink() or digest(archive) != expected:
        raise ValueError("Expected a published Rillmark Mac ZIP and its exact SHA-256")
    version, arch = match.groups()
    with zipfile.ZipFile(archive) as source:
        if (len(source.infolist()) != len(FILES) or set(source.namelist()) != FILES
                or source.comment):
            raise ValueError("Unexpected ZIP contents")
        for entry in source.infolist():
            mode = 0o100755 if entry.filename.endswith(release.EXEC) else 0o100644
            if entry.external_attr >> 16 != mode or entry.extra or entry.comment:
                raise ValueError("Unexpected ZIP permissions or metadata")
            release.reject_local(entry.filename, source.read(entry))
        info = plistlib.loads(source.read(f"{APP}/Contents/Info.plist"))
        if info["CFBundleShortVersionString"] != version or info["CFBundleIdentifier"] != "local.rillmark.editor":
            raise ValueError("Application version or identifier mismatch")
    return version, arch


def check_app(root, archive, arch, *, inventory=True):
    app = root / APP
    if app.is_symlink() or not app.is_dir():
        raise ValueError("Missing application")
    if inventory:
        paths = list(app.rglob("*"))
        if any(p.is_symlink() for p in paths) or {
                str(p.relative_to(root)) for p in paths if not p.is_dir()} != FILES:
            raise ValueError("Unexpected application files")
    with zipfile.ZipFile(archive) as source:
        for name in FILES:
            if (root / name).is_symlink() or (root / name).read_bytes() != source.read(name):
                raise ValueError("Application bytes differ from released ZIP")
    binary = app / "Contents" / release.EXEC
    if not os.access(binary, os.X_OK) or subprocess.check_output(
            ["lipo", "-archs", binary], text=True).strip() != arch:
        raise ValueError("Unexpected processor architecture")
    subprocess.run(["codesign", "--verify", "--deep", "--strict", app], check=True)


@contextmanager
def mounted(image, point, writable=False):
    point.mkdir()
    subprocess.run(["hdiutil", "attach", "-quiet", "-nobrowse", "-noautoopen",
                    "-mountpoint", point, "-readwrite" if writable else "-readonly", image], check=True)
    try:
        if not os.path.ismount(point):
            raise RuntimeError("Mounted volume not found")
        yield point
    finally:
        subprocess.run(["hdiutil", "detach", "-quiet", point], check=True)


def finder_view():
    return {
        "ShowToolbar": False, "ShowStatusBar": False, "ShowTabView": False,
        "ShowSidebar": False, "ShowPathbar": False, "ContainerShowSidebar": False,
        "PreviewPaneVisibility": False, "WindowBounds": "{{146, 122}, {640, 392}}",
    }


def decorate(root, artwork, layout):
    from ds_store import DSStore
    from mac_alias import Alias

    (root / LINK).symlink_to("/Applications")
    background = root / BACKGROUND
    background.parent.mkdir()
    background.write_bytes(artwork)
    # Point to the file on this volume, never to its temporary build mount.
    alias = Alias.for_file(str(background))
    alias.volume.posix_path = None
    with DSStore.open(str(layout), "w+") as store:
        store["."]["vSrn"] = ("long", 1)
        store["."]["vstl"] = ("type", b"icnv")
        store["."]["bwsp"] = finder_view()
        store["."]["icvp"] = {
            "viewOptionsVersion": 1, "backgroundType": 2,
            "backgroundImageAlias": alias.to_bytes(), "gridOffsetX": 0.0,
            "gridOffsetY": 0.0, "gridSpacing": 100.0, "arrangeBy": "none",
            "iconSize": 112.0, "textSize": 14.0, "showIconPreview": True,
            "showItemInfo": False, "labelOnBottom": True,
            "scrollPositionX": 0.0, "scrollPositionY": 0.0,
        }
        for name, pos in ICONS.items():
            store[name]["Iloc"] = pos
    with DSStore.open(str(layout), "r") as store:
        for name, pos in ICONS.items():
            if store[name]["Iloc"] != pos:
                raise ValueError("Icon in wrong position")
        alias = Alias.from_bytes(store["."]["icvp"]["backgroundImageAlias"])
        if alias.volume.posix_path or alias.target.posix_path != "/" + BACKGROUND:
            raise ValueError("Invalid background path")
    payload = layout.read_bytes()
    release.reject_local("Finder layout", payload)
    (root / ".DS_Store").write_bytes(payload)
    return payload


def check_volume(root, archive, arch, artwork):
    # The root directory and .DS_Store may be protected on external volumes.
    # Check the app files by name and verify the layout in the raw image.
    if not (root / LINK).is_symlink() or os.readlink(root / LINK) != "/Applications":
        raise ValueError("Invalid Applications shortcut")
    if (root / BACKGROUND).read_bytes() != artwork:
        raise ValueError("Missing installer backdrop")
    check_app(root, archive, arch, inventory=False)


def extract(archive, root):
    with zipfile.ZipFile(archive) as source:
        for name in sorted(FILES):
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(source.read(name))
            path.chmod(0o755 if name.endswith(release.EXEC) else 0o644)


def unsigned(exe, work):
    copy = work / "unsigned"
    shutil.copyfile(exe, copy)
    subprocess.run(["codesign", "--remove-signature", copy], check=True)
    return digest(copy)


def refresh_icon(archive, arch, icon, work):
    stage = work / "source"
    extract(archive, stage)
    check_app(stage, archive, arch)
    app = stage / APP
    contents = app / "Contents"
    before = unsigned(contents / release.EXEC, work)
    data = icon.read_bytes()
    if data[:4] != b"icns" or int.from_bytes(data[4:8], "big") != len(data):
        raise ValueError("Invalid Finder icon")
    release.reject_local("Finder icon", data)
    (contents / "Resources/Rillmark.icns").write_bytes(data)
    subprocess.run(["codesign", "--force", "--sign", "-", "--timestamp=none", app], check=True)
    if before != unsigned(contents / release.EXEC, work):
        raise ValueError("Executable changed during signing")
    with zipfile.ZipFile(archive) as source:
        for item in ("Info.plist", "Resources/THIRD-PARTY-NOTICES.txt"):
            if (contents / item).read_bytes() != source.read(f"{APP}/Contents/{item}"):
                raise ValueError("App metadata changed")
    result = work / archive.name
    release.archive(contents, result)
    check_app(stage, result, arch)
    return result


def render_artwork(work):
    # AppKit can rasterize the same vector on any Mac used for a release.
    out = work / "river.png"
    subprocess.run(["swift", "-module-cache-path", str(work / "swift-cache"), "-e", """
import AppKit
let inFile = CommandLine.arguments[1], outFile = CommandLine.arguments[2]
let image = NSImage(contentsOfFile: inFile)!
let rect = NSRect(x: 0, y: 0, width: 640, height: 392)
let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 640, pixelsHigh: 392,
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
image.draw(in: rect)
NSGraphicsContext.restoreGraphicsState()
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: outFile))
""", Path(__file__).with_name("installer.svg").resolve(), out], check=True)
    artwork = out.read_bytes()
    release.reject_local("backdrop", artwork)
    return artwork


@contextmanager
def staging(output):
    work = Path(tempfile.mkdtemp(dir=output, prefix=".dmg-")).resolve()
    try:
        yield work
    finally:
        # A failed detach must leave its image intact for a later retry.
        if not any(os.path.ismount(work / n) for n in ("check", "edit")):
            shutil.rmtree(work)


def make(archive, expected, output, icon=None):
    version, arch = original(archive, expected)
    label = "Apple silicon" if arch == "arm64" else "Intel"
    output.mkdir(parents=True, exist_ok=True)
    dest = output / archive.with_suffix(".dmg").name
    if os.path.lexists(dest):
        raise FileExistsError(dest)
    with staging(output) as work:
        raw, final = work / "volume.dmg", work / "installer.dmg"
        artwork = render_artwork(work)
        subprocess.run(["hdiutil", "create", "-quiet", "-nospotlight", "-size", "48m",
                        "-fs", "HFS+", "-volname", f"Rillmark {version} {label}", raw], check=True)
        payload = refresh_icon(archive, arch, icon, work) if icon else archive
        with mounted(raw, work / "edit", writable=True) as root:
            extract(payload, root)
            layout = decorate(root, artwork, work / "layout")
            check_volume(root, payload, arch, artwork)
        disk = raw.read_bytes()
        if layout not in disk:
            raise ValueError("Finder layout missing from disk")
        release.reject_local("uncompressed volume", disk)
        subprocess.run(["hdiutil", "convert", "-quiet", raw, "-format", "UDZO",
                        "-imagekey", "zlib-level=9", "-o", final], check=True)
        subprocess.run(["hdiutil", "verify", "-quiet", final], check=True)
        # Compare all sectors, including the hidden Finder metadata, after
        # decompression. This also works without browsing removable volumes.
        for image in (raw, final):
            subprocess.run(["hdiutil", "convert", "-quiet", image, "-format", "UDTO",
                            "-o", image.with_suffix(".cdr")], check=True)
        if digest(raw.with_suffix(".cdr")) != digest(final.with_suffix(".cdr")):
            raise ValueError("Disk contents changed during compression")
        release.reject_local("disk image", final.read_bytes())
        if digest(archive) != expected:
            raise ValueError("Input ZIP changed during packaging")
        os.link(final, dest)
    return dest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("sha256")
    parser.add_argument("output", type=Path)
    parser.add_argument("--icon", type=Path)
    args = parser.parse_args()
    result = make(args.zip, args.sha256, args.output, args.icon)
    print(digest(result), " ", result.name, sep="")
