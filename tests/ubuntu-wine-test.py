"""Host-only Wine64 probe tests. No networking, package unpacking or execution."""
import hashlib
import io
import json
from pathlib import Path
import runpy
import struct
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

wine = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name("ubuntu-wine.py"))))


def fixture(root, legacy=None, machine=0x8664, console=3, missing=False):
    suite = wine.cases(legacy)
    (root / "x64").mkdir(exist_ok=True)
    commands, entries = [], []
    for name in (*wine.FILES, "run.cmd"):
        payload = bytearray(200)
        struct.pack_into("<2s", payload, 0, b"MZ")
        struct.pack_into("<I", payload, 60, 80)
        struct.pack_into("<4sH", payload, 80, b"PE\0\0", machine)
        struct.pack_into("<H", payload, 80+24+68, console)
        if name.endswith(".exe"):
            names = suite[name[:-4]]
            payload.extend(" ".join(names[1:] if missing else names).encode())
            commands.append(f"{name} --test-threads=1 --exact " + " ".join(names) + " > output.txt")
        if name == "run.cmd":
            payload = ("\r\n".join(commands) + "\r\n").encode()
        (root / "x64" / name).write_bytes(payload)
        entries.append(f"{hashlib.sha256(payload).hexdigest()}  x64/{name}\n")
    (root / "SHA256SUMS").write_text("".join(entries))


def success(legacy):
    lines = ["RILLMARK_KERNEL Linux 6.8.0-31-generic x86_64 GNU/Linux", "RILLMARK_WINE_INPUTS_OK",
             "RILLMARK_WINE_APT_OK", "RILLMARK_USER 1000"]
    for kind, names in wine.cases(legacy).items():
        lines.extend([f"RILLMARK_WINE_BEGIN {kind}", f"running {len(names)} tests"])
        lines.extend(f"test {name} ... ok" for name in sorted(names))
        lines.extend([f"test result: ok. {len(names)} passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;",
                      f"RILLMARK_WINE_END {kind} 0"])
    lines.extend(["RILLMARK_WINE_DONE", "RILLMARK_EXIT 0"])
    return "\n".join(lines)


