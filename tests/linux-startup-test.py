"""Local fixture and receipt checks. No QEMU invocation, cross build or app launch."""
import hashlib
import io
import json
from pathlib import Path
import runpy
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch


HERE = Path(__file__).parent
evidence = SimpleNamespace(**runpy.run_path(str(HERE / "ubuntu-evidence.py")))
guest = evidence.base.guest
probe = guest.startup_probe


def fixture(mode="both", rounds=1, hidden=False):
    lines = ["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux", "RILLMARK_USER 1000"]
    for name in probe.MODES[mode]:
        lines.append(f"RILLMARK_INPUT {name} 104857600 {probe.digest(name)}")
    start = 10
    for index in range(1, rounds + 1):
        for name in probe.MODES[mode]:
            lines.append(f"RILLMARK_LAUNCH {index} {name}")
            lines.extend(f"rillmark {key} {i}.123" for i, key in enumerate(probe.NATIVE))
            reply = {"name": name, "large": True, "loaded": True}
            if hidden:
                lines.extend(["rillmark content-hidden 20.000", "rillmark occluded 2000.000"])
                reply.update(skipped="hidden")
            else:
                lines.extend(["rillmark content-visible 20.000", "rillmark blank-frame 21.100",
                              "rillmark file-frame 22.100"])
                reply.update(elapsed_ms=22.103, web_phases_ms={key: i for i, key in enumerate(probe.WEB)})
            lines.extend([json.dumps(reply), "RILLMARK_VMHWM 12 56440",
                          f"RILLMARK_REAL {start}.23 {start+3}.67 0",
                          f"RILLMARK_UNCHANGED {name} 104857600 {probe.digest(name)}"])
            start += 4
    return "\n".join([*lines, "RILLMARK_EXIT 0", "power off", ""])


