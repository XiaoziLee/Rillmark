"""Resource-only fixtures; no Windows SDK or installed Rillmark required."""
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import windows_icons as icons
import windows_package as package


class WinIcons(unittest.TestCase):
    def test_multiresolution_source(self):
        ico = icons.ICON.read_bytes()
        entries = icons.expected(ico)
        self.assertEqual(len(entries), 9)
        self.assertEqual(len(entries[14, 1]), 6 + 8 * 14)
        for corrupted in (ico[:16], ico[:-1], ico[:6] + b"\x20" + ico[7:]):
            with self.assertRaises(ValueError):
                icons.expected(corrupted)

    def test_web_tab_and_markdown_example_match_desktop_frames(self):
        entries = icons.expected(icons.ICON.read_bytes())
        for side, name in [(64, "assets/Rillmark-64.png"), (128, "docs/media/Rillmark.png")]:
            with self.subTest(name=name):
                png = (package.ROOT / name).read_bytes()
                self.assertTrue(png == entries[3, icons.SIZES.index(side) + 1],
                                f"{name} does not match the {side}px desktop icon")

    def test_no_payload_or_legacy_bypass_for_new_builds(self):
        # Standalone --verify-only may still examine unmodified old archives.
        self.assertFalse(icons.verify("Resources []", required=False))
        with self.assertRaisesRegex(ValueError, "icon resources"):
            icons.verify("Resources []")
        with self.assertRaisesRegex(ValueError, "icon resources"):
            icons.verify("  Type: ICON (ID 3) [\n    Name: (ID 1) [\n          Data (\n",
                         required=False)

    @unittest.skipUnless(os.environ.get("LLVM_MINGW"), "requires the Windows packaging toolchain")
    def test_build_script_against_resource_compiler_and_both_linkers(self):
        llvm = Path(os.environ["LLVM_MINGW"]).resolve() / "bin"
        native = package.ROOT / "native"
        with TemporaryDirectory(prefix="Rillmark icons ") as directory:
            folder = Path(directory)
            script = folder / "builder"
            subprocess.run(["rustc", package.notices.TOOLCHAIN, "--edition=2024",
                            native / "build.rs", "-o", script], check=True)
            env = dict(os.environ, OUT_DIR=directory)
            for platform in ("linux", "macos", "windows"):
                text = subprocess.check_output([script], cwd=native, text=True,
                                               env={**env, "CARGO_CFG_TARGET_OS": platform})
                self.assertEqual("cargo:rustc-link-arg-bin=rillmark-native=" in text,
                                 platform == "windows")
            binary = folder / "Rillmark.res"
            (folder / "Rillmark.ico").write_bytes(icons.ICON.read_bytes())
            (folder / "app.rc").write_text('1 ICON "Rillmark.ico"\n', encoding="ascii")
            (folder / "stub.c").write_text("void WinMainCRTStartup(void) {}", encoding="ascii")
            for arch in ("x86_64", "aarch64"):
                with self.subTest(arch=arch):
                    prefix = str(llvm / (arch + "-w64-mingw32-"))
                    subprocess.run([prefix + "windres", "-i", "app.rc", "-O", "res",
                                    "-o", "reference.res"], cwd=folder, check=True)
                    self.assertEqual(binary.read_bytes(), (folder / "reference.res").read_bytes())
                    subprocess.run([prefix + "clang", "-c", "stub.c", "-o", "stub.obj"],
                                   cwd=folder, check=True)
                    subprocess.run([prefix + "clang", "-nostdlib", "-mwindows", "stub.obj",
                                    "Rillmark.res", "-o", "gnu.exe"], cwd=folder, check=True)
                    subprocess.run([llvm / "lld-link", "/entry:WinMainCRTStartup", "/nodefaultlib",
                                    "/subsystem:windows", "stub.obj", "Rillmark.res", "/out:ms.exe"],
                                   cwd=folder, check=True)
                    for name in ("gnu.exe", "ms.exe"):
                        report = subprocess.check_output(
                            [llvm / "llvm-readobj", "--coff-resources", folder / name], text=True)
                        self.assertTrue(icons.verify(report))
                        for key in ("89504E47", "GROUP_ICON (ID 14)"):
                            self.assertIn(key, report)
                            with self.assertRaises(ValueError):
                                icons.verify(report.replace(key, "09504E47", 1))


if __name__ == "__main__":
    unittest.main()
