"""Rillmark local Debian archive policy shared by the builder and guest probes."""
import re

NOTICES = "usr/share/doc/rillmark/THIRD-PARTY-NOTICES.txt"
COPYRIGHT = "usr/share/doc/rillmark/copyright"


def version(control):
    fields = re.findall(rb"^Version: (.+)$", control, re.M)
    if len(fields) != 1:
        raise ValueError("Expected one Debian package version")
    return fields[0].decode("ascii")


def notice_paths(release):
    # Local releases use numeric versions. Keep the two-part fixtures and
    # archived 0.18.x packages readable without relaxing the new requirement.
    if not re.fullmatch(r"[0-9]+\.[0-9]+(?:\.[0-9]+)?", release):
        raise ValueError("Invalid Rillmark version")
    major, minor = map(int, release.split(".")[:2])
    return (NOTICES, COPYRIGHT) if (major, minor) >= (0, 19) else (NOTICES,)


def check_notices(files, release):
    """Compare either payload bytes or SHA256 values under their installed paths."""
    required = notice_paths(release)
    if not files.get(NOTICES) or any(files.get(path) != files[NOTICES] for path in required):
        raise ValueError("Missing or inconsistent Linux notices")
    if COPYRIGHT in files and COPYRIGHT not in required:
        raise ValueError("Unexpected copyright file in legacy package")
