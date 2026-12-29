"""Prepare a signed Ubuntu Base root filesystem for full local package checks."""
import argparse
import base64
import hashlib
import json
import lzma
import os
from pathlib import Path
import re
import runpy
import stat
import subprocess
import tarfile
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from tempfile import TemporaryDirectory, mkdtemp
from types import SimpleNamespace

guest = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name("linux-guest.py"))))
BASE = "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/"
VERSION = "24.04.5"
CD_KEY = "843938DF228D22F7B3742BC0D94AA3F0EFE21092"
BOOTSTRAP = ("busybox-static", "tar", "libacl1", "libselinux1", "libpcre2-8-0", "libc6", guest.KERNEL)
SCRIPTS = Path(__file__).parent / "guest"
WAYLAND = ("weston", "wayland-utils", "xdotool", "wl-clipboard", "xdg-utils", "fonts-wqy-zenhei")
PNG = b"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=="


def checksum(manifest, filename):
    entries = re.findall(r"^([0-9a-f]{64}) [* ]" + re.escape(filename) + r"$", manifest, re.M)
    if len(entries) != 1:
        raise ValueError("Missing or duplicate signed image digest")
    return entries[0]


def base_archive(db, args):
    # The archive signature covers the ubuntu-keyring DEB, which contains
    # the CD image key. Do not import a key into the user's own keyring.
    deb = guest.download(db["ubuntu-keyring"], args)
    key_data = subprocess.check_output(["bsdtar", "xOf", deb, "data.tar.*"])
    keyring = subprocess.check_output(
        ["bsdtar", "-xOf", "-", "./usr/share/keyrings/ubuntu-archive-keyring.gpg"], input=key_data)
    folder = args.work / "ubuntu-base" / VERSION
    folder.mkdir(parents=True, exist_ok=True)

    def obtain(name, sha=None):
        path = folder / name
        if args.fetch:
            return guest.sysroot.get(BASE + name, path, sha)
        if not path.is_file():
            raise FileNotFoundError(path)
        if sha and guest.sysroot.digest(path) != sha:
            raise ValueError("Ubuntu Base checksum mismatch")
        return path

    manifest = obtain("SHA256SUMS")
    signature = obtain("SHA256SUMS.gpg")
    with TemporaryDirectory(dir=folder) as temp:
        ring = Path(temp) / "ubuntu.gpg"
        ring.write_bytes(keyring)
        status = subprocess.check_output(
            ["gpgv", "--keyring", ring, "--status-fd=1", signature, manifest],
            env={**os.environ, "GNUPGHOME": temp}, text=True)
        if not re.search(r"^\[GNUPG:\] VALIDSIG " + CD_KEY + r" ", status, re.M):
            raise ValueError("Unexpected Ubuntu image signing key")
    name = f"ubuntu-base-{VERSION}-base-{args.arch}.tar.gz"
    sha = checksum(manifest.read_text("ascii"), name)
    path = obtain(name, sha)
    print("VERIFIED", path.name, sha, flush=True)
    return path


def status_packages(data, arch, providers=None):
    result = {}
    for paragraph in data.split("\n\n"):
        fields = dict(re.findall(r"^(Package|Version|Architecture|Status|Provides): (.+)$", paragraph, re.M))
        if fields.get("Status") != "install ok installed":
            continue
        if fields.get("Architecture") not in ("all", arch):
            raise ValueError("Unexpected architecture in base status")
        result[fields["Package"]] = fields["Version"]
        if providers is not None:
            providers.update(entry.strip().split()[0] for entry in fields.get("Provides", "").split(",")
                             if entry.strip())
    for required in ("apt", "dpkg", "libc6", "base-files"):
        if required not in result:
            raise ValueError("Ubuntu Base lacks " + required)
    if "rillmark" in result:
        raise ValueError("Test package already present in base")
    return result


