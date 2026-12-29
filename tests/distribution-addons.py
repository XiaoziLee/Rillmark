"""Test the combined local distribution manifest without invoking an installer."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import struct
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import check_distribution as check
import vsix


class CheckAddons(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(setattr, check, 'DIST', check.DIST)
        check.DIST = d = Path(tmp.name)
        self.extension = d / 'Rillmark-VSCode-Cursor.vsix'
        self.extension.write_bytes(vsix.build())
        for arch, cpu in [('arm64', 0xaa64), ('x64', 0x8664)]:
            data = bytearray(72)
            data[:2] = b'MZ'
            struct.pack_into('<I4sH', data, 60, 64, b'PE\0\0', cpu)
            with ZipFile(d / f'Rillmark-Windows-{arch}.zip', 'w') as package:
                package.writestr('Rillmark.exe', b'rillmark')
                package.writestr('notice', b'license')
            self.setup = d / f'Rillmark-Windows-{arch}-Setup.exe'
            self.setup.write_bytes(data + b'rillmark|license')

    def test_payload_and_architecture(self):
        self.assertEqual(len(check.verify_addons()), 3)
        binary = self.setup.read_bytes()
        self.setup.write_bytes(binary[:-1])
        with self.assertRaisesRegex(ValueError, 'notice'):
            check.verify_addons()
        self.setup.write_bytes(binary[:68]+b'\0\0'+binary[70:])
        with self.assertRaisesRegex(ValueError, 'target'):
            check.verify_addons()

    def test_changed_editor_extension(self):
        self.extension.write_bytes(b'old')
        with self.assertRaisesRegex(ValueError, 'extension'):
            check.verify_addons()


if __name__ == '__main__':
    unittest.main()
