//! Visibility is a capability of this selection, never a global preference.
//! Changing it invalidates pending searches, descendant keys and file opens.
use super::{Job, Target, Workspace, denied};
use serde_json::{Value, json};
use std::{io, path::Path};

pub(crate) fn refused() -> Value {
    json!({"type":"folderError","retain":true,
        "message":"文件夹或文稿已更改，请在当前文件夹重新设置显示规则"})
}

pub(crate) fn confirm(path: &Path) -> bool {
    if cfg!(test) {
        panic!("Tests must inject their own visibility decision")
    }
    use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
    MessageDialog::new()
        .set_level(MessageLevel::Warning)
        .set_title("Rillmark · 显示隐藏文稿")
        .set_description(format!(
            "允许在「{}」中显示和搜索隐藏文件夹与隐藏文稿吗？\n仅适用于当前打开的文件夹。重新打开或切换文件夹后，将再次隐藏。",
            path.display()
        ))
        .set_buttons(MessageButtons::YesNo)
        .show()
        == MessageDialogResult::Yes
}

impl Workspace {
    pub fn visibility(
        &mut self,
        key: &str,
        show_hidden: bool,
        consent: impl FnOnce(&Path) -> bool,
    ) -> io::Result<Option<Job>> {
        let mut root = self
            .by_key
            .get(key)
            .filter(|item| item.folder && item.rel.as_os_str().is_empty())
            .ok_or_else(denied)?
            .clone();
        if root.show_hidden == show_hidden {
            return self.list(key.to_owned()).map(Some);
        }
        if show_hidden && !consent(&root.root) {
            return Ok(None);
        }
        root.show_hidden = show_hidden;
        let mut job = self.choose(root.root.clone());
        job.target = Target::Child(root);
        Ok(Some(job))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folder::{allowed_name, valid_name};
    use std::fs;

    fn key(entry: &Value) -> &str {
        entry["key"].as_str().unwrap()
    }
    fn load(ws: &mut Workspace, job: Job) -> Value {
        ws.accept(job.execute()).unwrap()
    }
    fn no_prompt(_: &Path) -> bool {
        panic!("unexpected prompt for an invalid key or revocation")
    }
    #[test]
    fn hidden_permission_requires_current_root_and_invalidates_old_requests_on_revoke() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().canonicalize().unwrap();
        fs::write(path.join("可见.md"), "").unwrap();
        fs::write(path.join(".隐藏.md"), "").unwrap();
        fs::write(path.join(".照片.png"), "").unwrap();
        fs::create_dir(path.join(".资料")).unwrap();
        fs::write(path.join(".资料/说明.txt"), "隐私").unwrap();
        let mut ws = Workspace::default();
        let first = ws.choose(path.clone());
        let first = load(&mut ws, first);
        assert_eq!(first["showHidden"], false);
        assert_eq!(first["entries"].as_array().unwrap().len(), 1);
        assert!(
            ws.visibility(key(&first["entries"][0]), true, no_prompt)
                .is_err()
        );
        assert!(
            ws.visibility(key(&first), true, |_| false)
                .unwrap()
                .is_none()
        );
        let stale = ws.list(key(&first).into()).unwrap();
        let job = ws
            .visibility(key(&first), true, |chosen| {
                assert_eq!(chosen, path);
                true
            })
            .unwrap()
            .unwrap();
        let enabled = load(&mut ws, job);
        assert!(ws.accept(stale.execute()).is_none());
        assert_eq!(enabled["showHidden"], true);
        assert_eq!(enabled["entries"].as_array().unwrap().len(), 3);
        assert!(!enabled.to_string().contains("照片"));
        let sub = key(&enabled["entries"][0]);
        assert!(ws.visibility(sub, false, no_prompt).is_err());
        let child = ws.list(sub.into()).unwrap();
        let child = load(&mut ws, child);
        let hidden = key(&child["entries"][0]);
        let open = ws.open_entry(hidden.into()).unwrap().execute();
        assert_eq!(open.result.as_ref().unwrap().1["text"], "隐私");
        let query = ws.search(hidden, 1, "私", false, false, false).unwrap();
        let hide = ws
            .visibility(key(&enabled), false, no_prompt)
            .unwrap()
            .unwrap();
        assert!(!ws.current(&open));
        assert!(ws.matches(query.execute()).is_none());
        assert!(ws.open_entry(hidden.into()).is_err());
        assert!(ws.visibility(key(&enabled), true, no_prompt).is_err());
        let revoked = load(&mut ws, hide);
        assert_eq!(revoked["entries"].as_array().unwrap().len(), 1);
        let grant = ws
            .visibility(key(&revoked), true, |_| true)
            .unwrap()
            .unwrap();
        assert_eq!(load(&mut ws, grant)["showHidden"], true);
        let restored = ws.restore(path);
        assert_eq!(
            load(&mut ws, restored)["entries"].as_array().unwrap().len(),
            1
        );
    }
    #[test]
    fn hidden_mode_does_not_relax_path_validation_or_file_creation() {
        for name in ["", ".", "..", "../文章.md", ".a\\b.md", ".a:b.md", ".\n.md"] {
            assert!(!allowed_name(name, true));
        }
        assert!(allowed_name(".a.md", true));
        assert!(!valid_name(".a.md"));
        let mut session = crate::session::Session::default();
        let req = crate::decode_ipc(
            r#"{"op":"folderVisibility","key":"stale","hidden":true,"documentId":7}"#,
        )
        .unwrap();
        let refused = session
            .dispatch(req, |_| panic!("unexpected enumeration"))
            .unwrap()
            .unwrap();
        assert_eq!(refused["type"], "folderError");
        assert_eq!(refused["retain"], true);
    }
    #[cfg(any(target_os = "macos", windows))]
    #[test]
    fn hidden_os_attributes_are_honoured_even_without_a_leading_dot() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("private.md");
        fs::write(&path, "").unwrap();
        #[cfg(target_os = "macos")]
        let result = std::process::Command::new("/usr/bin/chflags")
            .arg("hidden")
            .arg(&path)
            .status();
        #[cfg(windows)]
        let result = std::process::Command::new("attrib.exe")
            .arg("+H")
            .arg(&path)
            .status();
        assert!(result.unwrap().success());
        let mut ws = Workspace::default();
        let job = ws.choose(tmp.path().into());
        let first = load(&mut ws, job);
        assert_eq!(first["entries"], json!([]));
        let job = ws.visibility(key(&first), true, |_| true).unwrap().unwrap();
        let result = load(&mut ws, job);
        assert_eq!(result["entries"][0]["name"], "private.md");
    }
    #[cfg(unix)]
    #[test]
    fn hidden_symlinks_and_special_files_are_not_listed_even_with_consent() {
        use std::os::unix::fs::symlink;
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("docs");
        fs::create_dir(&dir).unwrap();
        fs::write(tmp.path().join("outside.md"), "").unwrap();
        symlink("../outside.md", dir.join(".outside.md")).unwrap();
        symlink("..", dir.join(".parent")).unwrap();
        // A character device exercises the same guard without opening a socket.
        assert!(!crate::folder::allowed_item(
            &fs::symlink_metadata("/dev/null").unwrap(),
            true
        ));
        let mut ws = Workspace::default();
        let job = ws.choose(dir);
        let first = load(&mut ws, job);
        let job = ws.visibility(key(&first), true, |_| true).unwrap().unwrap();
        assert_eq!(load(&mut ws, job)["entries"], json!([]));
    }
}
