"""Offline input and layout checks. Disk mounting is a separate release test."""
import os
from pathlib import Path
import plistlib
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import dmg


class DiskImageTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name).resolve()
        self.zip = self.folder / "Rillmark-1.0.2-macOS-arm64.zip"

    def sample(self, version="1.0.2", extra=False, link=False):
        with zipfile.ZipFile(self.zip, "w") as archive:
            for name in dmg.FILES:
                info = zipfile.ZipInfo(name)
                binary = name.endswith(dmg.release.EXEC)
                info.external_attr = (0o120755 if binary and link else
                                      0o100755 if binary else 0o100644) << 16
                data = plistlib.dumps({"CFBundleIdentifier": "local.rillmark.editor",
                                        "CFBundleShortVersionString": version})
                archive.writestr(info, data if name.endswith("Info.plist") else b"sample")
            if extra:
                archive.writestr("../other", b"ignored")
        return dmg.digest(self.zip)

    def test_checksum_and_version(self):
        sha = self.sample()
        self.assertEqual(dmg.original(self.zip, sha), ("1.0.2", "arm64"))
        self.assertRaises(ValueError, dmg.original, self.zip, "0" * 64)
        self.assertRaises(ValueError, dmg.original, self.zip, self.sample("1.0.1"))

    def test_members_and_links(self):
        self.assertRaises(ValueError, dmg.original, self.zip, self.sample(extra=True))
        self.assertRaises(ValueError, dmg.original, self.zip, self.sample(link=True))
        sha = self.sample()
        symlink = self.folder / "Rillmark-1.0.2-macOS-x86_64.zip"
        symlink.symlink_to(self.zip)
        self.assertRaises(ValueError, dmg.original, symlink, sha)

    def test_existing_image_untouched(self):
        dest = self.zip.with_suffix(".dmg")
        dest.write_bytes(b"original")
        self.assertRaises(FileExistsError, dmg.make, self.zip, self.sample(), self.folder)
        self.assertEqual(dest.read_bytes(), b"original")

    def test_refuse_changed_content_or_unexpected_architecture(self):
        self.sample()
        app = self.folder / dmg.APP / "Contents"
        with zipfile.ZipFile(self.zip) as archive:
            archive.extractall(self.folder)
        binary = app / dmg.release.EXEC
        binary.chmod(0o755)
        with patch("subprocess.check_output", return_value="x86_64\n"):
            with self.assertRaisesRegex(ValueError, "architecture"):
                dmg.check_app(self.folder, self.zip, "arm64")
        binary.write_bytes(b"mutated")
        with self.assertRaisesRegex(ValueError, "bytes differ"):
            dmg.check_app(self.folder, self.zip, "arm64")

    @patch("subprocess.run")
    @patch("subprocess.check_output", return_value="arm64")
    def test_refresh_only_changes_icon_and_signature(self, _arch, _sign):
        self.sample()
        icon = self.folder / "art.icns"
        icon.write_bytes(b"icns" + (12).to_bytes(4, "big") + b"art!")
        work = self.folder / "work"
        updated = dmg.refresh_icon(self.zip, "arm64", icon, work)
        with zipfile.ZipFile(self.zip) as original, zipfile.ZipFile(updated) as result:
            self.assertEqual(set(result.namelist()), dmg.FILES)
            for path in dmg.FILES:
                expected = icon.read_bytes() if path.endswith(".icns") else original.read(path)
                self.assertEqual(result.read(path), expected)

    @patch("subprocess.run")
    @patch("subprocess.check_output", return_value="arm64")
    def test_rejects_mutation_while_resigning(self, _arch, _sign):
        self.sample()
        icon = self.folder / "art.icns"
        icon.write_bytes(b"icns" + (12).to_bytes(4, "big") + b"art!")
        with patch("dmg.unsigned", side_effect=["original", "modified"]):
            with self.assertRaisesRegex(ValueError, "Executable changed"):
                dmg.refresh_icon(self.zip, "arm64", icon, self.folder / "work")
        icon.write_bytes(b"icns" + (21).to_bytes(4, "big"))
        with self.assertRaisesRegex(ValueError, "Invalid Finder icon"):
            dmg.refresh_icon(self.zip, "arm64", icon, self.folder / "work2")

    def test_application_link_and_icon_positions(self):
        self.assertEqual(set(dmg.ICONS), {"Rillmark.app", "Applications"})
        self.assertLess(dmg.ICONS[dmg.APP][0], dmg.ICONS[dmg.LINK][0])
        self.assertEqual(dmg.ICONS[dmg.APP][1], dmg.ICONS[dmg.LINK][1])
        self.assertIn("{640, 392}", dmg.finder_view()["WindowBounds"])

    def test_failed_unmount_preserves_staging_disk(self):
        with patch.object(os.path, "ismount", return_value=True):
            with dmg.staging(self.folder) as work:
                path = work / "volume.dmg"
                path.write_bytes(b"image")
        self.assertTrue(path.is_file())


if __name__ == "__main__":
    unittest.main()
