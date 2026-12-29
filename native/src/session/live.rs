//! Copy the immutable snapshot on a worker, then rebase subsequent edits
//! before allowing the rename. Every reply names the initiating document
//! and save. A stale completion can never own a newer transaction.
use super::{Document, Drafts, Request, Session, Value, io, json};
use crate::document::LiveSave;
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Token {
    document: u64,
    id: u64,
    version: u64,
    serial: u64,
}
enum Phase {
    Copying(Arc<AtomicBool>),
    Prepared(Box<LiveSave>),
    Committing,
}
pub(super) struct Active {
    token: Token,
    phase: Phase,
}
enum Outcome {
    Prepared(Box<LiveSave>),
    Committed(Box<(Document, Value, Drafts)>),
}
pub(crate) struct Completion {
    token: Token,
    result: io::Result<Outcome>,
}
impl std::fmt::Debug for Completion {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LiveSaveResult")
            .field("token", &self.token)
            .finish_non_exhaustive()
    }
}
fn reply(document: u64, id: u64, status: &str) -> Value {
    json!({"type":"liveSave","documentId":document,"id":id,"status":status})
}
fn failure(document: u64, id: u64, reason: impl std::fmt::Display) -> Value {
    let mut msg = reply(document, id, "failed");
    msg["message"] = reason.to_string().into();
    msg
}
fn worker(
    token: Token,
    job: impl FnOnce() -> io::Result<Outcome> + Send + 'static,
    done: impl FnOnce(Request) + Send + 'static,
) -> io::Result<()> {
    std::thread::Builder::new()
        .name("save-live".into())
        .spawn(move || {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(job))
                .unwrap_or_else(|_| Err(io::Error::other("保存线程异常，请检查磁盘文件")));
            done(Request::LiveResult(Box::new(Completion { token, result })));
        })?;
    Ok(())
}

