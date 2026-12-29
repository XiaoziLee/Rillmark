//! Grouped local moves use the same identity and exclusive rename checks as
//! individual moves. Keep a reversible record, never retain the image data.
use super::{
    Action, Document, Pictures, Record, exclusive, identity, invalid, local, original, stale,
};
use serde::Deserialize;
use std::{collections::HashSet, io, path::Path};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Item {
    source: String,
    destination: String,
    data: String,
}
pub(super) fn confirm(paths: &[(&Path, &Path)]) -> bool {
    use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
    let list = paths
        .iter()
        .map(|(a, b)| format!("{} → {}", a.display(), b.display()))
        .collect::<Vec<_>>()
        .join("\n");
    MessageDialog::new().set_level(MessageLevel::Warning)
        .set_title("Rillmark · 批量移动原图")
        .set_description(format!("确定移动这 {} 张原图吗？其他文稿中的引用可能失效。请在移动后保存本文的路径修改。\n\n{}",paths.len(),list))
        .set_buttons(MessageButtons::YesNo).show()==MessageDialogResult::Yes
}

fn plan(doc: &Document, items: Vec<Item>, token: u64) -> io::Result<Vec<Record>> {
    if items.is_empty()
        || items.len() > 32
        || items.iter().map(|x| x.data.len()).sum::<usize>() > 16 * 1024 * 1024
    {
        return Err(io::Error::other(
            "一次仅可移动 1 到 32 张图片，编码后合计不超过 16 MiB",
        ));
    }
    let base = doc.source_path().parent().ok_or_else(invalid)?;
    let mut sources = HashSet::new();
    let mut targets = HashSet::new();
    let mut records = Vec::new();
    for item in items {
        let from = original(doc, &item.source, &item.data)?;
        let to = local(base, &item.destination)?;
        if from.file_name() != to.file_name()
            || from == to
            || !sources.insert(from.clone())
            || !targets.insert(to.to_string_lossy().to_lowercase())
        {
            return Err(io::Error::other(
                "批量移动必须保留原文件名，且不能出现同名目标或重复原图",
            ));
        }
        records.push(Record {
            token,
            document: doc.source_path().to_owned(),
            image: identity(&from)?,
            old_parent: identity(from.parent().ok_or_else(invalid)?)?,
            new_parent: identity(to.parent().ok_or_else(invalid)?)?,
            from,
            to,
            back: false,
        });
    }
    Ok(records)
}

fn execute(
    records: &mut [Record],
    doc: &Document,
    approve: impl FnOnce(&[(&Path, &Path)]) -> bool,
    mut rename: impl FnMut(&Path, &Path) -> io::Result<()>,
) -> io::Result<bool> {
    let pairs = records
        .iter()
        .map(|r| r.validate(doc))
        .collect::<io::Result<Vec<_>>>()?;
    let checked = pairs
        .iter()
        .map(|(p, _)| identity(p))
        .collect::<io::Result<Vec<_>>>()?;
    if !approve(&pairs) {
        return Ok(false);
    }
    // Validate the whole set again after the dialog, and each file immediately
    // before its rename. Directory timestamps may change during this loop.
    let check = |record: &Record, i: usize| -> io::Result<()> {
        let (a, _) = record.validate(doc)?;
        if identity(a)? != checked[i] {
            return Err(stale());
        }
        Ok(())
    };
    for (i, record) in records.iter().enumerate() {
        check(record, i)?;
    }
    for i in 0..records.len() {
        let result = check(&records[i], i).and_then(|()| {
            let (a, b) = records[i].validate(doc)?;
            rename(a, b)
        });
        if let Err(err) = result {
            let mut lost = Vec::new();
            for entry in records[..i].iter_mut().rev() {
                let restored = entry.validate(doc).and_then(|(a, b)| rename(a, b));
                if restored.is_ok() {
                    entry.back = !entry.back;
                } else {
                    lost.push(
                        entry
                            .from
                            .file_name()
                            .unwrap()
                            .to_string_lossy()
                            .into_owned(),
                    );
                }
            }
            if !lost.is_empty() {
                return Err(io::Error::other(format!(
                    "部分文件未能自动退回，正文未变。请核对原目录和目标目录中的 {}",
                    lost.join("、")
                )));
            }
            return Err(err);
        }
        records[i].back = !records[i].back;
    }
    Ok(true)
}

