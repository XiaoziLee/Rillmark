import unittest
from pathlib import Path
import tomllib

from release_version import plan, cargo, bundle


class ReleaseVersion(unittest.TestCase):
    def test_existing_and_proposed_versions(self):
        root = Path(__file__).resolve().parents[1]
        for path, text in plan(root).items():
            self.assertEqual(text, path.read_text())
        edits = plan(root, '0.29.7')
        self.assertEqual(len(edits), 5)
        self.assertIn('<string>29.7</string>', edits[root/'mac/Info.plist'])
        for path, text in edits.items():
            if path.name == 'Cargo.toml':
                self.assertEqual(tomllib.loads(text)['package']['version'], '0.29.7')

    def test_same_version_dependency_before_application(self):
        dependency = '[[package]]\nname = "core-graphics"\nversion = "0.25.0"\nsource = "registry"\n'
        app = '[[package]]\nname = "rillmark-native"\nversion = "0.25.0"\n'
        def update(lock):
            return cargo(lock, 'rillmark-native', '0.25.0', '0.26.0', True)
        self.assertEqual(update(dependency + app), dependency + app.replace('0.25.0', '0.26.0'))
        for wrong in [dependency, app + app, app.replace('0.25.0', '0.24.1'), app + 'source = "registry"\n']:
            with self.assertRaises(ValueError):
                update(wrong)

    def test_format(self):
        self.assertEqual(bundle('1.0.0'), '1.0.0')
        for wrong in ['0.26', '', '1.0.0-rc', '0.02.1', '0.2.3\n']:
            with self.assertRaises(ValueError):
                bundle(wrong)
