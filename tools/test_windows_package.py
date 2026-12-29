import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

import windows_package as package


class WindowsPackage(unittest.TestCase):
    def test_image_type_and_architecture(self):
        gui = "Machine: IMAGE_FILE_MACHINE_AMD64\nMagic: 0x20B\nSubsystem: IMAGE_SUBSYSTEM_WINDOWS_GUI\n"
        package.inspect(gui, "Rillmark.exe", "AMD64")
        with self.assertRaisesRegex(ValueError, "PE32"):
            package.inspect(gui, "Rillmark.exe", "ARM64")
        with self.assertRaisesRegex(ValueError, "GUI"):
            package.inspect(gui.replace("GUI", "CUI"), "Rillmark.exe", "AMD64")
        hybrid = gui.replace("AMD64", "ARM64X")
        package.inspect(hybrid, "libunwind.dll", "ARM64")
        with self.assertRaisesRegex(ValueError, "PE32"):
            package.inspect(hybrid, "WebView2Loader.dll", "ARM64")

    def test_exact_archive_members_and_binaries(self):
        dlls = ["WebView2Loader.dll", "libunwind.dll"]
        binaries = ["Rillmark.exe", *dlls]
        text = ["THIRD-PARTY-NOTICES.txt", "README.txt", "LICENSE-LLVM.txt"]
        readobj = Path(os.environ["LLVM_MINGW"]) / "bin/llvm-readobj"
        html = package.HTML.read_bytes()
        with TemporaryDirectory() as temp:
            paths = {}
            for label, machine in package.TARGETS.values():
                folder = Path(temp) / label
                folder.mkdir()
                files = paths[label] = {name: folder / name for name in binaries}
                with ZipFile(package.DIST / f"Rillmark-Windows-{label}.zip") as archive:
                    self.assertCountEqual(archive.namelist(), binaries + text)
                    self.assertEqual(archive.read("THIRD-PARTY-NOTICES.txt"), package.notices.OUTPUT.read_bytes())
                    for name in text:
                        self.assertTrue(archive.read(name))
                    for name, path in files.items():
                        path.write_bytes(archive.read(name))
                package.verify(files, machine, readobj, html)
                with self.assertRaisesRegex(ValueError, "offline editor"):
                    package.verify(files, machine, readobj, html + b"stale")
            for dll in dlls:
                swapped = {**paths["x64"], dll: paths["arm64"][dll]}
                with self.assertRaisesRegex(ValueError, "PE32"):
                    package.verify(swapped, "AMD64", readobj, html)


if __name__ == "__main__":
    unittest.main()
