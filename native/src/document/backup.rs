//! Backups that must survive before the editor can discard a dirty buffer.
//! A worker writes and reads back each member. The UI rechecks their identities
//! when accepting the result, which might have waited behind an OS dialog.
use super::{File, Path, PathBuf, Read, Stamp, Write, fs, io, sync_parent};

#[derive(Debug)]
pub struct PendingBackup {
    folder: PathBuf,
    entries: Vec<(PathBuf, Stamp)>,
    published: bool,
}

fn changed() -> io::Error {
    io::Error::other("备份已被移动或修改，未替换当前编辑，请重新备份")
}

impl PendingBackup {
    pub fn new(root: &Path) -> io::Result<Self> {
        let folder = tempfile::Builder::new()
            .prefix("Rillmark-")
            .tempdir_in(root.canonicalize()?)?
            .keep();
        Ok(Self {
            folder,
            entries: Vec::new(),
            published: false,
        })
    }

    pub fn write(&mut self, name: &str, text: &str) -> io::Result<()> {
        if Path::new(name).file_name() != Some(name.as_ref()) || name.contains(['\\', ':']) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let path = self.folder.join(name);
        let mut out = File::create_new(&path)?;
        out.write_all(text.as_bytes())?;
        out.sync_all()?;
        let written = Stamp::of_file(&out)?;
        drop(out);
        // Last-write metadata may only settle after the writer closes.
        let mut file = File::open(&path)?;
        let stamp = Stamp::of_file(&file)?;
        if !written.same_file(&stamp) || stamp.size != text.len() as u64 {
            return Err(changed());
        }
        let mut buf = [0; 16384];
        for chunk in text.as_bytes().chunks(buf.len()) {
            file.read_exact(&mut buf[..chunk.len()])?;
            if &buf[..chunk.len()] != chunk {
                return Err(changed());
            }
        }
        if file.read(&mut buf[..1])? != 0
            || Stamp::of_file(&file)? != stamp
            || Stamp::at_path(&path)? != stamp
        {
            return Err(changed());
        }
        self.entries.push((path, stamp));
        Ok(())
    }

    pub fn flush(&self) -> io::Result<()> {
        let (member, _) = self.entries.first().ok_or(io::ErrorKind::InvalidInput)?;
        sync_parent(member)?;
        sync_parent(&self.folder)
    }

    fn current(&self) -> bool {
        self.folder.canonicalize().is_ok_and(|p| p == self.folder)
            && self
                .entries
                .iter()
                .all(|(path, expected)| Stamp::at_path(path).is_ok_and(|stamp| stamp == *expected))
    }

    pub fn publish(mut self) -> io::Result<String> {
        if self.entries.is_empty() || !self.current() {
            return Err(changed());
        }
        self.published = true;
        Ok(self
            .folder
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned())
    }
}

impl Drop for PendingBackup {
    fn drop(&mut self) {
        // Never recursively delete a user-visible directory. Another process
        // could have replaced it or added a file while the result was queued.
        if self.published || !self.current() {
            return;
        }
        for (path, expected) in &self.entries {
            if Stamp::at_path(path).is_ok_and(|stamp| stamp == *expected) {
                let _ = fs::remove_file(path);
            }
        }
        let _ = fs::remove_dir(&self.folder);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancellation_only_removes_our_own_unchanged_files() {
        let root = tempfile::tempdir().unwrap();
        let mut pending = PendingBackup::new(root.path()).unwrap();
        pending.write("原文.txt", "甲").unwrap();
        pending.write("本地.txt", "").unwrap();
        let dir = pending.folder.clone();
        let other = dir.join("家人笔记.md");
        fs::write(&other, "保留").unwrap();
        drop(pending);
        assert_eq!(fs::read_to_string(other).unwrap(), "保留");
        assert!(!dir.join("原文.txt").exists());
        assert!(!dir.join("本地.txt").exists());
    }

    #[test]
    fn folder_replacement_cannot_supply_a_different_backup_or_be_deleted() {
        let root = tempfile::tempdir().unwrap();
        let mut pending = PendingBackup::new(root.path()).unwrap();
        pending.write("本地稿.md", "正文").unwrap();
        pending.flush().unwrap();
        let dir = pending.folder.clone();
        let moved = root.path().join("转存");
        fs::rename(&dir, &moved).unwrap();
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("本地稿.md"), "同长").unwrap();
        assert!(pending.publish().is_err());
        assert_eq!(fs::read_to_string(dir.join("本地稿.md")).unwrap(), "同长");
        assert_eq!(fs::read_to_string(moved.join("本地稿.md")).unwrap(), "正文");
    }

    #[test]
    fn publishing_checks_each_member_including_the_empty_deleted_page() {
        let root = tempfile::tempdir().unwrap();
        let mut pending = PendingBackup::new(root.path()).unwrap();
        for path in ["../oops", ".", "", "a/b", "a\\b", "x:y"] {
            assert!(pending.write(path, "no").is_err());
        }
        let dir = pending.folder.clone();
        pending.write("1.txt", &"重试\r\n".repeat(7000)).unwrap();
        pending.write("2.txt", "").unwrap();
        pending.flush().unwrap();
        fs::write(dir.join("2.txt"), "其他").unwrap();
        assert!(pending.publish().is_err());
        assert!(dir.join("1.txt").exists());
        assert_eq!(fs::read_to_string(dir.join("2.txt")).unwrap(), "其他");
    }
}
