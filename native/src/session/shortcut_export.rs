//! Shortcut profiles never enter the document, recent-file or export-place
//! machinery. Only the native picker supplies a destination.
use super::{FileDialog, PathBuf, Session, Value, io, json};
use regex::Regex;
use std::{collections::HashSet, io::Write, path::Path, sync::LazyLock};

const LIMIT: usize = 16 * 1024;
const INVALID: &str = "键位配置格式无效，请检查命令和键位";
const TOO_LARGE: &str = "键位配置超过 16 KiB";
const EXISTS: &str = "文件已存在，请选择新的 .json 文件名";

// Preserve command order, including empty chords that remove a binding.
// The editor checks its own current command list and reserved shortcuts.
fn encode(data: &Value) -> Result<String, &'static str> {
    static COMMAND: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\A[A-Za-z][A-Za-z0-9-]{0,63}\z").unwrap());
    static CHORD: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
            r"\A(?:Mod\+(?:Alt\+)?(?:Shift\+)?(?:Key[A-Z]|Digit[0-9]|Slash|Backslash|Period)",
            r"|(?:Shift\+)?F(?:[1-9]|1[0-2]))\z"
        ))
        .unwrap()
    });
    if data
        .as_object()
        .is_none_or(|o| o.len() != 2 || !o.contains_key("id"))
    {
        return Err(INVALID);
    }
    let rows = data["bindings"].as_array().ok_or(INVALID)?;
    let mut commands = HashSet::new();
    let mut keys = HashSet::new();
    let mut out = String::from("[\n");
    for row in rows {
        let [name, key] = row.as_array().ok_or(INVALID)?.as_slice() else {
            return Err(INVALID);
        };
        let name = name.as_str().ok_or(INVALID)?;
        let key = key.as_str().ok_or(INVALID)?;
        if name.len() > 64
            || key.len() > 32
            || !COMMAND.is_match(name)
            || !commands.insert(name)
            || (!key.is_empty() && (!CHORD.is_match(key) || !keys.insert(key)))
        {
            return Err(INVALID);
        }
        if commands.len() > 1 {
            out.push_str(",\n");
        }
        out.push_str("  ");
        out.push_str(&serde_json::to_string(&[name, key]).map_err(|_| INVALID)?);
        if out.len() + 3 > LIMIT {
            return Err(TOO_LARGE);
        }
    }
    out.push_str("\n]\n");
    Ok(out)
}

fn publish(path: &Path, text: &str) -> Result<(), &'static str> {
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|x| x.eq_ignore_ascii_case("json"))
        || path
            .file_name()
            .is_none_or(|n| n.to_string_lossy().contains(':'))
    {
        return Err("请选择新的 .json 文件名");
    }
    let parent = path.parent().ok_or("导出位置无效")?;
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(|_| "无法在此目录新建文件")?;
    temp.write_all(text.as_bytes())
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|_| "写入键位配置失败")?;
    // Atomic no-replace is the only publication step, including if another
    // process created the file or a symlink after the picker returned.
    temp.persist_noclobber(path)
        .map_err(|e| match e.error.kind() {
            io::ErrorKind::AlreadyExists => EXISTS,
            _ => "无法新建配置文件，请选择新的 .json 文件名",
        })?;
    Ok(())
}

fn save(
    data: &Value,
    pick: impl FnOnce() -> Option<PathBuf>,
) -> Result<&'static str, &'static str> {
    let text = encode(data)?;
    let Some(path) = pick() else {
        return Ok("已取消导出键位配置");
    };
    publish(&path, &text)?;
    Ok("已导出键位配置")
}

impl Session {
    pub(super) fn export_shortcuts(&self, document: u64, data: Value) -> Value {
        let id = data["id"].as_u64().unwrap_or_default();
        let message = if !(1..=9_007_199_254_740_991).contains(&id) {
            "导出请求编号无效"
        } else if document != self.document_id {
            "文稿已切换，请重新导出键位配置"
        } else if !self.ready || self.saving() || self.converting || self.measurement.is_some() {
            "请等待当前操作完成后再导出键位配置"
        } else {
            save(&data, || {
                FileDialog::new()
                    .set_title("导出键位配置到新文件")
                    .add_filter("JSON", &["json"])
                    .set_file_name("Rillmark-shortcuts.json")
                    .save_file()
            })
            .unwrap_or_else(|message| message)
        };
        json!({"type":"shortcutExport","id":id,"message":message})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn profile() -> Value {
        json!({"id":9,"bindings":[["bold","Mod+KeyI"],["italic","Mod+KeyB"],["h2","Shift+F12"],
            ["alert-note","Mod+Alt+Shift+Backslash"],["inlineMath",""],["focus-mode",""]]})
    }

    #[test]
    fn profile_roundtrips_in_order_and_never_overwrites_an_original() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("中文配置.JSON");
        let p = profile();
        assert!(save(&p, || None).unwrap().starts_with("已取消"));
        assert!(
            save(&p, || Some(path.clone()))
                .unwrap()
                .starts_with("已导出")
        );
        let first = fs::read(&path).unwrap();
        assert_eq!(
            serde_json::from_slice::<Value>(&first).unwrap(),
            p["bindings"]
        );
        assert!(first.len() <= LIMIT);
        let empty = json!({"id":7,"bindings":[]});
        assert!(save(&empty, || Some(path.clone())).is_err());
        assert_eq!(fs::read(&path).unwrap(), first);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        assert_eq!(
            serde_json::from_str::<Value>(&encode(&empty).unwrap()).unwrap(),
            json!([])
        );
    }

