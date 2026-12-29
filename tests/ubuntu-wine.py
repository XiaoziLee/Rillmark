"""Offline x64 Rust IO tests in an isolated Ubuntu Base guest with Wine64."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import runpy
import struct
import subprocess
import sys
from tempfile import mkdtemp
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
base = SimpleNamespace(**runpy.run_path(str(HERE / "ubuntu-base.py")))
sys.path.insert(0, str(HERE.parent / "tools"))
import windows_io
from check_distribution import check_pe

SEEDS = ("wine64", "xvfb", "xkb-data", "x11-xkb-utils", "fonts-dejavu-core")
FILES = ("lib.exe", "bin.exe", "libunwind.dll", "WebView2Loader.dll")
ARCH = "amd64"


# The older release lists remain stable when new cases are inserted first.
ARCHIVED_019 = {
    "lib": (
        "document::save_lock::tests::other_windows_handles_can_read_but_not_write_locked_bytes",
        "document::tests::simultaneous_ordinary_and_paged_replacements_keep_the_first_writer",
        "document::save_pages::tests::pending_save_permits_fresh_readers_but_not_a_second_writer",
        "document::save_pages::tests::staged_snapshot_and_followup_save_have_distinct_bytes",
        "document::save_pages::history::tests::undo_groups_stay_separate_after_growth_repagination_and_late_edits",
        "document::save_pages::history::tests::redo_returns_only_valid_future_snapshots_and_never_writes_them",
        "document::save_pages::history::tests::both_directions_share_the_step_limit",
        "document::save_pages::history::tests::malformed_or_oversize_undo_never_changes_saved_bytes_or_invents_a_draft",
    ),
    "bin": (
        "session::live::tests::save_only_the_first_revision_and_recover_text_typed_later",
        "session::live::tests::saved_history_is_returned_without_becoming_a_late_edit",
        "drafts::pages::tests::failed_final_rename_preserves_late_input_in_previous_journal",
        "drafts::pages::tests::transition_recovers_even_between_rename_and_final_stamp_checkpoint",
    )
}


ARCHIVES = {
    "018": {"lib": ARCHIVED_019["lib"][:5], "bin": ARCHIVED_019["bin"]},
    "019": ARCHIVED_019,
    "20a": {"lib": (
        "document::verify::windows::tests::different_file_id_rejects_matching_legacy_metadata",
        "document::verify::windows::tests::legacy_windows_origin_reopens_once_with_a_fresh_key",
        "document::verify::tests::same_bytes_at_a_replaced_path_do_not_authorize_overwrite",
        "document::verify::tests::replacing_the_source_after_staging_preserves_both_files",
        *ARCHIVED_019["lib"],
    ), "bin": ARCHIVED_019["bin"]},
}
ARCHIVES["20b"] = {"lib": (
    "document::save_lock::tests::save_open_excludes_existing_and_new_writers_without_blocking_reads",
    "document::replace::win::tests::writer_slot_survives_target_close_and_releases_on_drop",
    "document::replace::win::tests::legacy_rechecks_the_entry_after_releasing_its_handles",
    *ARCHIVES["20a"]["lib"],
), "bin": ARCHIVED_019["bin"]}


ARCHIVES["020"] = {"lib": (
    "document::verify::windows::tests::only_pending_rename_accepts_creation_time_and_archive_changes",
    "document::verify::windows::tests::renamed_handle_needs_matching_path_and_premove_identity",
    "document::save_pages::tests::reader_during_commit_keeps_old_bytes_and_allows_an_exact_retry",
    "document::disk::tests::ordinary_save_and_save_as_rebind_to_the_new_file_identity",
    *ARCHIVES["20b"]["lib"],
), "bin": ARCHIVED_019["bin"]}


ARCHIVES["021"] = {"lib": (
    "document::disk::sample::tests::manual_check_reads_the_ordinary_snapshot_only_on_demand",
    "document::disk::sample::tests::sampled_pages_use_original_utf8_and_crlf_edges_and_never_scan_the_gap",
    "document::disk::tests::reload_rechecks_the_exact_preview_even_if_metadata_survives",
    "document::disk::tests::reload_of_shrunken_document_compares_only_the_displayed_range",
    *ARCHIVES["020"]["lib"],
), "bin": (
    "session::draft_reply::tests::recovery_and_cleanup_failures_are_not_replies_to_an_active_checkpoint",
    "session::write_ticket::tests::only_actual_save_requests_can_supply_a_safe_ticket",
    "session::write_ticket::tests::ordinary_success_conflict_and_stale_reply_each_keep_their_own_ticket",
    "session::write_ticket::tests::deferred_page_writes_retain_ticket_for_success_and_failure",
    "session::draft_reply::tests::ordinary_receipt_confirms_recoverable_bytes_and_never_clears_dirty",
    "session::draft_reply::tests::paged_receipt_follows_worker_completion_and_stale_results_are_dropped",
    "session::disk::tests::explicit_check_reads_the_disk_baseline_without_disclosing_its_bytes",
    "drafts::pages::tests::interruption::abrupt_exit_keeps_one_whole_generation_and_the_acknowledged_draft",
    *ARCHIVES["020"]["bin"],
)}


# The original Windows 0.29 kit predates byte-mismatch locations and
# unchanged-boundary history. Never count an archived test run as current.
ARCHIVES["029"] = {"lib": (
    "document::backup::tests::cancellation_only_removes_our_own_unchanged_files",
    "document::backup::tests::folder_replacement_cannot_supply_a_different_backup_or_be_deleted",
    "document::backup::tests::publishing_checks_each_member_including_the_empty_deleted_page",
    *ARCHIVES["021"]["lib"],
), "bin": (
    "session::disk::reload::tests::reload_requires_consent_a_live_preview_and_a_clone_of_dirty_work",
    "session::disk::reload::tests::cancellation_failed_backup_and_stale_snapshots_preserve_the_editor",
    "session::disk::reload::tests::queued_reload_must_still_have_a_valid_local_copy",
    "session::disk::reload::tests::backup_of_modified_pages_survives_deletion_and_contains_no_unread_pages",
    "session::disk::reload::tests::clean_reloads_use_no_backup_and_large_files_start_with_one_page",
    "drafts::tests::ordinary_checkpoint_needs_directory_confirmation_and_can_retry",
    "drafts::pages::tests::failed_directory_sync_after_compaction_forces_new_full_snapshot",
    *ARCHIVES["021"]["bin"],
)}


def cases(archive=None):
    if archive is not None:
        return ARCHIVES[archive]
    suites = windows_io.CASES
    if len(suites["lib"]) < 8 or len(suites["bin"]) < 4:
        raise ValueError("Missing current Windows IO test definitions")
    return suites


def read_suite(source, archive=None):
    # Exactly the x64 payload from windows_io.py. The Windows batch file is
    # compared with the requested case list but never copied into the guest.
    suite = cases(archive)
    checks = (source / "SHA256SUMS").read_text("ascii").splitlines()
    files = {}
    for name in (*FILES, "run.cmd"):
        rel = "x64/" + name
        path = source / rel
        if path.is_symlink() or path.resolve().parent != source.resolve() / "x64" or not path.is_file():
            raise ValueError(f"Expected regular x64 file {name}")
        data = path.read_bytes()
        entry = f"{hashlib.sha256(data).hexdigest()}  {rel}"
        if [row for row in checks if row.endswith("  " + rel)] != [entry]:
            raise ValueError(f"Mismatched SHA256SUMS for {name}")
        if name == "run.cmd":
            cmds = [line.split(" > ", 1)[0] for line in data.decode("ascii").splitlines()
                    if line.startswith(("lib.exe ", "bin.exe "))]
            expected = [f"{kind}.exe --test-threads=1 --exact " + " ".join(names)
                        for kind, names in suite.items()]
            if cmds != expected:
                raise ValueError("Wrong test list for this Windows IO suite")
            continue
        check_pe(data, 0x8664)
        if name.endswith(".exe"):
            kind = name[:-4]
            offset, = struct.unpack_from("<I", data, 60)
            if len(data) < offset+94 or struct.unpack_from("<H", data, offset+24+68)[0] != 3:
                raise ValueError("Expected an x64 test console")
            for case in suite[kind]:
                if not re.fullmatch(r"[a-z0-9_:]+", case) or case.encode() not in data:
                    raise ValueError(f"Missing Windows IO case {case}")
        files[name] = data
    return files


PAYLOAD = ("Rillmark.exe", "WebView2Loader.dll", "libunwind.dll", "THIRD-PARTY-NOTICES.txt",
           "LICENSE-LLVM.txt", "README.txt")


def setup_files(dist):
    from io import BytesIO
    from zipfile import ZipFile
    entries = (dist / "SHA256SUMS").read_text("ascii").splitlines()

    def verified(name):
        path = dist / name
        if path.is_symlink() or not path.is_file():
            raise ValueError("Missing regular release package " + name)
        data = path.read_bytes()
        expected = hashlib.sha256(data).hexdigest() + "  " + name
        if [item for item in entries if item.endswith("  " + name)] != [expected]:
            raise ValueError("Missing or mismatched release hash " + name)
        return data

    setup = verified("Rillmark-Windows-x64-Setup.exe")
    check_pe(setup, 0x8664)
    manifest = []
    with ZipFile(BytesIO(verified("Rillmark-Windows-x64.zip"))) as archive:
        if sorted(archive.namelist()) != sorted(PAYLOAD):
            raise ValueError("Unexpected portable payload")
        for name in PAYLOAD:
            data = archive.read(name)
            if not data or data not in setup:
                raise ValueError("Portable file absent from setup " + name)
            if name.endswith((".exe", ".dll")):
                check_pe(data, 0x8664)
            manifest.append(hashlib.sha256(data).hexdigest() + "  " + name + "\n")
        runtime = archive.read("libunwind.dll")
    return {"setup.exe": setup, "libunwind.dll": runtime}, "".join(manifest).encode("ascii")


def setup_results(output, digest, associations=False):
    original = hashlib.sha256("# 文稿\r\n\r\n未修改 🍏\r\n".encode()).hexdigest()
    rows = [row for row in plain_console(output).splitlines() if row.startswith("RILLMARK_")]
    if associations:
        for index, phase in ((4, "clean"), (6, "installed"), (12, "removed")):
            if len(rows) <= index or rows[index] != f"RILLMARK_SETUP_REG {phase} 20 7":
                raise RuntimeError("Missing or inconsistent registry check " + phase)
        for index in (12, 6, 4):
            rows.pop(index)
    if (len(rows) != 12 or not rows[0].startswith("RILLMARK_KERNEL Linux 6.8.0-31-generic x86_64 ")
            or rows[1:6] != ["RILLMARK_WINE_INPUTS_OK", "RILLMARK_WINE_APT_OK", "RILLMARK_USER 1000",
                             "RILLMARK_SETUP_STEP install 0", "RILLMARK_SETUP_PAYLOAD " + digest]
            or not re.fullmatch("RILLMARK_SETUP_LINK [0-9a-f]{64}", rows[6])
            or rows[7:] != ["RILLMARK_SETUP_STEP refuse 1", "RILLMARK_SETUP_EXTRA " + original,
                            "RILLMARK_SETUP_STEP uninstall 0", "RILLMARK_SETUP_DONE " + original,
                            "RILLMARK_EXIT 0"]):
        raise RuntimeError("Missing or inconsistent x64 installer receipts")
    return {"shortcut_sha256": rows[6].split()[-1], "sample_sha256": original, "payload_files": len(PAYLOAD)}


def build(folder, rootfs, bootstrap, paths, args):
    installer = getattr(args, "installer_dir", None)
    if installer:
        suite = {}
        files, manifest = setup_files(installer)
        if args.associations:
            source = base.SCRIPTS / "windows-associations.rs"
            target = folder / "associations.exe"
            subprocess.run(["rustc", "+1.99.1", "--edition", "2024", "--target", "x86_64-pc-windows-gnullvm",
                            "-C", "linker=x86_64-w64-mingw32-clang", source, "-o", target], check=True)
            files["associations.exe"] = target.read_bytes()
            check_pe(files["associations.exe"], 0x8664)
    else:
        suite = cases(args.archive)
        files = read_suite(args.suite, args.archive)
    rename = getattr(args, "rename_probe", False)
    if rename:
        source = base.SCRIPTS / "windows-rename.rs"
        target = folder / "rename.exe"
        subprocess.run(["rustc", "+1.99.1", "--edition", "2024", "--target", "x86_64-pc-windows-gnullvm",
                        "-C", "linker=x86_64-w64-mingw32-clang", source, "-o", target], check=True)
        suite = {}
        files = {"rename.exe": target.read_bytes(), "libunwind.dll": files["libunwind.dll"]}
        check_pe(files["rename.exe"], 0x8664)
    with base.image_inputs(folder, rootfs, bootstrap, paths, ARCH, "ubuntu-wine-install.sh") as inputs:
        image, checks, package = inputs
        package.update(architecture=ARCH, archive=args.archive, cases=suite,
                       files={name: hashlib.sha256(content).hexdigest() for name, content in files.items()})
        if installer:
            if args.associations:
                package["association_source"] = base.guest.sysroot.digest(source)
            package["setup_manifest"] = hashlib.sha256(manifest).hexdigest()
            base.write_input(image, "payload.sha256", manifest, checks)
            base.write_input(image, "test-setup", (base.SCRIPTS / "ubuntu-wine-setup.sh").read_bytes(), checks)
        if rename:
            package["rename_source"] = base.guest.sysroot.digest(source)
        base.write_input(image, "test-wine", (base.SCRIPTS / "ubuntu-wine-run.sh").read_bytes(), checks)
        for name, data in files.items():
            base.write_input(image, "windows/" + name, data, checks)
        for kind, names in suite.items():
            base.write_input(image, kind + ".tests", "".join(s + "\n" for s in names).encode(), checks)
    return package


def command():
    cmd = base.guest.qemu_command(SimpleNamespace(arch=ARCH, hvf=False, base=False))
    # Wine's installed data and the private per-user prefix can each exceed
    # 600 MiB. Only one diskless guest is intended to run at a time.
    cmd[cmd.index("-m") + 1] = "3072"
    return cmd


def validate(output, archive=None):
    if not re.search(r"^RILLMARK_KERNEL Linux 6\.8\.0-31-generic x86_64\b", output, re.M):
        raise RuntimeError("Expected an x86-64 Ubuntu guest")
    markers = ["RILLMARK_WINE_INPUTS_OK", "RILLMARK_WINE_APT_OK", "RILLMARK_USER 1000"]
    counts = {}
    for kind, names in cases(archive).items():
        start, end = "RILLMARK_WINE_BEGIN " + kind, "RILLMARK_WINE_END " + kind + " 0"
        markers.extend((start, end))
        log = output.partition(start + "\n")[2].partition("\n" + end)[0]
        completed = re.findall(r"^test ([a-z0-9_:]+) \.\.\. ok$", log, re.M)
        summary = f"test result: ok. {len(names)} passed; 0 failed; 0 ignored; 0 measured;"
        if (sorted(completed) != sorted(names) or log.count("test result:") != 1 or summary not in log
                or log.count("\nrunning ") + int(log.startswith("running ")) != 1
                or f"running {len(names)} tests" not in log.splitlines()):
            raise RuntimeError(f"Incomplete or failed Wine64 {kind} tests")
        counts[kind] = len(completed)
    markers.extend(("RILLMARK_WINE_DONE", "RILLMARK_EXIT 0"))
    observed = [s for s in output.splitlines() if s.startswith(("RILLMARK_WINE_", "RILLMARK_USER", "RILLMARK_EXIT"))]
    if observed != markers:
        raise RuntimeError("Missing offline Wine64 guest receipts")
    return counts


def plain_console(output):
    # When writing directly to a terminal Wine toggles cursor visibility
    # around every line. Strip only those two sequences at the line start.
    return re.sub(r"^(?:\x1b\[\?25[hl])+", "", output, flags=re.M)


def rename_results(output):
    expected = [f"{call} {state}" for call in ("Move", "Rename", "RenameEx", "RenamePosix", "NtPosix")
                for state in ("closed", "source", "target", "both", "no-delete")]
    events = [line for line in plain_console(output).splitlines() if line.startswith("RILLMARK_")]
    if (not events or not events[0].startswith("RILLMARK_KERNEL Linux 6.8.0-31-generic x86_64 ")
            or events[1:4] != ["RILLMARK_WINE_INPUTS_OK", "RILLMARK_WINE_APT_OK", "RILLMARK_USER 1000"]
            or events[-2:] != ["RILLMARK_RENAME_DONE", "RILLMARK_EXIT 0"]):
        raise RuntimeError("Missing rename experiment receipts")
    rows = events[4:-2]
    if len(rows) != len(expected):
        raise RuntimeError("Incomplete rename experiment")
    matrix = {}
    for key, line in zip(expected, rows):
        match = re.fullmatch(r"RILLMARK_RENAME " + key + r" ([0-9]+)", line)
        if not match:
            raise RuntimeError("Unexpected rename result")
        matrix[key] = int(match[1])
    if matrix["Move closed"] != 0:
        raise RuntimeError("Replacement failed even with no open handles")
    return matrix


def boot(folder, package):
    log = folder / "serial.log"
    with log.open("xb") as stream:
        subprocess.run(command(), cwd=folder, stdin=subprocess.DEVNULL, stdout=stream,
                       stderr=subprocess.STDOUT, timeout=1800, check=True)
    output = log.read_text(errors="replace")
    print("\n".join(line for line in plain_console(output).splitlines() if
                    line.startswith(("RILLMARK_", "test ", "running ", "wine-"))))
    receipt = {"environment": "Ubuntu Base amd64 / Wine64 / TCG", "inputs": package,
               "serial_sha256": base.guest.sysroot.digest(log)}
    try:
        if package.get("setup_manifest"):
            receipt["installer"] = setup_results(output, package["setup_manifest"],
                                                 bool(package.get("association_source")))
        elif package.get("rename_source"):
            receipt["win32_errors"] = rename_results(output)
        else:
            receipt["passed"] = validate(output, package.get("archive"))
    except RuntimeError as exc:
        receipt["error"] = str(exc)
        receipt["cases"] = re.findall(r"^test ([a-z0-9_:]+) \.\.\. (ok|FAILED)$", output, re.M)
        raise
    finally:
        (folder / "result.json").write_text(json.dumps(receipt, indent=2) + "\n")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("cache", type=Path)
    cli.add_argument("work", type=Path)
    mode = cli.add_mutually_exclusive_group(required=True)
    for name in ("fetch", "plan", "build", "boot"):
        mode.add_argument("--" + name, action="store_true")
    selection = cli.add_mutually_exclusive_group()
    selection.add_argument("--installer-dir", type=Path, help="test current-user x64 setup against the release ZIP")
    selection.add_argument("--suite", type=Path, help="directory produced by tools/windows_io.py")
    cli.add_argument("--associations", action="store_true", help="verify opt-in user registry entries in the guest")
    cli.add_argument("--rename-probe", action="store_true",
                     help="only run the standalone rename experiment, using the suite's x64 libunwind")
    legacy = cli.add_mutually_exclusive_group()
    for name, suite in ARCHIVES.items():
        legacy.add_argument("--legacy-" + name, action="store_const", const=name, dest="archive",
                            help=f'only accept the archived {len(suite["lib"])} + {len(suite["bin"])} suite')
    args = cli.parse_args()
    if bool(args.suite or args.installer_dir) != bool(args.build or args.boot) or (
            (args.archive or args.rename_probe) and not args.suite):
        cli.error("use --suite or --installer-dir with --build or --boot, legacy and rename modes need --suite")
    if args.associations and not args.installer_dir:
        cli.error("registry checks require --installer-dir")
    args.arch = ARCH
    args.cache, args.work = args.cache.resolve(), args.work.resolve()
    if args.work.is_relative_to(args.cache):
        cli.error("work directory must be separate from the read-only sysroot cache")
    (args.work / ARCH).mkdir(parents=True, exist_ok=True)
    db = base.guest.records(args.cache, ARCH, args.work)
    rootfs = base.base_archive(db, args)
    providers = set()
    current = base.installed(rootfs, ARCH, providers)
    selected = base.select(db, current, base.updated_archive(args), SEEDS, providers)
    print(len(selected), "verified candidates", sum(int(p["Size"]) for p in selected)//2**20, "MiB")
    if args.plan:
        return
    with ThreadPoolExecutor(max_workers=2) as pool:
        paths = list(pool.map(lambda item: base.guest.download(item, args), selected))
    bootstrap = [base.guest.download(db[name], args) for name in base.BOOTSTRAP]
    print(len(paths), "verified local DEBs", flush=True)
    if args.build or args.boot:
        folder = Path(mkdtemp(prefix="wine-", dir=args.work / ARCH))
        print("private guest", folder, flush=True)
        package = build(folder, rootfs, bootstrap, paths, args)
        if args.boot:
            boot(folder, package)


if __name__ == "__main__":
    main()
