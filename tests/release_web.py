import runpy
import unittest
import base64
import zlib

web = runpy.run_path('tools/release_web.py')


class ReleaseWeb(unittest.TestCase):
    def test_standalone_grid_uses_the_packaged_core(self):
        wasm = b'\0asm\x01\0\0\0test'
        page = b"const bytes = readModule('" + base64.b64encode(wasm) + b"');"
        self.assertEqual(web['embedded'](page), wasm)
        for bad in (b'', page.replace(b'AGFz', b'bm90')):
            with self.assertRaises(ValueError):
                web['embedded'](bad)

    def test_extracts_compressed_module_and_rejects_wrong_lengths_or_corruption(self):
        wasm = b'\0asm\x01\0\0\0' + b'exact editor' * 100
        def pack(data, size=len(wasm)):
            return (b"const bytes = readModule('" + base64.b64encode(data) +
                    b"');return await unpackModule(bytes," + str(size).encode() + b");")
        compressed = zlib.compress(wasm, 9)
        self.assertEqual(web['embedded'](pack(compressed)), wasm)
        for bad in (pack(compressed[:-1]), pack(compressed + b'junk'), pack(b'bad'),
                    pack(compressed, len(wasm) + 1), pack(compressed, len(wasm) - 1),
                    pack(compressed, 1 << 25)):
            with self.assertRaises(ValueError):
                web['embedded'](bad)

    def test_about_version_belongs_to_selected_manifest(self):
        page = b'<meta name="application-version" content="0.15.0">'
        manifest = b'[package]\nname = "rillmark"\nversion = "0.15.0"\n'
        web['verify_version'](page, manifest)
        web['verify_version'](b'legacy', manifest)
        for bad in (b'0.14.0', b'__RILLMARK_VERSION__', b''):
            with self.assertRaisesRegex(ValueError, 'About version'):
                web['verify_version'](page.replace(b'0.15.0', bad), manifest)

    def test_wrong_build_rejected_before_staging(self):
        with self.assertRaisesRegex(ValueError, 'does not match'):
            web['stage']('HEAD', '0'*64)


if __name__ == '__main__':
    unittest.main()
