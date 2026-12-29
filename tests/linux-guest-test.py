"""Host-only tests. No downloads, guest processes, installed packages or GUI."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
from types import SimpleNamespace
import stat
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("guest", Path(__file__).with_name("linux-guest.py"))
guest = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guest)


class WebKitTests(unittest.TestCase):
    def test_first_candidate_after_read_failure(self):
        serial = "\n".join(["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux",
                            "RILLMARK_USER 1000", "RILLMARK_IME_WEBKIT 2.44.0",
                            "RILLMARK_IME_KEYS preedit", "RILLMARK_IME_KEYS commit",
                            "RILLMARK_IME_OK trusted=1 composition=1 rejected=1 candidate=U+9996 dialogs=1 saves=0 original=2593233",
                            "RILLMARK_EXIT 0"])
        args = SimpleNamespace(arch="arm64", base=False, ime_tools="link")
        self.assertEqual(guest.validate(serial, args)[0]["candidate"], "首")
        for before, after in (("trusted=1", "trusted=0"), ("preedit", "commit"), ("rejected=1", "rejected=0"),
                              ("U+9996", "U+FFFD"), ("dialogs=1", "dialogs=2"), ("saves=0", "saves=1"),
                              ("2593233", "2593232")):
            with self.subTest(before=before), self.assertRaises(RuntimeError):
                guest.validate(serial.replace(before, after), args)

    def test_confirmation_and_cancel_have_distinct_receipts(self):
        common = "\n".join(["RILLMARK_IME_WEBKIT 2.44.0", "RILLMARK_IME_KEYS preedit",
                            "RILLMARK_IME_KEYS {}", "RILLMARK_IME_OK trusted=1 composition=1 "
                            "rejected=0 candidate={} dialogs=0 saves=0 original=2593233 final={}"])
        accept = common.format("commit", "U+9996", 2200024)
        cancel = common.format("cancel", "none", 2593233)
        self.assertEqual(guest.ime_report(accept, "success")[0]["candidate"], "首")
        self.assertIsNone(guest.ime_report(cancel, "cancel")[0]["candidate"])
        for case, serial in (("failure", accept), ("cancel", accept), ("success", cancel),
                             ("success", accept.replace("2200024", "2200027")),
                             ("cancel", cancel.replace("none", "U+9996"))):
            with self.subTest(case=case, serial=serial), self.assertRaises(RuntimeError):
                guest.ime_report(serial, case)

    def test_preedit_save_is_retired_on_failure_and_follows_the_confirmed_bytes(self):
        for case, outcome, saved in (
                ("failure", "rejected=1 candidate=U+9996 dialogs=1 saves=0 original=2593233 preedit_save=1", None),
                ("cancel", "rejected=0 candidate=none dialogs=0 saves=1 original=2593233 final=2593233 "
                           "preedit_save=1 saved=2593233", 2593233),
                ("success", "rejected=0 candidate=U+9996 dialogs=0 saves=1 original=2593233 final=2200024 "
                            "preedit_save=1 saved=2200024", 2200024)):
            rows = ["RILLMARK_IME_WEBKIT 2.44.0", "RILLMARK_IME_KEYS preedit",
                    "RILLMARK_IME_KEYS "+("cancel" if case == "cancel" else "commit"),
                    "RILLMARK_IME_OK trusted=1 composition=1 "+outcome]
            serial = "\n".join(rows)
            report = guest.ime_report(serial, case, ime_save=True)[0]
            self.assertEqual(report["saved"], saved)
            self.assertEqual(report["saves"], int(saved is not None))
            with self.assertRaises(RuntimeError):
                guest.ime_report(serial, case)
            for altered in (serial.replace(" preedit_save=1", ""), serial.replace("saves=", "saves=2"),
                            serial.replace("saved=", "saved=0") if saved else serial+" saved=2593233"):
                with self.subTest(case=case, altered=altered), self.assertRaises(RuntimeError):
                    guest.ime_report(altered, case, ime_save=True)

    def test_preview_and_deb_cannot_be_combined_or_downloaded(self):
        for options in (["--preview-page", "a", "--deb", "b", "--ime-tools", "c"],
                        ["--preview-page", "a", "--edit-tools", "c"],
                        ["--preview-page", "a", "--ime-tools", "b", "--fetch"],
                        ["--ime-case", "cancel", "--selection-tools", "c"],
                        ["--ime-save", "--selection-tools", "c", "--deb", "b"]):
            with self.subTest(options=options), self.assertRaises(SystemExit), \
                    patch.object(guest.sys, "argv", ["linux-guest", "cache", "work", "arm64", *options]), \
                    patch.object(guest.sys, "stderr", io.StringIO()):
                guest.main()

    def test_matching_package_and_paired_fixture_only(self):
        source = guest.INK_FIXTURE.read_text()
        self.assertIn(b"await document.fonts.ready", guest.ink_fixture(source))
        for broken in ("", source+source, source.replace("18,32,64", "24")):
            with self.assertRaises(ValueError):
                guest.ink_fixture(broken)
        with tempfile.TemporaryDirectory() as folder:
            deb = Path(folder) / "test.deb"
            deb.write_bytes(DpkgTests.deb())
            page = b"fixture payload usr/bin/rillmark"
            self.assertEqual(guest.ink_page(deb, "arm64", page), page)
            for arch, html in (("amd64", page), ("arm64", b""), ("arm64", page+b"!")):
                with self.subTest(arch=arch, html=html), self.assertRaises(ValueError):
                    guest.ink_page(deb, arch, html)

    def test_counts_need_both_painted_scripts_in_every_cell(self):
        args = SimpleNamespace(arch="arm64", base=False, math_tools="link")
        red = [2, 130, 158, 340, 440]*3
        blue = list(reversed(red))
        serial = "\n".join([
            "RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux",
            "RILLMARK_USER 1000", "RILLMARK_INK_WEBKIT 2.44.0", "RILLMARK_INK_READY",
            f"RILLMARK_INK_RED {red}", f"RILLMARK_INK_BLUE {blue}",
            "RILLMARK_INK_OK", "RILLMARK_EXIT 0"])
        self.assertEqual(guest.validate(serial, args), [
            {"name": "math-ink", "webkitgtk": "2.44.0", "red": red, "blue": blue}])
        for invalid in (serial.replace("INK_BLUE", "INK_RED"),
                        serial.replace("INK_OK", "FAILED"), serial.replace("INK_READY", "MISSING"), serial+serial,
                        serial.replace("EXIT 0", "EXIT 1"),
                        *(serial.replace(str(blue), json.dumps(x)) for x in
                          [blue[:-1], blue+[20], [1]+blue[1:], [True]+blue[1:], [36000]*15])):
            with self.subTest(invalid=invalid), self.assertRaises((ValueError, RuntimeError)):
                guest.validate(invalid, args)


class DpkgTests(unittest.TestCase):
    def test_tools_predependencies_and_existing_modes_are_separate(self):
        db = {name: {"Package": name} for name in guest.BASE + guest.DESKTOP +
              [guest.KERNEL, "util-linux", "dpkg", "tar", "libc-bin", "libacl1", "libmd0"]}
        db["dpkg"].update({"Depends": "tar (>= 1.28-1)", "Pre-Depends": "libc6, libmd0"})
        db["tar"]["Pre-Depends"] = "libacl1:any, libc6"
        plain = guest.packages(db, True)
        names = {i["Package"] for i in guest.packages(db, True, dpkg=True) if i not in plain}
        self.assertEqual(names, {"libmd0", "libacl1", "libc-bin", "tar", "dpkg"})
        del db["libacl1"]
        with self.assertRaisesRegex(ValueError, "tar dependency"):
            guest.packages(db, True, dpkg=True)
        self.assertEqual(guest.packages(db, True), plain)

    @staticmethod
    def deb(*, script=False, extra=False, missing=False, executable=True, version="0.1", copyright=None):
        source = guest.runpy.run_path(str(Path(__file__).with_name("linux-package.py")))
        control = {"control": (0o644, f"Package: rillmark\nArchitecture: arm64\nVersion: {version}\n".encode())}
        files = {name: (mode, f"fixture payload {name}".encode())
                 for name, mode in guest.DPKG_FILES.items()}
        if copyright:
            files[guest.deb_layout.COPYRIGHT] = (files[guest.deb_layout.NOTICES] if copyright == "same"
                                                else (0o644, b"changed notice"))
        if script:
            control["postinst"] = (0o755, b"fixture must never run")
        if extra:
            files["usr/share/doc/rillmark/other"] = (0o644, b"extra")
        if missing:
            files.pop("usr/share/doc/rillmark/THIRD-PARTY-NOTICES.txt")
        if not executable:
            files["usr/bin/rillmark"] = (0o644, b"not executable")
        member, compress = source["ar_member"], source["compress"]
        return (b"!<arch>\n" + member("debian-binary", b"2.0\n") +
                member("control.tar.gz", compress(control)) + member("data.tar.gz", compress(files)))

    def test_only_the_unexpanded_archive_and_expected_digests_enter_the_dpkg_image(self):
        with tempfile.TemporaryDirectory() as folder, patch("builtins.print"):
            root = Path(folder)
            deb = root / "test.deb"
            deb.write_bytes(self.deb())
            args = SimpleNamespace(arch="arm64", large=False, dpkg=True, deb=deb)
            result = guest.build(root, [], args)
            cpio = root / "initrd.cpio"
            image = cpio.read_bytes()
            self.assertIn(deb.read_bytes(), image)
            self.assertIn(guest.DPKG_SOURCE.read_bytes(), image)
            self.assertEqual(result["sha256"], hashlib.sha256(deb.read_bytes()).hexdigest())
            for name in guest.DPKG_FILES:
                data = f"fixture payload {name}".encode()
                self.assertNotIn(data, image)
                self.assertIn(f"{hashlib.sha256(data).hexdigest()}  /{name}\n".encode(), image)
            args.dpkg = False
            guest.build(root, [], args)
            ordinary = cpio.read_bytes()
            self.assertIn(b"fixture payload usr/bin/rillmark", ordinary)
            self.assertNotIn(deb.read_bytes(), ordinary)
            self.assertNotIn(guest.DPKG_SOURCE.read_bytes(), ordinary)

    def test_no_scripts_unexpected_or_incomplete_packages(self):
        with tempfile.TemporaryDirectory() as folder:
            package = Path(folder) / "sample.deb"
            for flag in ("script", "extra", "missing", "executable"):
                package.write_bytes(self.deb(**{flag: flag != "executable"}))
                with self.subTest(flag=flag), self.assertRaises(ValueError):
                    guest.dpkg_manifest(package)

    def test_guest_manifest_requires_matching_copyright_only_for_new_packages(self):
        with tempfile.TemporaryDirectory() as folder:
            package = Path(folder) / "sample.deb"
            package.write_bytes(self.deb(version="0.19.0", copyright="same"))
            files = {path: digest for digest, path in
                     (line.split("  /") for line in guest.dpkg_manifest(package).decode().splitlines())}
            self.assertEqual(files[guest.deb_layout.NOTICES], files[guest.deb_layout.COPYRIGHT])
            for version, copy in [("0.19.0", None), ("0.19.0", "different"), ("0.18.1", "same"),
                                  ("unknown", None), ("0.18.1\nVersion: 0.19.0", "same")]:
                package.write_bytes(self.deb(version=version, copyright=copy))
                with self.subTest(version=version, copy=copy), self.assertRaises(ValueError):
                    guest.dpkg_manifest(package)

    def test_minimal_edit_guests_request_saved_history_only_from_019(self):
        with tempfile.TemporaryDirectory() as folder, patch("builtins.print"):
            root = Path(folder)
            deb = root / "test.deb"
            probe = root / "edit-elf"
            probe.write_bytes(b"\x7fELF\x02\x01" + bytes(12) + (183).to_bytes(2, "little"))
            args = SimpleNamespace(arch="arm64", large=False, edit_tools=True, deb=deb, enospc=True)
            for version, required in [("0.9.9", False), ("0.18.1", False), ("0.19.0", True), ("1.0.0", True)]:
                deb.write_bytes(self.deb(version=version, copyright="same" if required else None))
                args.emoji = version == "1.0.0"
                with self.subTest(version=version), patch.object(guest, "edit_driver", return_value=probe):
                    meta = guest.build(root, [], args)
                    image = (root / "initrd.cpio").read_bytes()
                    self.assertEqual(b"rillmark-history-guest\0" in image, required)
                    self.assertIn(b"rillmark-enospc-guest\0", image)
                    self.assertEqual(meta.get("emoji", False), args.emoji)
                    self.assertEqual(b"rillmark-emoji-guest\0" in image, args.emoji)
                    self.assertEqual(b"".join(guest.emoji_sample(True)) in image, args.emoji)

    def test_portable_guest_uses_only_verified_archive_without_installing_deb(self):
        with tempfile.TemporaryDirectory() as folder, patch("builtins.print"):
            root = Path(folder)
            version = "0.21.0"
            source = root / "sample.deb"
            source.write_bytes(self.deb(version=version, copyright="same"))
            archive = root / "sample.tar.gz"
            probe = root / "edit-elf"
            probe.write_bytes(b"\x7fELF\x02\x01" + bytes(12) + (183).to_bytes(2, "little"))
            args = SimpleNamespace(arch="arm64", large=True, edit_tools=True, deb=source,
                                   portable=archive, enospc=False)
            release = guest.archive_tools()
            deps = {"libc.so.6"}
            binary = b"fixture payload usr/bin/rillmark"
            icon = b"fixture payload " + release.ICON.encode()
            notices = b"fixture payload " + guest.deb_layout.NOTICES.encode()
            entries = release.layout("arm64", version, binary, deps, icon, notices)
            with patch.dict(release.builder, inspect_elf=lambda data, arch: deps), \
                    patch.object(guest, "edit_driver", return_value=probe):
                invalid = {**entries, "Rillmark/rillmark": (0o755, b"old executable")}
                archive.write_bytes(release.builder["compress"](invalid))
                with self.assertRaisesRegex(ValueError, "Archive mismatch"):
                    guest.build(root, [], args)
                archive.write_bytes(release.builder["compress"](entries))
                result = guest.build(root, [], args)
            self.assertEqual(result["binary_sha256"], hashlib.sha256(binary).hexdigest())
            self.assertEqual(result["portable_sha256"], hashlib.sha256(archive.read_bytes()).hexdigest())
            image = (root / "initrd.cpio").read_bytes()
            self.assertNotIn(source.read_bytes(), image)
            self.assertNotIn(binary, image)
            self.assertIn(archive.read_bytes(), image)
            self.assertIn(guest.PORTABLE_SOURCE.read_bytes(), image)
            self.assertIn(b"rillmark-history-guest\0", image)
            self.assertIn(b"paged.md\0", image)
            subprocess.run(["sh", "-n", guest.PORTABLE_SOURCE], check=True)

    def test_installation_stage_order_and_post_removal_user_data(self):
        args = SimpleNamespace(arch="amd64", base=False, large=False, dpkg=True)
        markers = ["RILLMARK_KERNEL Linux 6.8.0-31-generic x86_64 GNU/Linux",
                   "RILLMARK_DPKG_UNPACKED", "RILLMARK_DPKG_FILES_OK", "RILLMARK_USER 1000",
                   "rillmark content-visible 700", "rillmark file-frame 710",
                   '{"name":"sample.md","loaded":true,"large":false}',
                   "RILLMARK_UNCHANGED sample.md", "RILLMARK_DPKG_REMOVED",
                   "RILLMARK_DPKG_CLEAN", "RILLMARK_EXIT 0"]
        log = "\n".join(markers)
        self.assertTrue(guest.validate(log, args)[0]["loaded"])
        for marker in markers:
            with self.subTest(marker=marker), self.assertRaises(RuntimeError):
                guest.validate(log.replace(marker, ""), args)
        bad = markers[:]
        bad[7], bad[8] = bad[8], bad[7]
        with self.assertRaisesRegex(RuntimeError, "dpkg"):
            guest.validate("\n".join(bad), args)
        check = guest.DPKG_SOURCE.read_text()
        self.assertIn("/usr/bin/dpkg --unpack /rillmark.deb", check)
        self.assertIn("install ok unpacked", check)
        self.assertIn("/usr/bin/dpkg --remove rillmark", check)
        self.assertIn('cmp "/$name" "/home/probe/$name"', check)
        self.assertNotIn("--force", check)
        for script in (check, guest.INIT):
            subprocess.run(["sh", "-n"], input=script, text=True, check=True)


class GuestTests(unittest.TestCase):
    def test_emoji_sample_matches_mac_and_checks_all_bytes_at_each_boundary(self):
        for limited, size, digest in [
            (False, 4194304, "2da978efd111cc2c68d5fae039030eee10ad2029088bd2e22bc5ae6cbac9b5c4"),
            (True, 2359296, "77e871d5e49636dbe0b4201fedd971792515723ed8aa88ed7c0836226324afc8"),
        ]:
            args = SimpleNamespace(arch="arm64", base=False, edit_tools=True, enospc=limited)
            prefix, token, tail = guest.emoji_sample(limited)
            self.assertEqual(prefix, b"\xef\xbb\xbf"+b"x"*4096)
            self.assertEqual(token, "👩🏽‍💻".encode())
            self.assertEqual(len(token), 15)
            self.assertEqual(len(prefix+token+tail), size)
            self.assertEqual(hashlib.sha256(prefix+token+tail).hexdigest(), digest)
            if not limited:
                self.assertEqual(hashlib.sha256(prefix+"紧接着输入🌿".encode()+tail).hexdigest(),
                                 "48714e192347c6bb4567453708941c78a058495e166dd1da7bb2783747143f41")
            removed = hashlib.sha256(prefix+tail).hexdigest()
            typed = hashlib.sha256(prefix+b"q"+tail).hexdigest()
            quota = ["RILLMARK_ENOSPC errno=28 partial=1310720 original=2359296 unsaved=1"] if limited else []
            lines = ["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux", "RILLMARK_USER 1000",
                     f"RILLMARK_ZWJ open leading_x=4096 offset=4099 {digest}", "RILLMARK_EDIT_OPEN",
                     "RILLMARK_SCROLL_PIXELS 200", "RILLMARK_UNDO_OK", *quota,
                     f"RILLMARK_WRITTEN bytes={size-15} first_difference=None",
                     f"RILLMARK_ZWJ delete leading_x=4096 offset=4099 {removed}", "RILLMARK_DELETE_OK",
                     f"RILLMARK_WRITTEN bytes={size-14} first_difference=None",
                     f"RILLMARK_ZWJ typed leading_x=4096 offset=4099 {typed}", "RILLMARK_CARET_OK",
                     f"RILLMARK_REPLAY bytes={size} first_difference=None",
                     f"RILLMARK_ZWJ undo leading_x=4096 offset=4099 {digest}",
                     f"RILLMARK_REPLAY bytes={size-14} first_difference=None",
                     f"RILLMARK_ZWJ redo leading_x=4096 offset=4099 {typed}", "RILLMARK_HISTORY_OK",
                     f"RILLMARK_ZWJ reopen leading_x=4096 offset=4099 {typed}",
                     "RILLMARK_REOPEN_OK", "RILLMARK_EDIT_EXIT_OK", "RILLMARK_EXIT 0"]
            output = "\n".join(lines)
            check = lambda data: guest.validate(data, args, history=True, emoji=True)
            self.assertEqual(check(output)[0]["sha256"], {"original": digest, "deleted": removed, "typed": typed})
            with self.assertRaises(RuntimeError):
                guest.validate(output, args, history=True)
            for old, new in [("leading_x=4096", "leading_x=4095"), ("offset=4099", "offset=4098"),
                             (removed, hashlib.sha256(prefix[:-1]+tail).hexdigest()),
                             (str(size-15), str(size-16)), ("RILLMARK_ZWJ reopen", "wrong")]:
                with self.subTest(change=old), self.assertRaises(RuntimeError):
                    check(output.replace(old,new,1))

    def test_portable_receipt_binds_both_hashes_four_saves_and_two_startups(self):
        args = SimpleNamespace(arch="arm64", base=False)
        package = {"portable_sha256": "a"*64, "binary_sha256": "b"*64}
        checks = ["rillmark: OK", "Rillmark.svg: OK", "README.txt: OK", "THIRD-PARTY-NOTICES.txt: OK"]
        lines = ["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux", "RILLMARK_USER 1000",
                 "RILLMARK_PORTABLE_ARCHIVE " + "a"*64, *checks, "RILLMARK_PORTABLE_BINARY " + "b"*64,
                 "RILLMARK_EDIT_OPEN", "RILLMARK_SCROLL_PIXELS 421", "RILLMARK_UNDO_OK",
                 "RILLMARK_WRITTEN bytes=3145725 first_difference=None", "RILLMARK_DELETE_OK",
                 "RILLMARK_WRITTEN bytes=3145726 first_difference=None", "RILLMARK_CARET_OK",
                 "RILLMARK_REPLAY bytes=3145728 first_difference=None",
                 "RILLMARK_REPLAY bytes=3145726 first_difference=None", "RILLMARK_HISTORY_OK",
                 "RILLMARK_REOPEN_OK", "RILLMARK_EDIT_EXIT_OK",
                 "rillmark content-visible 800", "rillmark file-frame 840",
                 '{"name":"sample.md","loaded":true,"large":false}', "RILLMARK_UNCHANGED sample.md",
                 "rillmark content-visible 900", "rillmark file-frame 910",
                 '{"name":"paged.md","loaded":true,"large":true}', "RILLMARK_UNCHANGED paged.md",
                 *checks, "RILLMARK_PORTABLE_INTACT", "RILLMARK_EXIT 0"]
        data = "\n".join(lines)
        def validate(output):
            return guest.validate(output, args, history=True, portable=package)
        self.assertEqual([r["name"] for r in validate(data)], ["edge.md", "sample.md", "paged.md"])
        for line in lines:
            with self.subTest(line=line), self.assertRaises(RuntimeError):
                validate(data.replace(line, ""))
        for old, new in [("a"*64, "c"*64), ("b"*64, "d"*64),
                         ("RILLMARK_EXIT 0", "RILLMARK_EXIT 0\nRILLMARK_EXIT 1")]:
            with self.assertRaises(RuntimeError):
                validate(data.replace(old, new))

    def test_x11_helper_is_not_a_cargo_integration_test(self):
        cases = Path(__file__).resolve().parent
        self.assertTrue(guest.EDIT_SOURCE.is_file())
        self.assertEqual(guest.EDIT_SOURCE.resolve(), cases / "guest/linux-guest-edit.rs")
        self.assertFalse((cases / "linux-guest-edit.rs").exists())
        self.assertFalse((cases / "guest/main.rs").exists())

    def test_edit_probe_requires_moved_view_two_exact_saves_and_clean_close(self):
        args = SimpleNamespace(arch="arm64", base=False, edit_tools=Path("tools"))
        lines = ["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux",
                 "RILLMARK_USER 1000", "RILLMARK_EDIT_OPEN", "RILLMARK_SCROLL_PIXELS 852",
                 "RILLMARK_UNDO_OK", "RILLMARK_WRITTEN bytes=3145725 first_difference=None", "RILLMARK_DELETE_OK",
                 "RILLMARK_WRITTEN bytes=3145726 first_difference=None", "RILLMARK_CARET_OK",
                 "RILLMARK_REOPEN_OK", "RILLMARK_EDIT_EXIT_OK", "RILLMARK_EXIT 0"]
        data = "\n".join(lines)
        self.assertEqual(guest.validate(data, args),
                         [{"name": "edge.md", "delete": True, "undo": True, "caret": True,
                           "reopened": True, "changed_pixels": 852}])
        for line in lines:
            with self.assertRaises(RuntimeError):
                guest.validate(data.replace(line, ""), args)
        for before, after in [("852", "0"), ("None", "Some(4096)"), ("3145726", "3145724")]:
            with self.assertRaises(RuntimeError):
                guest.validate(data.replace(before, after), args)
        with self.assertRaises(RuntimeError):
            guest.validate(data.replace("RILLMARK_UNDO_OK", "RILLMARK_DELETE_OK\nRILLMARK_UNDO_OK"), args)
        self.assertIn("dbus-run-session -- /usr/bin/rillmark-edit-test", guest.EDIT_PROBE)
        self.assertNotIn("--measure-startup", guest.EDIT_PROBE)

    def test_quota_mode_requires_explicit_edit_probe(self):
        with patch("sys.argv", ["linux-guest.py", "cache", "tmp", "arm64", "--enospc"]), \
                patch("sys.stderr", new_callable=io.StringIO) as error, \
                self.assertRaises(SystemExit):
            guest.main()
        self.assertIn("--enospc requires --edit-tools", error.getvalue())

    def test_saved_history_requires_ordered_restoration_and_redo_of_each_byte(self):
        for enospc, size in [(False, 3145728), (True, 2359296)]:
            args = SimpleNamespace(arch="arm64", base=False, edit_tools=True, enospc=enospc)
            first = f"RILLMARK_REPLAY bytes={size} first_difference=None"
            second = f"RILLMARK_REPLAY bytes={size-2} first_difference=None"
            quota = ["RILLMARK_ENOSPC errno=28 partial=1310720 original=2359296 unsaved=1"] if enospc else []
            data = "\n".join(["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux",
                              "RILLMARK_USER 1000", "RILLMARK_EDIT_OPEN", "RILLMARK_SCROLL_PIXELS 1624",
                              "RILLMARK_UNDO_OK", *quota, f"RILLMARK_WRITTEN bytes={size-3} first_difference=None",
                              "RILLMARK_DELETE_OK", f"RILLMARK_WRITTEN bytes={size-2} first_difference=None",
                              "RILLMARK_CARET_OK", first, second, "RILLMARK_HISTORY_OK",
                              "RILLMARK_REOPEN_OK", "RILLMARK_EDIT_EXIT_OK", "RILLMARK_EXIT 0"])
            self.assertTrue(guest.validate(data, args, history=True)[0]["saved_history"])
            for old, new in [(first, ""), (first, second), (second, first), (second, second+"\n"+second),
                             ("RILLMARK_HISTORY_OK", ""), (second, second.replace("None", "Some(10)")),
                             (first+"\n"+second, second+"\n"+first)]:
                with self.subTest(enospc=enospc, old=old), self.assertRaises(RuntimeError):
                    guest.validate(data.replace(old, new), args, history=True)

    def test_quota_probe_requires_linux_enospc_and_two_complete_retry_writes(self):
        args = SimpleNamespace(arch="arm64", base=False, edit_tools=Path("tools"), enospc=True)
        full = "RILLMARK_ENOSPC errno=28 partial=1310720 original=2359296 unsaved=1"
        retry = "RILLMARK_WRITTEN bytes=2359293 first_difference=None"
        data = "\n".join(["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux",
                          "RILLMARK_USER 1000", "RILLMARK_EDIT_OPEN", "RILLMARK_SCROLL_PIXELS 1624",
                          "RILLMARK_UNDO_OK", full, retry, "RILLMARK_DELETE_OK",
                          "RILLMARK_WRITTEN bytes=2359294 first_difference=None", "RILLMARK_CARET_OK",
                          "RILLMARK_REOPEN_OK", "RILLMARK_EDIT_EXIT_OK", "RILLMARK_EXIT 0"])
        self.assertTrue(guest.validate(data, args)[0]["enospc_retry"])
        for old, new in [(full, ""), (full, full+"\n"+full),
                         (full+"\n"+retry, retry+"\n"+full), ("errno=28", "errno=1"),
                         ("partial=1310720", "partial=0"), ("original=2359296", "original=0"),
                         ("unsaved=1", "unsaved=0"), ("2359293", "2359292"), ("2359294", "3145726"),
                         ("first_difference=None", "first_difference=Some(4096)")]:
            with self.subTest(old=old), self.assertRaises(RuntimeError):
                guest.validate(data.replace(old, new), args)
        args.enospc = False
        with self.assertRaises(RuntimeError):
            guest.validate(data, args)
        self.assertIn("if [ -f /rillmark-enospc-guest ]", guest.INIT)
        self.assertIn("mount -t tmpfs -o size=5m,nodev,nosuid,noexec", guest.INIT)
        self.assertIn("rillmark-quota /rillmark-quota || poweroff", guest.INIT)
        self.assertNotIn("remount", guest.INIT)

    def test_desktop_entry_probe_isolated_from_the_editor_and_host_launcher(self):
        args = SimpleNamespace(arch="amd64", base=False, entry_tests=True, deb=None)
        with tempfile.TemporaryDirectory() as folder, patch("builtins.print"):
            root = Path(folder)
            result = guest.build(root, [], args)
            image = (root / "initrd.cpio").read_bytes()
            descriptor = guest.runpy.run_path(str(Path(__file__).with_name("linux-package.py")))["DESKTOP"]
            self.assertEqual(result["desktop_sha256"], hashlib.sha256(descriptor).hexdigest())
            self.assertIn(descriptor, image)
            self.assertIn(guest.ENTRY_RECORDER.encode(), image)
            self.assertNotIn(b"--measure-startup", image)
            self.assertNotIn(guest.TRASH_PROBE.encode(), image)
        data = """RILLMARK_KERNEL Linux 6.8.0-31-generic x86_64 GNU/Linux
