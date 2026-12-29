//! External changes are only hints until the user chooses to compare a
//! version. The quick check reads only metadata. The sample monitor can
//! compare requested pages or the saved bytes of an ordinary document.
mod sample;
use super::{Document, LIMIT, PAGE, Stamp, read_text};
use serde_json::{Value, json};
use std::{fs, io, path::PathBuf};

#[derive(Debug, Clone)]
pub struct DiskVersion {
    path: PathBuf,
    stamp: Stamp,
    page: u64,
    offset: u64,
    shown: String,
}

impl DiskVersion {
    fn current(path: &std::path::Path) -> io::Result<Stamp> {
        if path.canonicalize()? != path {
            return Err(io::Error::other("原件位置已改变"));
        }
        Stamp::at_path(path)
    }

    /// Navigating to another section alone does not imply an external edit.
    pub fn changed_since(&self, old: &Self) -> bool {
        self.path != old.path
            || self.stamp != old.stamp
            || self.page == old.page && (self.offset != old.offset || self.shown != old.shown)
    }

    fn verify(&self) -> io::Result<()> {
        if Self::current(&self.path)? != self.stamp {
            return Err(io::Error::other("磁盘文稿已再次更改，请重新查看差异。"));
        }
        Ok(())
    }

    /// Reopen the exact version that was shown in the comparison. Loading a
    /// large replacement decodes just its initial window.
    pub fn reopen(&self) -> io::Result<(Document, Value)> {
        self.verify()?;
        let doc = Document::open(&self.path)?;
        if doc.stamp.as_ref() != Some(&self.stamp) || doc.path != self.path {
            return Err(io::Error::other("磁盘版本已经改变"));
        }
        let message = doc.opened(0)?;
        // A synchronizer can preserve timestamps on an in-place write.
        // Compare the bytes the user actually saw before accepting the reload.
        let matches = if let Some(source) = doc.saved_text() {
            // A formerly large file may now be small. Its preview can still
            // represent just one section, even an empty one beyond EOF.
            let start = self.offset as usize;
            source.get(start..start + self.shown.len()) == Some(self.shown.as_str())
        } else if self.page == 0 {
            self.offset == 0 && message["text"].as_str() == Some(self.shown.as_str())
        } else {
            let (offset, text) = doc.read_page(self.page * PAGE)?;
            offset == self.offset && text == self.shown
        };
        if !matches {
            return Err(io::Error::other("磁盘对照内容已改变，请重新查看差异。"));
        }
        self.verify()?;
        Ok((doc, message))
    }
}

#[derive(Debug, PartialEq, serde::Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum DiskState {
    Current,
    Modified {
        size: u64,
        #[serde(rename = "mismatchPage", skip_serializing_if = "Option::is_none")]
        mismatch_page: Option<u64>,
    },
    Missing,
    Unavailable,
}

