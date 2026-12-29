import struct
import unittest

from check_distribution import check_pe, check_editor


class PackageTests(unittest.TestCase):
    def test_no_stale_editor_or_missing_mac_slice(self):
        check_editor(b'first-editor second-editor', b'editor', 2)
        for binary in [b'original-editor', b'editor-older', b'old']:
            with self.assertRaises(ValueError):
                check_editor(binary, b'editor', 2)

    def test_wrong_cpu_rejected(self):
        header = b'MZ' + bytes(58) + struct.pack('<I', 64) + b'PE\0\0' + struct.pack('<H', 0xaa64)
        check_pe(header, 0xaa64)
        with self.assertRaises(ValueError):
            check_pe(header, 0x8664)


if __name__ == '__main__':
    unittest.main()
