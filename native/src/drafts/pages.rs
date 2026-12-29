//! One append-only journal per leased desktop document. A transaction ends
//! with LF (JSON escapes literal line endings). Initial creation and periodic
//! compaction atomically publish a complete checkpoint. Never replay a torn
//! trailing transaction or implicitly discard an unreadable draft.
use super::{Drafts, Lease, safe_file};
use crate::document::{Document, Origin, PAGE, Patch, PreparedSave};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{File, OpenOptions},
    io::{self, BufRead, BufReader, Seek, SeekFrom, Write},
    sync::{
        Arc,
        mpsc::{self, SyncSender},
    },
    thread::{Builder, JoinHandle},
};

const VERSION: u8 = 1;
const MAX_DELTAS: u32 = 32;

#[derive(Debug, Serialize, Deserialize)]
pub struct Update {
    pub page: u64,
    pub active: Vec<u64>,
    pub patches: Vec<Patch>,
}

type Changes = BTreeMap<u64, Arc<Patch>>;

impl Update {
    fn apply(self, prior: &Changes, total: u64) -> io::Result<Changes> {
        let invalid = || io::Error::other("草稿修改范围无效");
        let wanted: BTreeSet<_> = self.active.iter().copied().collect();
        if self.page >= total
            || wanted.is_empty()
            || wanted.len() != self.active.len()
            || wanted.last().is_some_and(|&n| n >= total)
        {
            return Err(invalid());
        }
        let mut next = Changes::new();
        for patch in self.patches {
            let page = patch.page;
            if !wanted.contains(&page)
                || patch.original == patch.text
                || patch.original.len() > PAGE as usize + 3
                || prior
                    .get(&page)
                    .is_some_and(|p| p.original != patch.original)
                || next.insert(page, Arc::new(patch)).is_some()
            {
                return Err(invalid());
            }
        }
        for page in wanted {
            if let std::collections::btree_map::Entry::Vacant(slot) = next.entry(page) {
                slot.insert(prior.get(&page).ok_or_else(invalid)?.clone());
            }
        }
        Ok(next)
    }
}

#[derive(Serialize, Deserialize)]
struct Header {
    version: u8,
    source: Origin,
    #[serde(default)]
    pending_rename: bool,
}

struct Journal {
    lease: Lease,
    header: Header,
    total: u64,
    map: Changes,
    committed: u64,
    deltas: u32,
}

impl Journal {
    fn stage(
        root: &std::path::Path,
        doc: &Document,
        page: u64,
        patches: Vec<Patch>,
    ) -> io::Result<Self> {
        let source = Origin::capture(doc)?;
        let mut lease = Lease::new(root)?;
        lease.pages = true;
        let mut journal = Self {
            lease,
            header: Header {
                version: VERSION,
                source,
                pending_rename: true,
            },
            total: doc.size().div_ceil(PAGE),
            map: Changes::new(),
            committed: 0,
            deltas: 0,
        };
        let active = patches.iter().map(|patch| patch.page).collect();
        if let Err(error) = journal.write(Update {
            page,
            active,
            patches,
        }) {
            let _ = journal.lease.discard();
            return Err(error);
        }
        Ok(journal)
    }

    fn promote(&mut self, doc: &Document, page: u64) -> io::Result<()> {
        self.header.source = Origin::capture(doc)?;
        self.header.pending_rename = false;
        // If rewriting the header fails, leave the durable transition in
        // place. Make the next update retry a complete checkpoint.
        self.committed = 0;
        self.committed = self.checkpoint(page, &self.map)?;
        Ok(())
    }
    fn file(&self, write: bool) -> io::Result<File> {
        self.lease.verify()?;
        let path = self.lease.data();
        let current = safe_file(&path)?;
        let file = OpenOptions::new().read(true).write(write).open(&path)?;
        let held = file.metadata()?;
        #[cfg(unix)]
        let same = {
            use std::os::unix::fs::MetadataExt;
            current.dev() == held.dev() && current.ino() == held.ino()
        };
        #[cfg(windows)]
        let same = current.created()? == held.created()?;
        if !same || !held.is_file() || !super::private(&held) || held.len() < self.committed {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        Ok(file)
    }

    fn checkpoint(&self, page: u64, map: &Changes) -> io::Result<u64> {
        #[derive(Serialize)]
        struct Full<'a> {
            page: u64,
            active: Vec<u64>,
            patches: Vec<&'a Patch>,
        }
        let mut text = serde_json::to_string(&self.header)?;
        text.push('\n');
        text.push_str(&serde_json::to_string(&Full {
            page,
            active: map.keys().copied().collect(),
            patches: map.values().map(Arc::as_ref).collect(),
        })?);
        text.push('\n');
        self.lease.write(&text)?;
        Ok(text.len() as u64)
    }

