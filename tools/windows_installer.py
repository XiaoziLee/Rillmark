"""Build optional standalone Windows setup EXEs from the two verified portable ZIPs."""
import argparse
from hashlib import sha256
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import windows_package as portable
import windows_icons
from windows_package import require


ROOT = portable.ROOT
SETUP = ROOT / "tools/windows-installer"
DEFAULT = ROOT / "target/installers"
BINARIES = ("Rillmark.exe", "WebView2Loader.dll", "libunwind.dll")
NOTICE = "THIRD-PARTY-NOTICES.txt"
CONTENTS = (*BINARIES, NOTICE, "LICENSE-LLVM.txt", "README.txt")


def extract(archive, dest):
    # Only materialize the known files at literal, single-component paths.
    with ZipFile(archive) as source:
        require(sorted(source.namelist()) == sorted(CONTENTS), "Unexpected portable archive members")
        require(sum(i.file_size for i in source.infolist()) <= 128 * 1024 * 1024, "Oversize ZIP")
        files = {}
        for name in CONTENTS:
            data = source.read(name)
            require(data, f"Empty ZIP member {name}")
            files[name] = dest / name
            with files[name].open("xb") as out:
                out.write(data)
        return files


def build(llvm, target, work, output):
    env = os.environ.copy()
    env["PATH"] += os.pathsep + str(llvm / "bin")
    env["RILLMARK_PAYLOAD"] = str(work)
    triple = target.split("-")[0] + "-w64-mingw32"
    key = "CARGO_TARGET_" + target.upper().replace("-", "_") + "_LINKER"
    env[key] = str(llvm / f"bin/{triple}-clang")
    # The launcher must work before Rillmark's libunwind.dll can be unpacked.
    # Give its linker only the static archive in this higher-priority directory.
    static = work / "static"
    static.mkdir()
    shutil.copyfile(llvm / triple / "lib/libunwind.a", static / "libunwind.a")
    shutil.copyfile(SETUP / "installer.manifest", work / "installer.manifest")
    shutil.copyfile(windows_icons.ICON, work / "Rillmark.ico")
    (work / "setup.rc").write_text('1 24 "installer.manifest"\n1 ICON "Rillmark.ico"\n',
                                   encoding="ascii")
    subprocess.run([llvm / f"bin/{triple}-windres", "-i", "setup.rc", "-O", "coff", "-o",
                    "setup.res"], cwd=work, env=env, check=True)
    build_dir = Path(os.environ.get("WIN_SETUP_TARGET", SETUP / "target")).resolve()
    subprocess.run([
        "cargo", portable.notices.TOOLCHAIN, "rustc", "--locked", "--offline", "--release",
        "--manifest-path", SETUP / "Cargo.toml", "--target-dir", build_dir,
        "--target", target, "--", "-L", f"native={static}",
        "-C", f"link-arg={work / 'setup.res'}", "-C", "link-arg=-Wl,--no-insert-timestamp",
    ], cwd=ROOT, env=env, check=True)
    shutil.copyfile(build_dir / target / "release/rillmark-setup.exe", output)


def verify_associations(imports):
    registry = imports.get("advapi32.dll", set())
    expected = {"RegCloseKey", "RegOpenKeyExW", "RegCreateKeyExW", "RegSetValueExW",
                "RegQueryInfoKeyW", "RegQueryValueExW", "RegDeleteValueW", "RegDeleteKeyW"}
    require(expected <= registry and "SHChangeNotify" in imports.get("shell32.dll", set()),
            "Missing installer file association APIs")
    require(registry.isdisjoint({"RegDeleteTreeW", "RegDeleteTreeA"}),
            "Installer must not recursively delete registry keys")


def verify_folder_menu(payload):
    # A new build should carry both the opt-in prompt and the static verb.
    # Earlier archived installers remain verifiable with --verify-only.
    markers = (r"Directory\shell\Rillmark.OpenFolder", "/FolderMenu",
               "用 Rillmark 打开文件夹", ' -- "%1"', "MultiSelectModel", "NeverDefault")
    require(all(marker.encode("utf-8") in payload for marker in markers),
            "Missing installer folder action")


def verify_resources(report, require_icon):
    windows_icons.verify(report, required=require_icon)
    manifest = windows_icons.resources(report, {"MANIFEST"}).get((24, 1))
    require(manifest == (SETUP / "installer.manifest").read_bytes(), "Missing asInvoker manifest")


def verify_setup(path, machine, files, readobj, *, require_icon=False):
    report = subprocess.check_output(
        [readobj, "--file-headers", "--coff-imports", "--coff-resources", path], text=True)
    imports, _ = portable.inspect(report, path.name, machine)
    require({"kernel32.dll", "shell32.dll", "ole32.dll", "user32.dll"} <= imports.keys(),
            "Missing setup system libraries")
    verify_associations(imports)
    for dll in imports:
        require(dll.removesuffix(".dll") in portable.SYSTEM or dll.startswith("api-ms-win-"),
                f"Setup needs external DLL {dll}")
    setup = path.read_bytes()
    verify_resources(report, require_icon)
    for name in CONTENTS:
        require(files[name].read_bytes() in setup, f"Missing or outdated embedded {name}")


def run(llvm, out, verify_only):
    inputs = {label: portable.DIST / f"Rillmark-Windows-{label}.zip"
              for label, _ in portable.TARGETS.values()}
    watched = [*inputs.values(), portable.HTML, portable.notices.OUTPUT]
    original = {path: sha256(path.read_bytes()).digest() for path in watched}
    readobj = llvm / "bin/llvm-readobj"
    if not verify_only:
        out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=None if verify_only else out) as temp:
        checked = []
        for target, (label, machine) in portable.TARGETS.items():
            work = Path(temp) / label
            work.mkdir()
            files = extract(inputs[label], work)
            require(files[NOTICE].read_bytes() == portable.notices.OUTPUT.read_bytes(),
                    "Portable archive has outdated dependency notices")
            require(files["LICENSE-LLVM.txt"].read_bytes() == (llvm / "LICENSE.TXT").read_bytes(),
                    "Portable archive uses a different LLVM license")
            has_icon = portable.verify({name: files[name] for name in BINARIES},
                                       machine, readobj, portable.HTML.read_bytes(),
                                       require_icon=not verify_only)
            path = (out if verify_only else work) / f"Rillmark-Windows-{label}-Setup.exe"
            if not verify_only:
                build(llvm, target, work, path)
                verify_folder_menu(path.read_bytes())
            verify_setup(path, machine, files, readobj, require_icon=has_icon)
            checked.append(path)
        require(all(sha256(path.read_bytes()).digest() == digest for path, digest in original.items()),
                "Packaging inputs changed during verification")
        for path in checked:
            if not verify_only:
                path = path.replace(out / path.name)
            print(f"{sha256(path.read_bytes()).hexdigest()}  {path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT)
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    run(Path(os.environ["LLVM_MINGW"]).resolve(), args.out.resolve(), args.verify_only)