RILLMARK_USER 1000
RILLMARK_ENTRY_OK
RILLMARK_EXIT 0
"""
        self.assertEqual(guest.validate(data, args), [])
        for marker in ["RILLMARK_ENTRY_OK", "RILLMARK_USER 1000", "RILLMARK_EXIT 0"]:
            with self.subTest(marker=marker), self.assertRaises(RuntimeError):
                guest.validate(data.replace(marker, "missing"), args)

    def test_location_guest_uses_a_private_bus_and_requires_its_own_receipt(self):
        with tempfile.TemporaryDirectory() as folder, patch("builtins.print"):
            root = Path(folder)
            fixture = root / "sample"
            args = SimpleNamespace(arch="amd64", base=False, locate_tests=fixture, deb=None)
            elf = b"\x7fELF\x02\x01" + bytes(12) + (62).to_bytes(2, "little")
            fixture.write_bytes(elf)
            result = guest.build(root, [], args)
            self.assertEqual(result["locate_tests_sha256"], hashlib.sha256(elf).hexdigest())
            image = (root / "initrd.cpio").read_bytes()
            self.assertIn(b"dbus-run-session -- /usr/bin/rillmark-locate-test", image)
            self.assertNotIn(guest.TRASH_PROBE.encode(), image)
            self.assertNotIn(b"--measure-startup", image)
        data = """RILLMARK_KERNEL Linux 6.8.0-31-generic x86_64 GNU/Linux
