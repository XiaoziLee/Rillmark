"""Unit checks for the Ubuntu archive writer. Requires macOS bsdtar."""
from configparser import ConfigParser
import io
from pathlib import Path
import runpy
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch


writer = runpy.run_path(str(Path(__file__).with_name("linux-package.py")))
check = runpy.run_path(str(Path(__file__).resolve().parents[1] / "tools/check_distribution.py"))


class UbuntuPackage(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        (root / "mac").mkdir()
        (root / "mac/mark.svg").write_text("<svg/>")
        (root / "dist").mkdir()
        self.notices = root / "dist/THIRD-PARTY-NOTICES.txt"
        self.notices.write_text("test notice")
        self.file = root / "local.deb"
        project = patch.dict(writer["payload"].__globals__, PROJECT=root)
        project.start()
        self.addCleanup(project.stop)

    def build(self):
        self.file.write_bytes(writer["package"]("arm64", "0.1", b"test binary", {"libc.so.6"}))

    def read_member(self, archive, name):
        payload = subprocess.check_output(["tar", "xOf", self.file, archive])
        with tarfile.open(fileobj=io.BytesIO(payload), mode="r:gz") as data:
            return data.extractfile("./" + name).read().decode("utf-8")

    def test_installed_desktop_actions_are_fixed_local_commands_for_both_architectures(self):
        for arch in ("amd64", "arm64"):
            with self.subTest(arch=arch):
                self.file.write_bytes(writer["package"](arch, "0.1", b"fixture", {"libc.so.6"}))
                entry = ConfigParser(interpolation=None)
                entry.optionxform = str
                entry.read_string(self.read_member(
                    "data.tar.gz", "usr/share/applications/local.rillmark.editor.desktop"))
                main = entry["Desktop Entry"]
                self.assertEqual(main["Terminal"], "false")
                self.assertEqual(main["Exec"].split(), ["/usr/bin/rillmark", "--", "%F"])
                self.assertEqual(main["Exec"].count("%"), 1)
                self.assertEqual(main["MimeType"], "text/markdown;text/plain;")
                self.assertEqual(main["Actions"], "NewDocument;NewWindow;")
                self.assertEqual(entry.sections(), [
                    "Desktop Entry", "Desktop Action NewDocument", "Desktop Action NewWindow"])
                for action, name, command in [
                        ("NewDocument", "新建空白文稿", "/usr/bin/rillmark --new"),
                        ("NewWindow", "新建窗口（按启动偏好）", "/usr/bin/rillmark")]:
                    section = entry["Desktop Action " + action]
                    self.assertEqual(section["Name[zh_CN]"], name)
                    self.assertTrue(section["Name"])
                    self.assertEqual(section["Exec"], command)
                    self.assertEqual(set(section), {"Name", "Name[zh_CN]", "Exec"})

    def test_gio_and_directory_fallback_are_recommended_not_required(self):
        self.build()
        fields = self.read_member("control.tar.gz", "control").splitlines()
        depends = next(row for row in fields if row.startswith("Depends: "))
        recommended = next(row for row in fields if row.startswith("Recommends: "))
        self.assertEqual(set(recommended.removeprefix("Recommends: ").split(", ")),
                         {"libglib2.0-bin", "xdg-utils", "xdg-desktop-portal", "xdg-desktop-portal-gtk"})
        self.assertNotIn("libglib2.0-bin", depends)
        self.assertNotIn("xdg-utils", depends)

    def test_copyright_and_original_notice_are_identical_after_the_version_boundary(self):
        legacy = "usr/share/doc/rillmark/THIRD-PARTY-NOTICES.txt"
        retained = "usr/share/doc/rillmark/copyright"
        for arch in ("arm64", "amd64"):
            for version in ("0.9.1", "0.18.1", "0.19.0", "1.0.0"):
                with self.subTest(arch=arch, version=version):
                    package = writer["package"](arch, version, b"fixture", {"libc.so.6"})
                    self.file.write_bytes(package)
                    writer["verify_deb"](self.file, b"fixture", version, arch)
                    data = check["contents_of_deb"](self.file)
                    self.assertEqual(data[legacy], self.notices.read_bytes())
                    if version in ("0.9.1", "0.18.1"):
                        self.assertNotIn(retained, data)
                    else:
                        self.assertEqual(data[retained], data[legacy])
                    size = next(line for line in self.read_member("control.tar.gz", "control").splitlines()
                                if line.startswith("Installed-Size: "))
                    self.assertEqual(int(size.split()[-1]), sum((len(body)+1023)//1024 for body in data.values()))

    def test_distribution_rejects_missing_changed_or_unreadable_copyright(self):
        retained = "usr/share/doc/rillmark/copyright"
        original = writer["payload"](b"fixture", "0.19.0")
        for replacement in (None, (0o644, b"stale"), (0o600, self.notices.read_bytes())):
            altered = original.copy()
            if replacement:
                altered[retained] = replacement
            else:
                del altered[retained]
            with patch.dict(writer["package"].__globals__, payload=lambda *_: altered):
                self.file.write_bytes(writer["package"]("arm64", "0.19.0", b"fixture", {"libc.so.6"}))
            with self.subTest(replacement=replacement), self.assertRaises(ValueError):
                check["contents_of_deb"](self.file)
            with self.assertRaises(ValueError):
                writer["verify_deb"](self.file, b"fixture", "0.19.0", "arm64")

    def test_roundtrip_and_reproducibility(self):
        self.build()
        first = self.file.read_bytes()
        writer["verify_deb"](self.file, b"test binary", "0.1", "arm64")
        self.build()
        self.assertEqual(first, self.file.read_bytes())

    def test_reject_wrong_architecture_and_executable(self):
        self.build()
        with self.assertRaisesRegex(ValueError, "metadata"):
            writer["verify_deb"](self.file, b"test binary", "0.1", "amd64")
        with self.assertRaisesRegex(ValueError, "usr/bin/rillmark"):
            writer["verify_deb"](self.file, b"changed", "0.1", "arm64")

    def test_reject_missing_or_stale_notices(self):
        self.build()
        self.notices.write_text("new notice")
        with self.assertRaisesRegex(ValueError, "THIRD-PARTY-NOTICES"):
            writer["verify_deb"](self.file, b"test binary", "0.1", "arm64")
        self.notices.write_bytes(b"")
        with self.assertRaisesRegex(ValueError, "Third-party notices"):
            self.build()

    def test_reject_non_linux_executable(self):
        with self.assertRaisesRegex(ValueError, "ELF64"):
            writer["inspect_elf"](b"MZ", "amd64")


if __name__ == "__main__":
    unittest.main()