    fn write(&mut self, update: Update) -> io::Result<()> {
        let page = update.page;
        let mut transaction = serde_json::to_vec(&update)?;
        transaction.push(b'\n');
        let next = update.apply(&self.map, self.total)?;
        if self.committed == 0 || self.deltas >= MAX_DELTAS || next.len() < self.map.len() / 2 {
            // Directory sync can fail after the replacement became visible.
            // No subsequent append may use the old file's length.
            self.committed = 0;
            self.committed = self.checkpoint(page, &next)?;
            self.deltas = 0;
        } else {
            let mut file = self.file(true)?;
            // A prior crash, disk-full error or interrupted write may have
            // left an incomplete suffix. Preserve every committed byte.
            if file.metadata()?.len() != self.committed {
                file.set_len(self.committed)?;
            }
            file.seek(SeekFrom::Start(self.committed))?;
            file.write_all(&transaction)?;
            file.sync_all()?;
            self.committed += transaction.len() as u64;
            self.deltas += 1;
        }
        self.map = next;
        Ok(())
    }

    fn restore(lease: Lease) -> io::Result<(Self, Document, serde_json::Value)> {
        let mut reader = BufReader::new(File::open(lease.data())?);
        let mut record = Vec::new();
        let read = reader.read_until(b'\n', &mut record)?;
        let header: Header = serde_json::from_slice(&record)?;
        if header.version != VERSION || record.last() != Some(&b'\n') {
            return Err(io::Error::other("无法读取此版本的草稿"));
        }
        let doc = if header.pending_rename {
            header.source.reopen_transition()?
        } else {
            header.source.reopen()?
        };
        let mut journal = Self {
            lease,
            header: Header {
                version: VERSION,
                source: Origin::capture(&doc)?,
                pending_rename: false,
            },
            total: doc.size().div_ceil(PAGE),
            map: Changes::new(),
            committed: read as u64,
            deltas: 0,
        };
        let mut selected = None;
        loop {
            record.clear();
            let n = reader.read_until(b'\n', &mut record)?;
            if record.last() != Some(&b'\n') {
                break;
            }
            let change: Update = serde_json::from_slice(&record)?;
            let page = change.page;
            journal.map = change.apply(&journal.map, journal.total)?;
            journal.committed += n as u64;
            journal.deltas = journal.deltas.saturating_add(1);
            selected = Some(page);
        }
        let page = selected.ok_or_else(|| io::Error::other("草稿缺少完整事务"))?;
        journal.file(false)?;
        let response = doc.recovered(page, journal.map.values().map(Arc::as_ref))?;
        if header.pending_rename {
            journal.committed = 0
        }
        Ok((journal, doc, response))
    }
}

type Job = (Update, Box<dyn FnOnce(bool) + Send>);

pub(super) struct Writer {
    queue: SyncSender<Job>,
    thread: JoinHandle<Lease>,
}

