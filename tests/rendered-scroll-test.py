"""Validate the rendered-scroll fixture and its independent save oracle."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
import hashlib
import json

from rendered_scroll import MIB, TOKEN, INSERTS, TAIL, blocks, check_bytes, check_result


class RenderedScroll(TestCase):
    def test_original_and_replayed_bytes(self):
        raw = b''.join(blocks(4))
        self.assertEqual(len(raw), 4*MIB)
        text = raw.decode('utf-8')
        self.assertTrue(text.startswith('\ufeff## '))
        self.assertTrue(text.endswith(TAIL.decode()))
        for item in ['\r\n', '\n\n', '$$', '$x^2$', '**曝光**']:
            self.assertIn(item, text)
        rows = [211, 408, 139]
        expected = raw
        with TemporaryDirectory() as root:
            path = Path(root) / 'one.md'
            for i, row in enumerate(rows):
                key = f'R{row:04} x'.encode()
                self.assertEqual(raw.index(key), row*1024)
                self.assertEqual(raw.count(key), 1)
                expected = expected.replace(key+TOKEN, key+INSERTS[i].encode())
                path.write_bytes(expected)
                self.assertEqual(check_bytes(path, 4, rows[:i+1]), hashlib.sha256(expected).hexdigest())
            for bad in [raw, expected[:-1], expected+b'x', expected[:2*MIB]+expected[3*MIB:]*2,
                        expected.replace(b'\r\n', b'\n', 1)]:
                path.write_bytes(bad)
                with self.assertRaises(ValueError):
                    check_bytes(path, 4, rows)
            for bad in [[211, 211], [1025]]:
                with self.assertRaises(ValueError):
                    list(blocks(4, bad))

    def test_distinguish_occlusion_controlled_steps_and_visible_frames(self):
        def report(**override):
            data = dict(steps=230, frames=230, manual=0, rows=[210, 407, 140], windows=[0, 1, 3])
            return 'rendered complete '+json.dumps({**data, **override})

        visible, hidden = report(), report(manual=230, frames=0)
        self.assertEqual(check_result(visible, False), [210, 407, 140])
        self.assertEqual(check_result(hidden, True), [210, 407, 140])
        with self.assertRaises(ValueError):
            check_result(visible, True)
        for invalid in ['', hidden, visible+'\n'+visible, report(manual=1), report(frames=229),
                        report(rows=[210, 401, 140]), report(windows=[0, 1, 1])]:
            with self.assertRaises(ValueError):
                check_result(invalid, False)


if __name__ == '__main__':
    main()
