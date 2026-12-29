"""Synthetic, local receipt checks. No guest, installation or network."""
import hashlib
import json
from pathlib import Path
import runpy
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zlib

HERE = Path(__file__).parent
probe = SimpleNamespace(**runpy.run_path(str(HERE / "ubuntu-evidence.py")))
application = runpy.run_path(str(HERE / "ubuntu-base-test.py"))["FullGuest"].application


class UbuntuEvidence(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.name = "Rillmark-Ubuntu-24.04-arm64.deb"
        self.deb = self.root / self.name
        self.deb.write_bytes(application("arm64", "0.19.0"))
        self.old = self.root / "previous"
        self.old.mkdir()
        (self.old / self.name).write_bytes(application("arm64", "0.18.1"))

    def fixture(self, limited=False, portable=None):
        size = 2359296 if limited else 3145728
        release = probe.package_info(self.root, "arm64")
        events = ["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux"]
        result = {"architecture": "arm64"}
        if limited or portable:
            result.update(uid=1000, exit=0, package=release)
        else:
            inputs = {"previous": probe.package_info(self.old, "arm64"), "release": release}
            result.update(inputs=inputs, filtered_notices=[], copyright_verified=["release"])
            (self.root / "inputs.json").write_text(json.dumps(inputs))
            events.extend(["RILLMARK_BASE_INPUTS_OK", "RILLMARK_BASE_APT_OK", "/home/probe/keep.md: OK",
                           "RILLMARK_BASE_PREVIOUS_OK", "/usr/share/doc/rillmark/copyright: OK",
                           "/home/probe/keep.md: OK", "RILLMARK_COPYRIGHT_OK release", "RILLMARK_BASE_INSTALLED"])
        events.extend(["RILLMARK_USER 1000", "RILLMARK_EDIT_OPEN",
                       "RILLMARK_SCROLL_PIXELS 345", "RILLMARK_UNDO_OK"])
        if limited:
            events.append("RILLMARK_ENOSPC errno=28 partial=1310720 original=2359296 unsaved=1")
        events.extend([f"RILLMARK_WRITTEN bytes={size-3} first_difference=None", "RILLMARK_DELETE_OK",
                       f"RILLMARK_WRITTEN bytes={size-2} first_difference=None", "RILLMARK_CARET_OK",
                       f"RILLMARK_REPLAY bytes={size} first_difference=None",
                       f"RILLMARK_REPLAY bytes={size-2} first_difference=None",
                       "RILLMARK_HISTORY_OK", "RILLMARK_REOPEN_OK", "RILLMARK_EDIT_EXIT_OK"])
        if portable:
            release.update(portable)
            checks = ["rillmark: OK", "Rillmark.svg: OK", "README.txt: OK", "THIRD-PARTY-NOTICES.txt: OK"]
            events[2:2] = ["RILLMARK_PORTABLE_ARCHIVE " + portable["portable_sha256"], *checks,
                           "RILLMARK_PORTABLE_BINARY " + portable["binary_sha256"]]
            for name in ("sample.md", "paged.md"):
                events.extend(["rillmark content-visible 812", "rillmark file-frame 850",
                               json.dumps({"loaded": True, "name": name, "large": name == "paged.md"}),
                               "RILLMARK_UNCHANGED " + name])
            events.extend([*checks, "RILLMARK_PORTABLE_INTACT"])
        elif not limited:
            events.extend(["/home/probe/keep.md: OK", "/home/probe/edge.md: OK", "RILLMARK_BASE_REMOVED_OK"])
        events.append("RILLMARK_EXIT 0")
        text = "\n".join(events) + "\n"
        args = SimpleNamespace(arch="arm64", base=False, edit_tools=True, enospc=limited)
        result["documents"] = probe.base.guest.validate(text, args, history=True, portable=portable)
        self.record(text, result)
        return text, result

    def record(self, text, result):
        raw = text.replace("\n", "\r\n").encode()
        (self.root / "serial.log").write_bytes(raw)
        result["serial_sha256"] = hashlib.sha256(raw).hexdigest()
        (self.root / "result.json").write_text(json.dumps(result))

    def verify(self):
        return probe.verify(self.root, "arm64", "base", self.root, self.old)

    def test_read_only_upgrade_and_original_package_identity(self):
        self.fixture()
        with self.assertRaisesRegex(ValueError, "ZWJ"):
            probe.verify(self.root, "arm64", "base", self.root, self.old, emoji=True)
        before = {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()}
        result = self.verify()
        self.assertEqual(result["version"], "0.19.0")
        self.assertEqual(result["previous"]["version"], "0.18.1")
        self.assertEqual(before, {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()})
        with self.assertRaisesRegex(ValueError, "both DEB"):
            probe.verify(self.root, "arm64", "base", self.root)
        with self.assertRaisesRegex(ValueError, "installed DEB"):
            probe.verify(self.root, "arm64", "base", self.old, self.old)
        self.deb.write_bytes(application("amd64", "0.19.0"))
        with self.assertRaisesRegex(ValueError, "Architecture"):
            self.verify()

    def test_reject_missing_evidence_even_with_updated_checksum(self):
        text, result = self.fixture()
        for removed in ("RILLMARK_EXIT 0", "RILLMARK_HISTORY_OK", "/home/probe/edge.md: OK",
                        "RILLMARK_COPYRIGHT_OK release", "RILLMARK_BASE_PREVIOUS_OK"):
            self.record(text.replace(removed, ""), result)
            with self.subTest(removed=removed), self.assertRaises((RuntimeError, ValueError)):
                self.verify()

    def test_serial_summary_and_mode_must_match(self):
        text, result = self.fixture()
        with self.assertRaisesRegex(ValueError, "mode"):
            probe.verify(self.root, "arm64", "ibus", self.root, self.old)
        (self.root / "serial.log").write_text(text)
        with self.assertRaisesRegex(ValueError, "checksum"):
            self.verify()
        result["documents"][0]["changed_pixels"] = 99
        self.record(text, result)
        with self.assertRaisesRegex(ValueError, "summary"):
            self.verify()
        (self.root / "inputs.json").write_text("{}")
        with self.assertRaisesRegex(ValueError, "input descriptions"):
            self.verify()

    def test_disk_full_needs_the_real_marker_and_recovery(self):
        text, result = self.fixture(limited=True)
        self.assertTrue(probe.verify(self.root, "arm64", "enospc", self.root)["documents"][0]["enospc_retry"])
        for before, after in (("errno=28", "errno=5"), ("unsaved=1", "unsaved=0"),
                              ("first_difference=None", "first_difference=0"),
                              ("RILLMARK_REOPEN_OK", "")):
            self.record(text.replace(before, after), result)
            with self.subTest(change=before), self.assertRaises(RuntimeError):
                probe.verify(self.root, "arm64", "enospc", self.root)

    def test_deferred_selection_replay_requires_keys_both_guards_and_one_save(self):
        package = probe.package_info(self.root, "arm64")
        for name, content in (("index.html", b"test binary"), ("selection.js", b"fixture")):
            (self.root / name).write_bytes(content)
        package.update(html_sha256=hashlib.sha256(b"test binary").hexdigest(),
                       fixture_sha256=hashlib.sha256(b"fixture").hexdigest())
        result = {"architecture": "arm64", "package": package, "uid": 1000, "exit": 0}
        text = "\n".join(["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux", "RILLMARK_USER 1000",
                          "RILLMARK_SELECTION_WEBKIT 2.44.0", "RILLMARK_SELECTION_KEYS type",
                          "RILLMARK_SELECTION_KEYS undo", "RILLMARK_SELECTION_KEYS redo",
                          "RILLMARK_SELECTION_OK original=2553233 saved=2160024 saves=1 mode_guards=2 backward=1 redo=1",
                          "RILLMARK_EXIT 0"])
        result["documents"] = probe.base.guest.selection_report(text)
        self.record(text, result)
        self.assertEqual(probe.verify(self.root, "arm64", "selection", self.root)["documents"][0]["saves"], 1)
        for before, after in (("mode_guards=2", "mode_guards=1"), ("saves=1", "saves=2"),
                              ("2160024", "2160023"), ("KEYS undo", "KEYS redo"), ("backward=1", "backward=0")):
            self.record(text.replace(before, after), result)
            with self.subTest(change=before), self.assertRaises(RuntimeError):
                probe.verify(self.root, "arm64", "selection", self.root)
        self.record(text, result)
        (self.root / "selection.js").write_bytes(b"stale")
        with self.assertRaisesRegex(ValueError, "Wrong WebKitGTK"):
            probe.verify(self.root, "arm64", "selection", self.root)

    def test_ime_replay_requires_genuine_package_and_selected_scenario(self):
        package = probe.package_info(self.root, "arm64")
        (self.root / "index.html").write_bytes(b"test binary")
        (self.root / "ime.js").write_bytes(b"fixture")
        package.update(html_sha256=hashlib.sha256(b"test binary").hexdigest(),
                       fixture_sha256=hashlib.sha256(b"fixture").hexdigest(), ime_case="success")
        serial = "\n".join(["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux", "RILLMARK_USER 1000",
                            "RILLMARK_IME_WEBKIT 2.44.0", "RILLMARK_IME_KEYS preedit", "RILLMARK_IME_KEYS commit",
                            "RILLMARK_IME_OK trusted=1 composition=1 rejected=0 candidate=U+9996 "
                            "dialogs=0 saves=0 original=2593233 final=2200024", "RILLMARK_EXIT 0"])
        result = {"architecture": "arm64", "package": package, "uid": 1000, "exit": 0,
                  "documents": probe.base.guest.ime_report(serial, "success")}
        self.record(serial, result)
        self.assertEqual(probe.verify(self.root, "arm64", "ime", self.root)["documents"][0]["final"], 2200024)
        with self.assertRaisesRegex(ValueError, "preedit save"):
            probe.verify(self.root, "arm64", "ime", self.root, ime_save=True)
        saved = serial.replace("saves=0", "saves=1").replace("final=2200024", "final=2200024 preedit_save=1 saved=2200024")
        together = {**result, "package": dict(package, ime_save=True),
                    "documents": probe.base.guest.ime_report(saved, "success", ime_save=True)}
        self.record(saved, together)
        self.assertEqual(probe.verify(self.root, "arm64", "ime", self.root, ime_save=True)["documents"][0]["saved"], 2200024)
        with self.assertRaisesRegex(ValueError, "preedit save"):
            probe.verify(self.root, "arm64", "ime", self.root)
        self.record(saved.replace("saved=2200024", "saved=2593233"), together)
        with self.assertRaises(RuntimeError):
            probe.verify(self.root, "arm64", "ime", self.root, ime_save=True)
        package.update(ime_case="cancel")
        self.record(serial, result)
        with self.assertRaises(RuntimeError):
            probe.verify(self.root, "arm64", "ime", self.root)
        package.update(ime_case="success", preview=True)
        self.record(serial, result)
        with self.assertRaisesRegex(ValueError, "unpackaged preview"):
            probe.verify(self.root, "arm64", "ime", self.root)

    def test_ink_replay_checks_html_fixture_and_each_color(self):
        def chunk(kind, data):
            return len(data).to_bytes(4, "big")+kind+data+zlib.crc32(kind+data).to_bytes(4, "big")

        png = (b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR", b"\0\0\x03\xe8\0\0\x02\x1c\x08\0\0\0\0")
               + chunk(b"IDAT", zlib.compress(bytes(1001*540))) + chunk(b"IEND", b""))
        transport = "\n".join(f"ink.png {n//128} {png[n:n+128].hex()}" for n in range(0, len(png), 128))
        for invalid in (transport.replace("ink.png 0 ", "missing "), transport+transport,
                        transport.replace("49444154", "49444155"), transport[:-2]):
            with self.assertRaises(ValueError):
                probe.base.guest.ink_png(invalid)
        (self.root / "ink.png").write_bytes(png)
        package = probe.package_info(self.root, "arm64")
        page = b"test binary"
        script = b"fixture"
        (self.root / "index.html").write_bytes(page)
        (self.root / "ink.js").write_bytes(script)
        package.update(html_sha256=hashlib.sha256(page).hexdigest(),
                       snapshot_sha256=hashlib.sha256(png).hexdigest(),
                       fixture_sha256=hashlib.sha256(script).hexdigest())
        receipt = {"architecture": "arm64", "package": package, "uid": 1000, "exit": 0}
        serial = "\n".join(["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux",
                            "RILLMARK_USER 1000", "RILLMARK_INK_WEBKIT 2.44.0", "RILLMARK_INK_READY", transport,
                            f"RILLMARK_INK_RED {[22]*15}", f"RILLMARK_INK_BLUE {[11]*15}",
                            "RILLMARK_INK_OK", "RILLMARK_EXIT 0"])
        receipt["documents"] = probe.base.guest.ink_report(serial)
        self.record(serial, receipt)
        verify = lambda: probe.verify(self.root, "arm64", "ink", self.root)
        self.assertEqual(verify()["documents"][0]["blue"], [11]*15)
        self.record(serial.replace("[11,", "[13,"), receipt)
        with self.assertRaisesRegex(ValueError, "summary"):
            verify()
        self.record(serial, receipt)
        for name, data in (("index.html", page), ("ink.js", script), ("ink.png", png)):
            (self.root / name).write_bytes(data+b"!")
            with self.assertRaises(ValueError):
                verify()
            (self.root / name).write_bytes(data)

    def test_portable_replay_matches_binary_and_archive_without_using_a_guest(self):
        tools = probe.base.guest.archive_tools()
        binary = b"test binary"
        deps = {"libc.so.6"}
        entries = tools.layout("arm64", "0.19.0", binary, deps, binary, binary)
        payload = tools.builder["compress"](entries)
        path = self.deb.with_suffix(".tar.gz")
        path.write_bytes(payload)
        portable = {"binary_sha256": hashlib.sha256(binary).hexdigest(),
                    "portable_sha256": hashlib.sha256(payload).hexdigest()}
        text, result = self.fixture(portable=portable)
        with patch.dict(tools.builder, inspect_elf=lambda data, arch: deps):
            def replay():
                return probe.verify(self.root, "arm64", "portable", self.root)
            self.assertEqual(replay()["portable_sha256"], portable["portable_sha256"])
            with self.assertRaisesRegex(ValueError, "quota"):
                probe.verify(self.root, "arm64", "enospc", self.root)
            for marker in ("RILLMARK_PORTABLE_INTACT", "RILLMARK_REOPEN_OK", "RILLMARK_UNCHANGED paged.md"):
                self.record(text.replace(marker, ""), result)
                with self.subTest(missing=marker), self.assertRaises(RuntimeError):
                    replay()
            self.record(text, result)
            path.write_bytes(tools.builder["compress"]({**entries, "Rillmark/rillmark": (0o755, b"old")}))
            with self.assertRaisesRegex(ValueError, "Archive mismatch"):
                replay()


if __name__ == "__main__":
    unittest.main()
