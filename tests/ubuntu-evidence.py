"""Replay saved Ubuntu editor receipts against local DEBs and tarballs. Never boot a guest."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import runpy
import subprocess
import tarfile
from types import SimpleNamespace

base = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name("ubuntu-base.py"))))


def check(condition, reason):
    if not condition:
        raise ValueError(reason)


def package_info(directory, arch):
    """Read the fixed Rillmark package layout without running or unpacking it."""
    deb = directory / f"Rillmark-Ubuntu-24.04-{arch}.deb"
    base.guest.dpkg_manifest(deb)
    metadata = subprocess.check_output(["bsdtar", "-xOf", deb, "control.tar.gz"])
    with tarfile.open(fileobj=io.BytesIO(metadata), mode="r:gz") as archive:
        control = archive.extractfile("./control").read()
    for key, value in (("Package", "rillmark"), ("Architecture", arch)):
        fields = re.findall(f"^{key}: (.+)$".encode(), control, re.M)
        check(fields == [value.encode()], f"Unexpected {key} for {arch}")
    return {"version": base.guest.deb_layout.version(control), "sha256": base.guest.sysroot.digest(deb)}


def verify(folder, arch, mode, dist, previous=None, emoji=False, ime_save=False,
           allow_hidden=False, large_edit=False):
    receipt = json.loads((folder / "result.json").read_text())
    raw = (folder / "serial.log").read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    check(receipt["serial_sha256"] == digest, "Serial checksum mismatch")
    check(receipt["architecture"] == arch, "Wrong guest architecture")
    output = raw.decode(errors="replace").replace("\r\n", "\n").replace("\r", "\n")
    lines = output.splitlines()
    check([line for line in lines if line.startswith("RILLMARK_EXIT ")] == ["RILLMARK_EXIT 0"],
          "Unexpected guest exit status")
    webkit = mode in ("ink", "selection", "ime")
    startup = mode == "startup"
    check(not allow_hidden or startup, "Only startup probes can record hidden windows")
    check(sum(line.startswith("RILLMARK_SCROLL_PIXELS ") for line in lines) == int(not webkit and not startup),
          "Ambiguous scroll test")
    release = package_info(dist, arch)
    old = None
    history = base.guest.needs_history(release["version"])
    fixture = receipt.get("inputs", receipt.get("package", {}))
    check("preview" not in fixture, "An unpackaged preview cannot verify a DEB")
    check(fixture.get("emoji", False) is emoji, "Requested ZWJ test mode differs from recorded inputs")
    check(("large_edit_sha256" in fixture) is large_edit, "Requested 100 MiB mode differs from recorded inputs")
    if large_edit:
        check(mode == "base" and emoji and history and
              fixture["large_edit_sha256"] == hashlib.sha256(base.guest.large_edit_block()).hexdigest(),
              "Unexpected large edit block or probe")
    check(fixture.get("ime_save", False) is ime_save and (not ime_save or mode == "ime"),
          "Requested preedit save differs from recorded inputs")
    if startup:
        check(not previous and not emoji and "inputs" not in receipt, "Expected a standalone startup test")
        check(receipt["exit"] == 0 and receipt["uid"] == 1000 and receipt["kernel"] == base.guest.KERNEL,
              "Wrong startup user, kernel or exit")
        acceleration = receipt.get("acceleration")
        check(acceleration == "tcg" or (arch == "arm64" and acceleration == "hvf"), "Unexpected acceleration")
        plan = fixture.get("startup", {})
        probe = base.guest.startup_probe
        check(plan and plan == probe.spec(plan.get("mode"), plan.get("rounds")), "Mismatched startup plan")
        deb = dist / f"Rillmark-Ubuntu-24.04-{arch}.deb"
        page = base.guest.ink_page(deb, arch, (dist / "index.html").read_bytes())
        release.update(html_sha256=hashlib.sha256(page).hexdigest(), startup=plan)
        check(fixture == release, "Wrong startup DEB, page or fixture")
        flags = SimpleNamespace(arch=arch, base=False, hvf=acceleration == "hvf",
                                startup=plan["mode"], startup_rounds=plan["rounds"])
        observed = base.guest.validate(output, flags)
        check(allow_hidden or all(item["visible"] for item in observed), "Hidden startup is not a timing")
    elif webkit:
        check(not previous and not emoji and "inputs" not in receipt, "Expected a standalone WebKitGTK test")
        check(receipt["exit"] == 0 and receipt["uid"] == 1000, "Unexpected WebKitGTK user or result")
        deb = dist / f"Rillmark-Ubuntu-24.04-{arch}.deb"
        page = base.guest.ink_page(deb, arch, (dist / "index.html").read_bytes())
        if mode == "ink":
            image = base.guest.ink_png(output)
            check(image == (folder / "ink.png").read_bytes(), "Different WebKitGTK snapshot")
            release.update(snapshot_sha256=hashlib.sha256(image).hexdigest())
        else:
            check("snapshot_sha256" not in fixture and "RILLMARK_INK_" not in output, "Unexpected ink report")
        release.update(html_sha256=hashlib.sha256(page).hexdigest(),
                       fixture_sha256=base.guest.sysroot.digest(folder / (mode+".js")))
        check(all(fixture.get(k) == v for k, v in release.items()), "Wrong WebKitGTK page, script or DEB")
        flags = SimpleNamespace(arch=arch, base=False, math_tools=mode == "ink",
                                selection_tools=mode == "selection", ime_tools=mode == "ime",
                                ime_case=fixture.get("ime_case"), ime_save=ime_save)
        observed = base.guest.validate(output, flags)
    elif mode in ("enospc", "portable"):
        check(previous is None and "inputs" not in receipt, "Expected an independent guest image")
        check(receipt["exit"] == 0 and receipt["uid"] == 1000, "Probe did not exit normally")
        portable = None
        if mode == "portable":
            deb = dist / f"Rillmark-Ubuntu-24.04-{arch}.deb"
            payload = deb.with_suffix(".tar.gz").read_bytes()
            digests = base.guest.portable_manifest(deb, arch, release["version"], payload)
            release.update(portable_sha256=hashlib.sha256(payload).hexdigest(),
                           binary_sha256=digests["rillmark"])
            portable = release
        else:
            check("portable_sha256" not in receipt["package"] and "RILLMARK_PORTABLE_" not in output,
                  "Expected quota image without portable files")
        check(all(receipt["package"].get(k) == v for k, v in release.items()),
              "Wrong portable archive or DEB" if portable else "Wrong quota DEB")
        flags = SimpleNamespace(arch=arch, base=False, edit_tools=True, enospc=mode == "enospc")
        observed = base.guest.validate(output, flags, history=history, portable=portable, emoji=emoji)
    else:
        inputs = json.loads((folder / "inputs.json").read_text())
        check(inputs == receipt["inputs"], "Different input descriptions")
        check(inputs["release"] == release, "Wrong installed DEB")
        upgraded = previous is not None
        check(("previous" in inputs) == upgraded, "Supply both DEB directories for an upgrade")
        if upgraded:
            old = package_info(previous, arch)
            check(inputs["previous"] == old, "Wrong previous DEB")
            check(tuple(map(int, old["version"].split("."))) < tuple(map(int, release["version"].split("."))),
                  "Unexpected upgrade order")
        observed = base.validate(output, arch, upgraded, history=history, emoji=emoji, large_edit=large_edit)
        check(receipt["filtered_notices"] == base.doc_filters(output, upgraded), "Document filters differ")
        check(receipt["copyright_verified"] == base.copyright_checks(output, inputs), "Missing copyright check")
        keep, edited = "/home/probe/keep.md: OK", "/home/probe/edge.md: OK"
        check(lines.count(keep) == (3 if upgraded else 2) and lines.count(edited) == 1,
              "Missing post-uninstall hashes")
        after = lines[lines.index("RILLMARK_EDIT_EXIT_OK") + 1:lines.index("RILLMARK_BASE_REMOVED_OK")]
        check(keep in after and edited in after, "No final document comparison")
        check(bool(inputs.get("wayland")) == (mode in ("wayland", "ibus", "drag")) and
              bool(inputs.get("drag")) == (mode == "drag") and
              bool(inputs.get("ibus")) == (mode == "ibus"), "Incorrect desktop test mode")
    if mode in ("wayland", "ibus", "drag"):
        check(receipt["wayland"] == base.wayland_checks(output, ibus=mode == "ibus", drag=mode == "drag"),
              "Wayland evidence mismatch")
    else:
        check("wayland" not in receipt and "RILLMARK_WAYLAND_" not in output, "Unexpected desktop test")
    check(receipt["documents"] == observed, "Document summary differs from replay")
    return {"mode": mode, "architecture": arch, **release, "previous": old,
            "serial_sha256": digest, "documents": observed}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="single receipt or directory containing arm64/ and amd64/")
    parser.add_argument("mode", choices=["base", "enospc", "wayland", "ibus", "portable", "drag", "ink", "selection", "ime", "startup"])
    parser.add_argument("arch", choices=["arm64", "amd64", "both"])
    parser.add_argument("--dist", type=Path, required=True, help="original package directory")
    parser.add_argument("--upgrade-from", type=Path, help="previous package directory")
    parser.add_argument("--emoji", action="store_true", help="require complete ZWJ prefix and file hashes")
    parser.add_argument("--large-edit", action="store_true", help="require 100 MiB X11 editing with --emoji")
    parser.add_argument("--ime-save", action="store_true", help="require a save request during GTK preedit")
    parser.add_argument("--allow-hidden", action="store_true", help="replay skipped startup receipts without counting a frame")
    args = parser.parse_args()
    if args.arch == "both":
        results = [verify(args.folder / arch, arch, args.mode, args.dist, args.upgrade_from,
                          args.emoji, args.ime_save, args.allow_hidden, args.large_edit)
                   for arch in ("arm64", "amd64")]
        check(results[0]["version"] == results[1]["version"], "Mismatched release pair")
        if args.mode == "startup":
            check(results[0]["startup"] == results[1]["startup"] and
                  results[0]["html_sha256"] == results[1]["html_sha256"], "Different launch plan or page")
        if args.upgrade_from:
            check(results[0]["previous"]["version"] == results[1]["previous"]["version"],
                  "Mismatched previous releases")
    else:
        results = [verify(args.folder, args.arch, args.mode, args.dist, args.upgrade_from,
                          args.emoji, args.ime_save, args.allow_hidden, args.large_edit)]
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