    #[test]
    fn rejects_wrong_suffix_missing_folder_directory_and_stream_name_without_debris() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("existing.json");
        fs::create_dir(&path).unwrap();
        for name in [
            "original.md",
            "profile.json.txt",
            "absent/new.json",
            "existing.json",
            "draft.md:other.json",
        ] {
            assert!(save(&profile(), || Some(dir.path().join(name))).is_err());
        }
        assert!(path.is_dir());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_existing_and_broken_symlinks_without_following_them() {
        let dir = tempfile::tempdir().unwrap();
        for (i, exists) in [true, false].into_iter().enumerate() {
            let target = dir.path().join(format!("old{i}.md"));
            let link = dir.path().join(format!("link{i}.json"));
            if exists {
                fs::write(&target, "不可覆盖").unwrap();
            }
            std::os::unix::fs::symlink(&target, &link).unwrap();
            assert!(save(&profile(), || Some(link.clone())).is_err());
            assert_eq!(fs::read_link(link).unwrap(), target);
            assert_eq!(target.exists(), exists);
            if exists {
                assert_eq!(fs::read_to_string(target).unwrap(), "不可覆盖");
            }
        }
    }

    #[test]
    fn malformed_or_oversized_bindings_never_reach_the_native_picker() {
        let bad = |v| save(&v, || panic!("invalid profile reached picker")).unwrap_err();
        for bindings in [
            json!(null),
            json!({"bold":"Mod+KeyB"}),
            json!([["bold"]]),
            json!([["bold", "F8", "path"]]),
            json!([["bold", 5]]),
            json!([["bold", ""], ["bold", "F8"]]),
            json!([["bold", "F8"], ["italic", "F8"]]),
            json!([["../path", "F5"]]),
            json!([["bold", "Mod+Enter"]]),
            json!([["h0", "F13"]]),
        ] {
            assert_eq!(bad(json!({"id":1,"bindings":bindings})), INVALID);
        }
        let rows: Vec<_> = (0..250)
            .map(|i| [format!("x{i:060}"), String::new()])
            .collect();
        assert_eq!(bad(json!({"id":1,"bindings":rows})), TOO_LARGE);
        let mut item = profile();
        item["path"] = json!("ignored.json");
        assert_eq!(bad(item), INVALID);
    }

    #[test]
    fn scoped_menu_payload_contains_only_the_ticket_and_the_key_pairs() {
        let mut packet = profile();
        packet["op"] = json!("exportShortcuts");
        packet["documentId"] = json!(77);
        let crate::Request::Scoped { id, request } =
            crate::decode_ipc(&packet.to_string()).unwrap()
        else {
            panic!("shortcut export lost its document guard")
        };
        assert_eq!(id, 77);
        let crate::Request::ExportShortcuts(data) = *request else {
            panic!("wrong operation")
        };
        assert_eq!(data, profile());
        assert!(encode(&data).is_ok());
    }

    #[test]
    fn desktop_route_replies_by_id_without_touching_the_document() {
        let mut s = Session {
            document_id: 4,
            ready: true,
            dirty: true,
            ..Default::default()
        };
        for (document, saving, id, expected) in [
            (3, false, 9, "文稿已切换"),
            (4, true, 8, "等待"),
            (4, false, 0, "编号"),
            (4, false, 9_007_199_254_740_992u64, "编号"),
            (4, false, 42, "格式"),
        ] {
            s.saving = saving;
            let packet = json!({"op":"exportShortcuts","documentId":document,"id":id,
                "bindings":[["bold","F8"]],"path":"ignored.json"});
            let req = crate::decode_ipc(&packet.to_string()).unwrap();
            let reply = s.handle(req).unwrap().unwrap();
            assert_eq!(reply["type"], "shortcutExport");
            assert_eq!(reply["id"], id);
            assert!(reply["message"].as_str().unwrap().contains(expected));
            assert!(s.dirty && s.document.is_none() && !s.export.active());
            assert_eq!(s.document_id, 4);
        }
    }
}
