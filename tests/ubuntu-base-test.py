"""Host-only checks. Never connect, invoke apt, boot a guest or extract to disk."""
import hashlib
import io
from pathlib import Path
import runpy
import subprocess
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

base = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name("ubuntu-base.py"))))


def status(arch="arm64"):
    return "".join(f"Package: {name}\nStatus: install ok installed\nVersion: 1\n"
                   f"Architecture: {arch}\n\n" for name in ("apt", "dpkg", "libc6", "base-files"))


class BaseImage(unittest.TestCase):
    def test_only_unique_archive_providers_are_selected_for_typelibs(self):
        virtual = "libgirepository-1.0-1-with-libffi8"
        db = {"python3-gi": {"Package": "python3-gi", "Depends": virtual+" (>= 1.64.0)"},
              "library": {"Package": "library", "Provides": "other, "+virtual+" (= 1.80.1)"}}
        self.assertEqual([pkg["Package"] for pkg in base.select(db, {}, {}, ["python3-gi"])],
                         ["library", "python3-gi"])
        db["alternative"] = {"Package": "alternative", "Provides": virtual}
        with self.assertRaisesRegex(ValueError, "provider"):
            base.select(db, {}, {}, ["python3-gi"])

    def test_signed_list_matches_one_exact_archive(self):
        image = "ubuntu-base-24.04.5-base-arm64.tar.gz"
        entry = "a"*64 + " *" + image + "\n"
        self.assertEqual(base.checksum(entry, image), "a"*64)
        for invalid in (entry*2, entry.replace("arm64", "amd64"),
                        entry.replace(".", "_"), entry[:63]+entry[64:]):
            with self.assertRaises(ValueError):
                base.checksum(invalid, image)

    def test_existing_package_state_and_architecture_are_required(self):
        good = status()
        self.assertEqual(base.status_packages(good, "arm64")["apt"], "1")
        for invalid in (good.replace("installed", "unpacked"), status("amd64"),
                        good.replace("dpkg", "not-dpkg"),
                        good + good.replace("apt", "rillmark")):
            with self.assertRaises(ValueError):
                base.status_packages(invalid, "arm64")

    def test_gcc_pins_upgrade_as_a_unit_and_never_downgrade(self):
        family = ["gcc-14-base", "libgcc-s1", "libstdc++6", "libatomic1"]
        old, new = "14.2.0-4ubuntu2~24.04.1", "14.2.0-4ubuntu2~24.04.2"
        packages = {name: old for name in family[:3]}
        updates = {name: {"Package": name, "Version": new} for name in family}
        self.assertEqual(base.gcc_transition(packages, updates), family)
        for broken in ({}, {"Version": "12"}, {"Version": old}):
            with self.assertRaises(ValueError):
                base.gcc_transition(packages, {**updates, "libgcc-s1": broken})
        with self.assertRaises(ValueError):
            base.gcc_transition({k: "14.2.0-4ubuntu2~24.04.3" for k in packages}, updates)

    def test_predepends_t64_abi_providers_and_exact_updates(self):
        db = {p: {"Package": p} for p in ("app", "libglib2.0-0t64", "dbus-x11", "ncurses")}
        db["app"].update({"Pre-Depends": "libglib2.0-0 (>= 1), perlapi-5.38.2",
                          "Depends": "ncurses, dbus-session-bus, libc6 (>= 2.39)"})
        db["ncurses"]["Depends"] = "libtinfo6 (= 1)"
        current, providers = {"libtinfo6": "2", "libc6": "2.39"}, {"perlapi-5.38.2"}
        updates = {"ncurses": {"Package": "ncurses", "Version": "2", "Depends": "libtinfo6 (= 2)"}}
        with patch("builtins.print"):
            selected = base.select(db, current, updates, ["app"], providers)
        self.assertEqual({p["Package"] for p in selected}, set(db))
        self.assertIn(updates["ncurses"], selected)
        with self.assertRaisesRegex(ValueError, "compatible"):
            base.select(db, current, {}, ["app"], providers)
        with self.assertRaisesRegex(ValueError, "provider"):
            base.select(db, current, updates, ["app"])

    def test_noble_root_files_checked_without_running_or_extracting_programs(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for release in ("noble", "jammy"):
                image = root / "base.tar.gz"
                with tarfile.open(image, "w:gz") as tar:
                    for name, content in [("./usr/lib/os-release", f"VERSION_CODENAME={release}\n"),
                                          ("var/lib/dpkg/status", status()), ("usr/bin/apt", "test")]:
                        info = tarfile.TarInfo(name)
                        info.size = len(content.encode())
                        tar.addfile(info, io.BytesIO(content.encode()))
                if release == "noble":
                    self.assertEqual(len(base.installed(image, "arm64")), 4)
                else:
                    with self.assertRaisesRegex(ValueError, "Noble"):
                        base.installed(image, "arm64")
                self.assertEqual(list(root.iterdir()), [image])


class FullGuest(unittest.TestCase):
    def test_drop_requires_dialog_recovery_intact_utf8_payload_and_undo(self):
        script = (base.SCRIPTS / "ubuntu-drag.sh").read_text()
        subprocess.run(["sh", "-n"], input=script, text=True, check=True)
        for name in ("wl_data_device", "start_drag", "text/uri-list", "receive", "drop", "key Escape",
                     "matches after-cancel expected", "matches '插图 1.png'", "matches '导入 1.rtf'"):
            self.assertIn(name, script)
        transfer = ('wl_data_device@4.enter(20, wl_surface@6, 8, 2, wl_data_offer@8)',
                    'wl_data_source@2.send("text/uri-list", fd 1)', 'wl_data_source@2.dnd_finished()',
                    'wl_data_device@4.enter(22, wl_surface@6, 1, 2, wl_data_offer@7)',
                    'wl_data_offer@7.receive("text/uri-list", fd 3)', 'wl_data_device@4.drop()',
                    'wl_data_offer@7.finish()')
        trace = ["RILLMARK_EDIT_EXIT_OK"]
        for scale in (1, 2):
            seed = base.scroll_sample(scale)
            saved = seed + f" / 剪贴板 {scale}".encode()
            fragment = "![插图 1](data:image/png;base64,".encode() + base.PNG + b")"
            inserted = saved[:7] + fragment + saved[7:]
            prior = hashlib.sha256(saved).hexdigest()
            trace.extend((f"RILLMARK_WAYLAND_XDG {scale}", f"RILLMARK_WAYLAND_SCALE {scale}",
                          f"RILLMARK_WAYLAND_PIXELS {scale} 212",
                          f"RILLMARK_WAYLAND_COPY {scale} {hashlib.sha256(seed).hexdigest()}",
                          f"RILLMARK_WAYLAND_PASTE {scale} {prior}",
                          *transfer, f"RILLMARK_WAYLAND_RTF {scale} 238 217 236",
                          *transfer, f"RILLMARK_WAYLAND_PNG {scale} 7 {hashlib.sha256(inserted).hexdigest()}",
                          f"RILLMARK_WAYLAND_RESTORED {scale} {prior}"))
        trace.append("RILLMARK_BASE_REMOVED_OK")
        log = "\n".join(trace)
        self.assertEqual(base.wayland_checks(log, drag=True), [s for s in trace[1:-1] if s not in transfer])
        with self.assertRaises(RuntimeError):
            base.wayland_checks(log)
        for before, after in [("RTF 1 238 217 236", "RTF 1 238 237 236"),
                              ("@2.dnd_finished()", "@3.dnd_finished()"),
                              ("@7.receive", "@6.receive"), ("@4.drop()", ""),
                              ("RTF 2 238 217 236", "RTF 2 238 217 217"),
                              ("PNG 1 7 ", "PNG 1 8 "), ("PNG 2 7 ", "PNG 2 0 "),
                              ("PNG 2 7 ", "PNG 2 7 b"), ("RESTORED 1", "WRONG 1")]:
            with self.subTest(change=after), self.assertRaises(RuntimeError):
                base.wayland_checks(log.replace(before, after), drag=True)

    def test_composition_requires_preedit_commit_and_an_exact_undo_at_each_scale(self):
        script = (base.SCRIPTS / "ubuntu-ibus.sh").read_text()
        subprocess.run(["sh", "-n"], input=script, text=True, check=True)
        self.assertIn("org.freedesktop.IBus.SetGlobalEngine", script)
        self.assertIn('test "$selected" = libpinyin', script)
        self.assertIn("ibus-memconf", script)
        self.assertIn('enable-cloud-input)" = false', script)
        self.assertIn("for letter in n i h a o", script)
        self.assertIn("UpdatePreeditText", script)
        self.assertIn("CommitText", script)
        self.assertIn("key ctrl+z", script)
        trace = ["RILLMARK_EDIT_EXIT_OK"]
        for scale in (1, 2):
            seed = base.scroll_sample(scale)
            saved = seed + f" / 剪贴板 {scale}".encode()
            trace.extend((f"RILLMARK_WAYLAND_XDG {scale}", f"RILLMARK_WAYLAND_SCALE {scale}",
                          f"RILLMARK_WAYLAND_PIXELS {scale} 212"))
            for key, value in (("COPY", seed), ("PASTE", saved), ("COMMIT", saved+"你好".encode()),
                               ("UNDO", saved)):
                if key == "COMMIT":
                    trace.append(f"RILLMARK_WAYLAND_PREEDIT {scale} 5 5")
                trace.append(f"RILLMARK_WAYLAND_{key} {scale} {hashlib.sha256(value).hexdigest()}")
        trace.append("RILLMARK_BASE_REMOVED_OK")
        self.assertEqual(base.wayland_checks("\n".join(trace), ibus=True), trace[1:-1])
        for partial in ("4 5", "5 0", "0 0"):
            with self.assertRaises(RuntimeError):
                base.wayland_checks("\n".join(trace).replace("PREEDIT 2 5 5", "PREEDIT 2 " + partial),
                                    ibus=True)
        with self.assertRaises(RuntimeError):
            base.wayland_checks("\n".join(trace))
        for i, marker in enumerate(trace):
            if any(stage in marker for stage in ("PREEDIT", "COMMIT", "UNDO")):
                for replacement in ("", marker[:-1]+"x"):
                    with self.subTest(marker=marker), self.assertRaises(RuntimeError):
                        base.wayland_checks("\n".join(trace[:i]+[replacement]+trace[i+1:]), ibus=True)

    def test_wayland_requires_each_native_output_and_both_clipboard_directions(self):
        trace = ["RILLMARK_EDIT_EXIT_OK"]
        for scale in (1, 2):
            trace.extend(f"RILLMARK_WAYLAND_{key} {scale}" for key in ("XDG", "SCALE"))
            trace.append(f"RILLMARK_WAYLAND_PIXELS {scale} 135")
            seed = base.scroll_sample(scale).decode()
            self.assertEqual(seed.splitlines()[0], f"Sample 中文 {scale}")
            self.assertEqual(len(set(seed.splitlines())), 129)
            self.assertFalse(seed.endswith("\n"))
            for key, value in (("COPY", seed), ("PASTE", seed + f" / 剪贴板 {scale}")):
                trace.append(f"RILLMARK_WAYLAND_{key} {scale} {hashlib.sha256(value.encode()).hexdigest()}")
        trace.append("RILLMARK_BASE_REMOVED_OK")
        self.assertEqual(base.wayland_checks("\n".join(trace)), trace[1:-1])
        for i in range(len(trace)):
            for broken in (trace[:i]+trace[i+1:], trace[:i]+[trace[i]]+trace[i:]):
                with self.subTest(broken=broken), self.assertRaises(RuntimeError):
                    base.wayland_checks("\n".join(broken))
        swapped = trace[:]
        swapped[2], swapped[3] = swapped[3], swapped[2]
        with self.assertRaises(RuntimeError):
            base.wayland_checks("\n".join(swapped))
        with self.assertRaises(RuntimeError):
            base.wayland_checks("\n".join(trace).replace(trace[4], trace[4][:-1]))
        for invalid in ("0", "100", "8881"):
            with self.assertRaises(RuntimeError):
                base.wayland_checks("\n".join(trace).replace("PIXELS 1 135", "PIXELS 1 "+invalid))

    def test_weston_is_the_only_client_of_xvfb_with_an_editor_surface(self):
        script = (base.SCRIPTS / "ubuntu-wayland.sh").read_text()
        subprocess.run(["sh", "-n"], input=script, text=True, check=True)
        self.assertIn('test -f /rillmark-edit-guest', script)
        self.assertIn('test "$(id -u)" = 1000', script)
        self.assertIn("unset DISPLAY", script)
        self.assertIn("Xvfb :98 -nolisten tcp", script)
        self.assertIn("DISPLAY=:98 weston --backend=x11", script)
        self.assertIn("GDK_BACKEND=wayland", script)
        self.assertIn("xdg_toplevel", script)
        self.assertIn("set_buffer_scale", script)
        self.assertNotIn("--xwayland", script)
        self.assertIn("weston", base.WAYLAND)
        self.assertNotIn("weston", base.guest.DESKTOP)
        flags = SimpleNamespace(arch="arm64", hvf=True, base=False)
        original = base.command(flags, {})
        extended = base.command(flags, {"wayland": True})
        self.assertEqual(original[original.index("-m")+1], "2304")
        self.assertEqual(extended[extended.index("-m")+1], "3072")
        self.assertEqual(extended[extended.index("-nic")+1], "none")
        self.assertEqual(base.command(flags, {}), original)

    def test_real_install_is_offline_and_editing_is_unprivileged(self):
        scripts = {f: (base.SCRIPTS / f"ubuntu-base-{f}.sh").read_text()
                   for f in ("init", "install", "editor")}
        for script in scripts.values():
            subprocess.run(["sh", "-n"], input=script, text=True, check=True)
            for invalid in ("--force", "--allow-unauthenticated", "--allow-downgrades",
                            "trusted=yes", "apt-get update", "curl ", "wget "):
                self.assertNotIn(invalid, script)
        self.assertIn("chroot /noble", scripts["init"])
        self.assertIn("Dir::Etc::sourcelist=/inputs/empty.list", scripts["install"])
        self.assertIn("Dir::Etc::sourceparts=/inputs/empty-sources", scripts["install"])
        self.assertIn("offline_apt install /inputs/pool/*.deb", scripts["install"])
        command = base.guest.qemu_command(SimpleNamespace(arch="arm64", hvf=True, base=False))
        self.assertEqual(command[command.index("-nic")+1], "none")
        self.assertIn("dpkg --audit", scripts["install"])
        self.assertIn('dpkg -i "$prefix.deb"', scripts["install"])
        self.assertIn("install ok installed", scripts["install"])
        self.assertIn("dpkg --remove rillmark", scripts["install"])
        self.assertIn("setpriv --reuid=probe", scripts["install"])
        self.assertIn("if [ ! -s /etc/machine-id ]; then", scripts["install"])
        self.assertIn("dbus-uuidgen >/etc/machine-id", scripts["install"])
        self.assertIn('test "$(id -u)" = 1000', scripts["editor"])
        self.assertIn("Xvfb :99 -nolisten tcp", scripts["editor"])
        self.assertIn("dbus-run-session -- /inputs/editor-test", scripts["editor"])

    def test_extra_wayland_probe_and_samples_require_explicit_opt_in(self):
        for enabled, drag in ((False, False), (True, False), (True, True)):
            with tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                archive = root / "image"
                archive.write_bytes(b"base fixture")
                deb = root / "current.deb"
                deb.write_bytes(self.application("arm64", "0.19.0"))
                emoji = enabled and not drag
                args = SimpleNamespace(arch="arm64", deb=deb, upgrade_from=None, wayland=enabled,
                                       drag=drag, emoji=emoji)
                with patch.object(base.guest, "edit_driver", return_value=archive), \
                        patch.dict(base.build.__globals__, drag_source=lambda folder, options: b"GTK fixture"):
                    info = base.build(root, archive, [], [], args)
                payload = (root / "initrd.cpio").read_bytes()
                self.assertEqual(bool(info.get("emoji")), emoji)
                self.assertEqual(b"inputs/emoji.md\0" in payload, emoji)
                self.assertEqual(b"".join(base.guest.emoji_sample()) in payload, emoji)
                self.assertEqual(bool(info.get("drag")), drag)
                self.assertEqual(b"GTK fixture" in payload, drag)
                self.assertEqual(b"inputs/drop.rtf\0" in payload, drag)
                self.assertEqual(b"inputs/drop.png\0" in payload, drag)
                self.assertEqual(bool(info.get("wayland")), enabled)
                self.assertEqual((base.SCRIPTS / "ubuntu-wayland.sh").read_bytes() in payload, enabled)
                for scale in (1, 2):
                    self.assertEqual(base.scroll_sample(scale) in payload, enabled)

    def test_only_ordinary_notices_can_be_filtered_by_the_original_image_policy(self):
        script = (base.SCRIPTS / "ubuntu-base-install.sh").read_text()
        self.assertIn('[ "$path" = /usr/share/doc/rillmark/THIRD-PARTY-NOTICES.txt ]', script)
        self.assertIn("grep -Fxq 'path-exclude=/usr/share/doc/*' /etc/dpkg/dpkg.cfg.d/excludes", script)
        self.assertIn("sha256sum -c /inputs/required.sha256 /inputs/keep.sha256", script)
        self.assertEqual(base.doc_filters("", True), [])
        old, new = "RILLMARK_DOC_FILTER previous\n", "RILLMARK_DOC_FILTER release\n"
        self.assertEqual(base.doc_filters(new, False), ["release"])
        self.assertEqual(base.doc_filters(old + new, True), ["previous", "release"])
        for output in (new + new, old, "RILLMARK_DOC_FILTER copyright"):
            with self.assertRaises(RuntimeError):
                base.doc_filters(output, False)

    @staticmethod
    def application(arch, version):
        source = runpy.run_path(str(Path(__file__).with_name("linux-package.py")))
        member, compress = source["ar_member"], source["compress"]
        control = f"Package: rillmark\nArchitecture: {arch}\nVersion: {version}\n".encode()
        data = {name: (mode, b"test binary") for name, mode in base.guest.DPKG_FILES.items()}
        if version == "0.19.0":
            data["usr/share/doc/rillmark/copyright"] = (0o644, b"test binary")
        return (b"!<arch>\n" + member("debian-binary", b"2.0\n") +
                member("control.tar.gz", compress({"control": (0o644, control)})) +
                member("data.tar.gz", compress(data)))

    def test_only_explicitly_selected_architecture_and_increasing_versions(self):
        for old, new, arch, valid in [(None, "0.18.1", "arm64", True),
                                      ("0.18.1", "0.19.0", "arm64", True),
                                      ("0.18.0", "0.18.1", "arm64", True),
                                      ("0.18.1", "0.18.0", "arm64", False),
                                      ("0.18.1", "0.18.1", "arm64", False),
                                      ("0.18.1", "0.18.2", "amd64", False)]:
            with self.subTest(old=old, new=new, arch=arch), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                archive = root / "base.tar.gz"
                archive.write_bytes(b"base fixture")
                deb = root / "current.deb"
                deb.write_bytes(self.application(arch, new))
                prev = None
                if old:
                    prev = root / "older.deb"
                    prev.write_bytes(self.application(arch, old))
                args = SimpleNamespace(arch="arm64", deb=deb, upgrade_from=prev)
                with patch.object(base.guest, "edit_driver", return_value=archive):
                    if not valid:
                        with self.assertRaises(ValueError):
                            base.build(root, archive, [], [], args)
                        continue
                    info = base.build(root, archive, [], [], args)
                image = (root / "initrd.cpio").read_bytes()
                self.assertIn(deb.read_bytes(), image)
                self.assertNotIn(b"test binary", image)
                self.assertEqual(info["release"]["version"], new)
                self.assertEqual("previous" in info, bool(old))

    def test_copyright_uses_real_installed_bytes_even_on_filtered_ubuntu(self):
        old, new = {"version": "0.18.1"}, {"version": "0.19.0"}
        digest = "/usr/share/doc/rillmark/copyright: OK\n"
        marker = "RILLMARK_COPYRIGHT_OK release\n"
        filtered = "RILLMARK_DOC_FILTER release\n"
        upgrade = {"previous": old, "release": new}
        self.assertEqual(base.copyright_checks(filtered, {"release": old}), [])
        self.assertEqual(base.copyright_checks(filtered + digest + marker, upgrade), ["release"])
        for output in (filtered, digest, marker, digest+marker+marker, marker+digest):
            with self.subTest(output=output), self.assertRaisesRegex(RuntimeError, "copyright"):
                base.copyright_checks(output, upgrade)

    def test_reject_partial_upgrades_failed_edits_and_failed_removal(self):
        events = ["RILLMARK_KERNEL Linux 6.8.0-31-generic aarch64 GNU/Linux",
                  "RILLMARK_BASE_INPUTS_OK", "RILLMARK_BASE_APT_OK", "RILLMARK_BASE_PREVIOUS_OK",
                  "RILLMARK_BASE_INSTALLED", "RILLMARK_USER 1000", "RILLMARK_EDIT_OPEN",
                  "RILLMARK_SCROLL_PIXELS 1234", "RILLMARK_UNDO_OK",
                  "RILLMARK_WRITTEN bytes=3145725 first_difference=None", "RILLMARK_DELETE_OK",
                  "RILLMARK_WRITTEN bytes=3145726 first_difference=None", "RILLMARK_CARET_OK",
                  "RILLMARK_REOPEN_OK", "RILLMARK_EDIT_EXIT_OK", "RILLMARK_BASE_REMOVED_OK",
                  "RILLMARK_EXIT 0"]
        output = "\n".join(events)
        self.assertTrue(base.validate(output, "arm64", True)[0]["reopened"])
        self.assertTrue(base.validate(output.replace(events[3], ""), "arm64", False)[0]["caret"])
        with self.assertRaises(RuntimeError):
            base.validate(output, "arm64", True, history=True)
        replay = "\n".join(["RILLMARK_CARET_OK", "RILLMARK_REPLAY bytes=3145728 first_difference=None",
                            "RILLMARK_REPLAY bytes=3145726 first_difference=None", "RILLMARK_HISTORY_OK"])
        saved = output.replace("RILLMARK_CARET_OK", replay)
        self.assertTrue(base.validate(saved, "arm64", True, history=True)[0]["saved_history"])
        for line in events:
            with self.subTest(missing=line), self.assertRaises(RuntimeError):
                base.validate(output.replace(line, ""), "arm64", True)
        with self.assertRaises(RuntimeError):
            base.validate(output, "arm64", False)
        with self.assertRaises(RuntimeError):
            base.validate(output + "\nRILLMARK_EXIT 1", "arm64", True)


if __name__ == "__main__":
    unittest.main()