RILLMARK_USER 1000
test folder::locate::linux::tests::private_bus_selects_one_literal_file_and_falls_back_on_error ... ok
RILLMARK_LOCATE_OK
RILLMARK_EXIT 0
"""
        self.assertEqual(guest.validate(data, args), [])
        for value in ["... ok", "RILLMARK_LOCATE_OK", "RILLMARK_EXIT 0", "RILLMARK_USER 1000"]:
            with self.subTest(value=value), self.assertRaises(RuntimeError):
                guest.validate(data.replace(value, "missing"), args)

    def test_disposable_trash_guest_runs_only_the_build_for_its_architecture(self):
        with tempfile.TemporaryDirectory() as folder, patch("builtins.print"):
            root = Path(folder)
            fixture = root / "sample"
            args = SimpleNamespace(arch="arm64", trash_tests=fixture, deb=None)
            elf = b"\x7fELF\x02\x01" + bytes(12) + (183).to_bytes(2, "little")
            fixture.write_bytes(elf)
            result = guest.build(root, [], args)
            self.assertEqual(result["trash_tests_sha256"], hashlib.sha256(elf).hexdigest())
            image = (root / "initrd.cpio").read_bytes()
            self.assertIn(elf, image)
            self.assertIn(guest.TRASH_PROBE.encode(), image)
            self.assertNotIn(b"--measure-startup", image)
            args.arch = "amd64"
            with self.assertRaises(ValueError):
                guest.build(root, [], args)

    def test_gio_mode_requires_the_specialized_rust_test_and_successful_exit(self):
        args = SimpleNamespace(arch="arm64", base=False, trash_tests=True)
        data = """RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux
