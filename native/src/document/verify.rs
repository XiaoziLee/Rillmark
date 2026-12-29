//! Validate both the file descriptor we are using and the entry the user
//! opened. A rename plus replacement can leave the old descriptor valid.
#[cfg(windows)]
mod windows;
use super::{Document, regular};
use std::{
    fs::{File, Metadata},
    io,
    time::SystemTime,
};

#[derive(Debug, Clone, PartialEq, serde::Deserialize, serde::Serialize)]
pub(crate) struct Stamp {
    pub(super) size: u64,
    modified: Option<SystemTime>,
    #[cfg(unix)]
    identity: (u64, u64, i64, i64),
    #[cfg(windows)]
    identity: (u64, u64, u32),
    #[cfg(windows)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    key: Option<windows::FileKey>,
}

impl Stamp {
    #[cfg(windows)]
    pub(super) fn writer_name(&self) -> io::Result<String> {
        let key = self
            .key
            .as_ref()
            .ok_or_else(|| io::Error::other("保存目标缺少文件标识"))?;
        Ok(format!(r"Local\Rillmark.Write.{key:02x?}"))
    }

    pub(super) fn of_file(file: &File) -> io::Result<Self> {
        let stamp = Self::of(&file.metadata()?);
        #[cfg(windows)]
        let stamp = Self {
            key: Some(windows::key(file)?),
            ..stamp
        };
        Ok(stamp)
    }

    /// A successful rename must not be reported as a failed write if its
    /// final stamp is unavailable. Lack of proof prevents a later overwrite.
    pub(super) fn moved(&self, file: &File, path: &std::path::Path) -> Option<Self> {
        let observed = Self::of_file(file).ok()?;
        if self.same_file(&observed) {
            return Some(observed);
        }
        #[cfg(windows)]
        return windows::reconcile(self, observed, &Self::at_path(path).ok()?);
        #[cfg(unix)]
        {
            let _ = path;
            None
        }
    }

    pub(super) fn at_path(path: &std::path::Path) -> io::Result<Self> {
        Self::with_meta(path, &regular(path)?)
    }

    pub(super) fn with_meta(path: &std::path::Path, meta: &Metadata) -> io::Result<Self> {
        #[cfg(unix)]
        let _ = path;
        let stamp = Self::of(meta);
        #[cfg(windows)]
        let stamp = {
            use std::os::windows::fs::OpenOptionsExt;
            use windows_sys::Win32::Storage::FileSystem::{
                FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES,
            };
            let file = File::options()
                .access_mode(FILE_READ_ATTRIBUTES)
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
                .open(path)?;
            let meta = file.metadata()?;
            if !meta.is_file() || Self::of(&meta) != stamp {
                return Err(io::Error::other("文稿在检查时已更改，请重试"));
            }
            Self {
                key: Some(windows::key(&file)?),
                ..stamp
            }
        };
        Ok(stamp)
    }

    pub(super) fn same_file(&self, other: &Self) -> bool {
        #[cfg(unix)]
        {
            (self.identity.0, self.identity.1) == (other.identity.0, other.identity.1)
        }
        #[cfg(windows)]
        {
            self.key.is_some() && self.key == other.key
        }
    }

    #[cfg(target_os = "macos")]
    pub(super) fn only_status_time_differs(&self, current: &Self) -> bool {
        self != current
            && self.modified.is_some()
            && self.modified == current.modified
            && self.size == current.size
            && self.same_file(current)
    }

    pub(super) fn recovers(&self, current: &Self, transition: bool) -> bool {
        // Only imported journals from before Windows file IDs may lack
        // a key. The reopened document adopts the current, keyed stamp.
        #[cfg(windows)]
        if self.key.is_none() {
            return *self
                == Self {
                    key: None,
                    ..current.clone()
                };
        }
        self == current || transition && self.after_rename(current)
    }

    /// A pending rename can change Unix ctime. On Windows NTFS can
    /// restore a previous creation time, and the replacement can lose
    /// TEMPORARY or ARCHIVE. Only the pending recovery journal may use
    /// this comparison. Commits always verify full keyed stamps.
    fn after_rename(&self, current: &Self) -> bool {
        #[cfg(windows)]
        {
            use windows_sys::Win32::Storage::FileSystem::{
                FILE_ATTRIBUTE_ARCHIVE, FILE_ATTRIBUTE_NORMAL, FILE_ATTRIBUTE_TEMPORARY,
            };
            const ALLOWED: u32 =
                FILE_ATTRIBUTE_ARCHIVE | FILE_ATTRIBUTE_NORMAL | FILE_ATTRIBUTE_TEMPORARY;
            if self.identity.1 != current.identity.1
                || (self.identity.2 ^ current.identity.2) & !ALLOWED != 0
            {
                return false;
            }
        }
        self.modified.is_some()
            && self.size == current.size
            && self.modified == current.modified
            && self.same_file(current)
    }
    pub(crate) fn of(meta: &Metadata) -> Self {
        #[cfg(unix)]
        use std::os::unix::fs::MetadataExt;
        #[cfg(windows)]
        use std::os::windows::fs::MetadataExt;
        Self {
            size: meta.len(),
            modified: meta.modified().ok(),
            #[cfg(unix)]
            identity: (meta.dev(), meta.ino(), meta.ctime(), meta.ctime_nsec()),
            #[cfg(windows)]
            identity: (
                meta.creation_time(),
                meta.last_write_time(),
                meta.file_attributes(),
            ),
            #[cfg(windows)]
            key: None,
        }
    }
}

