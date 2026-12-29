"""Exercise only the offline child entry in an already built macOS app."""
from pathlib import Path
import subprocess
import sys
import unittest

EXE = Path(__file__).resolve().parents[1] / "native/target/debug/rillmark-native"


@unittest.skipUnless(sys.platform == "darwin", "macOS Dictionary Services only")
class MacDictionary(unittest.TestCase):
    def check(self, payload):
        result = subprocess.run(
            [EXE, "--local-definition-worker"], input=payload, capture_output=True,
            check=True, timeout=7)
        self.assertNotEqual(result.stdout, b"R", "the host did not allow the no-network profile")
        self.assertLessEqual(len(result.stdout), 4097)
        return result.stdout.decode("utf-8")

    def test_real_words_in_active_dictionaries(self):
        for term in ["keyboard", "上海", "apple"]:
            with self.subTest(term=term):
                reply = self.check(term.encode())
                if reply == "M":
                    self.skipTest("sample is not in this Mac's active local dictionaries")
                self.assertEqual(reply[:1], "T")
                self.assertGreater(len(reply.strip()), 1)
                # Never print dictionary entries, even during the integration test.
                print("found", term, len(reply[1:].encode("utf-16-le")) // 2, "UTF-16 units")

    def test_missing_and_invalid_input(self):
        self.assertEqual(self.check(b"xqyxxyzqgtt"), "M")
        for value in [b"", b"apple\nprivate", b"A" * 300, b"\xFF", b"file:///private"]:
            self.assertEqual(self.check(value), "I")


if __name__ == "__main__":
    unittest.main()
