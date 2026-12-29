use super::{
    Session,
    folder::{create, relocate::Relocate},
};
use serde_json::{Value, json};
use std::io;

impl Session {
    pub(super) fn move_entry(&mut self, request: Relocate) -> Value {
        let id = request.id;
        let error = |text: &str| json!({"type":"entryCreated","id":id,"message":text});
        if self.saving() {
            return error("请等待保存或导出结束");
        }
        let plan = match self.workspace.relocation(&request) {
            Ok(plan) => plan,
            Err(e) => return create::failure(id, e),
        };
        let mut name = None;
        let mut active = None;
        if let Some(doc) = self.document.as_ref()
            && let Ok(tail) = doc.source_path().strip_prefix(&plan.old)
        {
            if self.dirty || self.recovered {
                return error("请先保存当前文稿，再移动或重命名");
            }
            let Ok(src) = doc.relocation_source() else {
                return error("磁盘上的文稿已变化，请重新打开");
            };
            let new = if tail.as_os_str().is_empty() {
                plan.new.clone()
            } else {
                plan.new.join(tail)
            };
            active = Some((src, new));
        }
        if let Err(e) = self.workspace.relocate(&plan) {
            return if e.kind() == io::ErrorKind::AlreadyExists {
                create::failure(id, e)
            } else {
                error("移动未完成，请检查权限和目标名称")
            };
        }
        self.recent.relocate(&plan.old, &plan.new);
        if let Some((src, new)) = active
            && let Some(doc) = self.document.as_mut()
        {
            doc.relocated(new, src);
            name = Some(doc.name());
            self.advance_version();
        }
        json!({"type":"entryCreated","id":id,"activeName":name,"undo":self.workspace.undo_ticket(),
            "entry":{"name":request.name,"key":request.key,"folder":plan.folder}})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Request, document::Document, recents::Recent};
    #[test]
    fn trash_rejects_active_file_parent_stale_document_and_inflight_save() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("folder");
        std::fs::create_dir(&dir).unwrap();
        let original = dir.join("a.md");
        std::fs::write(&original, "unchanged").unwrap();
        let mut session = Session {
            document: Some(Document::open(&original).unwrap()),
            dirty: true,
            ..Session::default()
        };
        let selected = session.workspace.choose(tmp.path().into()).execute();
        let root = session.workspace.accept(selected).unwrap();
        let parent = &root["entries"][0]["key"];
        let child = session
            .workspace
            .list(parent.as_str().unwrap().into())
            .unwrap()
            .execute();
        let children = session.workspace.accept(child).unwrap();
        let file = &children["entries"][0]["key"];
        let request = |key: &Value, version: u64| {
            crate::decode_ipc(
                &json!({"op":"trashEntry",
            "key":key,"documentId":version,"id":17})
                .to_string(),
            )
            .unwrap()
        };
        for key in [file, parent] {
            let reply = session.handle(request(key, 0)).unwrap().unwrap();
            assert_eq!(reply["type"], "entryCreated");
            assert_eq!(reply["id"], 17);
            assert!(reply["message"].is_string());
        }
        session.document = None;
        let stale = session.handle(request(file, 8)).unwrap().unwrap();
        session.saving = true;
        let locked = session.handle(request(file, 0)).unwrap().unwrap();
        assert_eq!(stale, locked);
        assert_eq!(stale["type"], "entryCreated");
        assert_eq!(std::fs::read_to_string(original).unwrap(), "unchanged");
        assert!(session.dirty);
    }
    #[test]
    fn relocation_undo_refuses_reused_names_and_modified_items() {
        for scenario in ["clean", "conflict", "external"] {
            let tmp = tempfile::tempdir().unwrap();
            let original = tmp.path().join("a.md");
            let moved = tmp.path().join("b.md");
            std::fs::write(&original, "original").unwrap();
            let mut session = Session::default();
            let root = session.workspace.choose(tmp.path().into()).execute();
            let entries = session.workspace.accept(root).unwrap();
            let request = |name: &str, undo: Value| {
                serde_json::from_value::<Request>(json!({
                "op":"relocateEntry","name":name,"id":21,"key":entries["entries"][0]["key"],"undo":undo
            })).unwrap()
            };
            let reply = session
                .handle(request("b.md", Value::Null))
                .unwrap()
                .unwrap();
            let ticket = reply["undo"].clone();
            assert!(ticket.is_number());
            if scenario == "conflict" {
                std::fs::write(&original, "other").unwrap()
            }
            if scenario == "external" {
                std::fs::write(&moved, "edited").unwrap()
            }
            let reply = session
                .handle(request("a.md", ticket.clone()))
                .unwrap()
                .unwrap();
            if scenario == "clean" {
                assert!(reply["entry"].is_object() && reply["undo"].is_null());
                assert_eq!(std::fs::read_to_string(original).unwrap(), "original");
                assert!(!moved.exists());
            } else {
                assert!(reply["message"].is_string());
                if scenario == "conflict" {
                    assert_eq!(std::fs::read_to_string(original).unwrap(), "other")
                }
                assert_eq!(
                    std::fs::read_to_string(moved).unwrap(),
                    if scenario == "conflict" {
                        "original"
                    } else {
                        "edited"
                    }
                );
            }
        }
    }
    #[test]
    fn relocation_follows_clean_document_and_recents_but_refuses_dirty_one() {
        let home = tempfile::tempdir().unwrap();
        let f = home.path().join("note.md");
        std::fs::write(&f, "old").unwrap();
        let settings = tempfile::tempdir().unwrap();
        let mut session = Session {
            recent: Recent::at(settings.path()),
            document: Some(Document::open(&f).unwrap()),
            dirty: true,
            ..Session::default()
        };
        session
            .recent
            .record(session.document.as_ref().unwrap().source_path(), false);
        let root = session.workspace.choose(home.path().into()).execute();
        let rows = session.workspace.accept(root).unwrap();
        let request = || {
            serde_json::from_value::<Request>(json!({"op":"relocateEntry","key":rows["entries"][0]["key"],"id":6,"name":"new.md"})).unwrap()
        };
        let first = session.handle(request()).unwrap().unwrap();
        assert!(first["message"].is_string() && f.exists());
        session.dirty = false;
        let reply = session.handle(request()).unwrap().unwrap();
        assert_eq!(reply["activeName"], "new.md");
        let recent = session.recent.update("list", None).unwrap();
        assert_eq!(recent["rows"][0]["name"], "new.md");
        session
            .document
            .as_mut()
            .unwrap()
            .save("new".into())
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(f.with_file_name("new.md")).unwrap(),
            "new"
        );
        assert!(!f.exists());
    }
}