def installed(base, arch, providers=None):
    # Read only two inert files in memory. Linux ownership, hardlinks and
    # special files are preserved by the actual guest's tar extraction.
    wanted = {"var/lib/dpkg/status", "usr/lib/os-release"}
    contents = {}
    with tarfile.open(base, mode="r|gz") as tar:
        for entry in tar:
            name = entry.name.removeprefix("./")
            if name in wanted and entry.isfile():
                contents[name] = tar.extractfile(entry).read().decode()
    if "VERSION_CODENAME=noble" not in contents.get("usr/lib/os-release", "").splitlines():
        raise ValueError("Expected Ubuntu Noble root filesystem")
    return status_packages(contents["var/lib/dpkg/status"], arch, providers)


def updated_archive(args):
    """Consult signed Noble updates only for exact base-version matches."""
    folder = args.work / "ubuntu-base" / VERSION
    url = guest.sysroot.ARCHIVES[args.arch] + "/dists/noble-updates/"
    release = folder / (args.arch + ".InRelease")
    if args.fetch:
        guest.sysroot.get(url + "InRelease", release)
    verification = subprocess.check_output(
        ["gpgv", "--keyring", args.cache / "archive-key.gpg", "--status-fd=1", release],
        env={**os.environ, "GNUPGHOME": str(folder)}, text=True)
    if not re.search(r"^\[GNUPG:\] VALIDSIG " + guest.sysroot.KEY + r" ", verification, re.M):
        raise ValueError("Unexpected Ubuntu update signing key")
    signed = release.read_text()
    if "\nSuite: noble-updates\n" not in signed or "\nCodename: noble\n" not in signed:
        raise ValueError("Expected Ubuntu Noble updates")
    component = f"main/binary-{args.arch}"
    digest, = re.findall(r"^ ([a-f0-9]{64})\s+\d+ " + component + r"/Packages\.xz$", signed, re.M)
    path = folder / (args.arch + ".Packages.xz")
    if args.fetch:
        location = component + "/by-hash/SHA256/" + digest
        guest.sysroot.get(url + location, path, digest)
    if guest.sysroot.digest(path) != digest:
        raise ValueError("Unverified Ubuntu update index")
    fields = re.compile(rb"^(Package|Depends|Pre-Depends|Filename|SHA256|Size|Version|Provides): (.+)$", re.M)
    updates = {}
    for paragraph in lzma.decompress(path.read_bytes()).split(b"\n\n"):
        record = {key.decode(): value.decode() for key, value in fields.findall(paragraph)}
        if "Package" in record:
            updates[record["Package"]] = record
    return updates


def dependencies(record):
    for field in ("Depends", "Pre-Depends"):
        for clause in record.get(field, "").split(","):
            if clause.strip():
                yield clause.strip()


def conflicts(record, current):
    result = []
    for clause in dependencies(record):
        if fixed := re.fullmatch(r"(\S+) \(= (\S+)\)", clause):
            name, version = fixed.groups()
            if name in current and current[name] != version:
                result.append((name, current[name], version))
    return result


def gcc_transition(current, updates):
    # The 24.04.5 rootfs pins three GCC runtimes together. libatomic1
    # acquired from a newer updates pocket must join that exact set.
    family = ["gcc-14-base", "libgcc-s1", "libstdc++6", "libatomic1"]
    before = current.get(family[0])
    after = updates.get(family[0], {}).get("Version")
    if before == after:
        return []
    prefix = "14.2.0-4ubuntu2~24.04."
    def revision(version):
        if version and version.startswith(prefix) and version[len(prefix):].isdigit():
            return int(version[len(prefix):])
        raise ValueError("Unexpected GCC series")

    if (revision(after) <= revision(before) or
            any(updates.get(name, {}).get("Version") != after for name in family) or
            any(current.get(name) != before for name in family[:3])):
        raise ValueError("Inconsistent Ubuntu GCC runtime candidates")
    return family


def sole_provider(db, variants):
    # Some signed GIR packages are named after the typelib. Only choose a
    # unique candidate. The guest's real APT still validates every version.
    names = {name for name, item in db.items()
             if any(entry.strip().split()[0] in variants
                    for entry in item.get("Provides", "").split(",") if entry.strip())}
    if len(names) == 1:
        return names.pop()


