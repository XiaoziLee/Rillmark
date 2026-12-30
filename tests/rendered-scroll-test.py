"""Validate the rendered-scroll fixture and its independent save oracle."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
import hashlib
import json

from rendered_scroll import MIB, TOKEN, INSERTS, TAIL, blocks, check_bytes, check_result, callback_times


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

    def test_callback_samples_must_account_for_each_visible_frame(self):
        samples = list(range(20, 0, -1))
        self.assertEqual(callback_times(dict(frames=20, frameDelays=samples)),
                         dict(count=20, p50=10, p95=19, maximum=20))
        for bad in ([], [True], [None], [-1], [float('nan')], [float('inf')], [2, 3], '1'):
            with self.assertRaises(ValueError):
                callback_times(dict(frames=1, frameDelays=bad))

    def test_distinguish_occlusion_controlled_steps_and_visible_frames(self):
        def report(**override):
            data = dict(steps=230, frames=230, manual=0, rows=[210, 407, 140], windows=[0, 1, 3],
                        frameDelays=[8.2]*230)
            return 'rendered complete '+json.dumps({**data, **override})

        visible, hidden = report(), report(manual=230, frames=0, frameDelays=[])
        self.assertEqual(check_result(visible, False), ([210, 407, 140],
                         dict(count=230, p50=8.2, p95=8.2, maximum=8.2)))
        self.assertEqual(check_result(hidden, True), ([210, 407, 140], None))
        with self.assertRaises(ValueError):
            check_result(report(manual=230, frames=0), True)
        with self.assertRaises(ValueError):
            check_result(visible, True)
        for invalid in ['', hidden, visible+'\n'+visible, report(manual=1), report(frames=229),
                        report(rows=[210, 401, 140]), report(windows=[0, 1, 1])]:
            with self.assertRaises(ValueError):
                check_result(invalid, False)


if __name__ == '__main__':
    main()
