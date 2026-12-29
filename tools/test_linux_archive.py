import io
import os
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from linux_archive import ARCHES, build, builder, check_archive, layout
from check_distribution import contents_of_deb


class LinuxArchive(unittest.TestCase):
    def setUp(self):
        self.entries = layout('arm64', '0.21.0', b'elf', {'libgtk-3.so.0', 'libc.so.6'},
                              b'<svg/>', b'terms')

    def test_reproducible_single_directory_and_runtime_guide(self):
        packed = builder['compress'](self.entries)
        self.assertEqual(packed, builder['compress'](self.entries))
        check_archive(packed, self.entries)
        with tarfile.open(fileobj=io.BytesIO(packed), mode='r:gz') as archive:
            self.assertEqual(archive.getmember('./Rillmark/rillmark').mode, 0o755)
            text = archive.extractfile('./Rillmark/README.txt').read().decode()
            for item in ['0.21.0', 'arm64', 'libc6 (>= 2.39)', 'libx11-6', 'libgtk-3-0t64', './rillmark']:
                self.assertIn(item, text)
            self.assertEqual(archive.extractfile('./Rillmark/THIRD-PARTY-NOTICES.txt').read(), b'terms')

    def test_missing_changed_and_unexpected_entries(self):
        for bad in [
            {'Rillmark/rillmark': (0o755, b'elf')},
            {**self.entries, 'Rillmark/rillmark': (0o644, b'elf')},
            {**self.entries, 'Rillmark/Rillmark.svg': (0o644, b'<old/>')},
            {**self.entries, 'Rillmark/start.sh': (0o755, b'extra')},
            {**self.entries, 'other/note': (0o644, b'extra')},
        ]:
            with self.assertRaises(ValueError):
                check_archive(builder['compress'](bad), self.entries)

    def test_requires_matching_architecture_and_release(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'mac').mkdir()
            (root/'dist').mkdir()
            (root/'mac/mark.svg').write_text('<svg/>')
            (root/'dist/THIRD-PARTY-NOTICES.txt').write_text('terms')
            package = root/'test.deb'
            with patch.dict(builder['package'].__globals__, PROJECT=root):
                package.write_bytes(builder['package']('amd64', '0.21.0', b'elf', {'libc.so.6'}))
            good = {'Package':'rillmark', 'Architecture':'amd64', 'Version':'0.21.0'}
            self.assertEqual(contents_of_deb(package, metadata=good)['usr/bin/rillmark'], b'elf')
            for field, value in [('Package','other'), ('Version','0.20.0'), ('Architecture','arm64')]:
                with self.assertRaises(ValueError):
                    contents_of_deb(package, metadata={**good, field:value})

    def test_relocate_both_archives_and_verify_on_a_read_only_release(self):
        def release_files(root, arch, version):
            return layout(arch, version, b'elf-'+arch.encode(), {'libc.so.6'},
                          b'<svg/>', b'notices')

        with tempfile.TemporaryDirectory() as tmp, patch('linux_archive.expected_files', release_files):
            root = Path(tmp)/'发布 0.21'
            (root/'native').mkdir(parents=True)
            (root/'native/Cargo.toml').write_text('[package]\nversion="0.21.0"\n')
            dist = root/'dist'
            dist.mkdir()
            names = build(root)
            self.assertEqual(names, [f'Rillmark-Ubuntu-24.04-{arch}.tar.gz' for arch in ARCHES])
            for arch, name in zip(ARCHES, names):
                into = Path(tmp)/'另一个 位置'/arch
                with tarfile.open(dist/name) as archive:
                    archive.extractall(into, filter='data')
                moved = into/'改名 后'
                (into/'Rillmark').rename(moved)
                files = release_files(root, arch, '0.21.0')
                for member, (mode, data) in files.items():
                    path = moved/Path(member).name
                    self.assertEqual(path.read_bytes(), data)
                    if os.name == 'posix':
                        self.assertEqual(path.stat().st_mode & 0o111, mode & 0o111)

            # Simulate a read-only mount even if the test is running as root.
            with patch('linux_archive.tempfile.TemporaryDirectory', side_effect=PermissionError):
                self.assertEqual(build(root, verify=True), names)
                (dist/names[1]).write_bytes((dist/names[0]).read_bytes())
                with self.assertRaisesRegex(ValueError, 'Archive mismatch'):
                    build(root, verify=True)


if __name__ == '__main__':
    unittest.main()