def select(db, current, updates, seeds, providers=()):
    # This computes a local candidate set, not a substitute for APT's
    # dependency solver. Never ask APT to downgrade Ubuntu Base packages.
    upgrade = gcc_transition(current, updates)
    available = {**current, **{name: updates[name]["Version"] for name in upgrade}}
    pending = [*seeds, *upgrade]
    files = {}
    while pending:
        name = pending.pop()
        if (name in current and name not in upgrade) or name in files:
            continue
        item = updates[name] if name in upgrade else db[name]
        if bad := conflicts(item, available):
            if name not in updates or conflicts(updates[name], available):
                raise ValueError(f"No compatible {name} for {bad}")
            item = updates[name]
        if item is updates.get(name):
            print("Match Ubuntu Base", name, item["Version"])
        files[name] = item
        for clause in dependencies(item):
            variants = [v.strip().split()[0].split(":")[0] for v in clause.split("|")]
            if any(v in current or v in providers for v in variants):
                continue
            if dependency := next((v for v in variants if v in db), None):
                pending.append(dependency)
            elif renamed := next((v+"t64" for v in variants if v+"t64" in db), None):
                # Noble provides legacy library names through t64 packages.
                # APT in the real root verifies Provides and version ranges.
                pending.append(renamed)
            elif "dbus-session-bus" in variants:
                pending.append("dbus-x11")
            elif provided := sole_provider(db, variants):
                pending.append(provided)
            else:
                raise ValueError(f"Unknown provider required by {name}: {clause}")
    return [files[name] for name in sorted(files)]


def software(image, path, prefix, arch, checks):
    manifest = guest.dpkg_manifest(path)
    control = subprocess.check_output(["bsdtar", "xOf", path, "control.tar.gz"])
    description = subprocess.check_output(["bsdtar", "-xOf", "-", "./control"], input=control).decode()
    values = dict(re.findall(r"^(Package|Architecture|Version): (.+)$", description, re.M))
    if values.get("Package") != "rillmark" or values.get("Architecture") != arch:
        raise ValueError("Unexpected application package or architecture")
    version = values["Version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Expected a numeric Rillmark release")
    write_input(image, prefix + ".sha256", manifest, checks)
    write_input(image, prefix + ".version", version.encode(), checks)
    data = path.read_bytes()
    write_input(image, prefix + ".deb", data, checks)
    return {"version": version, "sha256": hashlib.sha256(data).hexdigest()}


def write_input(image, name, content, checks, mode=0o644):
    path = "inputs/" + name
    if path in image.names or not re.fullmatch(r"[a-zA-Z0-9_./+%~-]+", name):
        raise ValueError("Unexpected or duplicate input name")
    image.write(path, stat.S_IFREG | mode, content)
    checks.append(f"{hashlib.sha256(content).hexdigest()}  /{path}\n")


@contextmanager
def image_inputs(folder, base, bootstrap, paths, arch, install):
    # Early userspace supplies only the kernel, BusyBox, GNU tar and loader
    # libraries. All actual Ubuntu package operations run in the pristine
    # signed tarball, with its real dpkg database, inside the guest.
    digest = guest.sysroot.digest(base)
    package = {"base_sha256": digest, "dependency_count": len(paths)}
    with (folder / "initrd.cpio").open("wb") as out:
        image = guest.Initrd(out)
        image.write("init", stat.S_IFREG | 0o755, (SCRIPTS / "ubuntu-base-init.sh").read_bytes())
        image.write("dev/console", stat.S_IFCHR | 0o600, device=(5, 1))
        image.write("guest-epoch", stat.S_IFREG | 0o400, str(int(time.time())).encode())
        for name in ("lib", "lib64", "bin", "sbin"):
            image.write(name, stat.S_IFLNK | 0o777, ("usr/"+name).encode())
        for path in bootstrap:
            image.add_package(path, folder / "vmlinuz")
        image.write("base.tar.gz", stat.S_IFREG | 0o400, base.read_bytes())
        image.write("base.sha256", stat.S_IFREG | 0o400, f"{digest}  /base.tar.gz\n".encode())
        checks = []
        write_input(image, "arch", arch.encode(), checks)
        write_input(image, "check-package", (SCRIPTS / install).read_bytes(), checks)
        for path in paths:
            write_input(image, "pool/" + path.name, path.read_bytes(), checks)
        yield image, checks, package
        image.write("inputs/packages.sha256", stat.S_IFREG | 0o644, "".join(checks).encode())
        image.write("TRAILER!!!", 0)
    (folder / "inputs.json").write_text(json.dumps(package, indent=2) + "\n")


