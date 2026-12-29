//! GIO does the actual move. It does not return a URL. Locate a unique
//! same-inode match in the user's FreeDesktop home trash without reading any
//! other trashed document. Unverified entries remain recoverable via GIO.
use super::{Identity, Receipt, Url, denied, identity};
use rustix::{
    fs::{Mode, OFlags, open},
    process::geteuid,
};
use std::{
    fs::{self, File},
    io::{self, Read},
    os::unix::{
        ffi::{OsStrExt, OsStringExt},
        fs::{DirEntryExt, MetadataExt},
    },
    path::{Component, Path, PathBuf},
};

const SCAN_LIMIT: usize = 8192;
const MAX_INFO: u64 = 32 * 1024;

pub(super) struct Proof {
    pub(super) original: PathBuf,
    sidecar: PathBuf,
    stamp: Identity,
    parents: [Identity; 3],
    #[cfg(target_os = "linux")]
    changes: std::os::fd::OwnedFd,
}

fn directories(bin: &Path) -> io::Result<[Identity; 3]> {
    let trusted = |dir: &Path| {
        let meta = fs::symlink_metadata(dir)?;
        if !meta.is_dir()
            || meta.uid() != geteuid().as_raw()
            || meta.mode() & 0o022 != 0
            || dir.canonicalize()? != dir
        {
            return Err(denied());
        }
        identity(dir)
    };
    Ok([
        trusted(bin)?,
        trusted(&bin.join("files"))?,
        trusted(&bin.join("info"))?,
    ])
}

fn check_info(bytes: &[u8], original: &Path, home: &Path) -> io::Result<()> {
    let mut lines = bytes
        .split(|&b| b == b'\n')
        .map(|line| line.strip_suffix(b"\r").unwrap_or(line));
    if lines.next() != Some(b"[Trash Info]".as_slice()) {
        return Err(denied());
    }
    let mut encoded = None;
    let mut date = None;
    for line in lines {
        if encoded.is_none() {
            encoded = line.strip_prefix(b"Path=")
        }
        if date.is_none() {
            date = line.strip_prefix(b"DeletionDate=")
        }
    }
    let raw = encoded.ok_or_else(denied)?;
    let date = date.ok_or_else(denied)?;
    if date.len() != 19
        || !date
            .iter()
            .zip(b"0000-00-00T00:00:00")
            .all(|(&byte, &pattern)| {
                if pattern == b'0' {
                    byte.is_ascii_digit()
                } else {
                    byte == pattern
                }
            })
        || raw.iter().enumerate().any(|(n, &byte)| {
            byte == b'%'
                && !raw
                    .get(n + 1..n + 3)
                    .is_some_and(|digits| digits.iter().all(u8::is_ascii_hexdigit))
        })
    {
        return Err(denied());
    }
    let path = PathBuf::from(std::ffi::OsString::from_vec(
        percent_encoding::percent_decode(raw).collect(),
    ));
    if path.components().any(|p| matches!(p, Component::ParentDir))
        || home.join(path).as_os_str().as_bytes() != original.as_os_str().as_bytes()
    {
        return Err(denied());
    }
    Ok(())
}