impl Writer {
    /// A crash on either side of rename can leave both leases. An old
    /// writer may have finished last, so mtime alone cannot choose which
    /// checkpoint belongs to the file now on disk. Defer stale candidates
    /// without discarding them (e.g. the original volume may be offline).
    pub(super) fn stale_origin(lease: &Lease) -> bool {
        fn inspect(lease: &Lease) -> io::Result<bool> {
            let mut line = Vec::new();
            use std::io::Read;
            BufReader::new(File::open(lease.data())?.take(64 * 1024))
                .read_until(b'\n', &mut line)?;
            let header: Header = serde_json::from_slice(&line)?;
            Ok(if header.pending_rename {
                header.source.reopen_transition().is_err()
            } else {
                header.source.reopen().is_err()
            })
        }
        inspect(lease).unwrap_or(true)
    }
    fn start(journal: Journal) -> io::Result<Self> {
        Self::launch(journal, None)
    }
    fn launch(
        mut journal: Journal,
        transition: Option<(u64, mpsc::Receiver<Document>)>,
    ) -> io::Result<Self> {
        let (queue, rx) = mpsc::sync_channel::<Job>(2);
        let thread = Builder::new().name("page-drafts".into()).spawn(move || {
            if let Some((page, rx)) = transition {
                let Ok(document) = rx.recv() else {
                    return journal.lease;
                };
                let _ = journal.promote(&document, page);
            }
            for (update, finished) in rx {
                finished(journal.write(update).is_ok());
            }
            journal.lease
        })?;
        Ok(Self { queue, thread })
    }

    pub(super) fn recover(lease: Lease) -> io::Result<(Self, Document, serde_json::Value)> {
        let (journal, doc, response) = Journal::restore(lease)?;
        Ok((Self::start(journal)?, doc, response))
    }

    pub(super) fn stop(self) -> io::Result<Lease> {
        drop(self.queue);
        self.thread
            .join()
            .map_err(|_| io::Error::other("草稿线程中断"))
    }
}

impl Drafts {
    /// Prepare the next generation on a separate lease. The prior lease
    /// remains valid and active until a successful commit is acknowledged.
    pub fn peer(&self) -> Self {
        Self {
            root: self.root.clone(),
            active: None,
            writer: None,
        }
    }
    pub fn commit_live(
        &mut self,
        ready: PreparedSave,
    ) -> io::Result<(Document, serde_json::Value)> {
        if self.active.is_some() || self.writer.is_some() {
            return Err(io::Error::other("请使用独立草稿保存新版本"));
        }
        let Some((staged, page, patches)) = ready.draft() else {
            return ready.commit();
        };
        let root = self.root.as_ref().ok_or(io::ErrorKind::NotFound)?;
        let journal = Journal::stage(root, staged, page, patches)?;
        let (tx, rx) = mpsc::channel();
        let writer = Writer::launch(journal, Some((page, rx)))?;
        match ready.commit() {
            Ok((doc, msg)) => {
                let _ = tx.send(doc.clone());
                self.writer = Some(writer);
                Ok((doc, msg))
            }
            Err(error) => {
                drop(tx);
                if let Ok(lease) = writer.stop() {
                    let _ = lease.discard();
                }
                Err(error)
            }
        }
    }

    pub fn write_pages(
        &mut self,
        doc: &Document,
        update: Update,
        finished: impl FnOnce(bool) + Send + 'static,
    ) -> io::Result<()> {
        if self.active.is_some() || !doc.is_paged() {
            return Err(io::Error::other("草稿类型不匹配"));
        }
        if self.writer.is_none() {
            let source = Origin::capture(doc)?;
            let root = self.root.as_ref().ok_or(io::ErrorKind::NotFound)?;
            let mut lease = Lease::new(root)?;
            lease.pages = true;
            self.writer = Some(Writer::start(Journal {
                lease,
                header: Header {
                    version: VERSION,
                    source,
                    pending_rename: false,
                },
                total: doc.size().div_ceil(PAGE),
                map: Changes::new(),
                committed: 0,
                deltas: 0,
            })?);
        }
        self.writer
            .as_ref()
            .unwrap()
            .queue
            .try_send((update, Box::new(finished)))
            .map_err(|_| io::Error::other("草稿暂存队列已满"))
    }
}

#[cfg(test)]
mod tests {
    mod interruption;
    use super::super::{Decision, Recovered};
    use super::*;
    use crate::document::LIMIT;
    use std::{fs, path::PathBuf, time::Duration};

