import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

import windows_installer as setup


class InstallerPackaging(unittest.TestCase):
    def test_setup_needs_its_own_manifest_at_ordinal_one_and_its_own_icons(self):
        # Data inside the extracted application or embedded in a different PE
        # resource type must not satisfy the installer's checks.
        def resource(label, kind, ordinal, data):
            return (f"  Type: {label} (ID {kind}) [\n    Name: (ID {ordinal}) [\n"
                    f"          Data (\n            0000: {data.hex()}  |\n")

        manifest = (setup.SETUP / "installer.manifest").read_bytes()
        icons = "".join(resource("ICON" if kind == 3 else "GROUP_ICON", kind, index, image)
                        for (kind, index), image in setup.windows_icons.expected(
                            setup.windows_icons.ICON.read_bytes()).items())
        entry = resource("MANIFEST", 24, 1, manifest)
        setup.verify_resources(entry + icons, True)
        with self.assertRaisesRegex(ValueError, "icon resources"):
            setup.verify_resources(entry + resource("RCDATA", 10, 1,
                                                     setup.windows_icons.ICON.read_bytes()), True)
        for wrong in (resource("MANIFEST", 24, 2, manifest),
                      resource("MANIFEST", 24, 1, b"stale")):
            with self.assertRaisesRegex(ValueError, "asInvoker"):
                setup.verify_resources(wrong + icons, True)

    def test_folder_action_needs_user_prompt_and_separate_single_folder_command(self):
        fields = [r"Directory\shell\Rillmark.OpenFolder", "/FolderMenu",
                  "用 Rillmark 打开文件夹", ' -- "%1"', "MultiSelectModel", "NeverDefault"]
        setup.verify_folder_menu("\0".join(fields).encode())
        for index, field in enumerate(fields):
            with self.subTest(missing=field), self.assertRaisesRegex(ValueError, "folder action"):
                setup.verify_folder_menu("\0".join(fields[:index] + fields[index+1:]).encode())

    def test_locked_setup_dependencies_have_their_notices(self):
        notices = setup.portable.notices
        text = notices.OUTPUT.read_text(encoding="utf-8")
        for target in setup.portable.TARGETS:
            packages = json.loads(subprocess.check_output([
                "cargo", notices.TOOLCHAIN, "metadata", "--format-version", "1", "--locked",
                "--offline", "--manifest-path", setup.SETUP / "Cargo.toml", "--filter-platform", target
            ], cwd=setup.ROOT))["packages"]
            for pkg in packages:
                if not pkg["source"]:
                    continue
                with self.subTest(target=target, dependency=pkg["id"]):
                    self.assertTrue(f"{pkg['name']} {pkg['version']}    " in text)
                    for origin, license_text in notices.documents(pkg):
                        self.assertTrue(license_text in text, origin)

    def test_reject_unknown_or_missing_members_before_extracting(self):
        with TemporaryDirectory() as temp:
            folder = Path(temp)
            dest = folder / "input"
            dest.mkdir()
            for names in (setup.CONTENTS[:-1], (*setup.CONTENTS, "../other")):
                archive = folder / "portable.zip"
                with ZipFile(archive, "w") as z:
                    for name in names:
                        z.writestr(name, b"payload")
                with self.assertRaisesRegex(ValueError, "archive members"):
                    setup.extract(archive, dest)
                self.assertEqual(list(dest.iterdir()), [])
                self.assertFalse((folder / "other").exists())

    def test_assoc_checks_require_notifications_and_nonrecursive_cleanup(self):
        imports = {"advapi32.dll": {"RegCloseKey", "RegOpenKeyExW", "RegCreateKeyExW", "RegSetValueExW",
                                   "RegQueryInfoKeyW", "RegQueryValueExW", "RegDeleteValueW", "RegDeleteKeyW"}}
        with self.assertRaisesRegex(ValueError, "association APIs"):
            setup.verify_associations(imports)
        imports["shell32.dll"] = {"SHChangeNotify"}
        setup.verify_associations(imports)
        imports["advapi32.dll"].add("RegDeleteTreeW")
        with self.assertRaisesRegex(ValueError, "recursively"):
            setup.verify_associations(imports)

    def test_reject_empty_member_and_preexisting_input_file(self):
        with TemporaryDirectory() as temp:
            folder = Path(temp)
            archive = folder / "portable.zip"
            with ZipFile(archive, "w") as z:
                for name in setup.CONTENTS:
                    z.writestr(name, b"" if name == "README.txt" else b"test")
            with self.assertRaisesRegex(ValueError, "Empty ZIP"):
                setup.extract(archive, folder)
            exe = folder / "Rillmark.exe"
            exe.write_bytes(b"old")
            with self.assertRaises(FileExistsError):
                setup.extract(archive, folder)
            self.assertEqual(exe.read_bytes(), b"old")

    def test_real_archives_embed_current_binaries_and_licenses(self):
        llvm = Path(os.environ["LLVM_MINGW"])
        out = Path(os.getenv("RILLMARK_SETUP_DIR", setup.DEFAULT))
        setup.run(llvm, out, True)
        with TemporaryDirectory() as temp:
            for label, machine in setup.portable.TARGETS.values():
                work = Path(temp) / label
                work.mkdir()
                portable = setup.portable.DIST / f"Rillmark-Windows-{label}.zip"
                files = setup.extract(portable, work)
                path = out / f"Rillmark-Windows-{label}-Setup.exe"
                readobj = llvm / "bin/llvm-readobj"
                other = "ARM64" if machine == "AMD64" else "AMD64"
                with self.assertRaisesRegex(ValueError, "PE32"):
                    setup.verify_setup(path, other, files, readobj)
                # Simulate a recompiled GUI and a stale notices file independently.
                for name in ("Rillmark.exe", setup.NOTICE):
                    stale = work / ("stale-" + name)
                    stale.write_bytes(files[name].read_bytes() + b"stale")
                    with self.assertRaisesRegex(ValueError, "outdated embedded"):
                        setup.verify_setup(path, machine, {**files, name: stale}, readobj)
                # A portable GUI for the right machine still isn't a setup program.
                with self.assertRaises(ValueError):
                    setup.verify_setup(files["Rillmark.exe"], machine, files, readobj)


if __name__ == "__main__":
    unittest.main()