def scroll_sample(scale):
    rows = [f"Sample 中文 {scale}"]
    for i in range(128):
        # Distinct text inside the sampled rectangle even if a full number
        # of rows has scrolled past. No final newline is added by the probe.
        rows.append(f"Scroll across the page, 中文输入 {i:03d} " + (f"{i * 271:05d} " * 6).rstrip())
    return "\n".join(rows).encode()


def drag_source(folder, args):
    linker = args.edit_tools.resolve() / ("link-" + args.arch)
    target = ("aarch64" if args.arch == "arm64" else "x86_64") + "-unknown-linux-gnu"
    executable = folder / "drag-source"
    subprocess.run(["rustc", "+1.99.1", "--edition=2024", "--target", target, "-C", f"linker={linker}",
                    SCRIPTS / "wayland-drag.rs", "-o", executable], check=True)
    return executable.read_bytes()


def build(folder, base, bootstrap, paths, args):
    editor = guest.edit_driver(folder, paths, args)
    with image_inputs(folder, base, bootstrap, paths, args.arch, "ubuntu-base-install.sh") as inputs:
        image, checks, package = inputs
        write_input(image, "check-editor", (SCRIPTS / "ubuntu-base-editor.sh").read_bytes(), checks)
        write_input(image, "editor-test", editor.read_bytes(), checks, mode=0o755)
        if getattr(args, "emoji", False):
            write_input(image, "emoji.md", b"".join(guest.emoji_sample()), checks)
            package["emoji"] = True
        if getattr(args, "large_edit", False):
            block = guest.large_edit_block()
            write_input(image, "large-edit.block", block, checks)
            package["large_edit_sha256"] = hashlib.sha256(block).hexdigest()
        if getattr(args, "wayland", False):
            write_input(image, "wayland-test", (SCRIPTS / "ubuntu-wayland.sh").read_bytes(),
                        checks, mode=0o755)
            for scale in (1, 2):
                write_input(image, f"wayland-{scale}.md", scroll_sample(scale), checks)
            package["wayland"] = True
            if getattr(args, "drag", False):
                write_input(image, "drag-test", (SCRIPTS / "ubuntu-drag.sh").read_bytes(), checks)
                write_input(image, "drag-source", drag_source(folder, args), checks, mode=0o755)
                write_input(image, "drop.png", base64.b64decode(PNG, validate=True), checks)
                write_input(image, "drop.rtf", br"{\rtf1\ansi Rillmark local drop}", checks)
                package["drag"] = True
            if getattr(args, "ibus", False):
                write_input(image, "ibus-test", (SCRIPTS / "ubuntu-ibus.sh").read_bytes(), checks)
                package["ibus"] = True
        for key, source in (("release", args.deb), ("previous", args.upgrade_from)):
            if not source:
                continue
            copy = folder / (key + ".deb")
            with copy.open("xb") as target:
                target.write(source.read_bytes())
            package[key] = software(image, copy, key, args.arch, checks)
        if args.upgrade_from:
            version = lambda key: tuple(map(int, package[key]["version"].split(".")))
            if version("previous") >= version("release"):
                raise ValueError("--upgrade-from must be an older release")
    return package