RILLMARK_USER 1000
test folder::trash::linux::tests::real_ubuntu_gio_uses_only_a_disposable_home ... ok
RILLMARK_TRASH_OK
RILLMARK_EXIT 0
"""
        self.assertEqual(guest.validate(data, args), [])
        self.assertNotIn("rillmark-trash-test", guest.PROBE)
        self.assertNotIn("measure-startup", guest.TRASH_PROBE)
        for value in ["... ok", "RILLMARK_TRASH_OK", "RILLMARK_EXIT 0", "RILLMARK_USER 1000"]:
            with self.subTest(value=value), self.assertRaises(RuntimeError):
                guest.validate(data.replace(value, ""), args)

    def test_networkless_no_host_devices(self):
        for arch, host in [("amd64", False), ("arm64", True), ("arm64", False)]:
            command = guest.qemu_command(SimpleNamespace(arch=arch, hvf=host, base=False))
            self.assertIn("-nodefaults", command)
            self.assertIn("-no-user-config", command)
            self.assertEqual(command[command.index("-nic")+1], "none")
            self.assertEqual(command[command.index("-monitor")+1], "none")
            self.assertEqual(command[command.index("-display")+1], "none")
            for flag in ("-net", "-netdev", "-drive", "-fsdev", "-virtfs", "-device", "-blockdev"):
                self.assertNotIn(flag, command)
            self.assertEqual(command[command.index("-accel")+1], "hvf" if host else "tcg")

    def test_corrupt_package_never_becomes_input(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            args = SimpleNamespace(cache=root/"cache", work=root/"work", arch="amd64", fetch=False)
            cached = args.cache / "amd64/test.deb"
            cached.parent.mkdir(parents=True)
            cached.write_bytes(b"broken")
            info = {"Filename":"pool/main/x/test.deb", "SHA256":hashlib.sha256(b"correct").hexdigest()}
            with self.assertRaises(FileNotFoundError):
                guest.download(info,args)
            cached.write_bytes(b"correct")
            self.assertEqual(guest.download(info,args),cached)
            with self.assertRaises(ValueError):
                guest.download(dict(info,Filename="pool/../test.deb"),args)

    def test_cpio_alignment_hard_links_and_no_relative_traversal(self):
        out = io.BytesIO()
        archive = guest.Initrd(out)
        mode = stat.S_IFREG | 0o755
        archive.write("dri/mesa",mode,b"data!",links=2)
        archive.write("dri/mirror",mode,target="dri/mesa",links=2)
        archive.write("TRAILER!!!",0)
        with self.assertRaises(ValueError):
            archive.write("usr/../bad",mode)
        with self.assertRaises(ValueError):
            archive.write("/etc/test",mode)
        self.assertEqual(out.getvalue().count(b"data!"),1)
        self.assertEqual(archive.names["dri/mirror"],archive.names["dri/mesa"])
        self.assertEqual(out.tell()%4,0)

    def test_reject_early_exit_wrong_arch_stale_missing_or_hidden_window(self):
        args = SimpleNamespace(arch="amd64",base=False,large=True)
        log = """RILLMARK_KERNEL Linux 6.8.0-31-generic x86_64 GNU/Linux