impl Document {
    /// Compare a saved reading position to the snapshot we actually opened,
    /// never to whatever happens to occupy the same path at close time.
    pub fn position_revision(&self) -> Option<String> {
        let stamp = self.stamp.as_ref()?;
        stamp.modified?;
        serde_json::to_string(stamp).ok()
    }

    pub(super) fn verify(&self, source: &File) -> io::Result<()> {
        let exact = self.verify_exact(source);
        #[cfg(target_os = "macos")]
        if exact.is_err() && self.is_paged() && self.verified_generation_stamp(source).is_some() {
            return Ok(());
        }
        exact
    }

    pub(super) fn verify_exact(&self, source: &File) -> io::Result<()> {
        let current = Stamp::at_path(&self.path)?;
        if self.stamp.as_ref() != Some(&current) || Stamp::of_file(source)? != current {
            return Err(io::Error::other("磁盘上的文档已被替换或更改，未写入文件"));
        }
        Ok(())
    }
    pub fn relocation_source(&self) -> io::Result<File> {
        self.source()
    }
    // Preserve the original bytes. A rename can change Unix ctime. Use
    // the already verified descriptor, not a subsequent open of the name.
    pub fn relocated(&mut self, path: std::path::PathBuf, source: File) {
        self.path = path;
        self.stamp = self
            .stamp
            .as_ref()
            .and_then(|before| before.moved(&source, &self.path));
    }
    pub(super) fn source(&self) -> io::Result<File> {
        regular(&self.path)?;
        let file = File::open(&self.path)?;
        self.verify(&file)?;
        Ok(file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::LIMIT;
    #[test]
    fn same_bytes_at_a_replaced_path_do_not_authorize_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("原件.md");
        let old = dir.path().join("旧版.md");
        let bytes = "同一内容🌱\r\n".as_bytes();
        std::fs::write(&path, bytes).unwrap();
        let mut doc = Document::open(&path).unwrap();
        let revision = doc.position_revision().unwrap();
        std::fs::rename(&path, &old).unwrap();
        std::fs::write(&path, bytes).unwrap();
        let now = Document::open(&path).unwrap();
        assert_ne!(now.position_revision().unwrap(), revision);
        assert!(doc.save("编辑结果".into()).is_err());
        assert!(Document::save_as(Some(&doc), &path, "不得覆盖".into()).is_err());
        assert_eq!(std::fs::read(old).unwrap(), bytes);
        assert_eq!(std::fs::read(path).unwrap(), bytes);
        assert_eq!(doc.saved_text().unwrap().as_bytes(), bytes);
        assert_eq!(doc.position_revision().unwrap(), revision);
    }

    #[test]
    fn replacing_the_source_after_staging_preserves_both_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("稿件.md");
        let old = dir.path().join("原稿.md");
        let bytes = vec![b'a'; LIMIT as usize + 7];
        std::fs::write(&path, &bytes).unwrap();
        let doc = Document::open(&path).unwrap();
        let prepared = doc
            .stage_live(0, vec![])
            .unwrap()
            .prepare(0, vec![])
            .unwrap();
        std::fs::rename(&path, &old).unwrap();
        let mut replacement = bytes.clone();
        *replacement.last_mut().unwrap() = b'b';
        std::fs::write(&path, &replacement).unwrap();
        assert!(prepared.commit().is_err());
        assert_eq!(std::fs::read(&old).unwrap(), bytes);
        assert_eq!(std::fs::read(&path).unwrap(), replacement);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[test]
    fn detects_replaced_file_even_if_length_and_modified_time_match() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("tracked.md");
        let f = File::create(&path).unwrap();
        f.set_len(LIMIT + 1).unwrap();
        let initial = Document::open(&path).unwrap();
        let stamp = f.metadata().unwrap().modified().unwrap();
        std::fs::rename(&path, temp.path().join("original.md")).unwrap();
        let other = File::create(&path).unwrap();
        other.set_len(LIMIT + 1).unwrap();
        other.set_modified(stamp).unwrap();
        assert!(initial.verify(&f).is_err());
        assert!(initial.read_page(0).is_err());
    }
}