def doc_filters(output, upgraded):
    names = [s.removeprefix("RILLMARK_DOC_FILTER ") for s in output.splitlines()
             if s.startswith("RILLMARK_DOC_FILTER")]
    if names not in ([], ["release"]) and not (upgraded and names in (["previous"], ["previous", "release"])):
        raise RuntimeError("Unrecognized Ubuntu documentation filter")
    return names


def copyright_checks(output, package):
    required = [name for name in ("previous", "release") if name in package and
                guest.deb_layout.COPYRIGHT in guest.deb_layout.notice_paths(package[name]["version"])]
    evidence = [line for line in output.splitlines()
                if line.startswith("RILLMARK_COPYRIGHT_OK") or line == "/usr/share/doc/rillmark/copyright: OK"]
    if evidence != [line for name in required for line in
                    ("/usr/share/doc/rillmark/copyright: OK", f"RILLMARK_COPYRIGHT_OK {name}")]:
        raise RuntimeError("Missing installed copyright file or SHA256 confirmation")
    return required


def validate(output, arch, upgraded, *, history=False, emoji=False, large_edit=False):
    events = ["RILLMARK_BASE_INPUTS_OK", "RILLMARK_BASE_APT_OK"]
    if upgraded:
        events.append("RILLMARK_BASE_PREVIOUS_OK")
    events.extend(["RILLMARK_BASE_INSTALLED", "RILLMARK_USER 1000", "RILLMARK_EDIT_EXIT_OK",
                   "RILLMARK_BASE_REMOVED_OK", "RILLMARK_EXIT 0"])
    observed = [s for s in output.splitlines() if s in events or s.startswith("RILLMARK_BASE_")]
    if observed != events or output.count("RILLMARK_EXIT ") != 1:
        raise RuntimeError("Missing Ubuntu installation, upgrade or removal evidence")
    return guest.validate(output, SimpleNamespace(arch=arch, base=False, edit_tools=True, large_edit=large_edit),
                          history=history, emoji=emoji)


def verify_drop(output, scale, saved):
    # The two GTK clients log in separate processes. Pair the protocol
    # objects within each client without comparing timestamps across them.
    for prior, kind in (("PASTE", "RTF"), ("RTF", "PNG")):
        section = output.partition(f"RILLMARK_WAYLAND_{prior} {scale} ")[2]
        section = section.partition(f"RILLMARK_WAYLAND_{kind} {scale} ")[0]
        # The source may see an enter on its own surface before the drag
        # leaves the square. Its log always precedes the editor's in serial.
        source, done, client = section.partition(".dnd_finished()")
        sender = re.findall(r'(wl_data_source[@#]\d+)\.send\("text/uri-list"', source)
        receiver = re.findall(r'(wl_data_device[@#]\d+)\.enter\([^\n]*(wl_data_offer[@#]\d+)\)', client)
        if len(sender) != 1 or len(receiver) != 1:
            raise RuntimeError("Missing or ambiguous GTK drag transaction")
        device, offer = receiver[0]
        steps = [device+".enter(", offer+'.receive("text/uri-list"', device+".drop()", offer+".finish()"]
        positions = [client.find(step) for step in steps]
        if not done or not source.endswith(sender[0]) or min(positions) < 0 or positions != sorted(positions):
            raise RuntimeError("Incomplete Wayland file transfer")
    rtf = re.findall(rf"^RILLMARK_WAYLAND_RTF {scale} (\d+) (\d+) (\d+)$", output, re.M)
    if len(rtf) != 1:
        raise RuntimeError("Missing confirmation and cancellation on RTF drop")
    before, modal, after = map(int, rtf[0])
    if not 0 <= modal <= min(before, after)-5 or max(before, after) > 255 or abs(before-after) >= 5:
        raise RuntimeError("Expected a visible modal followed by a return to the editor")
    png = re.findall(rf"^RILLMARK_WAYLAND_PNG {scale} (\d+) ([0-9a-f]{{64}})$", output, re.M)
    if len(png) != 1:
        raise RuntimeError("Missing embedded image")
    offset = int(png[0][0])
    if not 0 < offset < len(saved) or saved[offset] & 0xc0 == 0x80:
        raise RuntimeError("Invalid image insertion offset")
    fragment = "![插图 1](data:image/png;base64,".encode() + PNG + b")"
    inserted = saved[:offset] + fragment + saved[offset:]
    return [f"RILLMARK_WAYLAND_RTF {scale} {before} {modal} {after}",
            f"RILLMARK_WAYLAND_PNG {scale} {offset} {hashlib.sha256(inserted).hexdigest()}",
            f"RILLMARK_WAYLAND_RESTORED {scale} {hashlib.sha256(saved).hexdigest()}"]


