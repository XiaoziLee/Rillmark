import unittest
from desktop_runtime import needed, record

WIN = """Format: COFF-ARM64
Arch: aarch64
AddressSize: 64bit
NeededLibraries [
  KERNEL32.dll
  WebView2Loader.dll
]
"""
LINUX = """Format: elf64-x86-64
Arch: x86_64
AddressSize: 64bit
NeededLibraries [
  libjavascriptcoregtk-4.1.so.0
  libwebkit2gtk-4.1.so.0
]
"""


class DirectImports(unittest.TestCase):
    def test_reports_are_bound_to_architecture_and_format(self):
        self.assertEqual(needed(WIN, "Windows", "aarch64"), ["KERNEL32.dll", "WebView2Loader.dll"])
        self.assertEqual(len(needed(LINUX, "Ubuntu", "x86_64")), 2)
        for system, arch in (("Windows", "x86_64"), ("Ubuntu", "aarch64")):
            with self.assertRaises(ValueError):
                needed(WIN, system, arch)

    def test_require_loader_and_both_webkit_components(self):
        for text, system, arch in [
            (WIN.replace("WebView2Loader", "Test"), "Windows", "aarch64"),
            (LINUX.replace("libjavascriptcoregtk", "other"), "Ubuntu", "x86_64"),
            (LINUX.replace("libwebkit2gtk", "other"), "Ubuntu", "x86_64"),
            (WIN + WIN, "Windows", "aarch64"),
            (WIN.replace("]", ""), "Windows", "aarch64"),
        ]:
            with self.assertRaises(ValueError):
                needed(text, system, arch)

    def test_separate_known_runtime_names_from_engine_libraries(self):
        self.assertEqual(record(b"x", ["libjavascriptcoregtk-4.1.so.0"])["direct_imports"],
                         ["libjavascriptcoregtk-4.1.so.0"])
        for name in ["NoDe.dll", "/usr/lib/libnode.108.dylib", "libnode.so.127", "electron.dll"]:
            with self.assertRaises(ValueError):
                record(b"x", [name])
