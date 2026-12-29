"""Replay a pair of native Weston sessions. Runs on the host, never boots a guest."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
from types import SimpleNamespace

evidence = SimpleNamespace(**runpy.run_path(str(Path(__file__).resolve().parents[1] / "ubuntu-evidence.py")))


def only(section, pattern, label):
    items = re.findall(pattern, section, re.M)
    if len(items) != 1:
        raise ValueError(f"Expected exactly one {label}")
    return items[0]


def protocol(output, mode):
    """Check native protocol records within the relevant guest steps at each scale."""
    summaries = []
    for scale in (1, 2):
        def phase(name):
            prefix = f"RILLMARK_WAYLAND_{name} {scale}"
            return only(output, rf"^{prefix}(?: [^\n]*)?$", prefix)

        def between(left, right):
            start = output.index(phase(left) + "\n")
            end = output.index(phase(right) + "\n")
            if end <= start:
                raise ValueError(f"Out of order {left} and {right}")
            return output[start:end]

        mapped = between("XDG", "SCALE")
        title = only(mapped, r'xdg_toplevel[@#]\d+\.set_title\("([^"]+)"\)', "editor title")
        if title != f"笔记 {scale}.md — Rillmark":
            raise ValueError(f"Wrong note at scale {scale}")
        factor = only(mapped, r"wl_output[@#]\d+\.scale\((\d+)\)", "display scale")
        buffer = re.findall(r"wl_surface[@#]\d+\.set_buffer_scale\((\d+)\)", mapped)
        if factor != str(scale) or buffer != (["2"] if scale == 2 else []):
            raise ValueError(f"Unexpected buffer or display scale {scale}")

        ready = only(between("SCALE", "PIXELS"), rf"^Weston ready {scale} ([0-9a-f]{{64}})$",
                     "pre-wheel document digest")
        if ready != phase("COPY").split()[-1]:
            raise ValueError("Clipboard contents differ before and after wheel")
        input_log = between("PIXELS", "COPY")
        axis = only(input_log, r"^wl_pointer[@#]\d+\.axis\(\d+, 0, (-?\d+(?:\.\d+)?)\)$",
                    "vertical wheel signal")
        if not float(axis):
            raise ValueError("Zero vertical movement")
        key = only(input_log, r"^wl_keyboard[@#]\d+\.key\(\d+, \d+, (\d+), 1\)$", "key press")
        pixels = int(phase("PIXELS").split()[-1])
        if mode == "ibus":
            only(between("PASTE", "PREEDIT"), r"^Current IBus engine \[libpinyin\]$", "libpinyin engine")
        summaries.append({"title": title, "scale": scale, "axis": axis, "keycode": int(key),
                          "changed_pixels": pixels})
    return summaries


def verify(folder, arch, dist):
    checks = {}
    reference = None
    for mode in ("ibus", "drag"):
        path = folder / mode / arch
        result = evidence.verify(path, arch, mode, dist)
        receipt = json.loads((path / "result.json").read_text())
        raw = (path / "serial.log").read_bytes()
        if hashlib.sha256(raw).hexdigest() != result["serial_sha256"]:
            raise ValueError("Serial changed during verification")
        backend = receipt["acceleration"]
        if backend != "tcg" and (arch != "arm64" or backend != "hvf"):
            raise ValueError("Unexpected guest accelerator")
        environment = (receipt["inputs"]["base_sha256"], result["version"], result["sha256"], backend)
        if reference is not None and environment != reference:
            raise ValueError("Use the same Ubuntu image, DEB and accelerator in both sessions")
        reference = environment
        checks[mode] = {
            "serial_sha256": result["serial_sha256"],
            "outputs": protocol(raw.decode(errors="replace").replace("\r\n", "\n"), mode),
        }
    return {"architecture": arch, "acceleration": backend, "version": result["version"],
            "deb_sha256": result["sha256"], "sessions": checks}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("folder", type=Path, help="parent of ibus/<arch> and drag/<arch>")
    cli.add_argument("arch", choices=["amd64", "arm64"])
    cli.add_argument("--dist", type=Path, required=True)
    args = cli.parse_args()
    print(json.dumps(verify(args.folder, args.arch, args.dist), ensure_ascii=False, indent=2))
