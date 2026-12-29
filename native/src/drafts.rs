//! Ordinary snapshots are anonymous text. Large drafts additionally need
//! private origin metadata to reassemble their unchanged spans. Each has a
//! random locked lease separate from its atomically replaced data file.
mod pages;
pub use pages::Update;
use std::{
    fs::{self, File, Metadata, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    time::SystemTime,
};
use tempfile::{Builder, NamedTempFile};

const TOKEN: usize = 24;
const PREFIX: &str = "session-";

pub(crate) fn private_root(dir: &Path, create: bool) -> io::Result<()> {
    if create {
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.recursive(true).create(dir)?;
    }
    let meta = fs::symlink_metadata(dir)?;
    if !meta.is_dir() || !private(&meta) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(())
}

#[cfg(unix)]
fn private(meta: &Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    meta.mode() & 0o077 == 0 && (meta.is_dir() || meta.nlink() == 1)
}

#[cfg(windows)]
fn private(meta: &Metadata) -> bool {
    // Inherit the user's LocalAppData DACL. Never follow a reparse point.
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes() & 0x400 == 0
}

pub(crate) fn safe_file(path: &Path) -> io::Result<Metadata> {
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() || !private(&meta) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(meta)
}

fn candidate(path: &Path) -> bool {
    path.file_name()
        .and_then(|s| s.to_str())
        .and_then(|s| s.strip_prefix(PREFIX))
        .and_then(|s| {
            s.strip_suffix(".draft")
                .or_else(|| s.strip_suffix(".pages"))
        })
        .is_some_and(|s| s.len() == TOKEN && s.bytes().all(|c| c.is_ascii_alphanumeric()))
}

struct Lease {
    lock: File,
    path: PathBuf,
    pages: bool,
}

impl Drop for Lease {
    fn drop(&mut self) {
        // File locks may outlive close() when a descriptor was duplicated
        // during concurrent process creation. Ownership ends with this
        // lease, independently of other references to its file description.
        let _ = self.lock.unlock();
    }
}

#[cfg(test)]
thread_local! {
    static FAIL_CHECKPOINT_SYNC: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

impl Lease {
    fn new(dir: &Path) -> io::Result<Self> {
        private_root(dir, true)?;
        crate::document::sync_parent(dir)?;
        let temp = Builder::new()
            .prefix(PREFIX)
            .suffix(".lease")
            .rand_bytes(TOKEN)
            .tempfile_in(dir)?;
        temp.as_file().try_lock()?;
        let (lock, path) = temp.keep().map_err(|err| err.error)?;
        Ok(Self {
            lock,
            path,
            pages: false,
        })
    }

    fn claim(data: &Path) -> io::Result<Self> {
        let path = data.with_extension("lease");
        safe_file(&path)?;
        let lock = OpenOptions::new().read(true).write(true).open(&path)?;
        lock.try_lock()?;
        let lease = Self {
            lock,
            path,
            pages: data.extension().is_some_and(|s| s == "pages"),
        };
        lease.verify()?;
        safe_file(data)?;
        Ok(lease)
    }

    fn verify(&self) -> io::Result<()> {
        private_root(self.path.parent().unwrap(), false)?;
        let current = safe_file(&self.path)?;
        let held = self.lock.metadata()?;
        #[cfg(unix)]
        let same = {
            use std::os::unix::fs::MetadataExt;
            current.dev() == held.dev() && current.ino() == held.ino()
        };
        #[cfg(windows)]
        let same = current.created()? == held.created()?;
        if same {
            Ok(())
        } else {
            Err(io::ErrorKind::PermissionDenied.into())
        }
    }

    fn data(&self) -> PathBuf {
        self.path
            .with_extension(if self.pages { "pages" } else { "draft" })
    }

    fn write(&self, text: &str) -> io::Result<()> {
        self.verify()?;
        let mut temp = NamedTempFile::new_in(self.path.parent().unwrap())?;
        temp.write_all(text.as_bytes())?;
        temp.as_file().sync_all()?;
        self.verify()?;
        let data = self.data();
        if data.try_exists()? {
            safe_file(&data)?;
            temp.persist(data)
        } else {
            temp.persist_noclobber(data)
        }
        .map_err(|err| err.error)?;
        // Publishing the snapshot and its lease must precede the receipt.
        // This error can occur after the old snapshot has been replaced.
        #[cfg(test)]
        if FAIL_CHECKPOINT_SYNC.take() {
            return Err(io::Error::other("injected checkpoint directory failure"));
        }
        crate::document::sync_parent(&self.path)
    }

    fn discard(self) -> io::Result<()> {
        self.verify()?;
        let data = self.data();
        if data.try_exists()? {
            safe_file(&data)?;
            fs::remove_file(data)?;
        }
        fs::remove_file(&self.path)?;
        crate::document::sync_parent(&self.path)
    }
}

#[derive(Default)]
pub struct Drafts {
    root: Option<PathBuf>,
    active: Option<Lease>,
    writer: Option<pages::Writer>,
}
pub enum Recovered {
    Text(String),
    Pages(Box<(super::document::Document, serde_json::Value)>),
}
pub enum Decision {
    Recover,
    Later,
    Discard,
}

impl Drafts {
    #[cfg(not(test))]
    pub fn local() -> Self {
        Self {
            root: dirs::data_local_dir()
                .filter(|p| p.is_absolute())
                .map(|p| p.join("local.rillmark.editor").join("Drafts")),
            active: None,
            writer: None,
        }
    }
    #[cfg(test)]
    pub fn at(path: &Path) -> Self {
        Self {
            root: Some(path.join("Drafts")),
            active: None,
            writer: None,
        }
    }

    pub fn write(&mut self, text: &str) -> io::Result<()> {
        if self.writer.is_some() {
            return Err(io::Error::other("草稿类型不匹配"));
        }
        let root = self.root.as_ref().ok_or(io::ErrorKind::NotFound)?;
        if self.active.is_none() {
            self.active = Some(Lease::new(root)?);
        }
        self.active.as_ref().unwrap().write(text)
    }

    pub fn clear(&mut self) -> io::Result<()> {
        if let Some(writer) = self.writer.take() {
            writer.stop()?.discard()?;
        }
        if let Some(lease) = self.active.take() {
            lease.discard()?;
        }
        Ok(())
    }

    #[cfg(test)]
    pub fn recover(
        &mut self,
        choose: impl FnMut(SystemTime, u64) -> Decision,
    ) -> io::Result<Option<String>> {
        match self.recover_any(choose)? {
            Some(Recovered::Text(text)) => Ok(Some(text)),
            Some(Recovered::Pages(_)) => panic!("expected a normal draft"),
            None => Ok(None),
        }
    }

    pub fn recover_any(
        &mut self,
        mut choose: impl FnMut(SystemTime, u64) -> Decision,
    ) -> io::Result<Option<Recovered>> {
        if self.active.is_some() || self.writer.is_some() {
            return Ok(None);
        }
        let Some(root) = &self.root else {
            return Ok(None);
        };
        if !root.try_exists()? {
            return Ok(None);
        }
        private_root(root, false)?;
        let mut items = Vec::new();
        for entry in fs::read_dir(root)? {
            let path = entry?.path();
            if candidate(&path)
                && let Ok(meta) = safe_file(&path)
            {
                items.push((meta.modified()?, meta.len(), path));
            }
        }
        items.sort_unstable_by_key(|item| std::cmp::Reverse(item.0));
        let mut queue: std::collections::VecDeque<_> =
            items.into_iter().map(|row| (false, row)).collect();
        while let Some((deferred, (time, len, data))) = queue.pop_front() {
            let Ok(lease) = Lease::claim(&data) else {
                continue;
            };
            if !deferred && !queue.is_empty() && lease.pages && pages::Writer::stale_origin(&lease)
            {
                queue.push_back((true, (time, len, data)));
                continue;
            }
            match choose(time, len) {
                Decision::Later => continue,
                Decision::Discard => lease.discard()?,
                Decision::Recover => {
                    lease.verify()?;
                    safe_file(&data)?;
                    if lease.pages {
                        let (writer, document, response) = pages::Writer::recover(lease)?;
                        self.writer = Some(writer);
                        return Ok(Some(Recovered::Pages(Box::new((document, response)))));
                    }
                    let text = fs::read_to_string(&data)?;
                    self.active = Some(lease);
                    return Ok(Some(Recovered::Text(text)));
                }
            }
        }
        Ok(None)
    }
}

impl Drop for Drafts {
    fn drop(&mut self) {
        // A normal process teardown without explicit discard must leave
        // the latest complete transaction available to the next process.
        if let Some(writer) = self.writer.take() {
            let _ = writer.stop();
        }
    }
}

pub fn prompt(modified: SystemTime, length: u64) -> Decision {
    use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
    let minutes = modified.elapsed().unwrap_or_default().as_secs() / 60;
    let age = if minutes == 0 {
        "刚刚".to_owned()
    } else {
        format!("{minutes} 分钟前")
    };
    let answer=MessageDialog::new().set_title("Rillmark · 恢复未保存的文档")
        .set_description(format!(
            "找到一份上次未正常关闭的草稿（{age}，{length} 字节）。\n“是”恢复为新副本，“否”进入删除确认，“取消”留到下次。\n大文档需要保留原件，恢复后只能另存为新文件。"
        ))
        .set_buttons(MessageButtons::YesNoCancel).show();
    match answer {
        MessageDialogResult::Yes => Decision::Recover,
        MessageDialogResult::No => {
            if MessageDialog::new()
                .set_level(MessageLevel::Warning)
                .set_title("删除这份草稿？")
                .set_description("删除后将无法从 Rillmark 恢复这份草稿。选择“否”可保留到下次。")
                .set_buttons(MessageButtons::YesNo)
                .show()
                == MessageDialogResult::Yes
            {
                Decision::Discard
            } else {
                Decision::Later
            }
        }
        _ => Decision::Later,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn retired_session_releases_draft_even_if_another_descriptor_stays_open() {
        let tmp = tempfile::tempdir().unwrap();
        let mut old = Drafts::at(tmp.path());
        old.write("保留草稿🪐").unwrap();
        // Simulate a duplicate descriptor still held between fork and exec.
        let descriptor = old.active.as_ref().unwrap().lock.try_clone().unwrap();
        let mut next = Drafts::at(tmp.path());
        assert!(
            next.recover(|_, _| panic!("draft still owned"))
                .unwrap()
                .is_none()
        );
        drop(old);
        assert_eq!(
            next.recover(|_, _| Decision::Recover).unwrap().as_deref(),
            Some("保留草稿🪐")
        );
        drop(descriptor);
        let mut third = Drafts::at(tmp.path());
        assert!(
            third
                .recover(|_, _| panic!("draft claimed by next editor"))
                .unwrap()
                .is_none()
        );
        next.clear().unwrap();
    }

    #[test]
    fn ordinary_checkpoint_needs_directory_confirmation_and_can_retry() {
        let dir = tempfile::tempdir().unwrap();
        let mut draft = Drafts::at(dir.path());
        draft.write("前稿").unwrap();
        FAIL_CHECKPOINT_SYNC.set(true);
        assert!(draft.write("未确认的替换").is_err());
        let path = draft.active.as_ref().unwrap().data();
        assert_eq!(fs::read_to_string(&path).unwrap(), "未确认的替换");
        draft.write("\u{feff}重试\r\n后续输入🌏").unwrap();
        drop(draft);
        let mut resumed = Drafts::at(dir.path());
        let text = resumed.recover(|_, _| Decision::Recover).unwrap().unwrap();
        assert_eq!(text, "\u{feff}重试\r\n后续输入🌏");
        resumed.clear().unwrap();
        assert!(!path.exists());
    }

    #[test]
    fn concurrent_instances_never_take_each_others_lock_or_snapshot() {
        let tmp = tempfile::tempdir().unwrap();
        let mut one = Drafts::at(tmp.path());
        let mut two = Drafts::at(tmp.path());
        one.write("旧内容").unwrap();
        one.write("\u{feff}最新🌕\r\n").unwrap();
        two.write("另一窗口").unwrap();
        let mut next = Drafts::at(tmp.path());
        assert!(
            next.recover(|_, _| panic!("live sessions must be invisible"))
                .unwrap()
                .is_none()
        );
        drop(one);
        assert_eq!(
            next.recover(|_, _| Decision::Recover).unwrap().unwrap(),
            "\u{feff}最新🌕\r\n"
        );
        two.clear().unwrap();
        let mut other = Drafts::at(tmp.path());
        assert!(
            other
                .recover(|_, _| panic!("recovery is itself locked"))
                .unwrap()
                .is_none()
        );
        next.write("编辑恢复的副本").unwrap();
        drop(next);
        assert_eq!(
            other.recover(|_, _| Decision::Recover).unwrap().unwrap(),
            "编辑恢复的副本"
        );
        other.clear().unwrap();
        assert_eq!(fs::read_dir(tmp.path().join("Drafts")).unwrap().count(), 0);
    }

    #[test]
    fn postponement_preserves_empty_text_and_discard_is_scoped() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("Drafts");
        let mut store = Drafts::at(tmp.path());
        store.write("").unwrap();
        fs::write(dir.join("other.draft"), "unrelated").unwrap();
        fs::create_dir(dir.join("other")).unwrap();
        drop(store);
        let mut next = Drafts::at(tmp.path());
        assert!(next.recover(|_, _| Decision::Later).unwrap().is_none());
        assert_eq!(
            next.recover(|_, _| Decision::Recover).unwrap(),
            Some(String::new())
        );
        drop(next);
        let mut last = Drafts::at(tmp.path());
        assert!(last.recover(|_, _| Decision::Discard).unwrap().is_none());
        assert_eq!(
            fs::read_to_string(dir.join("other.draft")).unwrap(),
            "unrelated"
        );
        assert!(dir.join("other").is_dir());
        assert_eq!(fs::read_dir(dir).unwrap().count(), 2);
    }

    #[cfg(unix)]
    #[test]
    fn private_modes_and_replaced_paths_are_checked_before_writing_or_removing() {
        use std::os::unix::fs::{MetadataExt, symlink};
        let tmp = tempfile::tempdir().unwrap();
        let mut store = Drafts::at(tmp.path());
        store.write("original").unwrap();
        let dir = tmp.path().join("Drafts");
        assert_eq!(fs::metadata(&dir).unwrap().mode() & 0o777, 0o700);
        let lease = store.active.as_ref().unwrap();
        let data = lease.data();
        for p in [&lease.path, &data] {
            assert_eq!(fs::metadata(p).unwrap().mode() & 0o777, 0o600);
        }
        let other = tmp.path().join("unrelated");
        fs::write(&other, "keep me").unwrap();
        fs::remove_file(&data).unwrap();
        symlink(&other, &data).unwrap();
        assert!(store.write("replaced").is_err());
        assert!(store.clear().is_err());
        assert_eq!(fs::read_to_string(other).unwrap(), "keep me");
        assert!(data.is_symlink());
    }
}
