//! The staging file has already been synced. After installation, sync
//! the directory entry too. A failure here cannot uncommit a rename.
use super::{Document, Value};
use std::{io, path::Path};

#[cfg(unix)]
pub fn sync_parent(path: &Path) -> io::Result<()> {
    let parent = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    use rustix::fs::{Mode, OFlags, open};
    let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC | OFlags::NOFOLLOW;
    let dir = open(parent, flags, Mode::empty())?;
    #[cfg(test)]
    if FAIL_NEXT.take() {
        return Err(io::Error::other("injected directory sync failure"));
    }
    rustix::fs::fsync(&dir)?;
    Ok(())
}

// Win32's file replacement does not use a POSIX directory descriptor.
#[cfg(not(unix))]
pub fn sync_parent(_: &Path) -> io::Result<()> {
    Ok(())
}

impl Document {
    pub fn report_directory_warning(&self, msg: &mut Value) {
        if self.directory_warning {
            msg["directoryWarning"] = true.into();
        }
    }
}

#[cfg(all(test, unix))]
thread_local! {
    static FAIL_NEXT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::{LIMIT, Patch};
    use super::*;
    use std::fs;

    #[test]
    fn sync_rejects_a_parent_swapped_for_a_file_or_link() {
        let folder = tempfile::tempdir().unwrap();
        let swapped = folder.path().join("peer");
        let path = swapped.join("draft.md");
        fs::write(&swapped, b"unrelated").unwrap();
        assert!(sync_parent(&path).is_err());
        fs::remove_file(&swapped).unwrap();
        std::os::unix::fs::symlink(folder.path(), &swapped).unwrap();
        assert!(sync_parent(&path).is_err());
    }

    #[test]
    fn new_and_replaced_notes_keep_the_installed_generation_after_directory_error() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("写入.md");
        FAIL_NEXT.set(true);
        let mut note = Document::save_as(None, &path, "新文件".to_owned()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "新文件");
        assert!(note.directory_warning);
        FAIL_NEXT.set(true);
        note.save("第二次".to_owned()).unwrap();
        let mut msg = serde_json::json!({"type":"saved"});
        note.report_directory_warning(&mut msg);
        assert_eq!(
            msg,
            serde_json::json!({"type":"saved","directoryWarning":true})
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), "第二次");
        assert_eq!(note.saved_text(), Some("第二次"));
        note.save("第三次".to_owned()).unwrap();
        assert!(!note.directory_warning);
        assert_eq!(fs::read_to_string(&path).unwrap(), "第三次");
    }

    #[test]
    fn manual_and_live_commits_report_directory_failure_and_allow_the_next_save() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("大文稿.md");
        let mut bytes = vec![b'x'; LIMIT as usize];
        bytes.extend_from_slice("尾部".as_bytes());
        fs::write(&path, &bytes).unwrap();
        let mut doc = Document::open(&path).unwrap();
        for (index, next) in ["删除", "输入🌿", "撤销"].iter().enumerate() {
            let patch = Patch {
                page: LIMIT / super::super::PAGE,
                original: String::from_utf8(bytes[LIMIT as usize..].to_vec()).unwrap(),
                text: next.to_string(),
            };
            FAIL_NEXT.set(index != 2);
            let (written, msg) = if index == 1 {
                doc.stage_live(0, vec![patch])
                    .unwrap()
                    .prepare(0, vec![])
                    .unwrap()
                    .commit()
                    .unwrap()
            } else {
                doc.save_pages(None, 0, vec![patch]).unwrap()
            };
            assert_eq!(msg["saved"], true);
            assert_eq!(msg.get("directoryWarning").is_some(), index != 2);
            bytes.truncate(LIMIT as usize);
            bytes.extend_from_slice(next.as_bytes());
            assert_eq!(fs::read(&path).unwrap(), bytes);
            doc = written;
        }
    }
}
