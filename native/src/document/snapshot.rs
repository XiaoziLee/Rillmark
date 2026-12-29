//! Staging for local version history and restoring to an independent file.
//! Never mix the visible editor window or unsaved patches into a disk snapshot.
use super::{Document, Path, Read, Write, io};
use tempfile::NamedTempFile;

impl Document {
    /// Return a private, synced file, still unpublished and automatically
    /// removed on failure. For a paged document, verify both the pathname
    /// and open descriptor before and after copying the bounded byte range.
    pub fn stage_snapshot(&self, directory: &Path) -> io::Result<NamedTempFile> {
        let mut file = NamedTempFile::new_in(directory)?;
        if let Some(text) = self.saved_text() {
            file.write_all(text.as_bytes())?;
        } else {
            let mut input = self.source()?;
            let bytes = io::copy(&mut (&mut input).take(self.size), file.as_file_mut())?;
            if bytes != self.size || input.read(&mut [0])? != 0 {
                return Err(io::Error::other("保存快照时文稿长度发生了变化"));
            }
            self.verify(&input)?;
        }
        file.as_file().sync_all()?;
        if file.as_file().metadata()?.len() != self.size {
            return Err(io::Error::other("历史快照未完整写入"));
        }
        Ok(file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{LIMIT, PAGE};
    use std::fs;

    #[test]
    fn exact_snapshot_preserves_bom_utf8_seams_and_heterogeneous_newlines() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("文稿.md");
        for size in [LIMIT, LIMIT + 1, 3 * LIMIT + 7] {
            let mut raw = b"\xef\xbb\xbf".to_vec();
            raw.resize(PAGE as usize - 1, b'x');
            raw.extend_from_slice("🌿\r\n甲\r乙\n".as_bytes());
            raw.resize(size as usize, b'y');
            fs::write(&path, &raw).unwrap();
            let doc = Document::open(&path).unwrap();
            assert_eq!(doc.is_paged(), size > LIMIT);
            let temp = doc.stage_snapshot(dir.path()).unwrap();
            assert_eq!(fs::read(temp.path()).unwrap(), raw);
            assert_eq!(fs::read(&path).unwrap(), raw);
            drop(temp);
            assert_eq!(dir.path().read_dir().unwrap().count(), 1);
        }
    }

    #[test]
    fn a_same_size_replacement_at_the_original_path_is_not_a_saved_snapshot() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("长稿.md");
        fs::write(&path, vec![b'a'; LIMIT as usize + 1]).unwrap();
        let doc = Document::open(&path).unwrap();
        fs::rename(&path, dir.path().join("old.md")).unwrap();
        fs::write(&path, vec![b'b'; LIMIT as usize + 1]).unwrap();
        assert!(doc.stage_snapshot(dir.path()).is_err());
        assert_eq!(dir.path().read_dir().unwrap().count(), 2);
        assert_eq!(fs::read(&path).unwrap()[0], b'b');
    }
}
