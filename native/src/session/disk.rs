//! A monitor reply must never finish a save or unlock the editor. The host
//! owns the source path and invalidates old probes on every save or switch.
use super::{Request, Session};
mod reload;
pub use reload::{Action, Completed};
use rillmark_native::document::{DiskState, DiskVersion};
use serde_json::{Value, json};

#[derive(Default)]
pub(super) struct Monitor {
    pending: Option<u64>,
    reading: Option<u64>,
    revision: Option<(u64, DiskVersion)>,
    pub(super) edits: u64,
}

#[derive(Debug)]
pub struct Previewed {
    version: u64,
    id: u64,
    result: std::io::Result<(DiskVersion, Value)>,
}

#[derive(Debug)]
pub struct Checked {
    version: u64,
    id: u64,
    state: DiskState,
    checked: Option<usize>,
    refreshed: Option<Box<rillmark_native::document::Document>>,
}

impl Session {
    pub(super) fn preview_disk(
        &mut self,
        document_id: u64,
        id: u64,
        page: u64,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        let busy = || {
            json!({"type":"diskPreview","id":id,"documentId":document_id,
            "message":"无法查看差异，请等待当前操作结束后再试。"})
        };
        let Some(doc) = self.document.as_ref().filter(|_| {
            document_id == self.document_id
                && !self.recovered
                && self.measurement.is_none()
                && !self.saving()
                && self.disk.reading.is_none()
        }) else {
            return Some(busy());
        };
        let read = doc.disk_preview(page);
        let version = self.version;
        if std::thread::Builder::new()
            .name("preview-disk".into())
            .spawn(move || {
                complete(Request::DiskPreviewed(Box::new(Previewed {
                    version,
                    id,
                    result: read(),
                })))
            })
            .is_err()
        {
            return Some(busy());
        }
        self.disk.reading = Some(id);
        None
    }

    pub(super) fn disk_previewed(&mut self, result: Previewed) -> Option<Value> {
        if self.version != result.version || self.disk.reading != Some(result.id) {
            return None;
        }
        self.disk.reading = None;
        let previous = self.disk.revision.take();
        let mut reply = match result.result {
            Ok((revision, mut info)) if !self.saving() => {
                info["revised"] = previous
                    .is_some_and(|(_, old)| revision.changed_since(&old))
                    .into();
                self.disk.revision = Some((result.id, revision));
                info
            }
            _ => json!({"message":"无法读取此版本，请检查文件位置、外部更改与 UTF-8 编码。"}),
        };
        reply["type"] = "diskPreview".into();
        reply["id"] = result.id.into();
        reply["documentId"] = self.document_id.into();
        Some(reply)
    }

    pub(super) fn check_disk(
        &mut self,
        document_id: u64,
        id: u64,
        bases: Option<Vec<(u64, String)>>,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        let busy = || json!({"type":"diskCheck","id":id,"documentId":document_id,"status":"busy"});
        let Some(doc) = self.document.as_ref().filter(|_| {
            document_id == self.document_id
                && !self.recovered
                && self.measurement.is_none()
                && !self.saving()
                && self.disk.pending.is_none()
        }) else {
            return Some(busy());
        };
        let inspect = doc.monitor_disk(bases);
        let version = self.version;
        if std::thread::Builder::new()
            .name("check-document".into())
            .spawn(move || {
                let (state, checked, refreshed) = inspect();
                complete(Request::DiskChecked(Checked {
                    version,
                    id,
                    state,
                    checked,
                    refreshed,
                }))
            })
            .is_err()
        {
            return Some(busy());
        }
        self.disk.pending = Some(id);
        None
    }