class InstallerTests(unittest.TestCase):
    def test_install_verifies_all_six_files_and_current_x64_version(self):
        from zipfile import ZipFile
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pe = bytearray(200)
            struct.pack_into("<2s", pe, 0, b"MZ")
            struct.pack_into("<I", pe, 60, 80)
            struct.pack_into("<4sH", pe, 80, b"PE\0\0", 0x8664)
            files = {name: bytes(pe)+name.encode() for name in wine.PAYLOAD}
            portable = root / "Rillmark-Windows-x64.zip"
            setup = root / "Rillmark-Windows-x64-Setup.exe"
            with ZipFile(portable, "w") as z:
                for name, data in files.items():
                    z.writestr(name, data)

            def manifest(content):
                setup.write_bytes(content)
                (root / 'SHA256SUMS').write_text(''.join(
                    hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n'
                    for p in (portable, setup)))
            installer = bytes(pe) + b''.join(files.values())
            manifest(installer)
            verified, checks = wine.setup_files(root)
            self.assertEqual(verified['setup.exe'], installer)
            self.assertEqual(verified['libunwind.dll'], files['libunwind.dll'])
            self.assertEqual(len(checks.splitlines()), 6)
            for name, data in files.items():
                self.assertIn((hashlib.sha256(data).hexdigest()+'  '+name).encode(), checks.splitlines())
            setup.write_bytes(installer+b'changed')
            with self.assertRaisesRegex(ValueError, 'hash'):
                wine.setup_files(root)
            manifest(installer[:-1])
            with self.assertRaisesRegex(ValueError, 'absent'):
                wine.setup_files(root)

    def test_incomplete_misordered_or_unprotected_uninstall_never_passes(self):
        digest = "d"*64
        note = hashlib.sha256("# 文稿\r\n\r\n未修改 🍏\r\n".encode()).hexdigest()
        steps = success("020").splitlines()[:4] + [
            "RILLMARK_SETUP_STEP install 0", "RILLMARK_SETUP_PAYLOAD "+digest, "RILLMARK_SETUP_LINK "+"b"*64,
            "RILLMARK_SETUP_STEP refuse 1", "RILLMARK_SETUP_EXTRA "+note, "RILLMARK_SETUP_STEP uninstall 0",
            "RILLMARK_SETUP_DONE "+note, "RILLMARK_EXIT 0"]
        report = "\n".join(steps)
        self.assertEqual(wine.setup_results(report, digest)["sample_sha256"], note)
        expanded = steps.copy()
        for index, phase in ((4, "clean"), (6, "installed"), (12, "removed")):
            expanded.insert(index, f"RILLMARK_SETUP_REG {phase} 20 7")
        with self.assertRaisesRegex(RuntimeError, "registry"):
            wine.setup_results(report, digest, True)
        transcript = "\n".join(expanded)
        self.assertEqual(wine.setup_results(transcript, digest, True)["payload_files"], 6)
        with self.assertRaises(RuntimeError):
            wine.setup_results(transcript, digest)
        for bad in (transcript.replace("20 7", "19 7"), transcript.replace("removed", "installed"),
                    transcript.replace("RILLMARK_EXIT 0", "RILLMARK_SETUP_REG removed 20 7\nRILLMARK_EXIT 0")):
            with self.assertRaises(RuntimeError):
                wine.setup_results(bad, digest, True)
        for line in steps:
            with self.assertRaises(RuntimeError):
                wine.setup_results(report.replace(line, ""), digest)
        for missing in (report.replace("refuse 1", "refuse 0"), report.replace("1000", "0"),
                        report.replace(digest, "c"*64), report.replace(note, digest, 1),
                        report.replace("install 0", "install 1"), "\n".join(steps+steps)):
            with self.assertRaises(RuntimeError):
                wine.setup_results(missing, digest)

    def test_shell_never_touches_a_preexisting_prefix_or_real_desktop(self):
        script = (wine.base.SCRIPTS / 'ubuntu-wine-setup.sh').read_text()
        subprocess.run(['sh', '-n'], text=True, input=script, check=True)
        for guard in ['test "$(id -u)" = 1000', 'test ! -e "$WINEPREFIX"',
                      'rillmark-wine /home/probe tmpfs', '/CurrentUser /S', 'sha256sum --quiet -c',
                      'run_setup 1 refuse /Uninstall', 'run_setup 0 uninstall /Uninstall']:
            self.assertIn(guard, script)
        for forbidden in ('/AllUsers', 'sudo ', 'rm -', 'curl ', 'wget ', 'apt-get ', 'regedit '):
            self.assertNotIn(forbidden, script)