def wayland_checks(output, *, ibus=False, drag=False):
    events = [s for s in output.splitlines() if s.startswith("RILLMARK_WAYLAND")]
    expected = []
    for scale in (1, 2):
        seed = scroll_sample(scale)
        saved = seed + f" / 剪贴板 {scale}".encode()
        pixels = re.findall(rf"^RILLMARK_WAYLAND_PIXELS {scale} ([0-9]+)$", output, re.M)
        if len(pixels) != 1 or not 100 < int(pixels[0]) <= 8880:
            raise RuntimeError("Nested Wayland viewport did not move")
        expected.extend([f"RILLMARK_WAYLAND_XDG {scale}", f"RILLMARK_WAYLAND_SCALE {scale}",
                         f"RILLMARK_WAYLAND_PIXELS {scale} {pixels[0]}",
                         f"RILLMARK_WAYLAND_COPY {scale} {hashlib.sha256(seed).hexdigest()}",
                         f"RILLMARK_WAYLAND_PASTE {scale} {hashlib.sha256(saved).hexdigest()}"])
        if ibus:
            typed = saved + "你好".encode()
            signals = re.findall(rf"^RILLMARK_WAYLAND_PREEDIT {scale} (\d+) (\d+)$", output, re.M)
            if len(signals) != 1 or min(map(int, signals[0])) < 5:
                raise RuntimeError("Missing IBus preedit or lookup updates")
            preedit, lookup = signals[0]
            expected.extend([f"RILLMARK_WAYLAND_PREEDIT {scale} {preedit} {lookup}",
                             f"RILLMARK_WAYLAND_COMMIT {scale} {hashlib.sha256(typed).hexdigest()}",
                             f"RILLMARK_WAYLAND_UNDO {scale} {hashlib.sha256(saved).hexdigest()}"])
        if drag:
            expected.extend(verify_drop(output, scale, saved))
    if events != expected:
        raise RuntimeError("Incomplete native Wayland evidence")
    sequence = ["RILLMARK_EDIT_EXIT_OK", *events, "RILLMARK_BASE_REMOVED_OK"]
    if [s for s in output.splitlines() if s in sequence] != sequence:
        raise RuntimeError("Unexpected Wayland probe order")
    return events


def command(flags, package):
    cmd = guest.qemu_command(flags)
    if package.get("wayland"):
        # Weston pulls in video and rendering libraries. The default memory
        # filesystem is too small to unpack them alongside the local DEBs.
        cmd[cmd.index("-m") + 1] = "3072"
    return cmd


