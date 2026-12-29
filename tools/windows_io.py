"""Prepare offline Windows disk tests from this build's Cargo JSON messages."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import struct
from zipfile import ZipFile

from check_distribution import check_pe
from windows_package import ROOT, TARGETS, require

CASES = {
    "lib": (
        "document::backup::tests::cancellation_only_removes_our_own_unchanged_files",
        "document::backup::tests::folder_replacement_cannot_supply_a_different_backup_or_be_deleted",
        "document::backup::tests::publishing_checks_each_member_including_the_empty_deleted_page",
        "document::disk::sample::tests::manual_check_reads_the_ordinary_snapshot_only_on_demand",
        "document::disk::sample::tests::report_only_the_first_confirmed_page_in_request_order",
        "document::disk::sample::tests::sampled_pages_use_original_utf8_and_crlf_edges_and_never_scan_the_gap",
        "document::disk::tests::reload_rechecks_the_exact_preview_even_if_metadata_survives",
        "document::disk::tests::reload_of_shrunken_document_compares_only_the_displayed_range",
        "document::verify::windows::tests::only_pending_rename_accepts_creation_time_and_archive_changes",
        "document::verify::windows::tests::renamed_handle_needs_matching_path_and_premove_identity",
        "document::save_pages::tests::reader_during_commit_keeps_old_bytes_and_allows_an_exact_retry",
        "document::disk::tests::ordinary_save_and_save_as_rebind_to_the_new_file_identity",
        "document::save_lock::tests::save_open_excludes_existing_and_new_writers_without_blocking_reads",
        "document::replace::win::tests::writer_slot_survives_target_close_and_releases_on_drop",
        "document::replace::win::tests::legacy_rechecks_the_entry_after_releasing_its_handles",
        "document::verify::windows::tests::different_file_id_rejects_matching_legacy_metadata",
        "document::verify::windows::tests::legacy_windows_origin_reopens_once_with_a_fresh_key",
        "document::verify::tests::same_bytes_at_a_replaced_path_do_not_authorize_overwrite",
        "document::verify::tests::replacing_the_source_after_staging_preserves_both_files",
        "document::save_lock::tests::other_windows_handles_can_read_but_not_write_locked_bytes",
        "document::tests::simultaneous_ordinary_and_paged_replacements_keep_the_first_writer",
        "document::save_pages::tests::only_verified_unchanged_boundaries_authorize_snapshot_history",
        "document::save_pages::tests::pending_save_permits_fresh_readers_but_not_a_second_writer",
        "document::save_pages::tests::staged_snapshot_and_followup_save_have_distinct_bytes",
        "document::save_pages::history::tests::undo_groups_stay_separate_after_growth_repagination_and_late_edits",
        "document::save_pages::history::tests::redo_returns_only_valid_future_snapshots_and_never_writes_them",
        "document::save_pages::history::tests::both_directions_share_the_step_limit",
        "document::save_pages::history::tests::malformed_or_oversize_undo_never_changes_saved_bytes_or_invents_a_draft",
    ),
    "bin": (
        "session::disk::reload::tests::reload_requires_consent_a_live_preview_and_a_clone_of_dirty_work",
        "session::disk::reload::tests::cancellation_failed_backup_and_stale_snapshots_preserve_the_editor",
        "session::disk::reload::tests::queued_reload_must_still_have_a_valid_local_copy",
        "session::disk::reload::tests::backup_of_modified_pages_survives_deletion_and_contains_no_unread_pages",
        "session::disk::reload::tests::clean_reloads_use_no_backup_and_large_files_start_with_one_page",
        "drafts::tests::ordinary_checkpoint_needs_directory_confirmation_and_can_retry",
        "drafts::pages::tests::failed_directory_sync_after_compaction_forces_new_full_snapshot",
        "session::draft_reply::tests::recovery_and_cleanup_failures_are_not_replies_to_an_active_checkpoint",
        "session::write_ticket::tests::only_actual_save_requests_can_supply_a_safe_ticket",
        "session::write_ticket::tests::ordinary_success_conflict_and_stale_reply_each_keep_their_own_ticket",
        "session::write_ticket::tests::deferred_page_writes_retain_ticket_for_success_and_failure",
        "session::draft_reply::tests::ordinary_receipt_confirms_recoverable_bytes_and_never_clears_dirty",
        "session::draft_reply::tests::paged_receipt_follows_worker_completion_and_stale_results_are_dropped",
        "session::disk::tests::explicit_check_reads_the_disk_baseline_without_disclosing_its_bytes",
        "drafts::pages::tests::interruption::abrupt_exit_keeps_one_whole_generation_and_the_acknowledged_draft",
        "session::live::tests::save_only_the_first_revision_and_recover_text_typed_later",
        "session::live::tests::saved_history_is_returned_without_becoming_a_late_edit",
        "drafts::pages::tests::failed_final_rename_preserves_late_input_in_previous_journal",
        "drafts::pages::tests::transition_recovers_even_between_rename_and_final_stamp_checkpoint",
    )
}


def collect(messages, target_dir, source_root=ROOT):
    outputs, finished = {}, False
    for item in messages:
        require(not finished, "Unexpected trailing Cargo output")
        if item["reason"] == "build-finished":
            require(item["success"], "Cargo build failed")
            finished = True
            continue
        if (item["reason"] != "compiler-artifact" or not item.get("executable")
                or not item["profile"]["test"] or item["manifest_path"] != str(source_root/"native/Cargo.toml")):
            continue
        kind = item["target"]["kind"][0]
        if kind not in CASES:
            continue
        exe = Path(item["executable"]).resolve()
        target = exe.relative_to(target_dir.resolve()).parts[0]
        require(target in TARGETS and exe.parent == target_dir.resolve()/target/"release/deps"
                and exe.suffix == ".exe", "Unexpected Windows test executable")
        require((target, kind) not in outputs, "Ambiguous Windows test executable")
        outputs[target, kind] = exe
    require(finished and len(outputs) == len(TARGETS)*len(CASES), "Incomplete test build")
    return outputs


def verify(data, machine, kind):
    require(data[:2] == b"MZ" and len(data) >= 64, "Bad DOS header")
    pe = struct.unpack_from("<I", data, 60)[0]
    require(data[pe:pe+4] == b"PE\0\0" and len(data) >= pe+94, "Bad PE header")
    arch = {"AMD64": 0x8664, "ARM64": 0xaa64}[machine]
    require(struct.unpack_from("<H", data, pe+4)[0] == arch, "Wrong test architecture")
    require(struct.unpack_from("<H", data, pe+24+68)[0] == 3, "Test harness must use a console")
    for name in CASES[kind]:
        require(name.encode() in data, f"Missing case {name}")


def command():
    # Rust returns success even when no test matched. Count the exact tests
    # in the guest as well as checking all names in the host binary.
    lines = ["@echo off", "setlocal", 'cd /d "%~dp0" || exit /b 1',
             'set "report=%TEMP%\\Rillmark-%RANDOM%-%RANDOM%"',
             'mkdir "%report%" || exit /b 1', 'echo Logs: "%report%"']
    for kind, tests in CASES.items():
        log = f'"%report%\\{kind}.txt"'
        lines.extend([f'{kind}.exe --test-threads=1 --exact {" ".join(tests)} > {log} 2>&1',
                      'if errorlevel 1 goto fail', f'type {log}',
                      f'findstr /L /C:"test result: ok. {len(tests)} passed; 0 failed;" {log} >nul || goto fail'])
    lines.extend(['echo RILLMARK_WINDOWS_IO_OK', 'exit /b 0', ':fail', 'type "%report%\\*.txt"', 'exit /b 1'])
    return '\r\n'.join(lines).encode('ascii') + b'\r\n'


def stage(artifacts, dist, out):
    files = {}
    for target, (label, machine) in TARGETS.items():
        for kind in CASES:
            data = artifacts[target, kind].read_bytes()
            verify(data, machine, kind)
            files[f"{label}/{kind}.exe"] = data
        with ZipFile(dist/f"Rillmark-Windows-{label}.zip") as package:
            for dll in ["WebView2Loader.dll", "libunwind.dll"]:
                data = package.read(dll)
                check_pe(data, {"AMD64": 0x8664, "ARM64": 0xaa64}[machine])
                files[f"{label}/{dll}"] = data
        files[f"{label}/run.cmd"] = command()
    out.mkdir(exist_ok=False)
    for name, data in files.items():
        path = out/name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(data)
    (out/"SHA256SUMS").write_text("".join(f"{sha256(data).hexdigest()}  {name}\n"
                                           for name, data in files.items()), encoding="ascii")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("messages", type=Path)
    parser.add_argument("target_dir", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--dist", type=Path)
    parser.add_argument("--source-root", type=Path, default=ROOT,
                        help="Exact frozen Cargo source tree, also supplies dist/ unless --dist is set")
    args = parser.parse_args()
    with args.messages.open(encoding="utf-8") as stream:
        source = args.source_root.resolve(strict=True)
        stage(collect(map(json.loads, stream), args.target_dir, source), args.dist or source/"dist", args.out)
