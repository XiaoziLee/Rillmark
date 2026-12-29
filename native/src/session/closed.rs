use super::{Document, Session, Value, can_discard, io, json};
use crate::recents::closed::{Bookmark, Ticket};
use std::path::Path;

impl Session {
    pub(super) fn current_path(&self) -> Option<&Path> {
        self.document.as_ref().map(Document::source_path)
    }

    pub fn remember_close(&self) {
        if !self.dirty
            && !self.recovered
            && self.imported_name.is_none()
            && let Some(doc) = &self.document
            && self.temporary_document.as_deref() != Some(doc.source_path())
        {
            let bookmark = self
                .position
                .filter(|(id, _)| *id == self.document_id)
                .and_then(|(_, pos)| Bookmark::capture(doc, pos));
            self.recent.remember_close(doc.source_path(), bookmark);
        }
    }

    pub(super) fn accept_reopened(
        &mut self,
        next: Document,
        mut msg: Value,
        ticket: &Ticket,
        confirm: impl FnOnce() -> bool,
    ) -> io::Result<Value> {
        if next.source_path() != ticket.path {
            return Err(io::Error::other("原文件位置已改变，请重新选择文稿"));
        }
        if !can_discard(self.dirty, confirm) {
            return Ok(json!({"type":"cancelled"}));
        }
        self.recent.take_closed(ticket, self.current_path())?;
        msg["reopened"] = true.into();
        // Do not push the displaced file back on top of the stack. Successive
        // reopen commands walk backwards without bouncing between two files.
        self.temporary_document = None;
        Ok(self.publish_open(next, msg))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Request, recents::Recent};
    use std::fs;

    fn editor(dir: &Path) -> Session {
        Session {
            recent: Recent::at(dir),
            ready: true,
            ..Session::default()
        }
    }
    fn visit(s: &mut Session, dir: &Path, name: &str) {
        let path = dir.join(name);
        fs::write(&path, name).unwrap();
        let doc = Document::open(&path).unwrap();
        s.accept_document(doc, json!({}), || true);
    }
    fn start(s: &mut Session) -> (u64, Request) {
        let (tx, rx) = std::sync::mpsc::channel();
        let msg = s
            .dispatch(Request::ReopenClosed, move |r| tx.send(r).unwrap())
            .unwrap()
            .unwrap();
        let result = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
        (msg["id"].as_u64().unwrap(), result)
    }

    fn select(s: &mut Session, page: u64, large: bool) -> Value {
        let data = json!({
            "op":"rememberSelection", "documentId":s.document_id,
            "start":{"page":page,"offset":2}, "end":{"page":page.saturating_add(u64::from(large)),"offset":4},
            "raw":true,"backward":true,"large":large
        });
        let request = crate::decode_ipc(&data.to_string()).unwrap();
        assert!(s.handle(request).unwrap().is_none());
        data
    }

