"""Verify a universal or single-architecture Mac app uses Apple's system WebKit."""
import argparse
import re
import subprocess
from pathlib import Path, PurePosixPath

MEMBERS = {
    "Info.plist", "MacOS/Rillmark", "Resources/Rillmark.icns",
    "Resources/THIRD-PARTY-NOTICES.txt", "_CodeSignature/CodeResources",
}
WEBKIT = "/System/Library/Frameworks/WebKit.framework/Versions/A/WebKit"


def imports(report):
    libs = set()
    for line in report.splitlines()[1:]:
        match = re.fullmatch(r"\s+(.+) \(compatibility version .+\)", line)
        if not match:
            raise ValueError("Cannot identify Mach-O dependency: " + line)
        path = match[1]
        if (".." in PurePosixPath(path).parts or
                not path.startswith(("/System/Library/Frameworks/", "/usr/lib/"))):
            raise ValueError("Review additional Mac runtime: " + path)
        libs.add(path)
    if WEBKIT not in libs:
        raise ValueError("System WebKit is missing")
    return libs


def members(contents):
    found = set()
    for member in contents.rglob("*"):
        if member.is_symlink():
            raise ValueError("Unexpected bundle link: " + str(member))
        if not member.is_dir():
            if not member.is_file():
                raise ValueError("Unexpected bundle entry: " + str(member))
            found.add(member.relative_to(contents).as_posix())
    if found != MEMBERS:
        raise ValueError("Review Mac bundle contents: " + repr(sorted(found ^ MEMBERS)))


ARCHES = ("arm64", "x86_64")


def verify(bundle, arch=None):
    contents = bundle / "Contents"
    members(contents)
    binary = contents / "MacOS/Rillmark"
    expected = ARCHES if arch is None else (arch,)
    found = subprocess.check_output(["/usr/bin/lipo", "-archs", binary], text=True).split()
    if (arch is not None and arch not in ARCHES) or sorted(found) != sorted(expected):
        raise ValueError("Unexpected Mac architectures, expected " + ", ".join(expected))
    for cpu in expected:
        report = subprocess.check_output(["/usr/bin/otool", "-arch", cpu, "-L", binary], text=True)
        libraries = imports(report)
        print(f"{cpu}: {len(libraries)} direct system imports, including WebKit")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--arch", choices=ARCHES, help="require just this CPU, default requires both")
    args = parser.parse_args()
    verify(args.bundle, args.arch)