    fn fixture() -> (tempfile::TempDir, PathBuf, Document) {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("本机原件.md");
        let mut body = vec![b'x'; LIMIT as usize];
        body[..8].copy_from_slice(b"\xef\xbb\xbfA\r\nB\r");
        body[PAGE as usize - 1..PAGE as usize + 1].copy_from_slice(b"\r\n");
        body.extend_from_slice("末行\n\r\n".as_bytes());
        fs::write(&path, body).unwrap();
        let doc = Document::open(&path).unwrap();
        (tmp, path, doc)
    }
    fn edit(doc: &Document, page: u64, text: &str) -> Patch {
        Patch {
            page,
            original: doc.read_page(page * PAGE).unwrap().1.into_owned(),
            text: text.into(),
        }
    }
    fn write(
        store: &mut Drafts,
        doc: &Document,
        page: u64,
        active: &[u64],
        patches: Vec<Patch>,
    ) -> bool {
        let (tx, rx) = mpsc::channel();
        let update = Update {
            page,
            active: active.to_vec(),
            patches,
        };
        store
            .write_pages(doc, update, move |ok| tx.send(ok).unwrap())
            .unwrap();
        rx.recv_timeout(Duration::from_secs(15)).unwrap()
    }
    fn recover(store: &mut Drafts) -> serde_json::Value {
        let Some(Recovered::Pages(result)) = store.recover_any(|_, _| Decision::Recover).unwrap()
        else {
            panic!("missing page journal")
        };
        result.1
    }
    fn file(tmp: &tempfile::TempDir) -> PathBuf {
        fs::read_dir(tmp.path().join("Drafts"))
            .unwrap()
            .filter_map(Result::ok)
            .map(|item| item.path())
            .find(|p| p.extension().is_some_and(|s| s == "pages"))
            .unwrap()
    }

    fn staged(doc: &Document) -> PreparedSave {
        let snapshot = edit(doc, 32, "写入磁盘\r\n");
        let change = Patch {
            page: 32,
            original: snapshot.text.clone(),
            text: "写入磁盘\r\n后续输入🪐".into(),
        };
        doc.stage_live(32, vec![snapshot])
            .unwrap()
            .prepare(32, vec![change])
            .unwrap()
    }

    #[test]
    fn interrupted_stage_does_not_mask_the_old_valid_lease() {
        let (tmp, _path, doc) = fixture();
        let mut old = Drafts::at(tmp.path());
        assert!(write(
            &mut old,
            &doc,
            32,
            &[32],
            vec![edit(&doc, 32, "最新文字")]
        ));
        drop(old);
        let ready = staged(&doc);
        let (snapshot, page, patches) = ready.draft().unwrap();
        drop(Journal::stage(&tmp.path().join("Drafts"), snapshot, page, patches).unwrap());
        drop(ready);
        let got = recover(&mut Drafts::at(tmp.path()));
        assert_eq!(got["patches"][0]["text"], "最新文字");
    }

    #[test]
    fn late_old_writer_does_not_mask_the_committed_generation() {
        let (tmp, _path, doc) = fixture();
        let mut old = Drafts::at(tmp.path());
        assert!(write(
            &mut old,
            &doc,
            32,
            &[32],
            vec![edit(&doc, 32, "旧版草稿")]
        ));
        let old_data = file(&tmp);
        let ready = staged(&doc);
        let (snapshot, page, patches) = ready.draft().unwrap();
        let checkpoint =
            Journal::stage(&tmp.path().join("Drafts"), snapshot, page, patches).unwrap();
        ready.commit().unwrap();
        drop(checkpoint);
        drop(old);
        File::options()
            .write(true)
            .open(&old_data)
            .unwrap()
            .set_modified(std::time::SystemTime::now() + Duration::from_secs(120))
            .unwrap();
        let got = recover(&mut Drafts::at(tmp.path()));
        assert_eq!(got["patches"][0]["text"], "写入磁盘\r\n后续输入🪐");
        assert!(old_data.exists());
    }

