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

    def test_rich_shapes_have_exact_bytes_and_validate_typesetting(self):
        shapes = cases.samples(rich=True)
        self.assertEqual(shapes, [(name, 100) for name in
                         ('rows', 'line', 'emoji', 'bold', 'powers', 'fractions', 'tight', 'parens', 'mixed')])
        with TemporaryDirectory() as root:
            for shape, _ in shapes:
                path = Path(root) / shape
                self.assertEqual(cases.fixture(path, shape, 1), cases.MIB)
                text = path.read_text()
                self.assertEqual('\n' in text, shape == 'rows')
                self.assertEqual('👩🏽‍💻' in text, shape in ('line', 'emoji', 'powers'))
                preview = dict(nodes=42, units=700, formulas=int('$' in text or r'\(' in text),
                               fractions=int(r'\frac' in text), powers=int('^2' in text),
                               bold=int('**' in text))
                item = dict(large=True, blank=False, hidden=True, patches=1,
                            layout_ms=3, activate_ms=2, input_ms=1, host_ms=500, following_ms=[1] * 7)
                def read(p):
                    return cases.reading([dict(item, preview=p)], shape, 100 * cases.MIB, 1)
                self.assertEqual(read(preview)['shape'], shape)
                for key in preview:
                    with self.assertRaises(ValueError):
                        read(dict(preview, **{key: int(not preview[key])}))

    def test_tight_forms_differ_only_in_delimiters(self):
        tight, parens = [cases.LONG_LINES[x].decode() for x in ('tight', 'parens')]
        self.assertNotIn(' ', tight)
        self.assertEqual(parens.replace(r'\(', '$').replace(r'\)', '$'), tight)
        self.assertIn('**测试**', cases.LONG_LINES['mixed'].decode())

    def test_rejects_partial_or_nonfinite_bursts(self):
        sample = dict(large=True, blank=False, hidden=True, patches=1, layout_ms=3,
                      activate_ms=2, input_ms=1, host_ms=500,
                      preview=dict(nodes=4, units=10, formulas=1, fractions=0, powers=1, bold=0))
        def read(times):
            return cases.reading([dict(sample, following_ms=times)], 'powers', 100 * cases.MIB, 2)
        self.assertEqual(read([0] * 7)['round'], 2)
        for times in [None, [], [3] * 6, [1] * 8, [False] * 7, [1] * 6 + [float('nan')], [-1] * 7]:
            with self.assertRaises(ValueError):
                read(times)

    def test_picture_files_check_layout_identity_and_eventual_decode(self):
        self.assertEqual(cases.samples(pictures=True),
                         [('picture-rows', 100), ('picture-line', 100), ('picture-sized', 100)])
        with TemporaryDirectory() as root:
            for shape, _ in cases.samples(pictures=True):
                path = Path(root) / shape
                self.assertEqual(cases.fixture(path, shape, 1), cases.MIB)
                text = path.read_text()
                self.assertEqual('\n' in text, shape == 'picture-rows')
                self.assertEqual('width="24"' in text, shape == 'picture-sized')
                self.assertTrue(text.startswith('首段 '))
                self.assertIn('dawn.png', text)
                self.assertIn(r'\frac{1}{2}', text)
                preview = dict(nodes=50, units=78, formulas=4, fractions=4, powers=0, bold=4,
                               pictures=4, activePictures=1, activeFractions=1, retained=True, decoded=True)
                item = dict(large=True, blank=False, hidden=True, patches=1, following_ms=[2]*7,
                            layout_ms=7, activate_ms=5, input_ms=1, host_ms=333)
                def read(data):
                    return cases.reading([data], shape, 100 * cases.MIB, 1)
                self.assertEqual(read(dict(item, preview=preview))['shape'], shape)
                with self.assertRaises(ValueError):
                    read(item)
                for key in ('pictures', 'activePictures', 'activeFractions', 'retained', 'decoded'):
                    for bad in (0, None, False, '1'):
                        with self.assertRaises(ValueError):
                            read(dict(item, preview=dict(preview, **{key: bad})))
                for key in ('activePictures', 'activeFractions'):
                    with self.assertRaises(ValueError):
                        read(dict(item, preview=dict(preview, **{key: 5})))

    def test_empty_must_actually_be_empty_and_unpaged(self):
        item = dict(large=False, blank=True, hidden=False, patches=0, host_ms=280,
                    layout_ms=22, activate_ms=3, input_ms=1)
        self.assertEqual(cases.reading([item], 'empty', 0, 1)['bytes'], 0)
        with self.assertRaises(ValueError):
            cases.reading([item], 'note', 44, 1)


if __name__ == '__main__':
    main()
