from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
import hashlib
import scroll_fixture as sample


class Sample(TestCase):
    def test_mixed_and_single_line_have_identical_offsets_and_different_hashes(self):
        with TemporaryDirectory() as root:
            path, tail = Path(root) / 'one.md', Path(root) / 'tail.bin'
            variants = []
            for single in (False, True):
                expected = sample.write_sample(path, tail, 4, single)
                raw = path.read_bytes()
                self.assertEqual(len(raw), 4 * 1048576)
                self.assertEqual(raw.decode('utf-8-sig')[:4100], 'x'*4096 + '👩🏽‍💻')
                self.assertEqual(b'\r' not in raw and b'\n' not in raw, single)
                begin = len(sample.PREFIX + sample.TOKEN)
                self.assertEqual(raw[begin:], tail.read_bytes())
                for i in range(4):
                    start = begin + 50000 + i * 1048576
                    self.assertEqual(raw[start:start+8], f'{i:08d}'.encode())
                edited = raw.replace('👩🏽‍💻'.encode(), '紧接着输入🌿'.encode(), 1)
                self.assertEqual(hashlib.sha256(edited).digest(), expected)
                if not single:
                    self.assertEqual(expected.hex(), '48714e192347c6bb4567453708941c78a058495e166dd1da7bb2783747143f41')
                variants.append(raw)
            self.assertEqual(variants[0].replace(b'\r', b' ').replace(b'\n', b' '), variants[1])

    def test_reject_degenerate_inputs_before_opening_the_files(self):
        with TemporaryDirectory() as root:
            path = Path(root) / 'one.md'
            path.write_bytes(b'keep')
            for ref, n in [(path, 1), (path.with_suffix('.bin'), 0)]:
                with self.assertRaises(ValueError):
                    sample.write_sample(path, ref, n, True)
            self.assertEqual(path.read_bytes(), b'keep')


if __name__ == '__main__':
    main()
