import json
import unittest
from wheel_receipt import expected, verify


class WheelTest(unittest.TestCase):
    def setUp(self):
        # Fixed byte digests for synthetic scroll positions, independent of local logs.
        entries = [
            ("chromium", [210, 407, 138], "296a79ada5c4e8f78849f987e6b5d1083deeb96c8df970843ea870fe6cb735a6"),
            ("webkit", [217, 412, 136], "6293ca7ec1a4282a0a1a76a72fc76de7335d3466fd5d17b29145589887458e05"),
            ("firefox", [213, 407, 138], "5f9d209d9507dac891dbc8529352094e036b0c304ff481f84ee85853f1f1b8cb"),
        ]
        self.log = ""
        for engine, rows, digest in entries:
            event = dict(steps=300, rows=rows, bytes=3276801, sha256=digest)
            self.log += engine + "\n" + json.dumps(event, separators=(",", ":")) + "\n"

    def test_movement_changes_digest_not_byte_count(self):
        a, b = expected([210, 407, 138]), expected([213, 407, 138])
        self.assertEqual(a[0], 3276801)
        self.assertEqual(a[0], b[0])
        self.assertNotEqual(a[1], b[1])
        self.assertEqual(verify(self.log.splitlines())["firefox"], [213, 407, 138])

    def test_missing_duplicate_and_swapped_landings_fail(self):
        for invalid in (self.log.replace("213,407", "210,407"),
                        self.log.replace("3276801", "3276800"),
                        self.log.replace("firefox", ""), self.log * 2):
            with self.assertRaises(ValueError):
                verify(invalid.splitlines())

    def test_invalid_trajectories(self):
        for rows in ([210, 407, True], [210, 407], [213, 405, 138], [500, 450, 90], [211, 420, 188]):
            with self.assertRaises(ValueError):
                expected(rows)


if __name__ == "__main__":
    unittest.main()