class StartupTests(unittest.TestCase):
    def test_mac_compatible_blocks_and_incremental_digests(self):
        expected = ["2ae7cdb74043df850ab69ec3ea8750afc3ad129b4107d02828b77d256fe1ee64",
                    "12f1045e4397723d6d38399310a0068dcaafcc3bd20cf6455bd713837b91e4a7"]
        self.assertEqual([probe.digest(name) for name in probe.MODES["both"]], expected)
        with tempfile.TemporaryDirectory() as d:
            target = Path(d) / probe.SINGLE
            runpy.run_path(str(HERE / "startup_probe.py"))["single_line"](target, 1)
            self.assertEqual(target.read_bytes(), probe.block(probe.SINGLE))
        self.assertNotIn(b"\n", probe.block(probe.SINGLE))
        self.assertIn(b"\n\n", probe.block(probe.PARAGRAPHS))
        for name in probe.ROWS:
            self.assertEqual(len(probe.block(name)), 1048576)
            probe.block(name).decode()

    def test_disposable_uid_only_and_linux_shell_syntax(self):
        source = probe.script("both", 2)
        subprocess.run(["sh", "-n"], input=source, text=True, check=True)
        for token in ('/proc/$pid/status', 'test "$(id -u)" = 1000', "VmHWM:", "sleep 0.05",
                      'wait "$pid"', 'dbus-run-session -- /bin/sh /probe', 'cat "$@"',
                      'test -S /tmp/.X11-unix/X99', 'RILLMARK_UNCHANGED', '--measure-startup'):
            self.assertIn(token, source)
        self.assertNotIn("drop_caches", source)
        self.assertIn("timeout -k 5 120 /usr/bin/rillmark", source)
        self.assertIn('echo RILLMARK_EXIT "$result"', guest.INIT)
        self.assertIn("if [ -d /startup ]; then sleep 1; fi", guest.INIT)
        for mode, rounds in (("none", 1), ("both", 0), ("both", 4), ("single", True)):
            with self.assertRaises(ValueError):
                probe.spec(mode, rounds)

    def test_invalid_cli_combinations_stop_before_package_access(self):
        with tempfile.TemporaryDirectory() as d:
            for flags in (["--startup", "bogus"], ["--startup-rounds", "2"],
                          ["--startup", "--startup-rounds", "0"], ["--startup", "--large"],
                          ["--startup", "--base"], ["--startup", "--fetch"],
                          ["--startup", "--dpkg"], ["--startup", "--math-tools", "fake"]):
                argv = ["linux-guest", d+"/cache", d+"/work", "arm64", "--deb", "fake", *flags]
                with self.subTest(flags=flags), patch.object(guest.sys, "argv", argv), \
                        patch.object(guest.sys, "stderr", io.StringIO()), self.assertRaises(SystemExit):
                    guest.main()
            self.assertEqual(list(Path(d).iterdir()), [])

    def test_proc_reader_ignores_pre_exec_shell_and_stops_on_pid_reuse(self):
        # Execute the observer in isolation with fake status files. This
        # does not read /proc, launch any app or create an X11 session.
        body = probe.SCRIPT.read_text().split("watch_editor() {", 1)[1].split("\n}", 1)[0]
        body = body.replace("/proc/$pid/status", "status.$step").replace("/proc/uptime", "uptime")
        self.assertNotIn("/proc", body)
        source = 'set -eu\nstep=0 owner=12 start=1.00\nsleep() { step=$((step+1)); }\n' + body
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "uptime").write_text("22.37 1.20\n")
            (Path(d) / "frame.log").write_text("rillmark webview 0.123\nrillmark ready 200.123\n")
            for i, (name, ppid, rss) in enumerate([("sh", 12, 60600), ("rillmark", 12, 15000),
                                                  ("rillmark", 12, 40000), ("rillmark", 44, 50500)]):
                (Path(d) / f"status.{i}").write_text(
                    f"Name:\t{name}\nState:\tS (sleeping)\nPPid:\t{ppid}\nVmHWM:\t  {rss} kB\n")
            output = subprocess.run(["sh"], cwd=d, input=source, capture_output=True,
                                    text=True, timeout=2, check=True)
            self.assertEqual(output.stdout.strip(), "RILLMARK_VMHWM 2 40000")
            self.assertIn("last=rillmark ready 200.123", output.stderr)
            self.assertNotIn("webview", output.stderr)

    def test_first_then_reused_processes_and_kib_to_bytes(self):
        reports = probe.report(fixture("both", 2), "both", 2, "tcg")
        self.assertEqual([row["first_launch"] for row in reports], [True, False, False, False])
        self.assertEqual([row["round"] for row in reports], [1, 1, 2, 2])
        self.assertEqual([row["name"] for row in reports], [probe.PARAGRAPHS, probe.SINGLE]*2)
        self.assertEqual(reports[0]["host_sampled_hwm_bytes"], 56440*1024)
        self.assertEqual(reports[0]["process_ms"], 3440)
        self.assertEqual(reports[0]["phases_ms"]["file-frame"], 22.1)
        self.assertTrue(all(r["visible"] and r["acceleration"] == "tcg" for r in reports))
        one = probe.report(fixture("single"), "single", 1, "hvf")[0]
        self.assertTrue(one["first_launch"])
        self.assertEqual(one["name"], probe.SINGLE)

    def test_offline_page_request_and_ipc_markers_are_paired_and_ordered(self):
        for hidden in (False, True):
            src = fixture("single", hidden=hidden)
            for at in ("3.850", "4.321"):
                before = "webview" if at < "4" else "ready"
                serial = src.replace("rillmark "+before, "rillmark editor-request "+at+"\nrillmark "+before)
                paired = serial.replace("rillmark ready ", "rillmark ready-ipc 4.999\nrillmark ready ")
                row = probe.report(paired, "single", 1, "hvf")[0]
                self.assertEqual(row["visible"], not hidden)
                if not hidden:
                    self.assertEqual(row["phases_ms"]["editor-request"], float(at))
                    self.assertEqual(row["phases_ms"]["ready-ipc"], 4.999)
                for bad in (serial, paired.replace("4.999", "5.999"),
                            paired.replace("editor-request", "ready-ipc"),
                            paired.replace("editor-request "+at, "editor-request 0.111")):
                    with self.assertRaises(ValueError):
                        probe.report(bad, "single", 1, "hvf")

    def test_hidden_has_no_timing_even_if_the_process_exits_cleanly(self):
        serial = fixture("single", hidden=True)
        result = probe.report(serial, "single", 1, "hvf")[0]
        self.assertEqual(result["skipped"], "hidden")
        self.assertFalse(result["visible"])
        self.assertFalse(any(key.endswith(("_ms", "_bytes")) for key in result))
        for altered in (serial.replace("occluded", "file-frame"),
                        serial.replace('"skipped"', '"elapsed_ms": 2000, "skipped"'),
                        serial.replace("rillmark occluded 2000.000", "")):
            with self.assertRaises(ValueError):
                probe.report(altered, "single", 1, "hvf")

    def test_reject_partial_duplicate_mistimed_or_mismatched_records(self):
        serial = fixture()
        for old, new in [
            ("RILLMARK_USER 1000", "RILLMARK_USER 0"), ("RILLMARK_LAUNCH 1", "RILLMARK_LAUNCH 2"),
            ("rillmark ready", "rillmark session"), ("rillmark window 3.123", "rillmark window 9.123"),
            ("content-visible", "content-hidden"), ("file-frame", "blank-frame"),
            ('"loaded": true', '"loaded": false'), ('"large": true', '"large": true, "large": true'),
            ('"hooks": 9', '"hooks": 7'), ('"hooks": 9', '"hooks": NaN'),
            ('"elapsed_ms": 22.103', '"elapsed_ms": 20'), ('"name": "100MiB.md"', '"name": "old.md"'),
            ("VMHWM 12 56440", "VMHWM 0 56440"), ("VMHWM 12 56440", "VMHWM 2 0"),
            ("10.23 13.67 0", "10.23 10.24 0"), ("10.23 13.67 0", "10.23 13.67 1"),
            ("14.23", "13.00"), ("104857600", "104857599"),
            (probe.digest(probe.SINGLE), probe.digest(probe.PARAGRAPHS)),
            ("RILLMARK_UNCHANGED", "MISSING"), ("RILLMARK_EXIT 0", "RILLMARK_EXIT 1"),
        ]:
            with self.subTest(old=old), self.assertRaises(ValueError):
                probe.report(serial.replace(old, new), "both", 1, "hvf")

    def test_mock_deb_image_and_replay_bind_script_and_order(self):
        application = runpy.run_path(str(HERE / "ubuntu-base-test.py"))["FullGuest"].application
        with tempfile.TemporaryDirectory() as d, patch("builtins.print"):
            root = Path(d)
            deb = root / "Rillmark-Ubuntu-24.04-arm64.deb"
            deb.write_bytes(application("arm64", "0.19.0"))
            (root / "index.html").write_bytes(b"test binary")
            args = SimpleNamespace(startup="single", startup_rounds=1, arch="arm64",
                                   deb=deb, large=False, base=False, hvf=True)
            package = guest.build(root, [], args)
            image = (root / "initrd.cpio").read_bytes()
            self.assertIn(b"startup/100MiB-single-line.md.block", image)
            self.assertNotIn(b"startup/100MiB.md.block", image)
            self.assertLess(len(image), 2 << 20)
            for hidden in (False, True):
                raw = fixture("single", hidden=hidden)
                (root / "serial.log").write_text(raw)
                data = {"architecture": "arm64", "uid": 1000, "exit": 0, "kernel": guest.KERNEL,
                        "acceleration": "hvf", "package": package, "documents": guest.validate(raw, args),
                        "serial_sha256": hashlib.sha256(raw.encode()).hexdigest()}
                target = root / "result.json"
                target.write_text(json.dumps(data))
                if hidden:
                    with self.assertRaisesRegex(ValueError, "Hidden"):
                        evidence.verify(root, "arm64", "startup", root)
                report = evidence.verify(root, "arm64", "startup", root, allow_hidden=hidden)
                self.assertIs(report["documents"][0]["visible"], not hidden)
                data["package"]["startup"]["rounds"] = 2
                target.write_text(json.dumps(data))
                with self.assertRaisesRegex(ValueError, "startup plan"):
                    evidence.verify(root, "arm64", "startup", root, allow_hidden=hidden)
                data["package"]["startup"]["rounds"] = 1


if __name__ == "__main__":
    unittest.main()
