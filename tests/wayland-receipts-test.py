"""Offline tests. No display session, application or VM is required."""
import hashlib
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

guest = Path(__file__).resolve().parent / "guest"
probe = SimpleNamespace(**runpy.run_path(str(guest / "wayland-receipts.py")))


def trace(mode="ibus"):
    lines = []
    for scale, sep in ((1, "@"), (2, "#")):
        lines.extend([
            f"RILLMARK_WAYLAND_XDG {scale}",
            f'xdg_toplevel{sep}20.set_title("笔记 {scale}.md — Rillmark")',
            f"[ 78354.000] wl_output{sep}10.scale({scale})",
        ])
        if scale == 2:
            lines.append("[ 78432.000] -> wl_surface#18.set_buffer_scale(2)")
        lines.extend([
            f"RILLMARK_WAYLAND_SCALE {scale}",
            f"Weston ready {scale} " + str(scale)*64,
            f"RILLMARK_WAYLAND_PIXELS {scale} 1050",
            f"wl_pointer{sep}12.axis(1114, 0, 10.000000)",
            f"wl_keyboard{sep}13.key(104, 1110, 102, 1)",
            f"RILLMARK_WAYLAND_COPY {scale} " + str(scale)*64,
            f"RILLMARK_WAYLAND_PASTE {scale} fixture",
        ])
        if mode == "ibus":
            lines.extend(["Current IBus engine [libpinyin]", f"RILLMARK_WAYLAND_PREEDIT {scale} 5 5"])
    return "\n".join(lines) + "\n"


