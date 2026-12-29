//! Manual snapshots of long manuscripts run outside the event loop.
//! A late reply cannot enable recording for a different document or save.
use super::{Request, Session, Value, json};
use crate::versions::{Operation, Versions};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Token {
    id: u64,
    document: u64,
    version: u64,
}

pub(crate) struct Completion {
    token: Token,
    store: Versions,
    reply: Value,
}

impl std::fmt::Debug for Completion {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("HistoryFinished")
            .field("token", &self.token)
            .finish_non_exhaustive()
    }
}

fn error(id: u64, message: &str) -> Value {
    json!({"type":"versions","id":id,"message":message})
}

impl Session {
    pub(super) fn version_request(
        &mut self,
        document: u64,
        op: Operation,
        done: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        self.version_with_picker(document, op, done, || {
            super::dialog()
                .set_title("将历史版本恢复为新文件")
                .set_file_name("历史副本.md")
                .save_file()
        })
    }

    fn version_with_picker(
        &mut self,
        document: u64,
        op: Operation,
        done: impl FnOnce(Request) + Send + 'static,
        pick: impl FnOnce() -> Option<std::path::PathBuf>,
    ) -> Option<Value> {
        let id = op.id;
        let Some(doc) = self.document.as_ref().filter(|_| {
            document == self.document_id
                && !self.recovered
                && !self.saving()
                && self.measurement.is_none()
                && self.imported_name.is_none()
        }) else {
            return Some(error(id, "请先保存当前文稿，等待操作完成"));
        };
        if self.version_job.is_some() {
            return Some(error(id, "正在处理上一份历史版本，请稍后重试"));
        }
        let copy = match op.action.as_str() {
            "copy" => {
                let Some(revision) = op.revision.as_deref().filter(|revision| {
                    self.versions
                        .list(doc.source_path())
                        .is_ok_and(|rows| rows.iter().any(|row| row["id"] == **revision))
                }) else {
                    return Some(error(id, "版本已失效，请刷新列表"));
                };
                let Some(target) = pick() else {
                    return Some(
                        json!({"type":"versions","id":id,"revision":revision,"cancelled":true}),
                    );
                };
                Some((revision.to_owned(), target))
            }
            "enable" | "record" if doc.is_paged() => None,
            _ => return Some(self.versions.request(document, Some(doc), op)),
        };
        let token = Token {
            id,
            document,
            version: self.version,
        };
        let doc = doc.clone();
        let mut store = self.versions.clone();
        let job = std::thread::Builder::new()
            .name("document-history".into())
            .spawn(move || {
                let reply = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    if let Some((revision, target)) = copy {
                        let result = store.copy_revision(doc.source_path(), &revision, &target);
                        return match result {
                            Ok(warning) => json!({"type":"versions","id":id,"revision":revision,
                                "copied":true,"directoryWarning":warning}),
                            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                                error(id, "请选择未使用的新文件名，原文件不会被覆盖")
                            }
                            Err(_) => error(id, "无法完整恢复历史副本，请检查版本和保存位置"),
                        };
                    }
                    store.request(document, Some(&doc), op)
                }))
                .unwrap_or_else(|_| error(id, "历史记录线程中断，请重新打开列表"));
                done(Request::HistoryFinished(Box::new(Completion {
                    token,
                    store,
                    reply,
                })));
            });
        if job.is_err() {
            return Some(error(id, "无法启动历史记录线程"));
        }
        self.version_job = Some(token);
        None
    }

    pub(super) fn accept_version(&mut self, done: Completion) -> Option<Value> {
        if Some(done.token) != self.version_job {
            return None;
        }
        self.version_job = None;
        if done.token.document != self.document_id
            || done.token.version != self.version
            || self.saving()
        {
            return Some(error(done.token.id, "文稿已变化，请重新打开历史版本"));
        }
        if done.reply.get("message").is_none() {
            self.versions = done.store;
        }
        Some(done.reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        decode_ipc,
        document::{Document, LIMIT, PAGE},
    };
    use std::{fs, sync::mpsc::channel, time::Duration};

    fn fixture() -> (tempfile::TempDir, Session) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("试写.md");
        let mut data = b"\xef\xbb\xbf".to_vec();
        data.resize(PAGE as usize - 1, b'a');
        data.extend_from_slice("🌿\r\n第二段\n".as_bytes());
        data.resize(LIMIT as usize + 1, b'z');
        fs::write(&path, &data).unwrap();
        let s = Session {
            document: Some(Document::open(&path).unwrap()),
            document_id: 5,
            dirty: true,
            versions: Versions::at(dir.path()),
            ..Session::default()
        };
        (dir, s)
    }
    fn request(action: &str, doc: u64) -> Request {
        decode_ipc(
            &json!({"op":"versions","id":123,"documentId":doc,"action":action,"revision":"1"})
                .to_string(),
        )
        .unwrap()
    }
    fn background(s: &mut Session, action: &str) -> Request {
        let (tx, rx) = channel();
        let reply = s
            .dispatch(request(action, 5), move |r| tx.send(r).unwrap())
            .unwrap();
        assert!(reply.is_none());
        assert!(!s.saving());
        assert!(s.handle(request("clear", 5)).unwrap().unwrap()["message"].is_string());
        rx.recv_timeout(Duration::from_secs(15)).unwrap()
    }

    #[test]
    fn manual_snapshot_reads_the_disk_version_with_a_bounded_unicode_preview() {
        let (_dir, mut s) = fixture();
        let event = background(&mut s, "record");
        let result = s.handle(event).unwrap().unwrap();
        assert_eq!(result["rows"][0]["size"], LIMIT + 1);
        assert_eq!(result["enabled"], false);
        let preview = s.handle(request("read", 5)).unwrap().unwrap();
        assert_eq!(preview["size"], LIMIT + 1);
        assert_eq!(preview["partial"], true);
        let text = preview["text"].as_str().unwrap();
        assert!(text.starts_with('\u{feff}'));
        assert_eq!(text.len(), PAGE as usize - 1);
        assert!(s.dirty);
        assert_eq!(s.document_id, 5);
        assert_eq!(s.document.as_ref().unwrap().size(), LIMIT + 1);
        assert_eq!(
            s.handle(request("clear", 4)).unwrap().unwrap()["type"],
            "staleDocument"
        );
        assert_eq!(
            s.handle(request("list", 5)).unwrap().unwrap()["rows"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn late_enable_does_not_follow_a_reopened_path_or_a_new_save_generation() {
        for reopened in [true, false] {
            let (_dir, mut s) = fixture();
            let event = background(&mut s, "enable");
            if reopened {
                s.document_id += 1;
            } else {
                s.advance_version();
            }
            assert!(s.handle(event).unwrap().unwrap()["message"].is_string());
            let list = s.handle(request("list", s.document_id)).unwrap().unwrap();
            assert_eq!(list["enabled"], false);
            assert!(s.version_job.is_none());
        }
        assert!(decode_ipc(r#"{"op":"historyFinished","id":123}"#).is_err());
    }

    fn copy(s: &mut Session, target: Option<std::path::PathBuf>) -> Value {
        let (tx, rx) = channel();
        let op = Operation {
            id: 808,
            action: "copy".into(),
            revision: Some("1".into()),
        };
        if let Some(reply) =
            s.version_with_picker(s.document_id, op, move |r| tx.send(r).unwrap(), || target)
        {
            return reply;
        }
        let event = rx.recv_timeout(Duration::from_secs(12)).unwrap();
        s.handle(event).unwrap().unwrap()
    }

    #[test]
    fn recovering_a_large_copy_never_writes_the_original_or_clobbers_another_file() {
        let (dir, mut s) = fixture();
        let source = s.document.as_ref().unwrap().source_path().to_owned();
        let original = fs::read(&source).unwrap();
        let done = background(&mut s, "record");
        s.handle(done).unwrap();
        assert_eq!(copy(&mut s, None)["cancelled"], true);
        let out = dir.path().join("恢复.md");
        fs::write(&out, b"keep").unwrap();
        assert!(copy(&mut s, Some(out.clone()))["message"].is_string());
        assert_eq!(fs::read(out).unwrap(), b"keep");
        // Even if the original is now missing, a copy must not recreate it.
        fs::rename(&source, dir.path().join("移动.md")).unwrap();
        assert!(copy(&mut s, Some(source.clone()))["message"].is_string());
        assert!(!source.exists());
        fs::write(&source, b"other").unwrap();
        let out = dir.path().join("独立副本.md");
        let reply = copy(&mut s, Some(out.clone()));
        assert_eq!(reply["copied"], true);
        assert_eq!(reply["revision"], "1");
        assert_eq!(reply["directoryWarning"], false);
        assert!(!reply.to_string().contains("独立副本"));
        assert_eq!(fs::read(&out).unwrap(), original);
        assert_eq!(fs::read(&source).unwrap(), b"other");
        assert!(s.dirty);
        assert_eq!(s.document.as_ref().unwrap().source_path(), source);
        assert_eq!(s.document_id, 5);
        assert!(!s.saving());
        assert_eq!(
            s.handle(request("list", 5)).unwrap().unwrap()["rows"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn ordinary_recovery_keeps_bom_and_crlf_even_if_the_rendered_text_matches() {
        let (dir, mut s) = fixture();
        let path = dir.path().join("短稿.md");
        let raw = "\u{feff}甲\r\n乙\r末\n";
        fs::write(&path, raw).unwrap();
        s.document = Some(Document::open(&path).unwrap());
        s.handle(request("record", 5)).unwrap();
        let out = dir.path().join("短稿副本.md");
        assert_eq!(copy(&mut s, Some(out.clone()))["copied"], true);
        assert_eq!(fs::read(&out).unwrap(), raw.as_bytes());
        let preview = s.handle(request("read", 5)).unwrap().unwrap();
        assert_eq!(preview["partial"], false);
        assert_eq!(preview["size"], raw.len());
        assert_eq!(preview["text"], raw);
        s.handle(request("clear", 5)).unwrap();
        assert!(copy(&mut s, Some(dir.path().join("无效.md")))["message"].is_string());
        assert!(!dir.path().join("无效.md").exists());
    }

    // Exercise the same desktop dispatch and completion paths used by the
    // WebView. Only the save destination picker is replaced with a temp path.
    #[test]
    #[ignore = "explicit 1 GiB fixture and three disk revisions"]
    fn restore_middle_gib_revision_without_touching_the_current_document() {
        use std::io::{Read, Write};
        fn transact(s: &mut Session, body: Value) -> Value {
            let (tx, rx) = channel();
            let req = decode_ipc(&body.to_string()).unwrap();
            let first = s.dispatch(req, move |r| tx.send(r).unwrap()).unwrap();
            if let Some(result) = first {
                return result;
            }
            let event = rx.recv_timeout(Duration::from_secs(180)).unwrap();
            s.handle(event).unwrap().unwrap()
        }
        fn verify(path: &std::path::Path, chunk: &[u8], tail: &str) {
            let mut reader = fs::File::open(path).unwrap();
            let mut block = vec![0; chunk.len()];
            for i in 0..1024 {
                reader.read_exact(&mut block).unwrap();
                assert!(block == chunk, "different content at MiB {i}");
            }
            let mut last = String::new();
            reader.read_to_string(&mut last).unwrap();
            assert_eq!(last, tail);
        }
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("大文稿.md");
        let copy = tmp.path().join("第二版.md");
        let mut chunk = b"\xef\xbb\xbf".to_vec();
        let line = "一段 **连续的正文** 和公式 $x^2$。\r\n第二行\r\n\n".as_bytes();
        while chunk.len() + line.len() < 1024 * 1024 {
            chunk.extend_from_slice(line);
        }
        chunk.resize(1024 * 1024 - 2, b'a');
        chunk.extend_from_slice(b"\r\n");
        let first = "末章👩🏽‍💻\r\n结束\r\n";
        let middle = "末章\r\n结束\r\n";
        let current = "末章👩🏽‍💻\r\n最后一行\r\n";
        let mut out = fs::File::create_new(&path).unwrap();
        for _ in 0..1024 {
            out.write_all(&chunk).unwrap()
        }
        out.write_all(first.as_bytes()).unwrap();
        out.sync_all().unwrap();
        drop(out);
        let mut s = Session {
            document: Some(Document::open(&path).unwrap()),
            document_id: 8,
            versions: Versions::at(tmp.path()),
            drafts: crate::drafts::Drafts::at(tmp.path()),
            ..Session::default()
        };
        let start = transact(
            &mut s,
            json!({"op":"versions","documentId":8,"id":31,"action":"enable"}),
        );
        assert_eq!(start["enabled"], true);
        let end_page = 1024 * 1024 * 1024_u64 / PAGE;
        for (id, old, next) in [(8, first, middle), (9, middle, current)] {
            s.dirty = true;
            let saved = transact(
                &mut s,
                json!({"op":"savePages","documentId":id,"asNew":false,"page":end_page,
                "patches":[{"page":end_page,"original":old,"text":next}]}),
            );
            assert_eq!(saved["saved"], true);
            assert!(saved.get("versionWarning").is_none());
            assert_eq!(s.document_id, id + 1);
        }
        let rows = transact(
            &mut s,
            json!({"op":"versions","id":32,"action":"list","documentId":10}),
        );
        assert_eq!(rows["rows"].as_array().unwrap().len(), 3);
        let revision = rows["rows"][1]["id"].as_str().unwrap().to_owned();
        let result = transact(
            &mut s,
            json!({"op":"versions","id":33,"action":"read","revision":revision,"documentId":10}),
        );
        assert_eq!(result["partial"], true);
        assert!(result["text"].as_str().unwrap().len() <= PAGE as usize);
        let (tx, rx) = channel();
        let op = Operation {
            id: 34,
            action: "copy".into(),
            revision: Some(revision),
        };
        assert!(
            s.version_with_picker(
                10,
                op,
                move |event| tx.send(event).unwrap(),
                || Some(copy.clone())
            )
            .is_none()
        );
        let done = rx.recv_timeout(Duration::from_secs(180)).unwrap();
        let saved = s.handle(done).unwrap().unwrap();
        assert_eq!(saved["copied"], true);
        verify(&path, &chunk, current);
        verify(&copy, &chunk, middle);
        assert_eq!(s.document_id, 10);
        assert!(!s.dirty && !s.saving());
        eprintln!(
            "3 revisions, original {} bytes, restored {} bytes, all bytes matched",
            fs::metadata(&path).unwrap().len(),
            fs::metadata(&copy).unwrap().len()
        );
    }
}
