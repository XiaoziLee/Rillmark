//! Local revisions are opt-in. They are separate from recovery drafts and
//! shared across windows via an atomic catalog and immutable text snapshots.
use crate::document::{Document, sync_parent};
use crate::drafts::{private_root, safe_file};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
#[cfg(test)]
use std::io::Write;
use std::{
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    time::SystemTime,
};
use tempfile::NamedTempFile;

const PER_FILE: usize = 12;
const TOTAL: usize = 64;

#[derive(Deserialize, Serialize)]
struct Entry {
    id: u64,
    path: PathBuf,
    size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    stamp: Option<String>,
    at: u64,
}
#[derive(Default, Deserialize, Serialize)]
struct Index {
    serial: u64,
    rows: Vec<Entry>,
}
#[derive(Clone, Default)]
pub struct Versions {
    dir: Option<PathBuf>,
    recording: Option<(u64, PathBuf)>,
}

fn unavailable() -> io::Error {
    io::Error::other("无法读取该历史版本，请刷新列表")
}
fn snapshot(dir: &Path, id: u64) -> PathBuf {
    dir.join(format!("v{id}.md"))
}
fn archived(dir: &Path, item: &Entry) -> io::Result<Document> {
    let path = snapshot(dir, item.id);
    if safe_file(&path)?.len() != item.size {
        return Err(unavailable());
    }
    let doc = Document::open(&path)?;
    if doc.size() != item.size || item.stamp.is_some() && doc.position_revision() != item.stamp {
        return Err(unavailable());
    }
    Ok(doc)
}

// Compare even the last byte, without reading either file into the WebView.
// A damaged previous snapshot must never prevent saving a new good one.
fn same_bytes(doc: &Document, file: &NamedTempFile) -> io::Result<bool> {
    let mut current = file.reopen()?;
    let mut old = doc.relocation_source()?;
    let mut a = vec![0; 64 * 1024];
    let mut b = vec![0; a.len()];
    loop {
        let n = current.read(&mut a)?;
        if n == 0 {
            doc.relocation_source()?;
            return Ok(old.read(&mut b[..1])? == 0);
        }
        old.read_exact(&mut b[..n])?;
        if a[..n] != b[..n] {
            return Ok(false);
        }
    }
}

impl Versions {
    #[cfg(not(test))]
    pub fn local() -> Self {
        Self {
            dir: dirs::data_local_dir()
                .filter(|p| p.is_absolute())
                .map(|p| p.join("local.rillmark.editor/Versions")),
            ..Self::default()
        }
    }
    #[cfg(test)]
    pub fn at(dir: &Path) -> Self {
        Self {
            dir: Some(dir.join("Versions")),
            ..Self::default()
        }
    }

    // Hold a non-blocking lock until metadata publication and pruning finish.
    // Failed publication can never remove any previously reachable record.
    fn access<T>(
        &self,
        edit: impl FnOnce(&Path, &mut Index) -> io::Result<(T, bool)>,
    ) -> io::Result<T> {
        let dir = self.dir.as_deref().ok_or_else(unavailable)?;
        private_root(dir, true)?;
        let lock = dir.join("revisions.lock");
        if !lock.try_exists()? {
            let _ = NamedTempFile::new_in(dir)?.persist_noclobber(&lock);
        }
        safe_file(&lock)?;
        let guard = fs::File::options().read(true).write(true).open(lock)?;
        guard.try_lock()?;
        let path = dir.join("index.json");
        let mut index = match safe_file(&path) {
            Ok(m) if m.len() <= 1024 * 1024 => serde_json::from_slice::<Index>(&fs::read(&path)?)?,
            Err(e) if e.kind() == io::ErrorKind::NotFound => Index::default(),
            _ => return Err(unavailable()),
        };
        let prior = index.rows.iter().map(|v| v.id).collect::<Vec<_>>();
        let serial = index.serial;
        let (value, changed) = edit(dir, &mut index)?;
        if !changed {
            return Ok(value);
        }
        let persist = || -> io::Result<()> {
            let mut tmp = NamedTempFile::new_in(dir)?;
            serde_json::to_writer(tmp.as_file_mut(), &index)?;
            if tmp.as_file().metadata()?.len() > 1024 * 1024 {
                return Err(unavailable());
            }
            tmp.as_file().sync_all()?;
            tmp.persist(&path).map_err(|e| e.error)?;
            Ok(())
        };
        if let Err(err) = persist() {
            if index.serial != serial {
                let _ = fs::remove_file(snapshot(dir, index.serial));
            }
            return Err(err);
        }
        // The index is visible now. Keep the previous files if the directory
        // cannot be flushed, since a crash might roll back the rename.
        sync_parent(&path)?;
        for id in prior {
            if !index.rows.iter().any(|e| e.id == id) {
                let file = snapshot(dir, id);
                if safe_file(&file).is_ok() {
                    fs::remove_file(file)?
                }
            }
        }
        Ok(value)
    }

