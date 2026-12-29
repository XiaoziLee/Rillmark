"""Verify icon caching in snapshots with a common physical build directory."""
from pathlib import Path
import os
import subprocess
import tempfile
import unittest

BUILD = Path(__file__).resolve().parents[1] / 'mac' / 'build-icon.sh'


class IconCache(unittest.TestCase):
    def test_aliases_changed_inputs_and_corrupt_outputs(self):
        with tempfile.TemporaryDirectory(prefix='rillmark icon ') as temp:
            root = Path(temp).resolve()
            cache = root / 'real target'
            cache.mkdir()
            (root / 'target').symlink_to(cache, target_is_directory=True)
            (root / 'mac').mkdir()
            mark = root / 'mac/mark.svg'
            script = root / 'mac/icon.swift'
            mark.write_text('first')
            script.write_text('drawing')
            for name, body in [
                ('swift', 'echo "$2" >> invoked'),
                ('iconutil', 'cat mac/mark.svg mac/icon.swift > "$4"')
            ]:
                tool = root / name
                tool.write_text('#!/bin/sh\nset -eu\n' + body + '\n')
                tool.chmod(0o700)

            def build(times):
                env = dict(os.environ, PATH=str(root) + ':' + os.environ['PATH'])
                subprocess.run(['sh', BUILD, 'dist/test.icns'], check=True, cwd=root, env=env)
                calls = (root / 'invoked').read_text().splitlines()
                self.assertEqual(calls, [str(cache / 'swift-cache')] * times)
                self.assertEqual((root / 'dist/test.icns').read_text(), mark.read_text() + script.read_text())

            build(1)
            mark.touch()
            build(1)
            mark.write_text('second')
            build(2)
            script.write_text('new script')
            build(3)
            (root / 'dist/test.icns').write_text('damaged')
            build(4)


if __name__ == '__main__':
    unittest.main()
