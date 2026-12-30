from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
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

    def test_single_archives_require_exactly_the_expected_cpu(self):
        with patch.object(mac, "members"), patch.object(mac.subprocess, "check_output") as run:
            for cpu in mac.ARCHES:
                run.reset_mock()
                run.side_effect = [cpu + "\n", report(mac.WEBKIT)]
                mac.verify(Path("Demo.app"), cpu)
                self.assertEqual(run.call_count, 2)
                self.assertEqual(run.call_args.args[0][1:3], ["-arch", cpu])
            for required, actual in [("arm64", "x86_64"), ("x86_64", "arm64 x86_64"),
                                     (None, "arm64"), ("arm64", "arm64 arm64"),
                                     ("i386", "i386"), ("x86_64", "")]:
                run.reset_mock()
                run.side_effect = [actual]
                with self.assertRaisesRegex(ValueError, "architectures"):
                    mac.verify(Path("Demo.app"), required)
                self.assertEqual(run.call_count, 1)

    def test_universal_still_checks_imports_of_both_slices(self):
        with patch.object(mac, "members"), patch.object(mac.subprocess, "check_output") as run:
            run.side_effect = ["x86_64 arm64", report(mac.WEBKIT),
                               report(mac.WEBKIT, "@rpath/libnode.dylib")]
            with self.assertRaisesRegex(ValueError, "additional Mac runtime"):
                mac.verify(Path("Demo.app"))
            self.assertEqual(run.call_count, 3)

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
