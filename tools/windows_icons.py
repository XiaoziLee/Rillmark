"""Check actual PE icon resources, including installer icons outside their payload."""
from pathlib import Path
import re
import struct

ICON = Path(__file__).resolve().parents[1] / "assets/Rillmark.ico"
SIZES = (16, 24, 32, 48, 64, 96, 128, 256)


def expected(ico):
    """Convert the source ICO directory to the Windows RT_GROUP_ICON layout."""
    if len(ico) < 6 + len(SIZES) * 16 or ico[:6] != struct.pack("<HHH", 0, 1, len(SIZES)):
        raise ValueError("Expected a full multi-resolution Rillmark ICO")
    entries = {}
    group = bytearray(ico[:6])
    for index, side in enumerate(SIZES):
        pos = 6 + index * 16
        header = ico[pos:pos + 12]
        width, height, colors, reserved, planes, depth, size, offset = struct.unpack_from(
            "<BBBBHHII", ico, pos)
        image = ico[offset:offset + size]
        if ((width or 256, height or 256, colors, reserved, planes, depth) !=
                (side, side, 0, 0, 1, 32) or len(image) != size or
                not image.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" +
                                     struct.pack(">IIBB", side, side, 8, 6))):
            raise ValueError(f"Invalid {side}px icon frame")
        entries[3, index + 1] = image
        group.extend(header + struct.pack("<H", index + 1))
    entries[14, 1] = bytes(group)
    return entries


def resources(report, types):
    # Read only the PE resource directory reported by llvm-readobj. Searching
    # the whole installer for PNG bytes could falsely match the embedded app.
    entries = {}
    kind = ordinal = None
    for line in report.splitlines():
        if line.startswith("  Type: "):
            match = re.fullmatch(r"  Type: (\w+) \(ID (\d+)\) \[", line)
            kind = int(match[2]) if match and match[1] in types else None
            ordinal = None
        elif kind and line.startswith("    Name: "):
            match = re.fullmatch(r"    Name: \(ID (\d+)\) \[", line)
            if not match:
                raise ValueError("Unexpected named PE resource")
            ordinal = int(match[1])
        elif kind and line.strip() == "Data (":
            key = kind, ordinal
            if key in entries:
                raise ValueError("Duplicate PE resource")
            entries[key] = bytearray()
        elif kind and (match := re.match(r"^\s+[0-9a-fA-F]+: ([0-9a-fA-F ]+)\|", line)):
            entries[kind, ordinal].extend(bytes.fromhex(match[1]))
    return entries


def verify(report, required=True):
    entries = resources(report, {"ICON", "GROUP_ICON"})
    if not required and not entries:
        return False  # Existing archives from before icon support.
    if entries != expected(ICON.read_bytes()):
        raise ValueError("Missing or mismatched Windows icon resources")
    return True
