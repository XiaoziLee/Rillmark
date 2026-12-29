from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main, skipUnless
from unittest.mock import patch
import os
import subprocess
import sys

import startup_probe as probe


class Startup(TestCase):
    def test_system_path_isolated_and_checked(self):
        original = {'PATH': '/usr/local/bin', 'NODE_PATH': '/ignored', 'npm_config_cache': '/cache',
                    'NVM_DIR': '/other', 'ELECTRON_RUN_AS_NODE': '1', 'LANG': 'zh_CN.UTF-8'}
        with patch.dict(os.environ, original, clear=True), patch('shutil.which', return_value=None) as find:
            env = probe.system_path_env()
            self.assertEqual(dict(os.environ), original)
        self.assertEqual(env, {'PATH': '/usr/bin:/bin:/usr/sbin:/sbin', 'LANG': original['LANG']})
        self.assertEqual([call.args[0] for call in find.call_args_list],
                         ['node', 'nodejs', 'npm', 'npx', 'electron'])
        self.assertTrue(all(call.kwargs['path'] == env['PATH'] for call in find.call_args_list))

    def test_found_node_prevents_a_false_negative(self):
        with patch('shutil.which', return_value='/usr/bin/node'):
            with self.assertRaisesRegex(RuntimeError, '/usr/bin/node'):
                probe.system_path_env()

    @skipUnless(sys.platform == 'darwin', 'uses macOS system directories and ru_maxrss units')
    def test_extended_probe_forwards_the_restricted_environment(self):
        env = probe.system_path_env()
        reply, _, _ = probe.launch(['/usr/bin/printenv', 'PATH'], 5, env=env)
        self.assertEqual(reply.stdout.decode().strip(), env['PATH'])

    def test_exact_utf8_without_breaks_or_replacement(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/'长行.md'
            probe.single_line(path, 2)
            raw = path.read_bytes()
            self.assertEqual(len(raw), 2*1024**2)
            self.assertEqual(raw[:1024**2], raw[1024**2:])
            self.assertEqual(raw.decode().splitlines(), [raw.decode()])
            self.assertIn('👩🏽‍💻', raw.decode())
            with self.assertRaises(FileExistsError):
                probe.single_line(path, 1)

    @skipUnless(sys.platform == 'darwin', 'uses macOS ru_maxrss units')
    def test_process_peaks_are_not_cumulative_and_both_pipes_survive(self):
        code = "import sys; b=bytearray(int(sys.argv[1])); print('文稿'); print('phase',file=sys.stderr)"
        high, low = [probe.launch([sys.executable, '-c', code, str(size)], 10)
                     for size in [32*1024**2, 1024]]
        self.assertGreater(high[2], low[2]+10*1024**2)
        self.assertGreater(low[1], 0)
        self.assertEqual(low[0].stdout.decode(), '文稿\n')
        self.assertEqual(low[0].stderr, b'phase\n')

    def test_failed_child_and_timeout_are_not_successes(self):
        with self.assertRaises(subprocess.CalledProcessError):
            probe.sample([sys.executable, '-c', 'raise SystemExit(3)'], 5)
        with self.assertRaises(subprocess.TimeoutExpired):
            probe.sample([sys.executable, '-c', 'import time; time.sleep(5)'], 0.1)


if __name__ == '__main__':
    main()