impl Document {
    /// Read the replacement only on demand. For comparisons involving a
    /// large document the same nominal page is used on both sides, even
    /// when the new file has shrunk below the paging threshold.
    pub fn disk_preview(
        &self,
        page: u64,
    ) -> impl FnOnce() -> io::Result<(DiskVersion, Value)> + Send + 'static {
        let path = self.path.clone();
        let paged = self.is_paged();
        let max_pages = if paged { self.size.div_ceil(PAGE) } else { 1 };
        move || {
            if page >= max_pages {
                return Err(io::Error::other("对照区段超出已打开文稿范围"));
            }
            let stamp = DiskVersion::current(&path)?;
            let size = stamp.size;
            let fragment = paged || size > LIMIT;
            let start = page * PAGE;
            let (offset, text) = if !fragment {
                let file = fs::File::open(&path)?;
                if Stamp::of_file(&file)? != stamp {
                    return Err(io::Error::other("磁盘版本已经改变"));
                }
                (0, read_text(&file)?)
            } else if start >= size {
                (size, String::new())
            } else {
                let other = Self {
                    directory_warning: false,
                    path: path.clone(),
                    original: None,
                    #[cfg(target_os = "macos")]
                    generation: None,
                    size,
                    stamp: Some(stamp.clone()),
                };
                let (offset, source) = other.read_page(start)?;
                (offset, source.into_owned())
            };
            let info =
                json!({"size":size,"fragment":fragment,"page":page,"offset":offset,"text":text});
            let revision = DiskVersion {
                path,
                stamp,
                page,
                offset,
                shown: text,
            };
            revision.verify()?;
            Ok((revision, info))
        }
    }

    // Capture only the saved identity. No cloning of potentially multi-MiB
    // text, and no filesystem calls on the window thread.
    pub fn check_disk(&self) -> impl FnOnce() -> DiskState + Send + 'static {
        let path = self.path.clone();
        let base = self.stamp.clone();
        move || {
            let stamp = match Stamp::at_path(&path) {
                Ok(stamp) => stamp,
                Err(error) if error.kind() == io::ErrorKind::NotFound => return DiskState::Missing,
                _ => return DiskState::Unavailable,
            };
            if !path.canonicalize().is_ok_and(|p| p == path) {
                return DiskState::Unavailable;
            }
            if base.as_ref() == Some(&stamp) {
                DiskState::Current
            } else {
                DiskState::Modified {
                    size: stamp.size,
                    mismatch_page: None,
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::DiskState::*;
    use super::*;

    fn modified(size: u64) -> DiskState {
        Modified {
            size,
            mismatch_page: None,
        }
    }

    #[test]
    fn ordinary_save_and_save_as_rebind_to_the_new_file_identity() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("同名.md");
        let mut doc = Document::save_as(None, &path, "甲".into()).unwrap();
        assert_eq!(doc.check_disk()(), Current);
        let old = doc.check_disk();
        doc.save("乙乙".into()).unwrap();
        assert_eq!(old(), modified(6));
        assert_eq!(doc.check_disk()(), Current);
        assert!(doc.relocation_source().is_ok());
        let dest = dir.path().join("另存.md");
        fs::write(&dest, "old").unwrap();
        let saved = Document::save_as(Some(&doc), &dest, "副本".into()).unwrap();
        assert_eq!(saved.check_disk()(), Current);
        fs::write(&path, "external").unwrap();
        assert_eq!(doc.check_disk()(), modified(8));
        assert_eq!(saved.check_disk()(), Current);
    }

    #[test]
    fn detects_in_place_edit_atomic_swap_move_delete_and_nonregular_replacement() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sync.md");
        fs::write(&path, "before").unwrap();
        let doc = Document::open(&path).unwrap();
        let inspect = || doc.check_disk()();
        fs::write(&path, "after").unwrap();
        assert_eq!(inspect(), modified(5));
        let mut swap = tempfile::NamedTempFile::new_in(dir.path()).unwrap();
        std::io::Write::write_all(&mut swap, b"update").unwrap();
        swap.persist(&path).unwrap();
        assert_eq!(inspect(), modified(6));
        let renamed = dir.path().join("renamed.md");
        fs::rename(&path, &renamed).unwrap();
        assert_eq!(inspect(), Missing);
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&renamed, &path).unwrap();
            assert_eq!(inspect(), Unavailable);
            fs::remove_file(&path).unwrap();
        }
        fs::rename(&renamed, &path).unwrap();
        fs::remove_file(&path).unwrap();
        assert_eq!(inspect(), Missing);
        fs::create_dir(&path).unwrap();
        assert_eq!(inspect(), Unavailable);
        assert_eq!(doc.saved_text(), Some("before"));
    }

    #[test]
    fn polling_a_sparse_non_utf8_file_does_not_open_or_decode_its_contents() {
        let file = tempfile::NamedTempFile::new().unwrap();
        let bytes = 1u64 << 30;
        std::io::Write::write_all(&mut file.as_file(), &[0xff]).unwrap();
        file.as_file().set_len(bytes).unwrap();
        let doc = Document::open(file.path()).unwrap();
        assert!(doc.is_paged());
        assert_eq!(doc.check_disk()(), Current);
        file.as_file().set_len(bytes + 1).unwrap();
        assert_eq!(doc.check_disk()(), modified(bytes + 1));
    }

    #[test]
    fn reload_rechecks_the_exact_preview_even_if_metadata_survives() {
        use std::io::{Seek, SeekFrom, Write};
        for page in [None, Some(0), Some(12)] {
            let mut f = tempfile::NamedTempFile::new().unwrap();
            if page.is_some() {
                f.as_file().set_len(LIMIT + 13).unwrap();
            }
            let start = page.unwrap_or(0) * PAGE;
            f.seek(SeekFrom::Start(start)).unwrap();
            f.write_all("原稿\r\n".as_bytes()).unwrap();
            let doc = Document::open(f.path()).unwrap();
            let (mut seen, _) = doc.disk_preview(start / PAGE)().unwrap();
            seen.reopen().unwrap();
            if page.is_some() {
                let (another, _) = doc.disk_preview(1)().unwrap();
                assert!(!another.changed_since(&seen));
            }
            f.seek(SeekFrom::Start(start)).unwrap();
            f.write_all("外改\r\n".as_bytes()).unwrap();
            // Model an in-place update on a volume whose timestamps do not
            // distinguish these writes. File identity and length are real.
            seen.stamp = Stamp::at_path(f.path()).unwrap();
            seen.verify().unwrap();
            assert!(seen.reopen().is_err());
            let (new, _) = doc.disk_preview(start / PAGE)().unwrap();
            assert!(new.changed_since(&seen));
            new.reopen().unwrap();
        }
    }

    #[test]
    fn reload_of_shrunken_document_compares_only_the_displayed_range() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("缩短.md");
        fs::write(&path, vec![b'x'; LIMIT as usize + 1]).unwrap();
        let before = Document::open(&path).unwrap();
        let changed = format!("{}🌏\r\n末段", "y".repeat(PAGE as usize - 1));
        fs::write(&path, &changed).unwrap();
        for page in [0, 1, 2] {
            let (seen, _) = before.disk_preview(page)().unwrap();
            assert_eq!(seen.reopen().unwrap().1["text"], changed);
        }
    }

    #[test]
    fn compare_preserves_bytes_and_rejects_invalid_or_moved_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("file.md");
        fs::write(&path, "旧稿").unwrap();
        let doc = Document::open(&path).unwrap();
        let text = "\u{feff}新稿\r\n🌏\r";
        fs::write(&path, text).unwrap();
        let (revision, preview) = doc.disk_preview(0)().unwrap();
        assert_eq!(
            preview,
            json!({"size":text.len(),"fragment":false,"page":0,"offset":0,"text":text})
        );
        assert!(doc.disk_preview(1)().is_err());
        fs::write(&path, [0xff]).unwrap();
        assert!(revision.verify().is_err());
        assert!(doc.disk_preview(0)().is_err());
        fs::remove_file(&path).unwrap();
        assert!(doc.disk_preview(0)().is_err());
        assert_eq!(doc.saved_text(), Some("旧稿"));
    }

    #[test]
    fn large_comparison_reads_only_one_utf8_safe_page_and_handles_truncation() {
        use std::io::{Seek, SeekFrom, Write};
        let mut file = tempfile::NamedTempFile::new().unwrap();
        let path = file.path().to_owned();
        let doc = Document::open(&path).unwrap();
        file.as_file().set_len(1 << 30).unwrap();
        file.seek(SeekFrom::Start(PAGE - 1)).unwrap();
        file.write_all("🌏hello".as_bytes()).unwrap();
        let (_, first) = doc.disk_preview(0)().unwrap();
        assert_eq!(first["fragment"], true);
        assert_eq!(first["text"].as_str().unwrap().len(), PAGE as usize - 1);
        let doc = Document::open(&path).unwrap();
        file.seek(SeekFrom::Start(0)).unwrap();
        file.write_all(&[0xff]).unwrap();
        let (_, second) = doc.disk_preview(1)().unwrap();
        assert_eq!(second["offset"], PAGE - 1);
        assert!(second["text"].as_str().unwrap().starts_with("🌏hello"));
        assert_eq!(second["text"].as_str().unwrap().len(), PAGE as usize + 1);
        fs::write(&path, "变短").unwrap();
        let (_, empty) = doc.disk_preview(1)().unwrap();
        assert_eq!(empty["fragment"], true);
        assert_eq!(empty["text"], "");
        assert!(doc.disk_preview(u64::MAX)().is_err());
    }
}