fn info_identity(sidecar: &Path, original: &Path, home: &Path) -> io::Result<Identity> {
    let before = identity(sidecar)?;
    if !fs::symlink_metadata(sidecar)?.is_file() {
        return Err(denied());
    }
    let file = File::from(open(
        sidecar,
        OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::NONBLOCK,
        Mode::empty(),
    )?);
    let meta = file.metadata()?;
    if meta.ino() != before.node_number()
        || !meta.is_file()
        || meta.nlink() != 1
        || meta.len() > MAX_INFO
        || meta.uid() != geteuid().as_raw()
        || meta.mode() & 0o022 != 0
    {
        return Err(denied());
    }
    let mut bytes = Vec::new();
    file.take(MAX_INFO + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != meta.len() || identity(sidecar)? != before {
        return Err(denied());
    }
    check_info(&bytes, original, home)?;
    Ok(before)
}

pub(super) fn lookup(home: &Path, original: &Path, initial: &Identity) -> io::Result<Receipt> {
    let bin = home.join("Trash");
    if original.starts_with(&bin) || original.try_exists()? {
        return Err(denied());
    }
    let parents = directories(&bin)?;
    for item in fs::read_dir(bin.join("files"))?.take(SCAN_LIMIT) {
        let item = item?;
        // Inode numbers alone do not identify a file across volumes.
        let moved = item.path();
        if item.ino() != initial.node_number() || !initial.same_moved(&identity(&moved)?) {
            continue;
        }
        let meta = fs::symlink_metadata(&moved)?;
        if !(meta.is_dir() || meta.is_file() && meta.nlink() == 1) || moved.canonicalize()? != moved
        {
            return Err(denied());
        }
        let mut name = item.file_name();
        name.push(".trashinfo");
        let sidecar = bin.join("info").join(name);
        let stamp = info_identity(&sidecar, original, home)?;
        let proof = Proof {
            original: original.to_owned(),
            sidecar,
            stamp,
            parents,
            #[cfg(target_os = "linux")]
            changes: {
                use rustix::fs::inotify::{CreateFlags, init};
                init(CreateFlags::CLOEXEC | CreateFlags::NONBLOCK)?
            },
        };
        #[cfg(target_os = "linux")]
        {
            proof.watch(&moved)?;
            proof.watch(&proof.sidecar)?;
        }
        proof.verify(&moved)?;
        return Ok(Receipt {
            url: Url::from_file_path(moved).map_err(|_| denied())?,
            proof: Some(proof),
        });
    }
    Err(denied())
}

impl Proof {
    // A rapid write or hard-link change can occur within one filesystem
    // timestamp tick. Invalidate rather than consuming and forgetting an event.
    #[cfg(target_os = "linux")]
    pub(super) fn watch(&self, path: &Path) -> io::Result<()> {
        use rustix::fs::inotify::{WatchFlags as W, add_watch};
        add_watch(
            &self.changes,
            path,
            W::DONT_FOLLOW
                | W::ONESHOT
                | W::ATTRIB
                | W::CLOSE_WRITE
                | W::MODIFY
                | W::CREATE
                | W::DELETE
                | W::DELETE_SELF
                | W::MOVE
                | W::MOVE_SELF,
        )?;
        Ok(())
    }

    pub(super) fn verify(&self, moved: &Path) -> io::Result<()> {
        self.verify_info(moved)?;
        let meta = fs::symlink_metadata(moved)?;
        if !(meta.is_dir() || meta.is_file() && meta.nlink() == 1) {
            return Err(denied());
        }
        #[cfg(target_os = "linux")]
        if rustix::io::ioctl_fionread(&self.changes)? != 0 {
            return Err(denied());
        }
        Ok(())
    }

    fn verify_info(&self, moved: &Path) -> io::Result<()> {
        let files = moved.parent().ok_or_else(denied)?;
        let bin = files.parent().ok_or_else(denied)?;
        let home = bin.parent().ok_or_else(denied)?;
        let mut info = moved.file_name().ok_or_else(denied)?.to_owned();
        info.push(".trashinfo");
        if self.sidecar != bin.join("info").join(info)
            || !directories(bin)?
                .iter()
                .zip(&self.parents)
                .all(|(new, old)| new.same_node(old))
            || info_identity(&self.sidecar, &self.original, home)? != self.stamp
        {
            return Err(denied());
        }
        Ok(())
    }

    // A successful restore is final. Clean up only the unchanged metadata
    // corresponding to this exact move, never a reused name or any data file.
    pub(super) fn finish(&self, moved: &Path, expected: &Identity) {
        if identity(&self.original).is_ok_and(|current| current.same_moved(expected))
            && self.verify_info(moved).is_ok()
            && matches!(fs::symlink_metadata(moved),Err(e) if e.kind()==io::ErrorKind::NotFound)
            && identity(&self.sidecar).is_ok_and(|info| info == self.stamp)
        {
            let _ = fs::remove_file(&self.sidecar);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folder::trash::{restore, returned};
    use percent_encoding::{NON_ALPHANUMERIC, percent_encode};
    use std::os::unix::fs::{PermissionsExt, symlink};

    fn info(path: &Path) -> String {
        let encoded = percent_encode(path.as_os_str().as_bytes(), NON_ALPHANUMERIC);
        format!("[Trash Info]\nPath={encoded}\nDeletionDate=2026-12-28T04:13:14\n")
    }

    struct Case {
        _tmp: tempfile::TempDir,
        home: PathBuf,
        source: PathBuf,
        moved: PathBuf,
        sidecar: PathBuf,
        initial: Identity,
    }
    impl Case {
        fn fixture(folder: bool) -> Self {
            let tmp = tempfile::tempdir().unwrap();
            let root = tmp.path().canonicalize().unwrap();
            let home = root.join(".local/share");
            let source = root.join("文稿 100% + 1.md");
            if folder {
                fs::create_dir(&source).unwrap();
                fs::write(source.join("note.md"), "内部文稿").unwrap();
            } else {
                fs::write(&source, "保留").unwrap()
            }
            let initial = identity(&source).unwrap();
            let moved = home.join("Trash/files/duplicate.2");
            let sidecar = home.join("Trash/info/duplicate.2.trashinfo");
            fs::create_dir_all(moved.parent().unwrap()).unwrap();
            fs::create_dir_all(sidecar.parent().unwrap()).unwrap();
            for dir in [
                home.join("Trash"),
                home.join("Trash/files"),
                home.join("Trash/info"),
            ] {
                fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).unwrap();
            }
            fs::write(&sidecar, info(&source)).unwrap();
            fs::set_permissions(&sidecar, fs::Permissions::from_mode(0o600)).unwrap();
            fs::rename(&source, &moved).unwrap();
            Self {
                _tmp: tmp,
                home,
                source,
                moved,
                sidecar,
                initial,
            }
        }
        fn receipt(&self) -> io::Result<Receipt> {
            lookup(&self.home, &self.source, &self.initial)
        }
    }

    #[test]
    fn path_bytes_and_metadata_are_checked_before_restoring() {
        let home = Path::new("/home/probe/.local/share");
        let original = home.join("图 片+100%.png");
        check_info(info(&original).as_bytes(), &original, home).unwrap();
        check_info(
            info(Path::new("图 片+100%.png")).as_bytes(),
            &original,
            home,
        )
        .unwrap();
        for invalid in [
            info(Path::new("sub/../图 片+100%.png")),
            info(&original).replace("%25", "%"),
            info(&original).replace("DeletionDate=", "Deleted="),
            info(&original).replace("Path=", "Path=wrong.md\nPath="),
            info(&original).replace("[Trash Info]", "[Other]"),
        ] {
            assert!(check_info(invalid.as_bytes(), &original, home).is_err())
        }
    }

    #[test]
    fn restore_exclusive_for_file_and_folder_leaves_identically_named_history_alone() {
        for folder in [true, false] {
            let case = Case::fixture(folder);
            let old = case.moved.with_file_name(case.source.file_name().unwrap());
            fs::write(&old, "旧副本").unwrap();
            let mut old_info = old.file_name().unwrap().to_owned();
            old_info.push(".trashinfo");
            let old_side = case.sidecar.with_file_name(old_info);
            fs::write(&old_side, info(&case.source)).unwrap();
            let receipt = case.receipt().unwrap();
            assert_eq!(returned(&receipt).unwrap(), case.moved);
            let expected = identity(&case.moved).unwrap();
            assert!(restore(&receipt, &case.source.with_file_name("other"), &expected).is_err());
            fs::write(&case.source, "新文件").unwrap();
            assert!(restore(&receipt, &case.source, &expected).is_err());
            assert_eq!(fs::read_to_string(&case.source).unwrap(), "新文件");
            assert!(case.sidecar.exists() && case.moved.exists());
            fs::remove_file(&case.source).unwrap();
            restore(&receipt, &case.source, &expected).unwrap();
            assert!(!case.sidecar.exists() && !case.moved.exists());
            assert_eq!(fs::read_to_string(&old).unwrap(), "旧副本");
            assert!(old_side.exists());
            let payload = if folder {
                case.source.join("note.md")
            } else {
                case.source.clone()
            };
            assert_eq!(
                fs::read_to_string(payload).unwrap(),
                if folder { "内部文稿" } else { "保留" }
            );
            assert!(restore(&receipt, &case.source, &expected).is_err());
        }
    }

    #[test]
    fn replaced_missing_or_ambiguous_receipts_never_authorize_a_move() {
        for action in [
            "new-info",
            "modified-info",
            "missing",
            "symlink",
            "reused-folder",
            "mode",
            "multiple-links",
            "wrong-file",
        ] {
            let c = Case::fixture(false);
            let receipt = c.receipt().unwrap();
            let expected = identity(&c.moved).unwrap();
            let spare = c.home.join("other-info");
            match action {
                "new-info" => {
                    fs::rename(&c.sidecar, &spare).unwrap();
                    fs::write(&c.sidecar, info(&c.source)).unwrap()
                }
                "modified-info" => fs::write(&c.sidecar, info(&spare)).unwrap(),
                "missing" => fs::remove_file(&c.sidecar).unwrap(),
                "symlink" => {
                    fs::rename(&c.sidecar, &spare).unwrap();
                    symlink(&spare, &c.sidecar).unwrap()
                }
                "reused-folder" => {
                    let parent = c.sidecar.parent().unwrap();
                    fs::rename(parent, &spare).unwrap();
                    fs::create_dir(parent).unwrap();
                    fs::rename(spare.join(c.sidecar.file_name().unwrap()), &c.sidecar).unwrap();
                }
                "mode" => {
                    fs::set_permissions(&c.sidecar, fs::Permissions::from_mode(0o666)).unwrap()
                }
                "multiple-links" => fs::hard_link(&c.moved, &spare).unwrap(),
                "wrong-file" => fs::write(&c.moved, "更新").unwrap(),
                _ => unreachable!(),
            }
            assert!(restore(&receipt, &c.source, &expected).is_err(), "{action}");
            assert!(c.moved.exists() && !c.source.exists());
        }
    }

    #[test]
    fn cleanup_does_not_touch_a_sidecar_if_the_bin_name_has_been_reused() {
        let c = Case::fixture(false);
        let receipt = c.receipt().unwrap();
        let expected = identity(&c.moved).unwrap();
        fs::rename(&c.moved, &c.source).unwrap();
        fs::write(&c.moved, "后来者").unwrap();
        receipt.proof.unwrap().finish(&c.moved, &expected);
        assert_eq!(fs::read_to_string(c.moved).unwrap(), "后来者");
        assert!(c.sidecar.exists());
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn rapid_edits_remain_invalid_even_after_the_original_bytes_are_restored() {
        let c = Case::fixture(false);
        let receipt = c.receipt().unwrap();
        fs::write(&c.moved, "更新").unwrap();
        fs::write(&c.moved, "保留").unwrap();
        // Supply the new stat deliberately. The inotify event alone must veto.
        let current = identity(&c.moved).unwrap();
        for _ in 0..2 {
            assert!(restore(&receipt, &c.source, &current).is_err());
        }
        assert!(c.moved.exists() && c.sidecar.exists() && !c.source.exists());
    }

    #[test]
    #[cfg(target_os = "linux")]
    #[ignore = "requires /usr/bin/gio in an isolated Linux environment"]
    fn real_ubuntu_gio_uses_only_a_disposable_home() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let home = root.join("data");
        fs::create_dir(&home).unwrap();
        for folder in [false, true] {
            let source = root.join(if folder {
                "笔记 100% + 子目录"
            } else {
                "笔记 100% + 文稿.md"
            });
            let file = if folder {
                fs::create_dir(&source).unwrap();
                source.join("内部.md")
            } else {
                source.clone()
            };
            fs::write(&file, "仅隔离来宾中的自建数据").unwrap();
            let initial = identity(&source).unwrap();
            let status = super::super::gio(&source)
                .env_clear()
                .env("HOME", &root)
                .env("XDG_DATA_HOME", &home)
                .env("GIO_USE_VFS", "local")
                .env("LANG", "C.UTF-8")
                .stderr(std::process::Stdio::inherit())
                .status()
                .unwrap();
            assert!(status.success());
            let receipt = lookup(&home, &source, &initial).unwrap();
            let target = returned(&receipt).unwrap();
            assert!(!source.exists() && target.exists());
            restore(&receipt, &source, &identity(&target).unwrap()).unwrap();
            assert_eq!(fs::read_to_string(&file).unwrap(), "仅隔离来宾中的自建数据");
            assert_eq!(fs::read_dir(home.join("Trash/info")).unwrap().count(), 0);
            assert_eq!(fs::read_dir(home.join("Trash/files")).unwrap().count(), 0);
        }
    }
}
