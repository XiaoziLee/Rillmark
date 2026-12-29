//! Windows can refuse recycling even for a local file. A second name on the
//! same volume keeps the file recoverable until both the Shell receipt and
//! the link count establish that another name survives in the Recycle Bin.
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU8, Ordering},
};

// A single operation can succeed only after exactly one matching pair of
// callbacks. Repeated, missing and out-of-order callbacks fail closed.
#[derive(Default)]
pub(super) struct Receipt(AtomicU8);
const WAITING: u8 = 0;
const APPROVED: u8 = 1;
const RECYCLED: u8 = 2;
const FAILED: u8 = 3;

impl Receipt {
    fn advance(&self, from: u8, to: u8, allowed: bool) -> bool {
        if allowed
            && self
                .0
                .compare_exchange(from, to, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok()
        {
            return true;
        }
        self.0.store(FAILED, Ordering::SeqCst);
        false
    }
    pub(super) fn approve(&self, can_recycle: bool, intact: bool) -> bool {
        self.advance(WAITING, APPROVED, can_recycle && intact)
    }
    pub(super) fn record(&self, succeeded: bool, bin_item: bool) -> bool {
        self.advance(APPROVED, RECYCLED, succeeded && bin_item)
    }
    pub(super) fn confirmed(&self, aborted: bool) -> bool {
        !aborted && self.0.load(Ordering::SeqCst) == RECYCLED
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) struct Key(pub(super) u64, pub(super) u64);

#[derive(Clone)]
pub(super) struct Pair {
    pub(super) original: PathBuf,
    spare: PathBuf,
    pub(super) key: Key,
}

#[cfg(windows)]
use super::windows::{inspect, remove_spare};
#[cfg(all(test, unix))]
fn inspect(path: &Path) -> io::Result<(Key, u64)> {
    use std::os::unix::fs::MetadataExt;
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    Ok((Key(meta.dev(), meta.ino()), meta.nlink()))
}
#[cfg(all(test, unix))]
fn remove_spare(path: &Path, key: Key) -> io::Result<()> {
    if !inspect(path).is_ok_and(|(id, n)| id == key && n > 1) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    fs::remove_file(path)
}

impl Pair {
    pub(super) fn intact(&self) -> bool {
        [self.original.as_path(), self.spare.as_path()]
            .into_iter()
            .all(|path| inspect(path).is_ok_and(|(key, n)| key == self.key && n == 2))
    }
    fn retained(&self) -> io::Error {
        let folder = self
            .spare
            .parent()
            .and_then(Path::file_name)
            .unwrap_or_default()
            .to_string_lossy();
        io::Error::other(format!(
            "回收状态不确定，未覆盖原位置的文件。请检查同目录「{folder}」中的恢复文件"
        ))
    }
    fn finish(&self, receipt: bool) -> io::Result<()> {
        let Ok((key, links)) = inspect(&self.spare) else {
            return Err(self.retained());
        };
        if key != self.key {
            return Err(self.retained());
        }
        let original = inspect(&self.original);
        let still_here = original.as_ref().is_ok_and(|(k, _)| *k == key);
        if links >= 2 && (still_here || receipt) {
            // On cancellation the original is intact. On success the Shell
            // supplied a recycle item AND a second hard link still exists.
            remove_spare(&self.spare, key).map_err(|_| self.retained())?;
            if receipt && !still_here {
                return Ok(());
            }
        } else {
            if !matches!(original, Err(ref e) if e.kind()==io::ErrorKind::NotFound) {
                return Err(self.retained());
            }
            // The original vanished without proof of recycling. Exclusive
            // rename preserves a new occupant even if it appeared just now.
            super::exclusive(&self.spare, &self.original).map_err(|_| self.retained())?;
        }
        Err(io::Error::other(
            "操作已取消或系统无法确认回收，原件仍在原位置",
        ))
    }
}

pub(super) fn run(path: &Path, shell: impl FnOnce(&Pair) -> bool) -> io::Result<()> {
    let unsupported =
        || io::Error::other("仅支持本地固定磁盘上可创建保护链接的普通文件，未移走原件");
    let (key, links) = inspect(path).map_err(|_| unsupported())?;
    if links != 1 {
        return Err(unsupported());
    }
    let parent = path.parent().ok_or_else(unsupported)?;
    let name = path.file_name().ok_or_else(unsupported)?;
    // Disable recursive tempdir cleanup BEFORE linking. A crash, a failed
    // restore or an unexpected new occupant must leave our backup intact.
    let dir = tempfile::Builder::new()
        .prefix("Rillmark-Recovery-")
        .tempdir_in(parent)
        .map_err(|_| unsupported())?
        .keep();
    let pair = Pair {
        original: path.to_owned(),
        spare: dir.join(name),
        key,
    };
    if fs::hard_link(path, &pair.spare).is_err() {
        let _ = fs::remove_dir(&dir);
        return Err(unsupported());
    }
    let receipt = pair.intact() && shell(&pair);
    let result = pair.finish(receipt);
    let _ = fs::remove_dir(dir); // empty only, never recursively remove anything
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_one_complete_uninterrupted_recycle_receipt_is_accepted() {
        for mask in 0..32 {
            let r = Receipt::default();
            let allowed = r.approve(mask & 1 != 0, mask & 2 != 0);
            assert_eq!(allowed, mask & 3 == 3);
            assert!(!r.confirmed(false));
            assert_eq!(r.record(mask & 4 != 0, mask & 8 != 0), mask & 15 == 15);
            assert_eq!(r.confirmed(mask & 16 != 0), mask == 15);
            assert!(!r.record(true, true));
            assert!(!r.confirmed(false));
        }
        let late = Receipt::default();
        assert!(!late.record(true, true));
        assert!(!late.approve(true, true));
        let repeated = Receipt::default();
        assert!(repeated.approve(true, true));
        assert!(!repeated.approve(true, true));
        assert!(!repeated.record(true, true));
    }
    fn fixture() -> (tempfile::TempDir, PathBuf) {
        let root = tempfile::tempdir().unwrap();
        let p = root.path().join("正文.md");
        fs::write(&p, "原件").unwrap();
        (root, p)
    }
    #[test]
    fn verified_move_discards_only_the_temporary_name() {
        let (root, p) = fixture();
        let bin = root.path().join("mock-bin");
        run(&p, |pair| {
            assert!(pair.intact());
            fs::rename(&p, &bin).unwrap();
            true
        })
        .unwrap();
        assert!(!p.exists());
        assert_eq!(fs::read_to_string(bin).unwrap(), "原件");
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
    }
    #[test]
    fn cancelled_or_unchanged_keeps_exactly_one_original() {
        for reported in [true, false] {
            let (root, p) = fixture();
            assert!(run(&p, |_| reported).is_err());
            assert_eq!(fs::read_to_string(p).unwrap(), "原件");
            assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
        }
    }
    #[test]
    fn even_a_false_success_cannot_discard_the_last_name() {
        for reported in [true, false] {
            let (root, p) = fixture();
            assert!(
                run(&p, |pair| {
                    assert!(pair.intact());
                    fs::remove_file(&p).unwrap();
                    reported
                })
                .is_err()
            );
            assert_eq!(fs::read_to_string(p).unwrap(), "原件");
            assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
        }
    }
    #[test]
    fn a_new_occupant_is_never_overwritten() {
        let (_root, p) = fixture();
        let mut held = PathBuf::new();
        let err = run(&p, |pair| {
            held = pair.spare.clone();
            fs::remove_file(&p).unwrap();
            fs::write(&p, "新文件").unwrap();
            false
        })
        .unwrap_err();
        assert!(err.to_string().contains("Rillmark-Recovery-"));
        assert_eq!(fs::read_to_string(p).unwrap(), "新文件");
        assert_eq!(fs::read_to_string(held).unwrap(), "原件");
    }
    #[test]
    fn unconfirmed_move_restores_the_original_without_a_spare_directory() {
        let (root, p) = fixture();
        let bin = root.path().join("mock-bin");
        assert!(
            run(&p, |_| {
                fs::rename(&p, &bin).unwrap();
                false
            })
            .is_err()
        );
        assert_eq!(fs::read_to_string(&p).unwrap(), "原件");
        assert_eq!(inspect(&p).unwrap().0, inspect(&bin).unwrap().0);
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 2);
    }
    #[test]
    fn directories_and_existing_hard_links_never_reach_the_shell() {
        let (root, p) = fixture();
        assert!(run(root.path(), |_| panic!()).is_err());
        fs::hard_link(&p, root.path().join("other")).unwrap();
        assert!(run(&p, |_| panic!()).is_err());
    }
}