impl Session {
    fn release_live(&mut self) {
        self.saving = false;
        self.live = None;
    }
    fn finish_worker(&mut self, Completion { token, result }: Completion) -> Option<Value> {
        let active = self.live.as_mut()?;
        if token != active.token
            || token.version != self.version
            || token.document != self.document_id
        {
            return None;
        }
        let Token { id, document, .. } = token;
        match result {
            Ok(Outcome::Prepared(file)) if matches!(active.phase, Phase::Copying(_)) => {
                active.phase = Phase::Prepared(file);
                Some(reply(document, id, "prepared"))
            }
            Ok(Outcome::Committed(committed)) if matches!(active.phase, Phase::Committing) => {
                let (doc, mut msg, drafts) = *committed;
                self.release_live();
                self.versions
                    .advance(document, document + 1, doc.source_path());
                self.document = Some(doc);
                self.advance_version();
                self.document_id += 1;
                self.dirty = msg["live"]["patches"]
                    .as_array()
                    .is_some_and(|patches| !patches.is_empty());
                self.recovered = false;
                let mut old = std::mem::replace(&mut self.drafts, drafts);
                self.cleanup_warning |= old.clear().is_err();
                msg["live"]["documentId"] = document.into();
                msg["live"]["id"] = id.into();
                msg["documentId"] = self.document_id.into();
                Some(msg)
            }
            Err(error) => {
                self.release_live();
                Some(failure(document, id, error))
            }
            _ => None,
        }
    }
    pub(super) fn live_request(
        &mut self,
        document: u64,
        req: Request,
        done: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        let id = match &req {
            Request::LiveSavePages { id, .. }
            | Request::FinishLiveSave { id, .. }
            | Request::AbortLiveSave { id } => *id,
            Request::LiveResult(_) => 0,
            _ => unreachable!(),
        };
        let fail = |message: &str| Some(failure(document, id, message));
        if document != self.document_id {
            return fail("文稿已切换，忽略旧保存请求");
        }
        if let Request::LiveResult(result) = req {
            return self.finish_worker(*result);
        }
        if let Request::LiveSavePages {
            page,
            patches,
            history,
            redo,
            ..
        } = req
        {
            if self.saving() {
                if self.live.as_ref().is_some_and(|job| job.token.id == id) {
                    return None;
                }
                return fail("请等待当前保存或导出完成");
            }
            let Some(doc) = self
                .document
                .as_ref()
                .filter(|d| d.is_paged() && !self.recovered && self.dirty)
                .cloned()
            else {
                return fail("请先把大文稿另存为本机文件");
            };
            if patches.is_empty() {
                return fail("文稿没有修改");
            }
            self.measurement = None;
            self.live_serial += 1;
            let token = Token {
                document,
                id,
                version: self.version,
                serial: self.live_serial,
            };
            let cancelled = Arc::new(AtomicBool::new(false));
            let stop = cancelled.clone();
            if let Err(e) = worker(
                token,
                move || {
                    doc.stage_live_until(page, patches, || stop.load(Ordering::Relaxed))
                        .map(|save| Outcome::Prepared(Box::new(save.with_history(history, redo))))
                },
                done,
            ) {
                return Some(failure(document, id, e));
            }
            self.saving = true;
            self.live = Some(Active {
                token,
                phase: Phase::Copying(cancelled),
            });
            return None;
        }
        let Some(active) = self.live.as_mut().filter(|active| active.token.id == id) else {
            return fail("此次保存已结束");
        };
        if matches!(active.phase, Phase::Committing) {
            return None;
        }
        if matches!(req, Request::AbortLiveSave { .. }) {
            if let Phase::Copying(cancelled) = &active.phase {
                cancelled.store(true, Ordering::Relaxed);
            }
            self.release_live();
            return Some(reply(document, id, "aborted"));
        }
        let Request::FinishLiveSave {
            page,
            patches,
            checkpoint,
            ..
        } = req
        else {
            unreachable!()
        };
        let token = active.token;
        let Phase::Prepared(file) = std::mem::replace(&mut active.phase, Phase::Committing) else {
            self.release_live();
            return fail("保存快照尚未准备完成");
        };
        let mut drafts = self.drafts.peer();
        let mut versions = self.versions.clone();
        let task = move || {
            let prepared = file.prepare(page, patches)?.with_checkpoint(checkpoint)?;
            let (doc, mut msg) = drafts.commit_live(prepared)?;
            versions.committed(document, &doc, &mut msg);
            Ok(Outcome::Committed(Box::new((doc, msg, drafts))))
        };
        if let Err(e) = worker(token, task, done) {
            self.release_live();
            return Some(failure(document, id, e));
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        decode_ipc,
        document::{LIMIT, PAGE, Patch},
        drafts::{Decision, Recovered},
    };
    use std::{fs, path::PathBuf, sync::mpsc, time::Duration};

    fn fixture() -> (tempfile::TempDir, PathBuf, Session) {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("原件.md");
        let mut bytes = vec![b'a'; LIMIT as usize];
        bytes.extend_from_slice("末章".as_bytes());
        fs::write(&path, bytes).unwrap();
        let session = Session {
            document: Some(Document::open(&path).unwrap()),
            document_id: 5,
            dirty: true,
            drafts: Drafts::at(root.path()),
            ..Session::default()
        };
        (root, path, session)
    }
    fn receive(s: &mut Session, req: Request) -> Request {
        let (tx, rx) = mpsc::channel();
        let reply = s
            .dispatch(req, move |result| tx.send(result).unwrap())
            .unwrap();
        assert!(reply.is_none(), "{reply:?}");
        rx.recv_timeout(Duration::from_secs(10)).unwrap()
    }
    fn begin(id: u64) -> Request {
        decode_ipc(
            &json!({"op":"liveSavePages","id":id,"documentId":5,"page":32,"patches":[
            {"page":32,"original":"末章","text":"第一稿\r\n"}]})
            .to_string(),
        )
        .unwrap()
    }
    fn finish(id: u64, text: &str) -> Request {
        decode_ipc(
            &json!({"op":"finishLiveSave","id":id,"documentId":5,"page":32,"patches":[
            {"page":32,"original":"第一稿\r\n","text":text}]})
            .to_string(),
        )
        .unwrap()
    }

    #[test]
    fn repeated_save_rebases_the_requested_snapshot_separately_from_the_draft() {
        let (_root, path, mut s) = fixture();
        let ready = receive(&mut s, begin(10));
        s.handle(ready).unwrap();
        let end = decode_ipc(
            &json!({"op":"finishLiveSave","id":10,"documentId":5,"page":32,
                "checkpoint":[{"page":32,"original":"第一稿\r\n","text":"第二稿🌙\r\n"}],
                "patches":[{"page":32,"original":"第一稿\r\n","text":"第二稿🌙又写了字\r\n"}]
            })
            .to_string(),
        )
        .unwrap();
        let result = receive(&mut s, end);
        let response = s.handle(result).unwrap().unwrap();
        let live = &response["live"];
        let selected = &live["checkpoint"][0];
        assert_eq!(selected["original"], "第一稿\r\n");
        assert_eq!(selected["text"], "第二稿🌙\r\n");
        assert_eq!(selected["offset"], LIMIT);
        assert_eq!(selected["page"], 32);
        assert_eq!(live["patches"][0]["text"], "第二稿🌙又写了字\r\n");
        assert!(s.dirty && !s.saving());
        assert!(fs::read_to_string(path).unwrap().ends_with("第一稿\r\n"));
    }

    #[test]
    fn repeated_save_rejects_a_stale_checkpoint_before_the_first_rename() {
        let (_root, path, mut s) = fixture();
        let before = fs::read(&path).unwrap();
        let ready = receive(&mut s, begin(11));
        s.handle(ready).unwrap();
        let end = decode_ipc(
            &json!({"op":"finishLiveSave","id":11,"documentId":5,"page":32,
                "checkpoint":[{"page":32,"original":"过期的原稿","text":"误写"}],
                "patches":[]
            })
            .to_string(),
        )
        .unwrap();
        let result = receive(&mut s, end);
        let response = s.handle(result).unwrap().unwrap();
        assert_eq!(response["status"], "failed");
        assert!(s.dirty && !s.saving());
        assert_eq!(s.document_id, 5);
        assert!(fs::read(path).unwrap() == before);
    }

    #[test]
    fn saved_history_is_returned_without_becoming_a_late_edit() {
        let (_root, path, mut s) = fixture();
        let req = decode_ipc(
            &json!({"op":"liveSavePages","id":102,"documentId":5,"page":32,
                "patches":[{"page":32,"original":"末章","text":"第一稿\r\n"}],
                "history":[[{"page":32,"original":"第一稿\r\n","text":"末章"}]],
                "redo":[[{"page":32,"original":"第一稿\r\n","text":"第二稿"}]]
            })
            .to_string(),
        )
        .unwrap();
        let pending = receive(&mut s, req);
        assert_eq!(s.handle(pending).unwrap().unwrap()["status"], "prepared");
        let end = decode_ipc(
            &json!({"op":"finishLiveSave","id":102,"documentId":5,"page":32,"patches":[]})
                .to_string(),
        )
        .unwrap();
        let done = receive(&mut s, end);
        let result = s.handle(done).unwrap().unwrap();
        assert_eq!(result["live"]["history"][0][0]["text"], "末章");
        assert_eq!(result["live"]["redo"][0][0]["text"], "第二稿");
        assert_eq!(result["live"]["patches"], json!([]));
        assert!(!s.dirty);
        assert!(fs::read_to_string(path).unwrap().ends_with("第一稿\r\n"));
    }

    #[test]
    fn save_only_the_first_revision_and_recover_text_typed_later() {
        let (root, path, mut s) = fixture();
        let staged = receive(&mut s, begin(1));
        assert!(s.saving());
        s.handle(Request::Dirty { dirty: false }).unwrap();
        assert!(s.dirty);
        for op in ["createEntry", "relocateEntry"] {
            let request=decode_ipc(&json!({"op":op,"key":"root","action":"file","documentId":5,"id":49,"name":"new.md"}).to_string()).unwrap();
            let reply = s.handle(request).unwrap().unwrap();
            assert_eq!(reply["type"], "entryCreated");
            assert_eq!(reply["id"], 49);
            assert!(reply["message"].is_string());
        }
        let msg = s.handle(staged).unwrap().unwrap();
        assert_eq!(msg["status"], "prepared");
        let text = "第一稿\r\n新输入🪐";
        let draft = Request::DraftPages {
            ticket: None,
            update: crate::drafts::Update {
                page: 32,
                active: vec![32],
                patches: vec![Patch {
                    page: 32,
                    original: "末章".into(),
                    text: text.into(),
                }],
            },
        };
        s.dispatch(draft, |_| panic!("draft failed")).unwrap();
        assert!(fs::read_to_string(&path).unwrap().ends_with("末章"));
        let result = receive(&mut s, finish(1, text));
        assert!(s.saving());
        assert!(
            s.handle(Request::AbortLiveSave { id: 1 })
                .unwrap()
                .is_none()
        );
        let done = s.handle(result).unwrap().unwrap();
        assert_eq!(done["documentId"], 6);
        assert_eq!(done["live"]["documentId"], 5);
        assert_eq!(done["live"]["id"], 1);
        assert_eq!(done["live"]["patches"][0]["text"], text);
        assert_eq!(
            s.document.as_ref().unwrap().read_page(32 * PAGE).unwrap().1,
            "第一稿\r\n"
        );
        assert!(s.dirty && !s.saving());
        drop(s);
        let mut drafts = Drafts::at(root.path());
        let Some(Recovered::Pages(info)) = drafts.recover_any(|_, _| Decision::Recover).unwrap()
        else {
            panic!("missing draft")
        };
        assert_eq!(info.1["patches"][0]["text"], text);
        assert!(info.1["recovered"].as_bool().unwrap());
    }
    #[test]
    fn aborted_callbacks_cannot_own_another_save_even_if_id_reused() {
        let (_root, path, mut s) = fixture();
        let old = receive(&mut s, begin(11));
        assert_eq!(
            s.handle(Request::AbortLiveSave { id: 11 })
                .unwrap()
                .unwrap()["status"],
            "aborted"
        );
        // A queued old result still owns the descriptor until dropped.
        let old_token = match &old {
            Request::LiveResult(item) => item.token,
            _ => panic!(),
        };
        drop(old);
        let next = receive(&mut s, begin(11));
        assert!(
            s.handle(Request::LiveResult(Box::new(Completion {
                token: old_token,
                result: Err(io::Error::other("late"))
            })))
            .unwrap()
            .is_none()
        );
        assert!(s.saving());
        assert_eq!(s.handle(next).unwrap().unwrap()["status"], "prepared");
        assert_eq!(s.handle(finish(12, "bad")).unwrap().unwrap()["id"], 12);
        assert!(s.saving());
        let cancel = s
            .handle(Request::AbortLiveSave { id: 11 })
            .unwrap()
            .unwrap();
        assert_eq!(cancel["status"], "aborted");
        assert!(s.dirty && !s.saving());
        assert!(fs::read_to_string(path).unwrap().ends_with("末章"));
    }
    #[test]
    fn bad_delta_and_external_change_keep_the_previous_generation() {
        let (_root, path, mut s) = fixture();
        let staged = receive(&mut s, begin(4));
        s.handle(staged).unwrap();
        let bad = receive(
            &mut s,
            Request::FinishLiveSave {
                checkpoint: None,
                id: 4,
                page: 32,
                patches: vec![Patch {
                    page: 32,
                    original: "不匹配".into(),
                    text: "new".into(),
                }],
            },
        );
        assert_eq!(s.handle(bad).unwrap().unwrap()["status"], "failed");
        assert!(s.dirty && !s.saving());
        let staged = receive(&mut s, begin(5));
        s.handle(staged).unwrap();
        fs::rename(&path, path.with_extension("moved")).unwrap();
        fs::write(&path, "外改").unwrap();
        let failed = receive(&mut s, finish(5, "new"));
        assert_eq!(s.handle(failed).unwrap().unwrap()["id"], 5);
        assert_eq!(fs::read_to_string(path).unwrap(), "外改");
        assert_eq!(s.document_id, 5);
        assert!(s.dirty && !s.saving());
    }
    #[test]
    fn recovery_is_copy_only_and_success_without_more_edits_is_clean() {
        let (_root, _path, mut s) = fixture();
        s.recovered = true;
        assert_eq!(s.handle(begin(1)).unwrap().unwrap()["status"], "failed");
        s.recovered = false;
        let ready = receive(&mut s, begin(2));
        s.handle(ready).unwrap();
        let result = receive(
            &mut s,
            Request::FinishLiveSave {
                checkpoint: None,
                id: 2,
                page: 32,
                patches: vec![],
            },
        );
        let response = s.handle(result).unwrap().unwrap();
        assert_eq!(response["live"]["patches"], json!([]));
        assert!(!s.dirty && !s.saving());
        assert_eq!(s.handle(begin(3)).unwrap().unwrap()["status"], "failed");
    }

    fn enable_history(root: &std::path::Path, s: &mut Session) {
        s.versions = crate::versions::Versions::at(root);
        let req = decode_ipc(
            &json!({"op":"versions","id":7,"documentId":5,"action":"enable"}).to_string(),
        )
        .unwrap();
        let event = receive(s, req);
        let msg = s.handle(event).unwrap().unwrap();
        assert_eq!(msg["enabled"], true);
        assert_eq!(msg["rows"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn history_tracks_committed_not_rebased_bytes_and_survives_the_next_locked_save() {
        let (root, path, mut s) = fixture();
        enable_history(root.path(), &mut s);
        let key = path.canonicalize().unwrap();
        let staged = receive(&mut s, begin(1));
        assert_eq!(s.handle(staged).unwrap().unwrap()["status"], "prepared");
        assert_eq!(s.versions.list(&key).unwrap().len(), 1);
        let latest = "第一稿\r\n另写🪐";
        let event = receive(&mut s, finish(1, latest));
        let saved = s.handle(event).unwrap().unwrap();
        assert!(saved.get("versionWarning").is_none());
        assert!(s.dirty);
        assert_eq!(s.document_id, 6);
        let list = s.versions.list(&key).unwrap();
        assert_eq!(list.len(), 2);
        let copy = root.path().join("历史第二稿.md");
        s.versions
            .copy_revision(&key, list[0]["id"].as_str().unwrap(), &copy)
            .unwrap();
        let disk = fs::read_to_string(&path).unwrap();
        assert!(disk.ends_with("第一稿\r\n"));
        assert_eq!(fs::read_to_string(copy).unwrap(), disk);
        let next = decode_ipc(
            &json!({"op":"savePages","asNew":false,"documentId":6,"page":32,"patches":[
            {"page":32,"original":"第一稿\r\n","text":latest}]})
            .to_string(),
        )
        .unwrap();
        let event = receive(&mut s, next);
        let reply = s.handle(event).unwrap().unwrap();
        assert!(reply.get("versionWarning").is_none());
        assert!(!s.dirty);
        assert_eq!(s.document_id, 7);
        let list = s.versions.list(&key).unwrap();
        assert_eq!(list.len(), 3);
        let copy = root.path().join("历史第三稿.md");
        s.versions
            .copy_revision(&key, list[0]["id"].as_str().unwrap(), &copy)
            .unwrap();
        assert!(fs::read_to_string(&copy).unwrap().ends_with(latest));
        assert_eq!(fs::read(&copy).unwrap(), fs::read(&path).unwrap());
        let req =
            decode_ipc(&json!({"op":"versions","id":9,"documentId":7,"action":"list"}).to_string())
                .unwrap();
        assert_eq!(s.handle(req).unwrap().unwrap()["enabled"], true);
    }

    #[test]
    fn history_lock_failure_warns_without_reverting_the_committed_file_or_late_input() {
        let (root, path, mut s) = fixture();
        enable_history(root.path(), &mut s);
        let lock = fs::File::options()
            .write(true)
            .read(true)
            .open(root.path().join("Versions/revisions.lock"))
            .unwrap();
        lock.try_lock().unwrap();
        let staged = receive(&mut s, begin(2));
        s.handle(staged).unwrap();
        let extra = "第一稿\r\n接着写";
        let result = receive(&mut s, finish(2, extra));
        let reply = s.handle(result).unwrap().unwrap();
        drop(lock);
        assert_eq!(reply["saved"], true);
        assert_eq!(reply["versionWarning"], true);
        assert_eq!(reply["live"]["patches"][0]["text"], extra);
        assert!(s.dirty);
        assert!(fs::read_to_string(&path).unwrap().ends_with("第一稿\r\n"));
        assert_eq!(
            s.versions
                .list(&path.canonicalize().unwrap())
                .unwrap()
                .len(),
            1
        );
    }
}
