from pathlib import Path
import re
import struct
from tempfile import TemporaryDirectory
import unittest
import windows_io as kit


class OfflineTests(unittest.TestCase):
    def message(self, root, target, kind):
        return dict(reason="compiler-artifact", profile={"test": True}, target={"kind": [kind]},
                    manifest_path=str(kit.ROOT/"native/Cargo.toml"),
                    executable=str(root/target/"release/deps/run.exe"))

    def test_requires_one_finished_build_and_both_kinds_for_both_targets(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            messages = [self.message(root, t, k) for t in kit.TARGETS for k in kit.CASES]
            end = dict(reason="build-finished", success=True)
            self.assertEqual(len(kit.collect([*messages, end], root)), 4)
            for bad in [messages, messages[1:]+[end], messages+[end, end],
                        messages+[messages[0], end], messages+[{**end, "success": False}],
                        [dict(messages[0], manifest_path="other"), *messages[1:], end]]:
                with self.assertRaises(ValueError):
                    kit.collect(bad, root)

    def test_frozen_tree_does_not_accept_a_mix_of_workspace_and_release_artifacts(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root/"release"
            messages = [self.message(root, t, k) for t in kit.TARGETS for k in kit.CASES]
            frozen = [dict(row, manifest_path=str(source/"native/Cargo.toml")) for row in messages]
            end = dict(reason="build-finished", success=True)
            self.assertEqual(len(kit.collect([*frozen, end], root, source)), 4)
            with self.assertRaises(ValueError):
                kit.collect([*frozen, end], root)
            with self.assertRaises(ValueError):
                kit.collect([*frozen[:-1], messages[-1], end], root, source)

    def test_rejects_wrong_architecture_missing_tests_and_gui_harness(self):
        binary = bytearray(256)
        binary[:2] = b"MZ"
        struct.pack_into("<I", binary, 60, 80)
        struct.pack_into("<4sH", binary, 80, b"PE\0\0", 0x8664)
        struct.pack_into("<H", binary, 80+24+68, 3)
        binary.extend('\0'.join(kit.CASES["lib"]).encode())
        kit.verify(binary, "AMD64", "lib")
        for cpu, kind in [("ARM64","lib"), ("AMD64","bin")]:
            with self.assertRaises(ValueError):
                kit.verify(binary, cpu, kind)
        struct.pack_into("<H", binary, 80+24+68, 2)
        with self.assertRaisesRegex(ValueError, "console"):
            kit.verify(binary, "AMD64", "lib")

    def test_every_saved_history_case_is_part_of_the_disk_run(self):
        source = (kit.ROOT/"native/src/document/save_pages/history.rs").read_text()
        tests = set(re.findall(r"#\[test\]\s+fn (\w+)\(", source))
        scheduled = {name.rsplit("::", 1)[1] for name in kit.CASES["lib"]
                     if name.startswith("document::save_pages::history::tests::")}
        self.assertGreaterEqual(len(tests), 4)
        self.assertEqual(scheduled, tests)
        self.assertEqual(len(set(kit.CASES["lib"])), len(kit.CASES["lib"]))

    def test_raw_byte_lock_diagnostic_and_production_writer_guards_run_together(self):
        # A runtime can support deny-write sharing without enforcing a byte
        # lock on an already-open writer. Keep both results independently visible.
        library = set(kit.CASES["lib"])
        self.assertTrue({
            "document::save_lock::tests::other_windows_handles_can_read_but_not_write_locked_bytes",
            "document::save_lock::tests::save_open_excludes_existing_and_new_writers_without_blocking_reads",
            "document::tests::simultaneous_ordinary_and_paged_replacements_keep_the_first_writer",
            "document::save_pages::tests::only_verified_unchanged_boundaries_authorize_snapshot_history",
            "document::save_pages::tests::pending_save_permits_fresh_readers_but_not_a_second_writer",
            "document::save_pages::tests::reader_during_commit_keeps_old_bytes_and_allows_an_exact_retry",
        } <= library)
        for module, prefix in [
            ("save_lock", "document::save_lock::tests::"),
            ("replace", "document::replace::win::tests::"),
        ]:
            source = (kit.ROOT/"native/src/document"/(module+".rs")).read_text()
            probes = {prefix+n for n in re.findall(r"#\[test\]\s+fn (\w+)\(", source)}
            self.assertTrue(probes)
            self.assertEqual(probes, {case for case in library if case.startswith(prefix)})

    def test_includes_receipts_interruption_and_manual_disk_probes(self):
        for kind, module, prefix in [
            ("lib", "document/backup", "document::backup::tests"),
            ("bin", "session/disk/reload", "session::disk::reload::tests"),
            ("lib", "document/disk/sample", "document::disk::sample::tests"),
            ("bin", "session/write_ticket", "session::write_ticket::tests"),
            ("bin", "session/draft_reply", "session::draft_reply::tests"),
            ("bin", "drafts/pages/tests/interruption", "drafts::pages::tests::interruption")
        ]:
            source=(kit.ROOT/"native/src"/(module+".rs")).read_text()
            names=set(re.findall(r"#\[test\]\s+fn (\w+)\(",source))
            self.assertTrue(names)
            self.assertEqual({prefix+"::"+n for n in names},
                             {n for n in kit.CASES[kind] if n.startswith(prefix+"::")})
        for tests in kit.CASES.values():
            self.assertEqual(len(set(tests)),len(tests))
        self.assertTrue(all(len(line)<8191 for line in kit.command().splitlines()))

    def test_guest_checks_both_exit_status_and_nonzero_exact_test_counts(self):
        lines = kit.command().decode("ascii").split("\r\n")
        for kind, tests in kit.CASES.items():
            run = next(i for i, line in enumerate(lines) if line.startswith(kind+".exe"))
            self.assertIn("--exact "+" ".join(tests), lines[run])
            self.assertIn("if errorlevel 1 goto fail", lines[run+1])
            self.assertIn(f"{len(tests)} passed; 0 failed;", lines[run+3])
        self.assertIn("echo RILLMARK_WINDOWS_IO_OK", lines)


if __name__ == "__main__":
    unittest.main()
