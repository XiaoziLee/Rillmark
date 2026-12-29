import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import notices


class Notices(unittest.TestCase):
    def test_copies_nested_files_and_fails_closed_on_missing_license(self):
        with TemporaryDirectory() as directory:
            path = Path(directory)
            package = dict(manifest_path=path / "Cargo.toml", name="demo", version="1")
            (path / ".cargo_vcs_info.json").write_text(json.dumps({"git": {"sha1": "new"}}))
            with self.assertRaisesRegex(ValueError, "No packaged license for demo"):
                list(notices.documents(package))
            (path / "licenses").mkdir()
            (path / "licenses/MIT").write_text("test")
            (path / "NOTICE").write_text("attribution")
            self.assertEqual(dict(notices.documents(package)), {"NOTICE": "attribution", "licenses/MIT": "test"})

    def test_distinct_sources_share_identical_text(self):
        packages = [({"name": key, "version": "1", "license": "MIT"}, {"target"}) for key in ("a", "b")]
        with (patch.object(notices, "crates", return_value=packages),
              patch.object(notices, "documents", return_value=[("LICENSE", "common text")]),
              patch.object(notices, "standard_library", return_value=[])):
            result = notices.collect()
        self.assertEqual(result.count("common text"), 1)
        refs = re.findall(r"^  \[(\d+)\] LICENSE$", result, re.MULTILINE)
        self.assertEqual(len(refs), 2)
        self.assertEqual(refs[0], refs[1])
        self.assertIn(f"[{refs[0]}]\ncommon text", result)

    def test_actual_manifests_and_redistributed_components(self):
        result = notices.collect()
        for package in ("wry", "webview2-com-sys", "objc2", "gtk", "math-core", "pulldown-cmark", "miniz_oxide", "adler2"):
            self.assertIn(f"https://crates.io/crates/{package}/", result)
        self.assertIn("WebView2Loader.dll https://www.nuget.org/", result)
        self.assertIn("Copyright notices for The Rust Standard Library", result)
        self.assertNotIn(str(Path.home()), result)


if __name__ == "__main__":
    unittest.main()
