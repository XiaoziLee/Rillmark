"""Cross-link the two Windows GUIs with LLVM-MinGW and verify their portable ZIPs."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

import notices
import windows_icons


ROOT = notices.ROOT
DIST = ROOT / "dist"
HTML = DIST / "index.html"
TARGETS = {
    "x86_64-pc-windows-gnullvm": ("x64", "AMD64"),
    "aarch64-pc-windows-gnullvm": ("arm64", "ARM64"),
}
SYSTEM = set("""
    kernel32 ole32 shlwapi comctl32 user32 gdi32 dwmapi bcryptprimitives
    shell32 combase imm32 advapi32 ntdll oleaut32
""".split())


def require(ok, message):
    if not ok:
        raise ValueError(message)


def inspect(report, name, machine):
    # ARM64X libunwind contains a primary ARM64 image and an ARM64EC view.
    primary = report.partition("HybridObject {")[0]
    found = re.search(r"Machine: IMAGE_FILE_MACHINE_(\w+)", primary)
    accepted = {machine}
    if name == "libunwind.dll" and machine == "ARM64":
        accepted.add("ARM64X")
    require(found and found[1] in accepted and "Magic: 0x20B" in primary,
            f"{name} is not a {machine} PE32+ image")
    if name.endswith(".exe"):
        require("Subsystem: IMAGE_SUBSYSTEM_WINDOWS_GUI" in primary, "Expected a GUI executable")
    imports = {}
    for block in re.findall(r"^Import \{(.*?)^\}", primary, re.M | re.S):
        dll = re.search(r"Name: (\S+)", block)[1].lower()
        imports.setdefault(dll, set()).update(re.findall(r"Symbol: (\S+)", block))
    exports = set(re.findall(r"^Export \{[^}]*?Name: (\S+)", primary, re.M))
    return imports, exports


def verify(files, machine, readobj, html, *, require_icon=False):
    exe = files["Rillmark.exe"].read_bytes()
    require(b"WebAssembly.instantiate" in html and html in exe,
            "The Windows executable does not contain the supplied offline editor")
    images = {}
    for name, path in files.items():
        resources = ["--coff-resources"] if name == "Rillmark.exe" else []
        report = subprocess.check_output(
            [readobj, "--file-headers", "--coff-imports", "--coff-exports", *resources, path], text=True)
        images[name.lower()] = inspect(report, name, machine)
        if resources:
            has_icon = windows_icons.verify(report, required=require_icon)
    imports = images["rillmark.exe"][0]
    require("CreateCoreWebView2EnvironmentWithOptions" in imports.get("webview2loader.dll", set()),
            "Expected the WebView2 environment import")
    require("libunwind.dll" in imports, "Review LLVM runtime linkage")
    for caller, (imports, _) in images.items():
        for dll, names in imports.items():
            if dll in images:
                missing = names - images[dll][1]
                require(not missing, f"{caller} needs missing {dll} exports {sorted(missing)}")
            else:
                require(dll.removesuffix(".dll") in SYSTEM or dll.startswith("api-ms-win-"),
                        f"{caller} imports an unreviewed DLL {dll}")
    return has_icon


def build(llvm, target_dir, compile_tests):
    env = os.environ.copy()
    # Preserve the host toolchain for build scripts. Only the Windows targets
    # need the cross-linker and the corresponding dlltool programs.
    env["PATH"] += os.pathsep + str(llvm / "bin")
    flags = ["--locked", "--release", "--target-dir", target_dir]
    for target in TARGETS:
        arch = target.split("-")[0]
        key = "CARGO_TARGET_" + target.upper().replace("-", "_") + "_LINKER"
        env[key] = str(llvm / f"bin/{arch}-w64-mingw32-clang")
        flags.extend(["--target", target])
    cargo = ["cargo", notices.TOOLCHAIN]
    native = ["--manifest-path", "native/Cargo.toml"]
    if compile_tests:
        for manifest in [[], native]:
            subprocess.run([*cargo, "test", "--no-run", "--all-targets", *manifest, *flags],
                           check=True, cwd=ROOT, env=env)
    output = subprocess.check_output(
        [*cargo, "build", *native, *flags, "--message-format=json-render-diagnostics"],
        cwd=ROOT, env=env)
    # Use this invocation's Cargo output, never a glob matching stale copies.
    loaders = {}
    for line in output.splitlines():
        event = json.loads(line)
        if event["reason"] != "build-script-executed" or "webview2-com-sys@" not in event["package_id"]:
            continue
        path = Path(event["out_dir"])
        for target, (label, _) in TARGETS.items():
            if path.is_relative_to(target_dir / target):
                loaders[target] = path / label / "WebView2Loader.dll"
    require(loaders.keys() == TARGETS.keys(), "Missing Cargo WebView2 loader output")
    return loaders


def archive(path, files, readme):
    payload = {name: file.read_bytes() for name, file in files.items()}
    payload["README.txt"] = readme.encode("utf-8-sig")
    with ZipFile(path, "w", compression=ZIP_DEFLATED, compresslevel=9) as z:
        for name, data in payload.items():
            z.writestr(name, data)
    with ZipFile(path) as z:
        require(set(z.namelist()) == set(payload), f"Unexpected archive contents in {path}")
        for name, data in payload.items():
            require(z.read(name) == data, f"ZIP verification failed for {name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compile-tests", action="store_true", help="Also cross-link the test programs")
    args = parser.parse_args()
    llvm = Path(os.environ["LLVM_MINGW"]).resolve()
    target_dir = Path(os.getenv("WIN_TARGET", ROOT / "native/target")).resolve()
    require(HTML.is_file(), "Run bash build.sh first")
    require(notices.OUTPUT.is_file(), "Run python3 tools/notices.py first")
    loaders = build(llvm, target_dir, args.compile_tests)
    html = HTML.read_bytes()
    print(f"Editor SHA-256  {sha256(html).hexdigest()}")
    with TemporaryDirectory(dir=DIST) as staging:
        archives = []
        for target, (label, machine) in TARGETS.items():
            arch = target.split("-")[0]
            files = {
                "Rillmark.exe": target_dir / target / "release/rillmark-native.exe",
                "WebView2Loader.dll": loaders[target],
                "libunwind.dll": llvm / f"{arch}-w64-mingw32/bin/libunwind.dll",
            }
            verify(files, machine, llvm / "bin/llvm-readobj", html, require_icon=True)
            files["THIRD-PARTY-NOTICES.txt"] = notices.OUTPUT
            files["LICENSE-LLVM.txt"] = llvm / "LICENSE.TXT"
            path = Path(staging) / f"Rillmark-Windows-{label}.zip"
            archive(path, files, (
                f"Rillmark · Windows {label}\r\n\r\n"
                "请完整解压，保持两个 DLL 与 Rillmark.exe 在同一目录，再双击 Rillmark.exe。\r\n"
                "需要 Microsoft Edge WebView2 Runtime。仅随包附带加载器。\r\n"
                "https://developer.microsoft.com/microsoft-edge/webview2/\r\n\r\n"
                "这是未签名的交叉编译测试版，尚未在 Windows 实机验证。\r\n"
            ))
            archives.append(path)
        require(HTML.read_bytes() == html, "Editor changed during packaging; rebuild")
        for path in archives:
            final = path.replace(DIST / path.name)
            print(f"{sha256(final.read_bytes()).hexdigest()}  {final}")


if __name__ == "__main__":
    main()