RILLMARK_USER 1000
rillmark content-visible 700
rillmark file-frame 730
{"elapsed_ms":730,"loaded":true,"large":false,"name":"sample.md"}
RILLMARK_UNCHANGED sample.md
rillmark content-visible 810
rillmark file-frame 990
{"elapsed_ms":990,"loaded":true,"large":true,"name":"paged.md"}
RILLMARK_UNCHANGED paged.md
RILLMARK_EXIT 0
"""
        guest.validate(log,args)
        for old, new in [("EXIT 0","EXIT 1"), ("USER 1000","USER 0"), ("x86_64","aarch64"),
                         ("content-visible","content-hidden"), ("file-frame","blank-frame"),
                         ('"elapsed_ms":730','"skipped":"hidden"'), ("UNCHANGED","DIFFERENT"),
                         ('"large":true','"large":false'), ('"paged.md"','"sample.md"')]:
            with self.subTest(old=old), self.assertRaises(RuntimeError):
                guest.validate(log.replace(old,new),args)

    def test_report_corresponds_to_the_exact_guest_log(self):
        args = SimpleNamespace(arch="arm64",base=False,large=False,hvf=True)
        output = b"""RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux\r
RILLMARK_USER 1000\r
rillmark content-visible 10\r
rillmark file-frame 20\r
{"elapsed_ms":20,"loaded":true,"large":false,"name":"sample.md"}\r
RILLMARK_UNCHANGED sample.md\r
RILLMARK_EXIT 0\r
"""
        package = {"version":"fixture","sha256":"a"*64}

        def simulate(command, **kwargs):
            self.assertEqual(command[0],"qemu-system-aarch64")
            kwargs["stdout"].write(output)

        with tempfile.TemporaryDirectory() as work, patch.object(guest.subprocess, "run", simulate):
            folder = Path(work)
            with patch("builtins.print"):
                guest.boot(folder,args,package)
            result = json.loads((folder/"result.json").read_text())
            self.assertEqual(result["serial_sha256"], hashlib.sha256(output).hexdigest())
            self.assertEqual(result["package"],package)
            self.assertEqual(result["documents"][0]["name"],"sample.md")


if __name__ == "__main__":
    unittest.main()
