"""Verify the two Mac slices use Apple's system WebKit and list their direct imports."""
import re
import subprocess
import sys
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


def verify(bundle):
    contents = bundle / "Contents"
    members(contents)
    for arch in ("arm64", "x86_64"):
        report = subprocess.check_output(
            ["/usr/bin/otool", "-arch", arch, "-L", contents / "MacOS/Rillmark"], text=True)
        libraries = imports(report)
        print(f"{arch}: {len(libraries)} direct system imports, including WebKit")


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
