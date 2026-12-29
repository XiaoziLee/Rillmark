//! Exercise real Unix permissions only on files in the test's temporary tree.
#![cfg(unix)]

use rillmark_native::document::{Document, PAGE, Patch};
use std::{fs, io, os::unix::fs::PermissionsExt, path::Path};

// Restore write access even if a check unwinds, before TempDir cleans up.
struct Restore<'a>(&'a Path, fs::Permissions);

impl<'a> Restore<'a> {
    fn restrict(path: &'a Path, mode: u32) -> Self {
        let old = fs::metadata(path).unwrap().permissions();
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
        Self(path, old)
    }
}

impl Drop for Restore<'_> {
    fn drop(&mut self) {
        fs::set_permissions(self.0, self.1.clone()).unwrap();
    }
}

fn denied<T>(result: io::Result<T>) {
    let error = result.err().expect("write unexpectedly succeeded");
    assert_eq!(error.kind(), io::ErrorKind::PermissionDenied, "{error}");
}

#[test]
fn directory_denial_preserves_both_snapshots_allows_copy_and_retry() {
    // Root can create files in mode 0500 directories. The separate file-mode
    // test below still exercises the application's own refusal in that case.
    if rustix::process::geteuid().is_root() {
        eprintln!("requires an unprivileged uid to exercise directory write denial");
        return;
    }
    let tmp = tempfile::tempdir().unwrap();
    let folder = tmp.path().join("稿件");
    fs::create_dir(&folder).unwrap();
    let small = folder.join("一.md");
    let large = folder.join("长稿.md");
    let new = folder.join("副本.md");
    let original = "\u{feff}原件\r\n第二段\r末行";
    let source = format!("\u{feff}{}末段", "中文🌿\r\n行\n".repeat(150_000));
    fs::write(&small, original).unwrap();
    fs::write(&large, &source).unwrap();
    let mut doc = Document::open(&small).unwrap();
    let paged = Document::open(&large).unwrap();
    let page = 17;
    let (offset, old) = paged.read_page(page * PAGE).unwrap();
    let mut edit = format!("{original}，已改");
    let mut patch = Patch {
        page,
        original: old.to_string(),
        text: format!("已改\r\n{old}"),
    };

    // The files themselves remain writable. Atomic saves need permission
    // to create a sibling, including Save As onto another existing file.
    let locked = Restore::restrict(&folder, 0o500);
    denied(doc.save(edit.clone()));
    denied(Document::save_as(Some(&doc), &new, edit.clone()));
    denied(paged.stage_live(page, vec![patch.clone()]));
    for target in [None, Some(small.as_path()), Some(new.as_path())] {
        denied(paged.save_pages(target, page, vec![patch.clone()]));
    }
    assert_eq!(doc.saved_text(), Some(original));
    assert_eq!(doc.size(), original.len() as u64);
    assert_eq!(paged.read_page(page * PAGE).unwrap().1, old);
    assert_eq!(fs::read(&small).unwrap(), original.as_bytes());
    assert_eq!(fs::read(&large).unwrap(), source.as_bytes());
    assert!(!new.exists());
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 2);

    // Save independent copies while the originals are still unavailable.
    let copy = tmp.path().join("备份.md");
    let big_copy = tmp.path().join("长稿备份.md");
    Document::save_as(Some(&doc), &copy, edit.clone()).unwrap();
    paged
        .save_pages(Some(&big_copy), page, vec![patch.clone()])
        .unwrap();
    let mut expected = source.clone();
    expected.insert_str(offset as usize, "已改\r\n");
    assert_eq!(fs::read(&copy).unwrap(), edit.as_bytes());
    assert_eq!(fs::read(&big_copy).unwrap(), expected.as_bytes());
    assert_eq!(fs::read(&small).unwrap(), original.as_bytes());
    assert_eq!(fs::read(&large).unwrap(), source.as_bytes());

    // Keep editing the same open documents. A stale lock or an incorrectly
    // advanced saved generation would reject this retry.
    drop(locked);
    edit.push_str("，再改🌕");
    patch.text.insert_str(0, "继续\n");
    expected.insert_str(offset as usize, "继续\n");
    doc.save(edit.clone()).unwrap();
    let (saved, reply) = paged
        .stage_live(page, vec![patch])
        .unwrap()
        .prepare(page, vec![])
        .unwrap()
        .commit()
        .unwrap();
    assert_eq!(reply["saved"], true);
    assert_eq!(saved.size(), expected.len() as u64);
    assert_eq!(doc.saved_text(), Some(edit.as_str()));
    assert_eq!(fs::read(&small).unwrap(), edit.as_bytes());
    assert_eq!(fs::read(&large).unwrap(), expected.as_bytes());
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 2);
}

#[test]
fn writable_parent_does_not_bypass_read_only_file_on_save_or_save_as() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("只读.md");
    let before = "原文\r\n";
    fs::write(&path, before).unwrap();
    let mut doc = Document::open(&path).unwrap();
    let mut edit = format!("{before}修改");
    let locked = Restore::restrict(&path, 0o400);
    assert!(doc.save(edit.clone()).is_err());
    assert!(Document::save_as(Some(&doc), &path, edit.clone()).is_err());
    assert!(Document::save_as(None, &path, edit.clone()).is_err());
    assert_eq!(doc.saved_text(), Some(before));
    assert_eq!(fs::read(&path).unwrap(), before.as_bytes());
    assert!(fs::metadata(&path).unwrap().permissions().readonly());
    assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
    drop(locked);
    edit.push_str("后续");
    doc.save(edit.clone()).unwrap();
    assert_eq!(fs::read(&path).unwrap(), edit.as_bytes());
    assert_eq!(doc.saved_text(), Some(edit.as_str()));
}

#[test]
fn retry_rechecks_a_replacement_that_arrived_during_denial() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("外改.md");
    let original = "甲原文";
    let external = "乙原文";
    fs::write(&path, original).unwrap();
    let mut doc = Document::open(&path).unwrap();
    let locked = Restore::restrict(&path, 0o400);
    let mut edit = "草稿".to_owned();
    assert!(doc.save(edit.clone()).is_err());
    drop(locked);
    // Replace the file with a same-size version before retrying.
    let incoming = tmp.path().join("外部.md");
    fs::write(&incoming, external).unwrap();
    fs::rename(incoming, &path).unwrap();
    edit.push_str("，继续编辑");
    assert!(doc.save(edit.clone()).is_err());
    assert!(Document::save_as(Some(&doc), &path, edit.clone()).is_err());
    let alt = tmp.path().join("另存.md");
    Document::save_as(Some(&doc), &alt, edit.clone()).unwrap();
    assert_eq!(doc.saved_text(), Some(original));
    assert_eq!(fs::read(&path).unwrap(), external.as_bytes());
    assert_eq!(fs::read(&alt).unwrap(), edit.as_bytes());
    assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 2);
}