    #[test]
    fn transition_recovers_even_between_rename_and_final_stamp_checkpoint() {
        let (tmp, path, doc) = fixture();
        let ready = staged(&doc);
        let (snapshot, page, patches) = ready.draft().unwrap();
        let root = tmp.path().join("Drafts");
        let journal = Journal::stage(&root, snapshot, page, patches).unwrap();
        // Before the rename the destination still points at another inode.
        let data = journal.lease.data();
        let header: Header =
            serde_json::from_str(fs::read_to_string(&data).unwrap().lines().next().unwrap())
                .unwrap();
        assert!(header.pending_rename && header.source.reopen_transition().is_err());
        ready.commit().unwrap();
        drop(journal);
        let mut next = Drafts::at(tmp.path());
        let response = recover(&mut next);
        assert_eq!(response["recovered"], true);
        assert_eq!(response["patches"][0]["text"], "写入磁盘\r\n后续输入🪐");
        assert!(fs::read_to_string(&path).unwrap().ends_with("写入磁盘\r\n"));
        drop(next);
        let bytes = fs::read(&path).unwrap();
        let modified = fs::metadata(&path).unwrap().modified().unwrap();
        fs::rename(&path, tmp.path().join("elsewhere")).unwrap();
        fs::write(&path, bytes).unwrap();
        File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        assert!(
            Drafts::at(tmp.path())
                .recover_any(|_, _| Decision::Recover)
                .is_err()
        );
    }

    #[test]
    fn live_commit_promotes_strict_stamp_and_retains_active_lease() {
        let (tmp, _path, doc) = fixture();
        let old = Drafts::at(tmp.path());
        let mut next = old.peer();
        let (written, msg) = next.commit_live(staged(&doc)).unwrap();
        assert_eq!(msg["live"]["patches"][0]["page"], 32);
        assert!(
            Drafts::at(tmp.path())
                .recover_any(|_, _| panic!("active lease"))
                .unwrap()
                .is_none()
        );
        assert!(write(
            &mut next,
            &written,
            32,
            &[32],
            vec![edit(&written, 32, "更新")]
        ));
        drop(next);
        let header: Header = serde_json::from_str(
            fs::read_to_string(file(&tmp))
                .unwrap()
                .lines()
                .next()
                .unwrap(),
        )
        .unwrap();
        assert!(!header.pending_rename);
        assert!(header.source.reopen().is_ok());
        let response = recover(&mut Drafts::at(tmp.path()));
        assert_eq!(response["patches"][0]["text"], "更新");
    }

