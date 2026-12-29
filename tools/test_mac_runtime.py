from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import mac_runtime as mac


def report(*libraries):
    return "Rillmark (architecture arm64):\n" + "".join(
        f"\t{path} (compatibility version 1.0.0, current version 624.1.16)\n" for path in libraries)


class RuntimeTests(unittest.TestCase):
    def test_both_system_locations_and_engine_are_checked(self):
        self.assertEqual(mac.imports(report(mac.WEBKIT, "/usr/lib/libobjc.A.dylib")),
                         {mac.WEBKIT, "/usr/lib/libobjc.A.dylib"})
        with self.assertRaises(ValueError):
            mac.imports(report("/usr/lib/libSystem.B.dylib"))
        for path in ["@rpath/libnode.dylib", "/usr/lib/../../opt/libextra.dylib",
                     "@executable_path/../Frameworks/Electron Framework", "/opt/lib/libnode.dylib"]:
            with self.assertRaises(ValueError):
                mac.imports(report(mac.WEBKIT, path))
        with self.assertRaises(ValueError):
            mac.imports(report(mac.WEBKIT) + "bad record")

    def test_unexpected_helpers_and_links_are_reported(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for path in mac.MEMBERS:
                (folder/path).parent.mkdir(parents=True, exist_ok=True)
                (folder/path).touch()
            mac.members(folder)
            helper = folder/"MacOS/node"
            helper.write_bytes(b"test")
            with self.assertRaisesRegex(ValueError, "MacOS/node"):
                mac.members(folder)
            helper.unlink()
            with self.assertRaises(ValueError):
                (folder/"MacOS/helper").symlink_to("Rillmark")
                mac.members(folder)


if __name__ == "__main__":
    unittest.main()
