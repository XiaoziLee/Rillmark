"""No browser, system measurement or Swift compiler required."""
from copy import deepcopy
from pathlib import Path
from runpy import run_path
import unittest


HERE = Path(__file__).resolve().parent
checked_runs = run_path(str(HERE / "status-format.py"))["checked_runs"]


class PairingTest(unittest.TestCase):
    def setUp(self):
        # Deterministic clocks preserve the paired design without machine traces.
        marks = ("start", "connected", "S0", "S8", "forceLayout", "receive", "laidOut", "active", "input")
        self.initial = {"series": []}
        for batch in range(2):
            runs = []
            for trial in range(3):
                for size, count in (("small", 40), ("dense", 1048568)):
                    order = "AB" if (batch + trial + (size == "dense")) % 2 == 0 else "BA"
                    for version in order:
                        runs.append(dict(size=size, bytes=count, round=trial, version=version,
                                         hidden=True, clock=dict(zip(marks, range(len(marks))))))
            self.initial["series"].append({"runs": runs})
        self.dense = deepcopy(self.initial)
        self.dense["flow"] = ["old", "new"]
        for batch in self.dense["series"]:
            for run in batch["runs"]:
                synthetic = (2 if run["version"] == "A" else 1) if run["size"] == "dense" else 0
                run["clock"].update(rangeCalls=synthetic, rangeMs=0)

    def test_original_and_instrumented_pairs(self):
        for sample in (self.initial, self.dense):
            self.assertEqual(len(checked_runs(sample)), 24)

    def test_first_64k_windows_need_both_sizes_and_real_range_scans(self):
        batch = deepcopy(self.dense)
        batch["paged"] = True
        for series in batch["series"]:
            for item in series["runs"]:
                item["size"] = "page-line" if item["size"] == "dense" else "page-rows"
                item["bytes"] = 65536
                item["clock"]["rangeCalls"] = 2 if item["version"] == "A" else 1
        self.assertEqual(len(checked_runs(batch)), 24)
        run = batch["series"][0]["runs"][1]
        for field, wrong in [("bytes", 65535), ("size", "dense")]:
            before, run[field] = run[field], wrong
            with self.assertRaises(ValueError):
                checked_runs(batch)
            run[field] = before
        run["clock"]["rangeCalls"] = 0
        with self.assertRaisesRegex(ValueError, "range-plan"):
            checked_runs(batch)
        del batch["flow"]
        with self.assertRaisesRegex(ValueError, "instrumentation"):
            checked_runs(batch)

    def test_missing_and_out_of_order_pairs(self):
        runs = self.dense["series"][1]["runs"]
        runs[0], runs[1] = runs[1], runs[0]
        with self.assertRaisesRegex(ValueError, "pairing"):
            checked_runs(self.dense)
        runs.pop()
        with self.assertRaisesRegex(ValueError, "batches"):
            checked_runs(self.dense)

    def test_reject_mixed_windows_sizes_and_bad_timing(self):
        sample = self.dense["series"][0]["runs"][2]
        for fields in ({"hidden": False}, {"bytes": 40}):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                sample.update(fields)
                checked_runs(self.dense)
            sample.update(hidden=True, bytes=1048568)
        clock = sample["clock"]
        for key, value in [("active", -1), ("input", float("nan")), ("rangeCalls", 0),
                           ("rangeCalls", 1.5), ("rangeMs", float("inf")), ("rangeMs", -1)]:
            old = clock[key]
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                clock[key] = value
                checked_runs(self.dense)
            clock[key] = old


if __name__ == "__main__":
    unittest.main()
