from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
import input_cases as cases


class Cases(TestCase):
    def test_sample_selection_and_reproducible_sizes(self):
        self.assertEqual(cases.samples(False), cases.samples(True)[:4])
        self.assertEqual(cases.samples(True)[4:], [('empty', 0), ('rows', 100), ('line', 100)])
        with TemporaryDirectory() as root:
            for shape, size in [('empty', 0), ('note', len(cases.NOTES)),
                                ('line', 2 * cases.MIB), ('rows', 2 * cases.MIB)]:
                path = Path(root) / shape
                self.assertEqual(cases.fixture(path, shape, size // cases.MIB), size)
                self.assertEqual(path.stat().st_size, size)
                body = path.read_text()
                self.assertEqual(bool(body), shape != 'empty')
                if size:
                    self.assertTrue(body.startswith('首段'))
                    self.assertEqual('\n' in body, shape != 'line')
                with self.assertRaises(FileExistsError):
                    cases.fixture(path, shape, size // cases.MIB)

    def test_missing_or_unusable_input_never_counts_as_a_sample(self):
        ok = dict(large=True, blank=False, hidden=True, patches=1, host_ms=220,
                  layout_ms=33, activate_ms=2, input_ms=0)
        def read(records):
            return cases.reading(records, 'line', 100 * cases.MIB, 3)
        self.assertEqual(read([ok])['round'], 3)
        for records in [[], [ok, ok], [{'error': 'no editor'}],
                        *[[dict(ok, **{k: v})] for k,v in [
                            ('input_ms', -1), ('layout_ms', float('inf')),
                            ('activate_ms', True), ('host_ms', None), ('hidden', None),
                            ('large', False), ('patches', 0), ('blank', True)]]]:
            with self.assertRaises(ValueError):
                read(records)

    def test_empty_must_actually_be_empty_and_unpaged(self):
        item = dict(large=False, blank=True, hidden=False, patches=0, host_ms=280,
                    layout_ms=22, activate_ms=3, input_ms=1)
        self.assertEqual(cases.reading([item], 'empty', 0, 1)['bytes'], 0)
        with self.assertRaises(ValueError):
            cases.reading([item], 'note', 44, 1)


if __name__ == '__main__':
    main()