    #[test]
    fn locked_reading_mode_survives_reopen_and_stale_coordinates() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let mut s = editor(dir);
        visit(&mut s, dir, "阅读模式.md");
        let path = dir.join("阅读模式.md");
        for changed in [false, true] {
            let data = json!({
                "op":"rememberSelection", "documentId":s.document_id,
                "start":{"page":0,"offset":2}, "end":{"page":0,"offset":2},
                "raw":false,"backward":false,"large":false,"readOnly":true
            });
            s.handle(crate::decode_ipc(&data.to_string()).unwrap())
                .unwrap();
            s.handle(Request::New).unwrap();
            if changed {
                fs::write(&path, "同步后的另一版正文").unwrap();
            }
            let msg = s.handle(Request::ReopenClosed).unwrap().unwrap();
            if changed {
                assert_eq!(msg["reopenReadOnly"], true);
                assert_eq!(msg["positionStale"], true);
                assert!(msg["position"].is_null());
            } else {
                assert_eq!(msg["position"]["readOnly"], true);
                assert_eq!(msg["position"]["start"]["offset"], 2);
            }
        }
    }

    #[test]
    fn closed_cursor_scoped_to_snapshot_without_document_text() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let mut s = editor(dir);
        let path = dir.join("游标.md");
        fs::write(&path, "\u{feff}秘密🙂\r\n").unwrap();
        s.accept_document(Document::open(&path).unwrap(), json!({}), || true);
        let old = select(&mut s, 0, false);
        select(&mut s, u64::MAX, true);
        s.handle(Request::New).unwrap();
        let stored = fs::read_to_string(dir.join("History/recent.json")).unwrap();
        assert!(!stored.contains("秘密"));
        let msg = s.handle(Request::ReopenClosed).unwrap().unwrap();
        assert_eq!(msg["position"]["start"], old["start"]);
        assert_eq!(msg["position"]["end"], old["end"]);
        assert_eq!(msg["position"]["backward"], true);
        assert!(msg["position"]["revision"].is_null());
        s.handle(crate::decode_ipc(&old.to_string()).unwrap())
            .unwrap();
        s.handle(Request::New).unwrap();
        let msg = s.handle(Request::ReopenClosed).unwrap().unwrap();
        assert!(msg["position"].is_null());
        select(&mut s, 0, false);
        fs::write(&path, "磁盘版本已改变").unwrap();
        s.handle(Request::New).unwrap();
        let msg = s.handle(Request::ReopenClosed).unwrap().unwrap();
        assert!(msg["position"].is_null());
        assert_eq!(msg["positionStale"], true);
        assert_eq!(msg["text"], "磁盘版本已改变");
    }

    #[test]
    fn closed_large_opens_only_focus_page_and_preserves_range() {
        use crate::document::{LIMIT, PAGE};
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let mut s = editor(dir);
        let path = dir.join("大稿.md");
        let bytes = (LIMIT + PAGE * 3) as usize;
        fs::write(&path, vec![b'x'; bytes]).unwrap();
        s.accept_document(Document::open(&path).unwrap(), json!({}), || true);
        select(&mut s, 27, true);
        s.handle(Request::New).unwrap();
        let msg = s.handle(Request::ReopenClosed).unwrap().unwrap();
        assert_eq!(msg["page"], 27);
        assert_eq!(msg["offset"], 27 * PAGE);
        assert_eq!(msg["text"].as_str().unwrap().len(), PAGE as usize);
        assert_eq!(msg["position"]["end"]["page"], 28);
    }

    #[test]
    fn startup_restores_the_matching_file_with_its_folder_not_the_top_closed_ticket() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        let mut earlier = editor(&dir);
        visit(&mut earlier, &dir, "另一窗口.md");
        let mut latest = editor(&dir);
        visit(&mut latest, &dir, "最近文稿.md");
        let position = select(&mut latest, 0, false);
        latest.recent.record(&dir, true);
        latest.recent.update("startupBoth", None).unwrap();
        latest.remember_close();
        earlier.remember_close();
        let mut launch = editor(&dir);
        launch.ready = false;
        let (tx, rx) = std::sync::mpsc::channel();
        let begin = launch
            .dispatch(Request::Ready, move |r| tx.send(r).unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(begin["type"], "openingFile");
        let (tx, folder) = std::sync::mpsc::channel();
        let done = rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap();
        let msg = launch
            .dispatch(done, move |r| tx.send(r).unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(msg["openingFolder"], true);
        assert_eq!(msg["name"], "最近文稿.md");
        assert_eq!(msg["reopened"], true);
        assert_eq!(msg["position"]["start"], position["start"]);
        assert_eq!(msg["position"]["end"], position["end"]);
        assert_eq!(msg["position"]["backward"], true);
        assert_eq!(msg["position"]["raw"], true);
        let tree = folder
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        assert_eq!(launch.handle(tree).unwrap().unwrap()["root"], true);
        assert_eq!(
            launch.handle(Request::ReopenClosed).unwrap().unwrap()["name"],
            "另一窗口.md"
        );
    }

    #[test]
    fn startup_focus_is_bounded_for_large_files_and_skipped_for_changed_or_explicit_paths() {
        use crate::document::PAGE;
        for mode in ["resume", "stale", "explicit", "paused"] {
            let tmp = tempfile::tempdir().unwrap();
            let dir = tmp.path();
            let path = dir.join("分页.md");
            fs::File::create(&path).unwrap().set_len(1 << 30).unwrap();
            let mut first = editor(dir);
            first.accept_document(Document::open(&path).unwrap(), json!({}), || true);
            select(&mut first, 129, true);
            first.remember_close();
            let mut launch = editor(dir);
            launch.ready = false;
            launch.reopen = true;
            match mode {
                "stale" => fs::write(&path, "整份替换").unwrap(),
                "explicit" => launch.incoming = Some(path),
                "paused" => {
                    launch.recent.update("pause", None).unwrap();
                }
                _ => {}
            }
            let reply = launch.handle(Request::Ready).unwrap();
            if mode == "paused" {
                assert!(reply.is_none());
                continue;
            }
            let msg = reply.unwrap();
            if mode == "resume" {
                assert_eq!(msg["page"], 129);
                assert_eq!(msg["text"].as_str().unwrap().len(), PAGE as usize);
                assert_eq!(msg["position"]["end"]["page"], 130);
                assert_eq!(msg["reopened"], true);
            } else {
                assert_eq!(msg["page"], 0);
                assert!(msg["position"].is_null());
                assert_eq!(msg["positionStale"] == true, mode == "stale");
                assert_eq!(msg["reopened"] == true, mode == "stale");
            }
        }
    }

    #[test]
    fn closed_walks_back_in_order_and_survives_restart() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let mut s = editor(dir);
        for name in ["甲.md", "乙.md", "丙.md"] {
            visit(&mut s, dir, name);
        }
        for name in ["乙.md", "甲.md"] {
            let msg = s.handle(Request::ReopenClosed).unwrap().unwrap();
            assert_eq!(msg["text"], name);
            assert_eq!(msg["reopened"], true);
        }
        assert!(s.handle(Request::ReopenClosed).is_err());
        s.handle(Request::New).unwrap();
        assert_eq!(
            s.handle(Request::ReopenClosed).unwrap().unwrap()["name"],
            "甲.md"
        );
        s.remember_close();
        drop(s);
        let mut other = editor(dir);
        assert_eq!(
            other.handle(Request::ReopenClosed).unwrap().unwrap()["text"],
            "甲.md"
        );
    }

    #[test]
    fn closed_skip_discard_recovery_temporary_and_reload() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let mut s = editor(dir);
        visit(&mut s, dir, "旧.md");
        s.dirty = true;
        visit(&mut s, dir, "新.md");
        let current = s.document.clone().unwrap();
        s.accept_document(current.clone(), json!({"reloaded":true}), || true);
        assert!(s.recent.closed(None).is_err());
        s.recovered = true;
        s.remember_close();
        s.recovered = false;
        s.accept_open(current.clone(), json!({}), false, || true);
        s.accept_document(current, json!({"reloaded":true}), || true);
        s.handle(Request::New).unwrap();
        s.remember_close();
        assert!(s.recent.closed(None).is_err());
    }

    #[test]
    fn closed_cancel_missing_or_outdated_never_replace_current_document() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let mut s = editor(dir);
        visit(&mut s, dir, "甲.md");
        visit(&mut s, dir, "乙.md");
        let first = dir.join("甲.md");
        let id = s.document_id;
        let (opening, done) = start(&mut s);
        s.handle(Request::CancelOpen { id: opening }).unwrap();
        assert!(s.handle(done).unwrap().is_none());
        let (_, done) = start(&mut s);
        s.advance_version();
        assert_eq!(s.handle(done).unwrap().unwrap()["type"], "cancelled");
        let ticket = s.recent.closed(None).unwrap();
        s.dirty = true;
        assert_eq!(
            s.accept_reopened(Document::open(&first).unwrap(), json!({}), &ticket, || {
                false
            })
            .unwrap()["type"],
            "cancelled"
        );
        assert!(s.dirty);
        s.dirty = false;
        fs::remove_file(&first).unwrap();
        assert!(s.handle(Request::ReopenClosed).is_err());
        fs::write(first, "new").unwrap();
        let (_, done) = start(&mut s);
        Recent::at(dir).update("clear", None).unwrap();
        assert!(s.handle(done).is_err());
        assert_eq!(s.document_id, id);
        assert_eq!(s.document.unwrap().saved_text(), Some("乙.md"));
    }
}