class WineTests(unittest.TestCase):
    def test_archived_suite_must_be_explicit_and_cannot_replace_current_tests(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for legacy in (*wine.ARCHIVES, None):
                other = "019" if legacy == "018" else "018"
                fixture(root, legacy)
                self.assertEqual(tuple(wine.read_suite(root, legacy)), wine.FILES)
                with self.assertRaises(ValueError):
                    wine.read_suite(root, other)
                self.assertEqual(wine.validate(success(legacy), legacy),
                                 {k: len(v) for k, v in wine.cases(legacy).items()})
                with self.assertRaises(RuntimeError):
                    wine.validate(success(legacy), other)
            (root/"x64/bin.exe").write_bytes(b"other")
            with self.assertRaisesRegex(ValueError, "SHA256SUMS"):
                wine.read_suite(root)

    def test_021_is_exactly_the_pre_directory_sync_probe_set(self):
        release = wine.cases("021")
        current = wine.cases("029")
        self.assertEqual(release["lib"], current["lib"][3:])
        self.assertEqual(release["bin"], current["bin"][7:])
        self.assertEqual([len(release[k]) for k in ("lib", "bin")], [23, 12])
        self.assertIn("directory", " ".join(current["bin"]))
        self.assertIn("::backup::", " ".join(current["lib"]))
        for part in ("lib", "bin"):
            with self.assertRaises(RuntimeError):
                wine.validate(success(None).replace(current[part][0], "omitted"), None)

    def test_029_omits_only_the_two_new_snapshot_and_comparison_probes(self):
        prior, current = wine.cases("029"), wine.cases()
        extra = {
            "document::save_pages::tests::only_verified_unchanged_boundaries_authorize_snapshot_history",
            "document::disk::sample::tests::report_only_the_first_confirmed_page_in_request_order",
        }
        self.assertEqual([len(prior[k]) for k in ("lib", "bin")], [26, 19])
        self.assertEqual(prior["bin"], current["bin"])
        self.assertEqual(set(current["lib"]) - set(prior["lib"]), extra)
        self.assertEqual(prior["lib"], tuple(n for n in current["lib"] if n not in extra))
        self.assertEqual(wine.validate(success("029"), "029"), {"lib": 26, "bin": 19})
        with self.assertRaises(RuntimeError):
            wine.validate(success("029"))

    def test_reject_gui_arm_or_incomplete_test_executables(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for invalid in [dict(machine=0xaa64), dict(console=2), dict(missing=True)]:
                fixture(root, **invalid)
                with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                    wine.read_suite(root)

    def test_archive_cases_are_stable_when_file_id_tests_are_prepended(self):
        latest = dict(wine.ARCHIVED_019)
        latest["lib"] = tuple(f"detect::id_{n}" for n in range(4)) + latest["lib"]
        with patch.object(wine.windows_io, "CASES", latest):
            self.assertEqual(len(wine.cases()["lib"]), 12)
            self.assertIn("document::verify::windows::tests::different_file_id_rejects_matching_legacy_metadata",
                          wine.cases("20a")["lib"])
            self.assertEqual(wine.cases("019"), wine.ARCHIVED_019)
            self.assertEqual(wine.cases("018")["lib"], wine.ARCHIVED_019["lib"][:5])

    def test_20b_archive_requires_the_original_writer_slot_and_legacy_rename_cases(self):
        old = wine.cases("20b")
        self.assertEqual(len(old["lib"]), 15)
        self.assertEqual(old["lib"][3:], wine.cases("20a")["lib"])
        self.assertIn("::writer_slot_survives_target_close_and_releases_on_drop", old["lib"][1])
        self.assertIn("::legacy_rechecks_the_entry_after_releasing_its_handles", old["lib"][2])
        new = {"lib": ("test::new_reader_retry", *old["lib"]), "bin": old["bin"]}
        with patch.object(wine.windows_io, "CASES", new):
            with self.assertRaises(RuntimeError):
                wine.validate(success("20b"))
            self.assertEqual(wine.validate(success("20b"), "20b"), {"lib": 15, "bin": 4})

    def test_020_requires_both_archived_groups_and_never_counts_as_current(self):
        self.assertEqual(wine.validate(success("020"), "020"), {"lib": 19, "bin": 4})
        self.assertEqual(wine.cases("020")["lib"][4:], wine.cases("20b")["lib"])
        self.assertEqual(wine.cases("020")["bin"], wine.cases("20b")["bin"])
        with self.assertRaises(RuntimeError):
            wine.validate(success("020"))
        with self.assertRaises(RuntimeError):
            wine.validate(success(None), "020")

    def test_guest_receipts_for_both_suites_and_each_case_are_mandatory(self):
        data = success(None)
        for line in data.splitlines():
            with self.subTest(line=line), self.assertRaises(RuntimeError):
                wine.validate(data.replace(line, ""))
        for old, new in [(" ... ok", " ... FAILED"), ("0 failed", "1 failed"), ("lib 0", "lib 1"),
                         ("1000", "0"), (f"{len(wine.cases()['bin'])} passed", "0 passed"), ("bin 0", "bin 0\nRILLMARK_WINE_END bin 0")]:
            with self.subTest(old=old), self.assertRaises(RuntimeError):
                wine.validate(data.replace(old, new))

    def test_guest_uses_only_the_offline_package_list_and_private_wine_directory(self):
        install, run = [(wine.base.SCRIPTS / ("ubuntu-wine-" + s + ".sh")).read_text()
                        for s in ("install", "run")]
        for script in (install, run):
            subprocess.run(["sh", "-n"], input=script, text=True, check=True)
            for forbidden in ["--force", "--allow-unauthenticated", "apt-get update", "run.cmd",
                              "curl ", "wget ", "winetricks", "eval ", "sudo "]:
                self.assertNotIn(forbidden, script)
        self.assertIn("Dir::Etc::sourcelist=/inputs/empty.list", install)
        self.assertIn("Dir::Etc::sourceparts=/inputs/empty-sources", install)
        self.assertIn("offline_apt install /inputs/pool/*.deb", install)
        self.assertIn("setpriv --reuid=probe", install)
        self.assertIn("mount -t tmpfs -o size=1152m,nodev,nosuid,mode=0700,uid=1000,gid=1000", install)
        self.assertIn("grep -q '^rillmark-wine /home/probe tmpfs ' /proc/mounts", run)
        self.assertIn('test "$(id -u)" = 1000', run)
        self.assertIn('WINEPREFIX="$HOME/wine"', run)
        self.assertIn('set -- --test-threads=1 --exact', run)
        command = wine.command()
        self.assertEqual(command[0], "qemu-system-x86_64")
        self.assertEqual(command[command.index("-nic")+1], "none")
        self.assertFalse(set(command).intersection(("-drive", "-fsdev", "-virtfs", "-netdev")))

    def test_assemble_checked_inputs_excludes_cmd_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            fixture(root)
            archive = root / "fixture.tar.gz"
            archive.write_bytes(b"fixture")
            args = SimpleNamespace(archive=None, suite=root)
            info = wine.build(root, archive, [], [], args)
            image = (root / "initrd.cpio").read_bytes()
            for filename, digest in info["files"].items():
                self.assertIn(f"{digest}  /inputs/windows/{filename}".encode(), image)
            self.assertNotIn(b"run.cmd", image)
            self.assertNotIn(b"rillmark-edit-guest", image)
            self.assertIn(b"inputs/test-wine\0", image)

    def test_diagnostic_guest_does_not_execute_application_tests(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            fixture(root)
            archive = root / "fixture.tar.gz"
            archive.write_bytes(b"fixture")
            args = SimpleNamespace(archive=None, suite=root, rename_probe=True)
            def compiler(argv, **kwargs):
                self.assertEqual(argv[0], "rustc")
                self.assertIn("x86_64-pc-windows-gnullvm", argv)
                self.assertEqual(argv[-3].name, "windows-rename.rs")
                argv[-1].write_bytes((root / "x64/lib.exe").read_bytes())
            with patch.object(wine.subprocess, "run", compiler):
                info = wine.build(root, archive, [], [], args)
            self.assertEqual(info["cases"], {})
            self.assertEqual(set(info["files"]), {"rename.exe", "libunwind.dll"})
            image = (root / "initrd.cpio").read_bytes()
            self.assertIn(b"inputs/windows/rename.exe\0", image)
            self.assertNotIn(b"inputs/windows/lib.exe\0", image)
            self.assertNotIn(b"inputs/windows/bin.exe\0", image)

    def test_rename_diagnostic_requires_distinct_cases_and_successful_control(self):
        result = success(None).splitlines()[:4]
        for call in ("Move", "Rename", "RenameEx", "RenamePosix", "NtPosix"):
            for state in ("closed", "source", "target", "both", "no-delete"):
                result.append(f"RILLMARK_RENAME {call} {state} {0 if state == 'closed' else 5}")
        result.extend(["RILLMARK_RENAME_DONE", "RILLMARK_EXIT 0"])
        text = "\n".join(result)
        self.assertEqual(wine.rename_results(text)["RenamePosix target"], 5)
        terminal = "\r\n".join("\x1b[?25h\x1b[?25l" + line for line in result)
        self.assertEqual(wine.rename_results(terminal), wine.rename_results(text))
        with self.assertRaises(RuntimeError):
            wine.rename_results(terminal.replace("Move closed 0", "Move closed \x1b[?25l0"))
        for before, after in [("Move closed 0", "Move closed 5"), ("source", "target"),
                              ("1000", "0"), ("NtPosix both", ""), ("RILLMARK_RENAME_DONE", "")]:
            with self.subTest(before=before), self.assertRaises(RuntimeError):
                wine.rename_results(text.replace(before, after))

    def test_download_and_boot_are_mutually_exclusive(self):
        with patch("sys.argv", ["ubuntu-wine.py", "cache", "tmp", "--boot", "--fetch"]), \
                patch("sys.stderr", io.StringIO()), self.assertRaises(SystemExit):
            wine.main()

    def test_failed_cases_leave_explicit_incomplete_receipts(self):
        output = success(None).replace(" ... ok", " ... FAILED", 1)
        def simulate(command, **kwargs):
            kwargs["stdout"].write(output.encode())
        with tempfile.TemporaryDirectory() as tmp, patch.object(wine.subprocess, "run", simulate), \
                patch("builtins.print"):
            folder = Path(tmp)
            with self.assertRaises(RuntimeError):
                wine.boot(folder, {"archive": None})
            data = json.loads((folder / "result.json").read_text())
            self.assertNotIn("passed", data)
            self.assertIn("lib", data["error"])
            self.assertEqual(data["cases"][0][1], "FAILED")
            self.assertEqual(data["serial_sha256"], hashlib.sha256(output.encode()).hexdigest())


if __name__ == "__main__":
    unittest.main()