class WaylandProtocol(unittest.TestCase):
    def test_drop_waits_for_paint_and_ignores_stale_title(self):
        script = (guest / "ubuntu-drag.sh").read_text()
        methods = script[script.index("dialog_state()"):script.index("drag_file()")]
        fixture = r"""
set -eu
before=228
scale=2
consecutive=0
brightness(){ echo "$sample"; }
sample=228
if dialog_state visible; then exit 1; fi
sample=221
if dialog_state visible; then exit 2; fi
sample=228
if dialog_state visible; then exit 3; fi
sample=221
if dialog_state visible; then exit 4; fi
dialog_state visible
consecutive=0
if dialog_state dismissed; then exit 5; fi
sample=227
if dialog_state dismissed; then exit 6; fi
sample=228
dialog_state dismissed
document="笔记 2.md"
start=1
printf '%s\n' 'xdg_toplevel@20.set_title("• 笔记 2.md — Rillmark")' >client.log
printf '%s\n' 'xdg_toplevel@20.set_title("• 笔记 1.md — Rillmark")' >>client.log
if image_changed; then exit 7; fi
printf '%s\n' 'xdg_toplevel@20.set_title("• 笔记 2.md — Rillmark")' >>client.log
image_changed
"""
        with tempfile.TemporaryDirectory() as root:
            subprocess.run(["sh"], input=methods + fixture, text=True, cwd=root, capture_output=True, check=True)
        self.assertLess(script.index("until_ready dialog_state visible"), script.index("key Escape"))
        self.assertLess(script.index("key Escape"), script.index("until_ready dialog_state dismissed"))
        self.assertLess(script.index("until_ready image_changed"), script.index("key ctrl+s"))

    def test_guest_only_emits_native_title_wheel_and_key_press(self):
        # Execute the trace filters against synthetic protocol data only.
        # The compositor, desktop tools and guest entry point never run.
        script = (guest / "ubuntu-wayland.sh").read_text()
        title = script[script.index("    title="):script.index("    grep -E \"wl_output")]
        events = script[script.index("    for event in "):script.index('    stage="copy')]
        with tempfile.TemporaryDirectory() as work:
            data = Path(work) / "client.log"
            for scale in (1, 2):
                data.write_text(trace() + "member -> 'CommitText'\n"
                                "wl_pointer@12.axis(1115, 1, 20)\nwl_keyboard@13.key(104, 1111, 102, 0)\n")
                out = subprocess.check_output(["sh", "-ec",
                    "until_ready(){ \"$@\"; }\nscale=" + str(scale) + "\n" + title + events], cwd=work, text=True)
                self.assertIn(f"笔记 {scale}.md — Rillmark", out)
                self.assertIn("axis(1114, 0, 10.000000)", out)
                self.assertIn("key(104, 1110, 102, 1)", out)
                self.assertNotIn("CommitText", out)

    def test_native_events_are_required_in_the_correct_scale(self):
        for mode in ("ibus", "drag"):
            rows = probe.protocol(trace(mode), mode)
            self.assertEqual([item["scale"] for item in rows], [1, 2])
            self.assertEqual([item["changed_pixels"] for item in rows], [1050, 1050])
        for old, new in [
                ("笔记 1.md", "笔记 2.md"), ("scale(1)", "scale(2)"),
                ("set_buffer_scale(2)", "set_buffer_scale(1)"),
                ("@12.axis(1114, 0", "@12.axis(1114, 1"), ("10.000000", "0.0"),
                ("#13.key", "#13.keymap"), ("102, 1)", "102, 0)"),
                ("Weston ready 1", "missing"), ("Weston ready 2 2", "Weston ready 2 0"),
                ("[libpinyin]", "[xkb]"), ("RILLMARK_WAYLAND_XDG 2", "RILLMARK_WAYLAND_XDG 1")]:
            with self.subTest(value=old), self.assertRaises(ValueError):
                probe.protocol(trace().replace(old, new, 1), "ibus")

    def test_readiness_requires_real_copy_and_clipboard_reset(self):
        script = (guest / "ubuntu-wayland.sh").read_text()
        methods = script[script.index("matches()"):script.index("until_ready test -S")]
        fixture = """
set -eu
scale=1
printf 'seed' >seed
printf 'old' >owner
key() { if [ "$1" = ctrl+c ] && [ "$scenario" != stale ]; then cp seed owner; fi; }
until_ready() { "$@"; }
timeout() {
    case "$2" in
    wl-paste) cat owner;;
    wl-copy) if [ "$scenario" != stuck ]; then cat >owner; fi;;
    *) exit 5;;
    esac
}
ready_document
test "$(cat owner)" = 'clipboard reset 1'
"""
        for scenario in ("pass", "stale", "stuck"):
            with self.subTest(scenario=scenario), tempfile.TemporaryDirectory() as root:
                result = subprocess.run(["sh"], input=methods + f"scenario={scenario}\n" + fixture,
                                        cwd=root, text=True, capture_output=True)
                self.assertEqual(result.returncode == 0, scenario == "pass", result.stderr)
                self.assertEqual("Weston ready 1 " in result.stdout, scenario == "pass")

    def test_sessions_are_both_replayed_with_matching_inputs(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            def replay(path, arch, mode, dist):
                self.assertEqual(path, root / mode / "amd64")
                self.assertEqual(arch, "amd64")
                self.assertEqual(dist, root / "dist")
                digest = hashlib.sha256(trace(mode).encode()).hexdigest()
                return {"serial_sha256": digest, "version": "1.0.0", "sha256": "a" * 64}

            def sample(mode, backend="tcg", base="a", extra=""):
                path = root / mode / "amd64"
                path.mkdir(parents=True, exist_ok=True)
                (path / "serial.log").write_text(trace(mode) + extra)
                (path / "result.json").write_text(json.dumps({
                    "acceleration": backend, "inputs": {"base_sha256": base * 64}}))

            with patch.object(probe.evidence, "verify", side_effect=replay) as prior:
                sample("ibus")
                sample("drag")
                result = probe.verify(root, "amd64", root / "dist")
                self.assertEqual(tuple(result["sessions"]), ("ibus", "drag"))
                self.assertEqual(prior.call_count, 2)
                for change in (dict(base="b"), dict(backend="hvf"), dict(extra="\n")):
                    sample("drag", **change)
                    with self.subTest(change=change), self.assertRaises(ValueError):
                        probe.verify(root, "amd64", root / "dist")


if __name__ == "__main__":
    unittest.main()
