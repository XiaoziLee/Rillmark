"""Validate the optional 100 MiB X11 sample without booting any guest."""
import hashlib
import io
import json
from pathlib import Path
import runpy
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

HERE = Path(__file__).parent
evidence = SimpleNamespace(**runpy.run_path(str(HERE / "ubuntu-evidence.py")))
base = evidence.base
guest = base.guest
ORIGINAL = "17556359bea78fea56009e915cfe7ff80db6b519fa0f9ba0ddb02a4c3d97ca2d"
REMOVED = "edbd91c02a000ac9ed809a6f4b082b4dfa2e64d8ce68292da44c6eb05aa06826"
TYPED = "857bb3cb1d77885e465f65d4c5d4517926f8ba7bff02f00e62616ab7bc4d379e"


def serial():
    def boundary(stage, digest):
        return f"RILLMARK_ZWJ {stage} leading_x=4096 offset=4099 {digest}"
    return "\n".join([
        "RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux",
        "RILLMARK_BASE_INPUTS_OK", "RILLMARK_BASE_APT_OK", "/home/probe/keep.md: OK",
        "/usr/share/doc/rillmark/copyright: OK", "RILLMARK_COPYRIGHT_OK release",
        "RILLMARK_BASE_INSTALLED", "RILLMARK_USER 1000", "RILLMARK_LARGE_HOME tmpfs_kib=524288",
        boundary("open", ORIGINAL), "RILLMARK_EDIT_OPEN",
        "RILLMARK_LARGE_WHEEL button=5 steps=144 original=104857600",
        "RILLMARK_SCROLL_PIXELS 1000", "RILLMARK_UNDO_OK",
        "RILLMARK_WRITTEN bytes=104857585 first_difference=None", boundary("delete", REMOVED),
        "RILLMARK_DELETE_OK", "RILLMARK_WRITTEN bytes=104857586 first_difference=None",
        boundary("typed", TYPED), "RILLMARK_CARET_OK",
        "RILLMARK_REPLAY bytes=104857600 first_difference=None", boundary("undo", ORIGINAL),
        "RILLMARK_REPLAY bytes=104857586 first_difference=None", boundary("redo", TYPED),
        "RILLMARK_HISTORY_OK", boundary("reopen", TYPED), "RILLMARK_REOPEN_OK", "RILLMARK_EDIT_EXIT_OK",
        "/home/probe/keep.md: OK", "/home/probe/edge.md: OK", "RILLMARK_BASE_REMOVED_OK", "RILLMARK_EXIT 0"])


class LargeEdit(unittest.TestCase):
    def test_seed_produces_uniquely_numbered_blocks_and_whole_file_hashes(self):
        seed = guest.large_edit_block()
        self.assertEqual(len(seed), 1 << 20)
        self.assertTrue(seed.startswith(b"\r\nblock 0000\r\n"))
        self.assertTrue(seed.decode().endswith("保留未换行"))
        for index in (4, 10, 99):
            expected = seed[:8] + str(index).zfill(4).encode() + seed[12:]
            self.assertEqual(guest.large_edit_block(index), expected)
        self.assertEqual(guest.large_edit_hashes(), {"original": ORIGINAL, "deleted": REMOVED, "typed": TYPED})

    def test_size_scroll_sequence_and_every_digest_are_required(self):
        check = lambda data: base.validate(data, "arm64", False, history=True, emoji=True, large_edit=True)
        text = serial()
        self.assertEqual(check(text)[0]["original_bytes"], 100 << 20)
        for marker in ("tmpfs_kib=524288", "steps=144", "button=5", "104857585", "104857586", "104857600", "leading_x=4096",
                       "RILLMARK_SCROLL_PIXELS 1000", "RILLMARK_UNDO_OK", "RILLMARK_HISTORY_OK",
                       "RILLMARK_REOPEN_OK", "RILLMARK_ZWJ redo", ORIGINAL, REMOVED, TYPED):
            with self.subTest(marker=marker), self.assertRaises(RuntimeError):
                check(text.replace(marker, "changed", 1))
        with self.assertRaises(RuntimeError):
            base.validate(text, "arm64", False, history=True, emoji=True)
        with self.assertRaises(RuntimeError):
            base.validate(text, "arm64", False, history=False, emoji=True, large_edit=True)

    def test_minimal_inputs_and_pinned_replay_mode(self):
        app = runpy.run_path(str(HERE / "ubuntu-base-test.py"))["FullGuest"].application
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)
            archive = folder / "base.tar.gz"
            archive.write_bytes(b"isolated test")
            deb = folder / "Rillmark-Ubuntu-24.04-arm64.deb"
            deb.write_bytes(app("arm64", "0.19.0"))
            args = SimpleNamespace(arch="arm64", deb=deb, upgrade_from=None, emoji=True, large_edit=True)
            with patch.object(guest, "edit_driver", return_value=archive):
                inputs = base.build(folder, archive, [], [], args)
            image = (folder / "initrd.cpio").read_bytes()
            self.assertIn(b"inputs/large-edit.block", image)
            self.assertLess(len(image), 6 << 20)
            self.assertEqual(inputs["large_edit_sha256"], hashlib.sha256(guest.large_edit_block()).hexdigest())
            text = serial()
            reports = base.validate(text, "arm64", False, history=True, emoji=True, large_edit=True)
            (folder / "serial.log").write_text(text)
            receipt = {"inputs": inputs, "documents": reports, "architecture": "arm64", "filtered_notices": [],
                       "copyright_verified": ["release"], "serial_sha256": hashlib.sha256(text.encode()).hexdigest()}
            (folder / "result.json").write_text(json.dumps(receipt))
            check = lambda large: evidence.verify(folder, "arm64", "base", folder, emoji=True, large_edit=large)
            self.assertEqual(check(True)["documents"][0]["scroll_steps"], 144)
            with self.assertRaisesRegex(ValueError, "100 MiB"):
                check(False)
            inputs["large_edit_sha256"] = "0"*64
            (folder / "result.json").write_text(json.dumps(receipt))
            with self.assertRaisesRegex(ValueError, "large edit block"):
                check(True)

    def test_deliberate_x11_opt_in(self):
        for extra in ([], ["--emoji", "--wayland"]):
            args = ["base", "cache", "work", "arm64", "--boot", "--large-edit", "--deb", "x", "--edit-tools", "y"]
            with patch.object(guest.sys, "argv", [*args, *extra]), \
                    patch.object(guest.sys, "stderr", io.StringIO()), self.assertRaises(SystemExit):
                base.main()


if __name__ == "__main__":
    unittest.main()