    // Deny only the final OS replacement. The sibling and the next draft
    // are already complete, so this exercises a different error path from
    // failures while opening a read-only file or creating a temporary one.
    #[test]
    fn failed_final_rename_preserves_late_input_in_previous_journal() {
        #[cfg(unix)]
        if rustix::process::geteuid().is_root() {
            eprintln!("requires an unprivileged uid to deny the rename");
            return;
        }
        let (source_dir, path, doc) = fixture();
        let data = tempfile::tempdir().unwrap();
        let original = fs::read(&path).unwrap();
        let latest = "写入磁盘\r\n后续输入🪐";
        let mut current = Drafts::at(data.path());
        let ready = staged(&doc);
        // The editor sends the last draft while the worker owns its lock.
        assert!(write(
            &mut current,
            &doc,
            32,
            &[32],
            vec![edit(&doc, 32, latest)]
        ));
        let journal = file(&data);
        let prior = fs::read(&journal).unwrap();
        assert_eq!(fs::read_dir(source_dir.path()).unwrap().count(), 2);
        #[cfg(unix)]
        let result = {
            use std::os::unix::fs::PermissionsExt;
            let dir = source_dir.path();
            let mode = fs::metadata(dir).unwrap().permissions();
            fs::set_permissions(dir, fs::Permissions::from_mode(0o500)).unwrap();
            let result = current.peer().commit_live(ready);
            fs::set_permissions(dir, mode).unwrap();
            result
        };
        #[cfg(windows)]
        let result = {
            use std::os::windows::fs::OpenOptionsExt;
            use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_READ, FILE_SHARE_WRITE};
            let block = File::options()
                .read(true)
                .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
                .open(&path)
                .unwrap();
            let result = current.peer().commit_live(ready);
            drop(block);
            result
        };
        let error = result.unwrap_err();
        #[cfg(unix)]
        assert_eq!(error.kind(), io::ErrorKind::PermissionDenied);
        #[cfg(windows)]
        assert!(matches!(error.raw_os_error(), Some(5 | 32)), "{error}");
        assert_eq!(fs::read(&path).unwrap(), original);
        assert_eq!(fs::read(journal).unwrap(), prior);
        assert_eq!(fs::read_dir(data.path().join("Drafts")).unwrap().count(), 2);
        drop(current);
        let mut reopened = Drafts::at(data.path());
        let recovered = recover(&mut reopened);
        let row = &recovered["patches"][0];
        assert_eq!(recovered["patches"].as_array().unwrap().len(), 1);
        assert_eq!(row["text"], latest);
        assert_eq!(row["original"], "末行\n\r\n");
        let patch: Patch = serde_json::from_value(row.clone()).unwrap();
        let copy = data.path().join("恢复副本.md");
        doc.save_recovered_pages(&copy, 32, vec![patch.clone()])
            .unwrap();
        let mut expected = original[..LIMIT as usize].to_vec();
        expected.extend_from_slice(latest.as_bytes());
        assert_eq!(fs::read(&copy).unwrap(), expected);
        assert_eq!(fs::read(&path).unwrap(), original);
        // An in-session retry after this condition passes must be able to
        // acquire the original lock again, without a stale staged writer.
        doc.stage_live(32, vec![patch])
            .unwrap()
            .prepare(32, vec![])
            .unwrap()
            .commit()
            .unwrap();
        assert_eq!(fs::read(&path).unwrap(), expected);
        reopened.clear().unwrap();
    }

    #[test]
    fn missing_draft_storage_aborts_before_replacing_the_original() {
        let (tmp, path, doc) = fixture();
        let bytes = fs::read(&path).unwrap();
        fs::write(tmp.path().join("Drafts"), "occupied").unwrap();
        assert!(Drafts::at(tmp.path()).commit_live(staged(&doc)).is_err());
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }

    #[test]
    fn incremental_edits_resume_after_torn_append_without_resurrecting_undo() {
        let (tmp, path, doc) = fixture();
        let original = fs::read(&path).unwrap();
        let mut old = Drafts::at(tmp.path());
        let first = edit(&doc, 0, "\u{feff}修改\r\n标题\n");
        let last = edit(&doc, 32, "新末行\r\n");
        assert!(write(&mut old, &doc, 0, &[0], vec![first.clone()]));
        let journal = file(&tmp);
        let before = fs::read(&journal).unwrap();
        assert!(write(&mut old, &doc, 32, &[0, 32], vec![last.clone()]));
        let after = fs::read(&journal).unwrap();
        assert!(after.starts_with(&before) && after.len() - before.len() < 512);
        assert!(after.len() < 128 * 1024);
        assert!(!write(&mut old, &doc, 32, &[32, 32], vec![]));
        drop(old);
        OpenOptions::new()
            .append(true)
            .open(&journal)
            .unwrap()
            .write_all(b"{\"page\":4")
            .unwrap();
        let mut next = Drafts::at(tmp.path());
        let response = recover(&mut next);
        assert_eq!(response["page"], 32);
        assert_eq!(response["patches"][0]["text"], first.text);
        assert_eq!(response["patches"][0]["next"], PAGE - 1);
        assert_eq!(response["patches"][1]["text"], last.text);
        assert!(write(&mut next, &doc, 32, &[32], vec![]));
        drop(next);
        let mut last = Drafts::at(tmp.path());
        let response = recover(&mut last);
        assert_eq!(response["patches"].as_array().unwrap().len(), 1);
        assert_eq!(response["patches"][0]["page"], 32);
        last.clear().unwrap();
        assert_eq!(fs::read(&path).unwrap(), original);
        assert!(!journal.exists());
    }

    #[test]
    fn locked_deferred_and_discarded_journals_are_instance_local() {
        let (tmp, _, doc) = fixture();
        let mut first = Drafts::at(tmp.path());
        let mut second = Drafts::at(tmp.path());
        assert!(write(
            &mut first,
            &doc,
            32,
            &[32],
            vec![edit(&doc, 32, "one")]
        ));
        assert!(write(
            &mut second,
            &doc,
            32,
            &[32],
            vec![edit(&doc, 32, "two")]
        ));
        let mut third = Drafts::at(tmp.path());
        assert!(third.recover_any(|_, _| panic!("busy")).unwrap().is_none());
        drop(first);
        assert!(third.recover_any(|_, _| Decision::Later).unwrap().is_none());
        assert_eq!(recover(&mut third)["patches"][0]["text"], "one");
        drop(third);
        let mut fourth = Drafts::at(tmp.path());
        assert!(
            fourth
                .recover_any(|_, _| Decision::Discard)
                .unwrap()
                .is_none()
        );
        drop(second);
        assert_eq!(recover(&mut fourth)["patches"][0]["text"], "two");
        fourth.clear().unwrap();
    }

    #[test]
    fn unavailable_or_modified_sources_keep_the_draft_and_original_untouched() {
        let (tmp, path, doc) = fixture();
        let mut old = Drafts::at(tmp.path());
        assert!(write(
            &mut old,
            &doc,
            32,
            &[32],
            vec![edit(&doc, 32, "new")]
        ));
        let journal = file(&tmp);
        let recorded = fs::read(&journal).unwrap();
        drop(old);
        let mut next = Drafts::at(tmp.path());
        let offline = tmp.path().join("离线");
        fs::rename(&path, &offline).unwrap();
        assert!(next.recover_any(|_, _| Decision::Recover).is_err());
        assert!(!path.exists());
        fs::write(&path, "external").unwrap();
        assert!(next.recover_any(|_, _| Decision::Recover).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "external");
        assert_eq!(fs::read(&journal).unwrap(), recorded);
        assert!(
            next.recover_any(|_, _| Decision::Discard)
                .unwrap()
                .is_none()
        );
        assert!(!journal.exists() && offline.exists());
    }

    #[test]
    fn failed_directory_sync_after_compaction_forces_new_full_snapshot() {
        let (tmp, path, doc) = fixture();
        let source = fs::read(&path).unwrap();
        let root = tmp.path().join("Drafts");
        let mut lease = Lease::new(&root).unwrap();
        lease.pages = true;
        let mut journal = Journal {
            lease,
            header: Header {
                version: VERSION,
                source: Origin::capture(&doc).unwrap(),
                pending_rename: false,
            },
            total: doc.size().div_ceil(PAGE),
            map: Changes::new(),
            committed: 0,
            deltas: 0,
        };
        let update = |active: &[u64], text: &str| Update {
            page: 32,
            active: active.to_vec(),
            patches: active.iter().map(|&page| edit(&doc, page, text)).collect(),
        };
        journal.write(update(&[0, 1, 2, 32], "原修改")).unwrap();
        let prior = journal.committed;
        super::super::FAIL_CHECKPOINT_SYNC.set(true);
        assert!(journal.write(update(&[32], "未确认的缩短")).is_err());
        assert!(fs::metadata(journal.lease.data()).unwrap().len() < prior);
        assert_eq!(journal.committed, 0);
        // Restoring three pages would normally take the append branch.
        journal
            .write(update(&[0, 1, 2, 32], "重试\r\n 🌿"))
            .unwrap();
        assert_eq!(journal.deltas, 0);
        journal.write(update(&[0, 1, 2, 32], "继续输入")).unwrap();
        assert_eq!(journal.deltas, 1);
        drop(journal);
        assert_eq!(fs::read_to_string(file(&tmp)).unwrap().lines().count(), 3);
        let mut next = Drafts::at(tmp.path());
        let restored = recover(&mut next);
        let patches = restored["patches"].as_array().unwrap();
        assert_eq!(patches.len(), 4);
        assert!(patches.iter().all(|patch| patch["text"] == "继续输入"));
        assert_eq!(fs::read(path).unwrap(), source);
        next.clear().unwrap();
    }

    #[test]
    fn repeated_edits_compact_to_a_new_complete_checkpoint() {
        let (tmp, _, doc) = fixture();
        let mut old = Drafts::at(tmp.path());
        for i in 0..=MAX_DELTAS + 1 {
            assert!(write(
                &mut old,
                &doc,
                32,
                &[32],
                vec![edit(&doc, 32, &i.to_string())]
            ));
        }
        drop(old);
        assert_eq!(fs::read_to_string(file(&tmp)).unwrap().lines().count(), 2);
        let mut next = Drafts::at(tmp.path());
        assert_eq!(
            recover(&mut next)["patches"][0]["text"],
            (MAX_DELTAS + 1).to_string()
        );
        next.clear().unwrap();
    }
}