impl Pictures {
    pub(super) fn move_batch(
        &mut self,
        doc: &Document,
        action: Action,
        approve: impl FnOnce(&[(&Path, &Path)]) -> bool,
    ) -> io::Result<Option<u64>> {
        doc.ensure_editable()?;
        match action {
            Action::MoveBatch { items } => {
                self.serial += 1;
                let mut records = plan(doc, items, self.serial)?;
                if !execute(&mut records, doc, approve, exclusive)? {
                    return Ok(None);
                }
                self.batches.push_back(records);
                if self.batches.len() > 64 {
                    self.batches.pop_front();
                }
                Ok(Some(self.serial))
            }
            Action::UndoBatch { token } | Action::RedoBatch { token } => {
                let back = matches!(action, Action::UndoBatch { .. });
                let records = self
                    .batches
                    .iter_mut()
                    .find(|rows| rows.iter().all(|r| r.token == token && r.back == back))
                    .ok_or_else(stale)?;
                Ok(execute(records, doc, approve, exclusive)?.then_some(token))
            }
            _ => Err(invalid()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, path::PathBuf};
    fn fixture() -> (tempfile::TempDir, PathBuf, Document) {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().canonicalize().unwrap();
        fs::create_dir(dir.join("素材")).unwrap();
        fs::write(dir.join("稿.md"), "# 图").unwrap();
        for name in ["甲", "乙", "丙"] {
            fs::write(dir.join(format!("{name}.gif")), format!("GIF89a {name}")).unwrap();
        }
        let doc = Document::open(&dir.join("稿.md")).unwrap();
        (temp, dir, doc)
    }
    fn set(doc: &Document) -> Vec<Item> {
        ["甲", "乙", "丙"]
            .iter()
            .map(|stem| {
                let source = format!("{stem}.gif");
                Item {
                    destination: format!("./素材/{source}"),
                    data: doc.image(&source).unwrap(),
                    source,
                }
            })
            .collect()
    }
    #[test]
    fn batch_accepts_scoped_ipc_and_rejects_extra_paths() {
        for command in [
            r#"{"op":"movePicture","id":6,"documentId":9,"action":"moveBatch","items":[{"source":"图.png","destination":"./目标/图.png","data":"preview"}]}"#,
            r#"{"op":"movePicture","id":7,"documentId":9,"action":"undoBatch","token":4}"#,
            r#"{"op":"movePicture","id":8,"documentId":9,"action":"redoBatch","token":4}"#,
        ] {
            assert!(crate::decode_ipc(command).is_ok());
        }
        assert!(crate::decode_ipc(r#"{"op":"movePicture","id":9,"documentId":9,"action":"undoBatch","token":4,"destination":"./extra.png"}"#).is_err());
    }
    #[test]
    fn move_batch_preflight_and_replay_keep_targets_exclusive() {
        let (_temp, root, doc) = fixture();
        let mut pictures = Pictures::default();
        let act = || Action::MoveBatch { items: set(&doc) };
        assert!(
            pictures
                .move_batch(&doc, act(), |_| false)
                .unwrap()
                .is_none()
        );
        let b = root.join("乙.gif");
        let old = fs::read(&b).unwrap();
        let collision = root.join("素材/丙.gif");
        fs::write(&collision, "unrelated").unwrap();
        assert!(pictures.move_batch(&doc, act(), |_| panic!()).is_err());
        assert_eq!(fs::read(&b).unwrap(), old);
        assert_eq!(fs::read(&collision).unwrap(), b"unrelated");
        fs::rename(&collision, root.join("外部.gif")).unwrap();
        let token = pictures
            .move_batch(&doc, act(), |list| list.len() == 3)
            .unwrap()
            .unwrap();
        assert_eq!(fs::read(root.join("素材/乙.gif")).unwrap(), old);
        assert!(!b.exists());
        let undo = || Action::UndoBatch { token };
        let redo = || Action::RedoBatch { token };
        assert!(pictures.move_batch(&doc, redo(), |_| panic!()).is_err());
        assert_eq!(
            pictures.move_batch(&doc, undo(), |_| true).unwrap(),
            Some(token)
        );
        assert_eq!(fs::read(&b).unwrap(), old);
        assert_eq!(
            pictures.move_batch(&doc, redo(), |_| true).unwrap(),
            Some(token)
        );
        fs::write(root.join("素材/乙.gif"), "外部修改").unwrap();
        assert!(pictures.move_batch(&doc, undo(), |_| panic!()).is_err());
        assert!(!root.join("甲.gif").exists());
    }
    #[test]
    fn move_batch_reverts_completed_moves_and_refuses_new_entries_on_rollback() {
        for blocked in [false, true] {
            let (_temp, root, doc) = fixture();
            let mut records = plan(&doc, set(&doc), 1).unwrap();
            let first = root.join("甲.gif");
            let mut count = 0;
            let result = execute(
                &mut records,
                &doc,
                |_| true,
                |a, b| {
                    count += 1;
                    if count == 3 {
                        if blocked {
                            fs::write(&first, "独立文稿")?;
                        }
                        return Err(io::Error::other("模拟磁盘故障"));
                    }
                    exclusive(a, b)
                },
            );
            let message = result.unwrap_err().to_string();
            assert!(root.join("丙.gif").exists() && root.join("乙.gif").exists());
            assert!(!root.join("素材/乙.gif").exists());
            if blocked {
                assert!(message.contains("甲.gif") && message.contains("未能自动退回"));
                assert_eq!(fs::read_to_string(&first).unwrap(), "独立文稿");
                assert!(root.join("素材/甲.gif").exists());
            } else {
                assert_eq!(message, "模拟磁盘故障");
                assert!(records.iter().all(|row| !row.back));
                assert_eq!(fs::read_to_string(&first).unwrap(), "GIF89a 甲");
            }
        }
    }
    #[test]
    fn move_batch_rejects_aliases_missing_dirs_renames_and_preflight_races() {
        let (_temp, root, doc) = fixture();
        for bad in [
            "./不存在/甲.gif",
            "./素材/乙.gif",
            "../甲.gif",
            "./甲.gif",
            "./素材/甲.jpg",
        ] {
            let mut items = set(&doc);
            items[0].destination = bad.to_owned();
            assert!(plan(&doc, items, 1).is_err());
        }
        let mut items = set(&doc);
        items.extend(set(&doc));
        assert!(plan(&doc, items, 1).is_err());
        let mut records = plan(&doc, set(&doc), 2).unwrap();
        assert!(
            execute(
                &mut records,
                &doc,
                |_| {
                    fs::write(root.join("丙.gif"), "changed").unwrap();
                    true
                },
                |_, _| panic!()
            )
            .is_err()
        );
        assert!(root.join("甲.gif").exists() && root.join("乙.gif").exists());
    }
}
