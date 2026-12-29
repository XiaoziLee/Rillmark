//! Replacing editor contents is separate from comparing text. Even after
//! explicit confirmation, dirty data must first have an independent copy.
use super::{DiskVersion, Request, Session};
use rfd::{FileDialog, MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use rillmark_native::document::{Document, PAGE, Patch, PendingBackup};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    io,
    path::{Path, PathBuf},
};

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Local {
    Text { text: String },
    Pages { patches: Vec<Patch> },
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Action {
    // A missing preview means "back up only", never permission to reopen.
    preview: Option<u64>,
    local: Option<Local>,
}

#[derive(Debug)]
pub struct Completed {
    id: u64,
    version: u64,
    edits: u64,
    result: io::Result<Prepared>,
}

#[derive(Debug)]
struct Prepared {
    backup: Option<PendingBackup>,
    next: Option<(Document, Value)>,
}

fn choose_folder() -> Option<PathBuf> {
    FileDialog::new()
        .set_title("选择备份位置，将新建独立文件夹")
        .pick_folder()
}

fn confirm(dirty: bool, paged: bool) -> bool {
    let note = if !dirty {
        "将关闭当前编辑区并载入刚才对照的磁盘版本。"
    } else if paged {
        "请先选择备份文件夹。只备份所有修改区段的原始文本与编辑结果，未读区段无法从已变化的原件还原。备份成功后将重载整个磁盘版本。"
    } else {
        "请先选择备份文件夹。当前未保存内容将保留为独立的 Markdown 副本。备份成功后将重载整个磁盘版本。"
    };
    MessageDialog::new()
        .set_level(MessageLevel::Warning)
        .set_title("重新载入磁盘文稿？")
        .set_description(format!(
            "{note}\n\n重载会清空撤销历史。选择“否”可继续编辑。"
        ))
        .set_buttons(MessageButtons::YesNo)
        .show()
        == MessageDialogResult::Yes
}

fn stale() -> io::Error {
    io::Error::other("文稿或对照版本已变化，请重新查看差异。当前内容已保留。")
}

impl Local {
    fn validate(&self, doc: &Document) -> bool {
        match self {
            Self::Text { .. } => !doc.is_paged(),
            Self::Pages { patches } => {
                doc.is_paged()
                    && !patches.is_empty()
                    && patches.windows(2).all(|pair| pair[0].page < pair[1].page)
                    && patches.iter().all(|p| {
                        p.page < doc.size().div_ceil(PAGE) && p.original.len() <= PAGE as usize + 3
                    })
            }
        }
    }

    fn backup(self, root: &Path, name: &str) -> io::Result<PendingBackup> {
        let mut dir = PendingBackup::new(root)?;
        match self {
            Self::Text { text } => {
                dir.write("本地稿.md", &text)?;
                dir.write(
                    "说明.txt",
                    &format!("《{name}》重载前的本地编辑，保存在本地稿.md。"),
                )?;
            }
            Self::Pages { patches } => {
                let note = format!(
                    "《{name}》的 {} 个修改区段。这里仅备份已修改区段，未包含其他正文。\n编号从 1 开始，按原文件每 64 KiB 分段。每个编号包含原文和本地编辑两份 UTF-8 文本。空的本地文件表示整个区段已删除。\n",
                    patches.len()
                );
                for patch in patches {
                    let page = patch.page + 1;
                    dir.write(&format!("{page:08}-原文.txt"), &patch.original)?;
                    dir.write(&format!("{page:08}-本地.txt"), &patch.text)?;
                }
                dir.write("说明.txt", &note)?;
            }
        }
        dir.flush()?;
        Ok(dir)
    }
}

fn prepare(
    revision: Option<DiskVersion>,
    backup: Option<(Local, PathBuf)>,
    name: String,
) -> io::Result<Prepared> {
    let backup = backup
        .map(|(local, folder)| local.backup(&folder, &name))
        .transpose()
        .map_err(|_| {
            io::Error::other("未能完成备份，请检查所选文件夹或磁盘空间。当前编辑已保留。")
        })?;
    let next = revision
        .map(|rev| rev.reopen())
        .transpose()
        .map_err(|_| stale())?;
    Ok(Prepared { backup, next })
}

impl Session {
    pub(in crate::session) fn disk_action(
        &mut self,
        action: Action,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> io::Result<Option<Value>> {
        self.begin_disk_action(action, confirm, choose_folder, complete)
    }

    fn begin_disk_action(
        &mut self,
        action: Action,
        confirm: impl FnOnce(bool, bool) -> bool,
        folder: impl FnOnce() -> Option<PathBuf>,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> io::Result<Option<Value>> {
        let doc = self
            .document
            .as_ref()
            .filter(|_| {
                !self.saving() && !self.recovered && !self.converting && self.measurement.is_none()
            })
            .ok_or_else(stale)?;
        if self.dirty != action.local.is_some()
            || action
                .local
                .as_ref()
                .is_some_and(|local| !local.validate(doc))
        {
            return Err(stale());
        }
        let cancel = || Ok(Some(json!({"type":"cancelled"})));
        let revision = if let Some(ticket) = action.preview {
            let (_, rev) = self
                .disk
                .revision
                .as_ref()
                .filter(|(id, _)| self.disk.reading.is_none() && *id == ticket)
                .ok_or_else(stale)?;
            if !confirm(self.dirty, doc.is_paged()) {
                return cancel();
            }
            Some(rev.clone())
        } else if self.dirty {
            None
        } else {
            return Err(stale());
        };
        let backup = if let Some(local) = action.local {
            let Some(root) = folder() else {
                return cancel();
            };
            Some((local, root))
        } else {
            None
        };
        let name = doc.name();
        self.open_seq += 1;
        let id = self.open_seq;
        let version = self.version;
        let edits = self.disk.edits;
        std::thread::Builder::new()
            .name("disk-document".into())
            .spawn(move || {
                let result = prepare(revision, backup, name);
                complete(Request::DiskCompleted(Box::new(Completed {
                    id,
                    version,
                    edits,
                    result,
                })));
            })?;
        Ok(Some(
            json!({"type":"openingFile","id":id,"diskAction":true}),
        ))
    }

    pub(in crate::session) fn disk_completed(&mut self, result: Completed) -> Option<Value> {
        if self.open_seq != result.id {
            return None;
        }
        self.open_seq += 1;
        if self.saving() || self.version != result.version || self.disk.edits != result.edits {
            return Some(json!({"type":"cancelled"}));
        }
        let prepared = match result.result {
            Ok(data) => data,
            Err(error) => return Some(json!({"type":"error","message":error.to_string()})),
        };
        // A completed worker can still be queued behind another OS dialog.
        // Recheck identity at publication without reopening the body.
        if let Some((doc, _)) = &prepared.next
            && doc.check_disk()() != super::DiskState::Current
        {
            return Some(json!({"type":"error","message":stale().to_string()}));
        }
        let backup = match prepared.backup.map(PendingBackup::publish).transpose() {
            Ok(name) => name,
            Err(error) => return Some(json!({"type":"error","message":error.to_string()})),
        };
        let Some((doc, mut msg)) = prepared.next else {
            return Some(json!({"type":"diskBackup","id":result.id,"backup":backup}));
        };
        msg["reloaded"] = true.into();
        if let Some(name) = backup {
            msg["backup"] = name.into()
        }
        Some(self.accept_document(doc, msg, || true))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs::{self, File},
        sync::mpsc,
    };

    fn fixture(root: &Path, large: bool) -> Session {
        let path = root.join("稿件.md");
        fs::write(&path, "旧稿").unwrap();
        if large {
            File::options()
                .write(true)
                .open(&path)
                .unwrap()
                .set_len(PAGE * 45)
                .unwrap()
        }
        let doc = Document::open(&path).unwrap();
        fs::write(&path, "\u{feff}新稿\r\n").unwrap();
        let (rev, _) = doc.disk_preview(0)().unwrap();
        let mut session = Session {
            document_id: 9,
            document: Some(doc),
            dirty: true,
            ..Default::default()
        };
        session.disk.revision = Some((12, rev));
        session
    }

    fn local() -> Action {
        Action {
            preview: Some(12),
            local: Some(Local::Text {
                text: "\u{feff}本地\r\n修改🌏".into(),
            }),
        }
    }

    fn run(session: &mut Session, action: Action, destination: &Path) -> Request {
        let (tx, rx) = mpsc::channel();
        let info = session
            .begin_disk_action(
                action,
                |_, _| true,
                || Some(destination.to_owned()),
                move |request| tx.send(request).unwrap(),
            )
            .unwrap()
            .unwrap();
        assert_eq!(info["type"], "openingFile");
        rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap()
    }

    #[test]
    fn reload_requires_consent_a_live_preview_and_a_clone_of_dirty_work() {
        let root = tempfile::tempdir().unwrap();
        let mut session = fixture(root.path(), false);
        let denied = |_: Request| panic!("no worker expected");
        assert!(
            session
                .begin_disk_action(
                    Action {
                        preview: Some(12),
                        local: None
                    },
                    |_, _| true,
                    || None,
                    denied
                )
                .is_err()
        );
        assert!(
            session
                .begin_disk_action(
                    Action {
                        preview: Some(11),
                        ..local()
                    },
                    |_, _| true,
                    || None,
                    denied
                )
                .is_err()
        );
        for yes in [false, true] {
            let result = session
                .begin_disk_action(
                    local(),
                    |dirty, paged| {
                        assert!(dirty && !paged);
                        yes
                    },
                    || {
                        assert!(yes);
                        None
                    },
                    denied,
                )
                .unwrap()
                .unwrap();
            assert_eq!(result["type"], "cancelled");
        }
        assert!(crate::decode_ipc(r#"{"op":"diskAction","preview":12,"path":"other"}"#).is_err());
        assert!(crate::decode_ipc(r#"{"op":"diskCompleted","id":2}"#).is_err());
        assert!(session.dirty);
        assert_eq!(session.document_id, 9);
        let work = run(&mut session, local(), root.path());
        let reply = session.handle(work).unwrap().unwrap();
        assert_eq!(reply["type"], "opened");
        assert_eq!(reply["reloaded"], true);
        assert_eq!(reply["text"], "\u{feff}新稿\r\n");
        let folder = root.path().join(reply["backup"].as_str().unwrap());
        assert_eq!(
            fs::read_to_string(folder.join("本地稿.md")).unwrap(),
            "\u{feff}本地\r\n修改🌏"
        );
        assert!(!session.dirty);
        assert_eq!(session.document_id, 10);
        assert!(session.disk.revision.is_none());
    }

    #[test]
    fn cancellation_failed_backup_and_stale_snapshots_preserve_the_editor() {
        for scenario in ["cancel", "failed", "edit", "external", "late", "save"] {
            let root = tempfile::tempdir().unwrap();
            let mut session = fixture(root.path(), false);
            let path = root.path().join("稿件.md");
            if scenario == "external" {
                fs::write(&path, "第三次变化").unwrap()
            }
            let destination = if scenario == "failed" {
                &path
            } else {
                root.path()
            };
            let work = run(&mut session, local(), destination);
            match scenario {
                "cancel" => {
                    session
                        .handle(Request::CancelOpen {
                            id: session.open_seq,
                        })
                        .unwrap();
                }
                "edit" => {
                    session.handle(Request::Dirty { dirty: true }).unwrap();
                }
                "late" => fs::write(&path, "又一次变化").unwrap(),
                "save" => session.advance_version(),
                _ => (),
            }
            let info = session.handle(work).unwrap();
            if scenario == "cancel" {
                assert!(info.is_none())
            } else {
                assert_ne!(info.unwrap()["type"], "opened")
            }
            assert_eq!(session.document_id, 9);
            assert!(session.dirty);
            assert_eq!(
                session.document.as_ref().unwrap().saved_text(),
                Some("旧稿")
            );
            assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
        }
    }

    #[test]
    fn queued_reload_must_still_have_a_valid_local_copy() {
        for delete in [false, true] {
            let root = tempfile::tempdir().unwrap();
            let mut session = fixture(root.path(), false);
            let work = run(&mut session, local(), root.path());
            let dir = fs::read_dir(root.path())
                .unwrap()
                .flatten()
                .map(|e| e.path())
                .find(|p| p.is_dir())
                .unwrap();
            let copy = dir.join("本地稿.md");
            if delete {
                fs::remove_file(&copy).unwrap();
            } else {
                fs::write(&copy, "被外部改写").unwrap();
            }
            let result = session.handle(work).unwrap().unwrap();
            assert_eq!(result["type"], "error");
            assert!(result["message"].as_str().unwrap().contains("备份"));
            assert_eq!(session.document_id, 9);
            assert!(session.dirty);
            assert!(session.disk.revision.is_some());
            assert_eq!(
                session.document.as_ref().unwrap().saved_text(),
                Some("旧稿")
            );
            if !delete {
                assert_eq!(fs::read_to_string(copy).unwrap(), "被外部改写");
            }
        }
    }

    #[test]
    fn backup_of_modified_pages_survives_deletion_and_contains_no_unread_pages() {
        let root = tempfile::tempdir().unwrap();
        let mut session = fixture(root.path(), true);
        fs::remove_file(root.path().join("稿件.md")).unwrap();
        let local = Local::Pages {
            patches: vec![
                Patch {
                    page: 0,
                    text: "\u{feff}甲\r\n".into(),
                    original: "\u{feff}乙\r\n".into(),
                },
                Patch {
                    page: 44,
                    text: "".into(),
                    original: "尾".into(),
                },
            ],
        };
        let work = run(
            &mut session,
            Action {
                preview: None,
                local: Some(local),
            },
            root.path(),
        );
        let reply = session.handle(work).unwrap().unwrap();
        assert_eq!(reply["type"], "diskBackup");
        let folder = root.path().join(reply["backup"].as_str().unwrap());
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 5);
        assert_eq!(
            fs::read_to_string(folder.join("00000001-本地.txt")).unwrap(),
            "\u{feff}甲\r\n"
        );
        assert_eq!(
            fs::read_to_string(folder.join("00000045-原文.txt")).unwrap(),
            "尾"
        );
        assert_eq!(
            fs::read_to_string(folder.join("00000045-本地.txt")).unwrap(),
            ""
        );
        assert!(session.dirty && session.document.as_ref().unwrap().is_paged());
    }

    #[test]
    fn clean_reloads_use_no_backup_and_large_files_start_with_one_page() {
        let root = tempfile::tempdir().unwrap();
        let mut session = fixture(root.path(), false);
        let doc = session.document.as_ref().unwrap();
        File::options()
            .write(true)
            .open(doc.source_path())
            .unwrap()
            .set_len(1 << 30)
            .unwrap();
        session.disk.revision = Some((13, doc.disk_preview(0)().unwrap().0));
        session.dirty = false;
        let work = run(
            &mut session,
            Action {
                preview: Some(13),
                local: None,
            },
            root.path(),
        );
        let reply = session.handle(work).unwrap().unwrap();
        assert_eq!(reply["large"], true);
        assert_eq!(reply["text"].as_str().unwrap().len(), PAGE as usize);
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
    }
}
