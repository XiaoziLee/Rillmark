"""Inspect Windows taskbar builds without starting or installing an executable."""
import argparse
from pathlib import Path
import os
import subprocess
from tempfile import TemporaryDirectory

import windows_installer as setup
from windows_package import inspect, require


def imports(file, machine, readobj):
    report = subprocess.check_output([readobj, "--file-headers", "--coff-imports", file], text=True)
    libraries, _ = inspect(report, file.name, machine)
    return set().union(*libraries.values())


def check(folder, llvm):
    readobj = llvm / "bin/llvm-readobj"
    for label, machine in setup.portable.TARGETS.values():
        with TemporaryDirectory() as tmp:
            archive = folder / f"Rillmark-Windows-{label}.zip"
            installer = folder / f"Rillmark-Windows-{label}-Setup.exe"
            files = setup.extract(archive, Path(tmp))
            setup.verify_setup(installer, machine, files, readobj)
            exe = files["Rillmark.exe"]
            native = imports(exe, machine, readobj)
            common = {"CoCreateInstance", "SHStrDupW"}
            require(common <= imports(installer, machine, readobj), "Missing shortcut property APIs")
            require(common | {"SetCurrentProcessExplicitAppUserModelID"} <= native, "Missing app identity APIs")
            require(native.isdisjoint({"SHAddToRecentDocs", "SHAddToRecentDocsW"}),
                    "Review recent-document shell imports")
            data = exe.read_bytes()
            for name in ("--new", "--startup-window", "新建空白文稿", "新建窗口（按启动偏好）",
                         "rillmark-taskbar.id", "Local.Rillmark.Desktop.User", "Local.Rillmark.Desktop.Machine"):
                require(name.encode() in data, f"{label}: missing task constant {name}")
            print(label, "installed payload, static tasks and shell imports OK")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="folder containing both setup programs and both portable ZIPs")
    check(parser.parse_args().folder, Path(os.environ["LLVM_MINGW"]))