    pub(super) fn disk_checked(&mut self, result: Checked) -> Option<Value> {
        if self.version != result.version || self.disk.pending != Some(result.id) {
            return None;
        }
        self.disk.pending = None;
        let mut reply = json!(result.state);
        if self.saving() {
            reply["status"] = "busy".into();
        } else {
            if let Some(doc) = result.refreshed {
                self.document = Some(*doc);
            }
            if let Some(count) = result.checked {
                reply["checked"] = count.into();
            }
        }
        reply["type"] = "diskCheck".into();
        reply["documentId"] = self.document_id.into();
        reply["id"] = result.id.into();
        Some(reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rillmark_native::document::Document;
    use std::{fs, sync::mpsc};

    #[test]
    fn preview_is_scoped_does_not_publish_an_open_and_catches_new_disk_versions() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("本地.md");
        fs::write(&path, "原稿").unwrap();
        let mut session = Session {
            document: Some(Document::open(&path).unwrap()),
            document_id: 23,
            dirty: true,
            ..Default::default()
        };
        let preview = |session: &mut Session, id: u64| {
            let (tx, rx) = mpsc::channel();
            let request = crate::decode_ipc(
                &json!({"op":"previewDisk","id":id,"documentId":23,"page":0,"path":"elsewhere"})
                    .to_string(),
            )
            .unwrap();
            assert!(
                session
                    .dispatch(request, move |reply| tx.send(reply).unwrap())
                    .unwrap()
                    .is_none()
            );
            rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap()
        };
        fs::write(&path, "外部内容").unwrap();
        let result = preview(&mut session, 7);
        let reply = session.handle(result).unwrap().unwrap();
        assert_eq!(reply["type"], "diskPreview");
        assert_eq!(reply["documentId"], 23);
        assert_eq!(reply["text"], "外部内容");
        assert_eq!(reply["revised"], false);
        assert!(reply.get("path").is_none());
        fs::write(&path, "外部内容 2").unwrap();
        let result = preview(&mut session, 8);
        assert_eq!(session.handle(result).unwrap().unwrap()["revised"], true);
        assert!(session.dirty);
        assert_eq!(
            session.document.as_ref().unwrap().saved_text(),
            Some("原稿")
        );
        let result = preview(&mut session, 9);
        session.advance_version();
        assert!(session.handle(result).unwrap().is_none());
        assert!(session.disk.revision.is_none());
        assert!(crate::decode_ipc(r#"{"op":"diskPreviewed","id":2,"text":"x"}"#).is_err());
    }

    #[test]
    fn explicit_check_reads_the_disk_baseline_without_disclosing_its_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("原件.md");
        fs::write(&path, "中文\r\n🌕").unwrap();
        let mut s = Session {
            document_id: 42,
            document: Some(Document::open(&path).unwrap()),
            dirty: true,
            ..Default::default()
        };
        let msg =
            crate::decode_ipc(r#"{"op":"checkDisk","id":3,"documentId":42,"bases":[]}"#).unwrap();
        let (tx, rx) = mpsc::channel();
        assert!(
            s.dispatch(msg, move |r| tx.send(r).unwrap())
                .unwrap()
                .is_none()
        );
        let reply = s
            .handle(rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(
            reply,
            json!({"type":"diskCheck","id":3,"documentId":42,"status":"current","checked":0})
        );
        assert!(s.dirty);
    }

    fn run(session: &mut Session, id: u64) -> Request {
        let (tx, rx) = mpsc::channel();
        assert!(
            session
                .dispatch(Request::CheckDisk { id, bases: None }, move |reply| tx
                    .send(reply)
                    .unwrap())
                .unwrap()
                .is_none()
        );
        rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap()
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn late_attribute_check_cannot_rebind_a_different_document_or_lose_a_dirty_edit() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("试写.md");
        fs::write(&path, "原文").unwrap();
        let mut session = Session {
            document: Some(Document::open(&path).unwrap()),
            dirty: true,
            ..Default::default()
        };
        let attribute = |value: &[u8]| {
            std::thread::sleep(std::time::Duration::from_millis(3));
            let file = fs::File::options().write(true).open(&path).unwrap();
            rustix::fs::fsetxattr(
                &file,
                "org.rillmark.note",
                value,
                rustix::fs::XattrFlags::empty(),
            )
            .unwrap();
        };
        attribute(b"one");
        let first = run(&mut session, 1);
        assert_eq!(session.handle(first).unwrap().unwrap()["status"], "current");
        assert!(session.dirty);
        assert_eq!(
            session.document.as_ref().unwrap().check_disk()(),
            DiskState::Current
        );
        attribute(b"two");
        let late = run(&mut session, 2);
        session.advance_version();
        let other = home.path().join("其他.md");
        fs::write(&other, "新文").unwrap();
        session.document = Some(Document::open(&other).unwrap());
        assert!(session.handle(late).unwrap().is_none());
        assert_eq!(session.document.unwrap().saved_text(), Some("新文"));
    }

    #[test]
    fn moving_the_active_file_retires_unanswered_probes_without_changing_document_id() {
        let home = tempfile::tempdir().unwrap();
        let settings = tempfile::tempdir().unwrap();
        let old = home.path().join("a.md");
        let new = home.path().join("b.md");
        fs::write(&old, "before").unwrap();
        let mut session = Session {
            recent: crate::recents::Recent::at(settings.path()),
            document: Some(Document::open(&old).unwrap()),
            document_id: 12,
            ..Session::default()
        };
        let root = session.workspace.choose(home.path().into()).execute();
        let rows = session.workspace.accept(root).unwrap();
        let pending = run(&mut session, 1);
        let action = serde_json::from_value(json!({
            "op":"relocateEntry", "key":rows["entries"][0]["key"], "id":6, "name":"b.md"
        }))
        .unwrap();
        let moved = session.handle(action).unwrap().unwrap();
        assert_eq!(moved["activeName"], "b.md");
        assert_eq!(session.document_id, 12);
        fs::write(&old, "different file").unwrap();
        let current = run(&mut session, 2);
        assert!(session.handle(pending).unwrap().is_none());
        assert_eq!(
            session.handle(current).unwrap().unwrap()["status"],
            "current"
        );
        fs::write(&new, "external edit").unwrap();
        let changed = run(&mut session, 3);
        assert_eq!(
            session.handle(changed).unwrap().unwrap()["status"],
            "modified"
        );
    }

    #[test]
    fn metadata_replies_observe_scope_and_leave_dirty_text_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("folio.md");
        fs::write(&path, "original").unwrap();
        let mut session = Session {
            document_id: 42,
            document: Some(Document::open(&path).unwrap()),
            dirty: true,
            ..Default::default()
        };
        let wrong = crate::decode_ipc(r#"{"op":"checkDisk","id":2,"documentId":41}"#).unwrap();
        assert_eq!(session.handle(wrong).unwrap().unwrap()["status"], "busy");
        fs::write(&path, "other contents").unwrap();
        let result = run(&mut session, 3);
        assert_eq!(
            session
                .handle(Request::CheckDisk { id: 4, bases: None })
                .unwrap()
                .unwrap()["status"],
            "busy"
        );
        let reply = session.handle(result).unwrap().unwrap();
        assert_eq!(
            reply,
            json!({"type":"diskCheck","documentId":42,"id":3,"status":"modified","size":14})
        );
        assert!(session.dirty);
        assert_eq!(
            session.document.as_ref().unwrap().saved_text(),
            Some("original")
        );
        assert!(crate::decode_ipc(r#"{"op":"diskChecked","id":2,"state":"current"}"#).is_err());
        session.recovered = true;
        assert_eq!(
            session
                .handle(Request::CheckDisk { id: 5, bases: None })
                .unwrap()
                .unwrap()["status"],
            "busy"
        );
    }

    #[test]
    fn stale_probe_cannot_clear_an_alert_or_steal_the_next_generation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.md");
        fs::write(&path, "first").unwrap();
        let mut session = Session {
            document: Some(Document::open(&path).unwrap()),
            ..Default::default()
        };
        let first = run(&mut session, 1);
        session
            .handle(Request::Save {
                text: "next".into(),
            })
            .unwrap();
        fs::remove_file(&path).unwrap();
        let second = run(&mut session, 1);
        assert!(session.handle(first).unwrap().is_none());
        assert_eq!(
            session.handle(second).unwrap().unwrap()["status"],
            "missing"
        );
        let third = run(&mut session, 2);
        session.handle(Request::New).unwrap();
        assert!(session.handle(third).unwrap().is_none());
    }
}
