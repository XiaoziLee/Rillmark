"""Exercise release safeguards without an Apple signing identity or network."""
import base64
from pathlib import Path
import tempfile
import unittest
import zipfile
import zlib

import release


class ReleaseTest(unittest.TestCase):
    def test_only_single_arch_names(self):
        for arch in ("arm64", "x86_64"):
            self.assertEqual(release.file_name("1.0.2", arch), f"Rillmark-1.0.2-macOS-{arch}.zip")
        for version, arch in [("1.0.2", "universal"), ("1/2/3", "arm64"), ("../1.0.2", "arm64")]:
            with self.assertRaises(ValueError):
                release.file_name(version, arch)

    def test_embedded_paths_in_both_wasm_modules(self):
        def page(loader, editor):
            return b"\n".join(b"readModule('" + base64.b64encode(m) + b"')"
                              for m in [loader, zlib.compress(editor)])
        ok = b"\0asm/build/user/src/lib.rs"
        bad = b"\0asm/Users/example/.cargo/src/lib.rs"
        release.check_editor(page(ok, ok))
        for data in (page(bad, ok), page(ok, bad), page(b"x", ok), b""):
            with self.assertRaises(ValueError):
                release.check_editor(data)

    def test_credentials_are_rejected_without_printing_the_value(self):
        for codec in ("utf-8", "utf-16le"):
            release.reject_local("demo", "disk-documentdiskActionfindResult".encode(codec))
            for stub in ("sk-" + "x" * 23, "ghp_" + "x" * 36, "github_pat_" + "y" * 43,
                         "AKIA" + "X" * 16, "-----BEGIN OPENSSH " + "PRIVATE KEY-----"):
                data = b"\xff" + ("test=" + stub).encode(codec) + b"\xff"
                with self.assertRaises(ValueError) as caught:
                    release.reject_local("demo", data)
                self.assertEqual(str(caught.exception), "Possible credential in demo")

    def test_compressed_editor_is_checked_independently(self):
        decoder = base64.b64encode(b"\0asm")
        core = base64.b64encode(zlib.compress(b"\0asm\0sk-" + b"x" * 28))
        page = b"readModule('" + decoder + b"');readModule('" + core + b"')"
        with self.assertRaisesRegex(ValueError, "^Possible credential in WebAssembly$"):
            release.check_editor(page)

    def test_only_allowlisted_regular_members_and_portable_permissions(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            for member in release.MEMBERS:
                path = root / member
                path.parent.mkdir(exist_ok=True)
                path.write_bytes(b"fixture")
            (root / ".DS_Store").write_bytes(b"extra")
            out = root / "archive.zip"
            release.archive(root, out)
            with zipfile.ZipFile(out) as z:
                self.assertEqual(z.namelist(), ["Rillmark.app/Contents/" + f for f in release.MEMBERS])
                for item in z.infolist():
                    self.assertEqual(item.external_attr >> 16,
                                     0o100755 if item.filename.endswith(release.EXEC) else 0o100644)
                    self.assertFalse(item.extra or item.comment)
            binary = root / release.EXEC
            for codec in ("utf-8", "utf-16le"):
                binary.write_bytes("/Users/example/document".encode(codec))
                with self.assertRaises(ValueError):
                    release.archive(root, root / (codec + ".zip"))
            binary.unlink()
            binary.symlink_to(root / ".DS_Store")
            with self.assertRaises(ValueError):
                release.archive(root, root / "link.zip")


if __name__ == "__main__":
    unittest.main()