def boot(folder, package, arch, hvf):
    flags = SimpleNamespace(arch=arch, hvf=hvf, base=False)
    log = folder / "serial.log"
    with log.open("xb") as trace:
        subprocess.run(command(flags, package), cwd=folder, stdin=subprocess.DEVNULL,
                       stdout=trace, stderr=subprocess.STDOUT, timeout=600 if hvf else 1800, check=True)
    output = log.read_text(errors="replace")
    print("\n".join(line for line in output.splitlines() if line.startswith("RILLMARK_")))
    documents = validate(output, arch, "previous" in package, emoji=package.get("emoji", False),
                         large_edit="large_edit_sha256" in package,
                         history=guest.needs_history(package["release"]["version"]))
    result = {"architecture": arch, "acceleration": "hvf" if hvf else "tcg",
              "copyright_verified": copyright_checks(output, package),
              "filtered_notices": doc_filters(output, "previous" in package),
              "inputs": package, "serial_sha256": guest.sysroot.digest(log), "documents": documents}
    if package.get("wayland"):
        result["wayland"] = wayland_checks(output, ibus=package.get("ibus", False),
                                           drag=package.get("drag", False))
    (folder / "result.json").write_text(json.dumps(result, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("work", type=Path)
    parser.add_argument("arch", choices=["arm64", "amd64"])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--fetch-base", action="store_true")
    mode.add_argument("--fetch", action="store_true")
    mode.add_argument("--plan", action="store_true")
    mode.add_argument("--build", action="store_true")
    mode.add_argument("--boot", action="store_true")
    parser.add_argument("--hvf", action="store_true")
    parser.add_argument("--wayland", action="store_true",
                        help="also run native Wayland checks in a nested offline Weston session")
    parser.add_argument("--ibus", action="store_true", help="also test Chinese composition with --wayland")
    parser.add_argument("--drag", action="store_true", help="test real GTK file drops with --wayland")
    parser.add_argument("--emoji", action="store_true", help="check 4096 x characters before a ZWJ emoji")
    parser.add_argument("--large-edit", action="store_true", help="extend the X11 --emoji edit to 100 MiB")
    parser.add_argument("--deb", type=Path)
    parser.add_argument("--upgrade-from", type=Path)
    parser.add_argument("--edit-tools", type=Path, help="verified Linux cross-link tool directory")
    args = parser.parse_args()
    if args.hvf and args.arch != "arm64":
        parser.error("--hvf requires arm64")
    if args.ibus and not args.wayland:
        parser.error("--ibus requires --wayland")
    if args.drag and (not args.wayland or args.ibus):
        parser.error("--drag requires --wayland without --ibus")
    if args.emoji and not (args.build or args.boot):
        parser.error("--emoji requires --build or --boot")
    if args.large_edit and (not args.emoji or args.wayland):
        parser.error("--large-edit requires --emoji without --wayland")
    if (args.build or args.boot) and not (args.deb and args.edit_tools):
        parser.error("supply --deb and --edit-tools for build or boot")
    if (args.deb or args.upgrade_from or args.edit_tools) and not (args.build or args.boot):
        parser.error("local applications and edit tools are for offline build or boot only")
    args.cache = args.cache.resolve()
    args.work = args.work.resolve()
    if args.work.is_relative_to(args.cache):
        parser.error("work directory must be separate from the signed package cache")
    args.fetch = args.fetch_base or args.fetch
    (args.work / args.arch).mkdir(parents=True, exist_ok=True)
    db = guest.records(args.cache, args.arch, args.work)
    base = base_archive(db, args)
    providers = set()
    packages = installed(base, args.arch, providers)
    print(args.arch, len(packages), "configured packages")
    if args.fetch_base:
        return
    updates = updated_archive(args)
    seeds = [*guest.DESKTOP, "libxtst6", "desktop-file-utils", "dbus-x11"]
    if args.wayland:
        seeds.extend(WAYLAND)
        if args.ibus:
            seeds.extend(["ibus", "ibus-libpinyin", "ibus-gtk3"])
    selected = select(db, packages, updates, seeds, providers)
    print(len(selected), "offline package candidates", sum(int(p["Size"]) for p in selected)//2**20,
          "MiB", flush=True)
    if args.plan:
        return
    with ThreadPoolExecutor(max_workers=3) as pool:
        paths = list(pool.map(lambda item: guest.download(item, args), selected))
    print(len(paths), "verified Ubuntu dependencies")
    bootstrap = [guest.download(db[name], args) for name in BOOTSTRAP]
    if args.build or args.boot:
        folder = Path(mkdtemp(prefix="base-", dir=args.work / args.arch))
        print("private guest", folder, flush=True)
        package = build(folder, base, bootstrap, paths, args)
        print(json.dumps(package), flush=True)
        if args.boot:
            boot(folder, package, args.arch, args.hvf)


if __name__ == "__main__":
    main()