    #[cfg(test)]
    fn record(&self, path: &Path, text: &str) -> io::Result<()> {
        if text.len() > crate::document::LIMIT as usize {
            return Err(unavailable());
        }
        self.save_snapshot(path, |dir| {
            let mut file = NamedTempFile::new_in(dir)?;
            file.write_all(text.as_bytes())?;
            file.as_file().sync_all()?;
            Ok(file)
        })
    }
    fn record_saved(&self, doc: &Document) -> io::Result<()> {
        self.save_snapshot(doc.source_path(), |dir| doc.stage_snapshot(dir))
    }
    fn save_snapshot(
        &self,
        path: &Path,
        stage: impl FnOnce(&Path) -> io::Result<NamedTempFile>,
    ) -> io::Result<()> {
        if !path.is_absolute() || path.to_str().is_none() {
            return Err(unavailable());
        }
        let dir = self.dir.as_deref().ok_or_else(unavailable)?;
        private_root(dir, true)?;
        // Do not hold the shared catalogue lock while streaming from disk.
        let mut file = stage(dir)?;
        let size = file.as_file().metadata()?.len();
        self.access(|dir, index| {
            if let Some(last) = index.rows.iter().find(|r| r.path == path)
                && last.size == size
                && archived(dir, last)
                    .and_then(|doc| same_bytes(&doc, &file))
                    .unwrap_or(false)
            {
                return Ok(((), false));
            }
            let mut id = index.serial;
            loop {
                id = id.checked_add(1).ok_or_else(unavailable)?;
                if id - index.serial > 256 {
                    return Err(unavailable());
                }
                match file.persist_noclobber(snapshot(dir, id)) {
                    Ok(_) => break,
                    Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => file = e.file,
                    Err(e) => return Err(e.error),
                }
            }
            // Record identity after closing the writer. The timestamp and
            // inode may change on rename, particularly on Windows.
            let stored = snapshot(dir, id);
            let stamp = match Document::open(&stored)
                .and_then(|doc| doc.position_revision().ok_or_else(unavailable))
            {
                Ok(stamp) => stamp,
                Err(error) => {
                    let _ = fs::remove_file(stored);
                    return Err(error);
                }
            };
            index.serial = id;
            let at = SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64;
            index.rows.insert(
                0,
                Entry {
                    id,
                    path: path.into(),
                    size,
                    stamp: Some(stamp),
                    at,
                },
            );
            let mut count = 0;
            index.rows.retain(|row| {
                if row.path == path {
                    count += 1;
                    count <= PER_FILE
                } else {
                    true
                }
            });
            index.rows.truncate(TOTAL);
            Ok(((), true))
        })
    }
    pub fn list(&self, path: &Path) -> io::Result<Vec<Value>> {
        self.access(|_, index| {
            let rows = index
                .rows
                .iter()
                .filter(|e| e.path == path)
                .map(|e| json!({"id":e.id.to_string(),"at":e.at,"size":e.size}))
                .collect();
            Ok((rows, false))
        })
    }
    fn revision(&self, path: &Path, id: &str) -> io::Result<Document> {
        self.access(|dir, index| {
            let item = index
                .rows
                .iter()
                .find(|e| e.path == path && e.id.to_string() == id)
                .ok_or_else(unavailable)?;
            Ok((archived(dir, item)?, false))
        })
    }
    #[cfg(test)]
    fn read(&self, path: &Path, id: &str) -> io::Result<String> {
        self.revision(path, id)?
            .saved_text()
            .map(str::to_owned)
            .ok_or_else(unavailable)
    }
    /// The target is provided by a native picker, never by a renderer path.
    /// Nothing is published until a byte-exact readback of the staged copy.
    pub fn copy_revision(&self, path: &Path, id: &str, target: &Path) -> io::Result<bool> {
        let parent = target.parent().ok_or_else(unavailable)?.canonicalize()?;
        let output = parent.join(target.file_name().ok_or_else(unavailable)?);
        let history = self
            .dir
            .as_deref()
            .ok_or_else(unavailable)?
            .canonicalize()?;
        if output == path || parent.starts_with(history) || output.try_exists()? {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        let saved = self.revision(path, id)?;
        let temp = saved.stage_snapshot(&parent)?;
        if !same_bytes(&saved, &temp)? {
            return Err(unavailable());
        }
        temp.persist_noclobber(&output).map_err(|e| e.error)?;
        Ok(sync_parent(&output).is_err())
    }
    pub fn clear(&self, path: &Path) -> io::Result<()> {
        self.access(|_, index| {
            let before = index.rows.len();
            index.rows.retain(|row| row.path != path);
            Ok(((), before != index.rows.len()))
        })
    }
}

#[derive(Debug, Deserialize)]
pub struct Operation {
    pub id: u64,
    pub action: String,
    pub revision: Option<String>,
}

impl Versions {
    fn active(&self, doc: u64, path: &Path) -> bool {
        self.recording
            .as_ref()
            .is_some_and(|(session, source)| *session == doc && source == path)
    }
    pub fn after_save(&mut self, id: u64, current: &crate::document::Document) -> bool {
        if !self.active(id, current.source_path()) {
            self.recording = None;
            return true;
        }
        // A failed history write cannot undo an already committed document.
        std::panic::catch_unwind(|| self.record_saved(current)).is_ok_and(|r| r.is_ok())
    }
    /// Called on the save worker, after the document's atomic replacement.
    /// Do not include a subsequent draft or the edits rebased onto that save.
    pub fn committed(&mut self, id: u64, current: &Document, reply: &mut Value) {
        if !self.after_save(id, current) {
            reply["versionWarning"] = true.into();
        }
    }
    /// A successful paged save changes the document id even if the path
    /// stays the same. A Save As or a new session must not inherit opt-in.
    pub fn advance(&mut self, previous: u64, next: u64, path: &Path) {
        self.recording = self.active(previous, path).then(|| (next, path.to_owned()));
    }
    pub fn request(
        &mut self,
        id: u64,
        current: Option<&crate::document::Document>,
        op: Operation,
    ) -> Value {
        let Some(doc) = current else {
            return json!({"type":"versions","id":op.id,"message":"请先将文稿保存到本机"});
        };
        let path = doc.source_path();
        let mut operate = || -> io::Result<Value> {
            let mut reply = json!({"type":"versions","id":op.id});
            match op.action.as_str() {
                "list" => (),
                "record" | "enable" => {
                    self.record_saved(doc)?;
                    if op.action == "enable" {
                        self.recording = Some((id, path.to_path_buf()))
                    }
                }
                "disable" => self.recording = None,
                "clear" => {
                    self.recording = None;
                    self.clear(path)?;
                }
                "read" => {
                    let revision = op.revision.as_deref().ok_or_else(unavailable)?;
                    let item = self.revision(path, revision)?;
                    let (_, text) = item.read_page(0)?;
                    reply["text"] = text.into_owned().into();
                    reply["size"] = item.size().into();
                    reply["partial"] = item.is_paged().into();
                    reply["revision"] = revision.into();
                    return Ok(reply);
                }
                _ => return Err(unavailable()),
            }
            reply["rows"] = self.list(path)?.into();
            reply["enabled"] = self.active(id, path).into();
            Ok(reply)
        };
        operate().unwrap_or_else(|_|json!({"type":"versions","id":op.id,"message":"版本记录暂不可用，请刷新或检查磁盘空间"}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recording_never_follows_a_save_as_or_a_different_session() {
        use crate::document::Document;
        let tmp = tempfile::tempdir().unwrap();
        let mut store = Versions::at(tmp.path());
        let mut doc = Document::save_as(None, &tmp.path().join("A.md"), "第一版".into()).unwrap();
        let op = |action: &str| Operation {
            id: 8,
            action: action.into(),
            revision: None,
        };
        assert!(store.after_save(1, &doc));
        assert!(store.list(doc.source_path()).unwrap().is_empty());
        assert_eq!(store.request(1, Some(&doc), op("enable"))["enabled"], true);
        doc.save("第二版".into()).unwrap();
        assert!(store.after_save(1, &doc));
        assert_eq!(store.list(doc.source_path()).unwrap().len(), 2);
        let next = Document::save_as(Some(&doc), &tmp.path().join("B.md"), "副本".into()).unwrap();
        assert!(store.after_save(1, &next));
        assert!(store.list(next.source_path()).unwrap().is_empty());
        store.request(2, Some(&doc), op("enable"));
        doc.save("第三版".into()).unwrap();
        assert!(store.after_save(3, &doc));
        assert_eq!(store.list(doc.source_path()).unwrap().len(), 2);
        assert!(store.request(3, None, op("list"))["message"].is_string());
        assert_eq!(store.request(3, Some(&doc), op("clear"))["rows"], json!([]));
        assert_eq!(fs::read_to_string(doc.source_path()).unwrap(), "第三版");
    }
    #[test]
    fn three_saves_reopen_second_revision_preserving_bom_and_line_endings() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("A/一.md");
        let other = tmp.path().join("B/一.md");
        let store = Versions::at(tmp.path());
        for text in ["初稿", "\u{feff}第二 🌏\r\n", "第三", "第三"] {
            store.record(&path, text).unwrap();
        }
        store.record(&other, "另一篇").unwrap();
        let next = Versions::at(tmp.path());
        let items = next.list(&path).unwrap();
        assert_eq!(items.len(), 3);
        let id = items[1]["id"].as_str().unwrap();
        assert_eq!(next.read(&path, id).unwrap(), "\u{feff}第二 🌏\r\n");
        assert!(next.read(&other, id).is_err());
        assert!(!json!(items).to_string().contains("一.md"));
        next.clear(&path).unwrap();
        assert!(store.read(&path, id).is_err());
        assert_eq!(store.list(&other).unwrap().len(), 1);
        assert!(!path.exists());
    }
    #[test]
    fn pruning_preserves_other_files_and_respects_limits_and_per_window_locks() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("一.md");
        let v = Versions::at(d.path());
        v.record(&path, "初稿").unwrap();
        let dir = v.dir.as_deref().unwrap();
        let second = Versions::at(d.path());
        v.access(|_, _| {
            assert!(second.record(&path, "锁定时").is_err());
            Ok(((), false))
        })
        .unwrap();
        for i in 1..=PER_FILE {
            v.record(&path, &i.to_string()).unwrap()
        }
        assert!(!snapshot(dir, 1).exists());
        assert_eq!(v.list(&path).unwrap().len(), PER_FILE);
        assert!(
            v.record(&path, &"x".repeat(crate::document::LIMIT as usize + 1))
                .is_err()
        );
        for i in 0..TOTAL {
            v.record(&d.path().join(format!("{i}.md")), "x").unwrap()
        }
        assert!(v.list(&path).unwrap().is_empty());
        assert_eq!(dir.read_dir().unwrap().count(), TOTAL + 2);
    }

    #[test]
    fn stored_large_revisions_are_immutable_deduplicated_and_not_sent_in_full() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("长文.md");
        let mut bytes = b"\xef\xbb\xbf".to_vec();
        bytes.resize(crate::document::PAGE as usize - 1, b'z');
        bytes.extend_from_slice("🌿\r\n茶\r末\n".as_bytes());
        bytes.resize(crate::document::LIMIT as usize + 1, b'x');
        let history = Versions::at(dir.path());
        fs::write(&path, &bytes).unwrap();
        let doc = Document::open(&path).unwrap();
        let key = doc.source_path().to_owned();
        history.record_saved(&doc).unwrap();
        history.record_saved(&doc).unwrap();
        let list = history.list(&key).unwrap();
        assert_eq!(list.len(), 1);
        let first = list[0]["id"].as_str().unwrap();
        assert_eq!(list[0]["size"], bytes.len());
        let archived = history.revision(&key, first).unwrap();
        assert!(archived.is_paged());
        assert_eq!(fs::read(archived.source_path()).unwrap(), bytes);
        bytes.push(b'z');
        fs::write(&path, &bytes).unwrap();
        assert!(history.record_saved(&doc).is_err());
        assert_eq!(history.list(&key).unwrap().len(), 1);
        bytes.pop();
        *bytes.last_mut().unwrap() = b'y';
        fs::write(&path, &bytes).unwrap();
        history
            .record_saved(&Document::open(&path).unwrap())
            .unwrap();
        assert_eq!(history.list(&key).unwrap().len(), 2);
        assert_eq!(
            *fs::read(archived.source_path()).unwrap().last().unwrap(),
            b'x'
        );
        assert!(
            history
                .revision(&dir.path().join("其他.md"), first)
                .is_err()
        );
        // Replacing the stored snapshot with another file of equal size must fail closed.
        fs::rename(archived.source_path(), dir.path().join("旧.md")).unwrap();
        let mut other = NamedTempFile::new_in(dir.path()).unwrap();
        other.write_all(&bytes).unwrap();
        other.persist_noclobber(archived.source_path()).unwrap();
        assert!(history.revision(&key, first).is_err());
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }
}
