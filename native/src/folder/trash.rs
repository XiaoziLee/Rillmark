//! Trash has no permanent-delete fallback. The renderer supplies only a
//! workspace key. The system's returned URL never crosses the IPC boundary.
use super::{
    Entry, Location, Workspace, denied,
    relocate::{Identity, exclusive, identity},
};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
};
use url::Url;

#[cfg(any(windows, test))]
mod guard;
#[cfg(any(target_os = "linux", all(test, unix)))]
mod linux;
#[cfg(any(windows, test))]
mod stage;
#[cfg(windows)]
mod windows;

#[derive(Debug, serde::Deserialize)]
pub struct Trash {
    pub id: u64,
    key: String,
    undo: Option<u64>,
    created: Option<u64>,
}
pub(super) fn platform() -> Option<&'static str> {
    if cfg!(target_os = "macos") {
        Some("macos")
    } else if cfg!(target_os = "linux") {
        Some("linux")
    } else if cfg!(windows) {
        Some("windows")
    } else {
        None
    }
}
pub fn error(id: u64, message: &str) -> Value {
    json!({"type":"entryCreated","id":id,"message":message})
}
fn confirm(path: &Path, folder: bool, created: bool) -> bool {
    if cfg!(test) {
        panic!("Tests must inject a mock confirmation and trash transport");
    }
    use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
    let detail = if created {
        "正在撤销刚才的新建或复制。只移走未经修改的副本或空目录。"
    } else if folder {
        "将连同所有子项移走，包括未在文件树中显示的文件。"
    } else if cfg!(windows) {
        "仅支持本地普通文件。完成后可从 Windows 回收站恢复。"
    } else {
        ""
    };
    let bin = if cfg!(windows) {
        "回收站"
    } else {
        "废纸篓"
    };
    MessageDialog::new()
        .set_level(MessageLevel::Warning)
        .set_title(format!("Rillmark · 移入{bin}"))
        .set_description(format!(
            "确定将「{}」移入系统{bin}吗？\n{detail}",
            path.display()
        ))
        .set_buttons(MessageButtons::YesNo)
        .show()
        == MessageDialogResult::Yes
}
pub(super) struct Receipt {
    url: Url,
    #[cfg(windows)]
    ticket: Option<windows::Ticket>,
    #[cfg(any(target_os = "linux", all(test, unix)))]
    proof: Option<linux::Proof>,
}
#[cfg(any(test, target_os = "macos"))]
impl From<Url> for Receipt {
    fn from(url: Url) -> Self {
        Self {
            url,
            #[cfg(windows)]
            ticket: None,
            #[cfg(any(target_os = "linux", all(test, unix)))]
            proof: None,
        }
    }
}

#[cfg(target_os = "macos")]
pub(super) fn send(path: &Path, folder: bool) -> io::Result<Option<Receipt>> {
    use objc2_foundation::{NSFileManager, NSURL};
    let url = if folder {
        NSURL::from_directory_path(path)
    } else {
        NSURL::from_file_path(path)
    }
    .ok_or_else(denied)?;
    let mut returned = None;
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, Some(&mut returned))
        .map_err(|_| denied())?;
    // Success and the ability to read back the resulting URL are separate.
    Ok(returned
        .and_then(|value| value.to_file_path())
        .and_then(|p| Url::from_file_path(p).ok())
        .map(Receipt::from))
}
#[cfg(any(target_os = "linux", test))]
fn gio(path: &Path) -> std::process::Command {
    use std::process::{Command, Stdio};
    let mut command = Command::new("/usr/bin/gio");
    command
        .arg("trash")
        .arg("--")
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    command
}
#[cfg(target_os = "linux")]
pub(super) fn send(path: &Path, _: bool) -> io::Result<Option<Receipt>> {
    let initial = identity(path)?;
    if !gio(path).status()?.success() {
        return Err(denied());
    }
    // The GIO CLI reports success but no destination. Only a matching
    // home-trash item can be offered for undo. Other volumes stay in GIO.
    Ok(dirs::data_dir().and_then(|home| linux::lookup(&home, path, &initial).ok()))
}
#[cfg(windows)]
pub(super) fn send(path: &Path, folder: bool) -> io::Result<Option<Receipt>> {
    windows::send(path, folder)
}
#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
pub(super) fn send(_: &Path, _: bool) -> io::Result<Option<Receipt>> {
    Err(denied())
}

pub(super) struct Undo {
    id: u64,
    key: String,
    original: Location,
    parent: Identity,
    receipt: Receipt,
    moved: Identity,
    children: BTreeMap<PathBuf, Identity>,
}
// Bound inspection and do not read file contents or follow symlinks. If
// inspection is unavailable, leave recovery to the system's Trash UI.
fn children(root: &Path, folder: bool) -> io::Result<BTreeMap<PathBuf, Identity>> {
    let mut files = BTreeMap::new();
    if !folder {
        return Ok(files);
    }
    let mut pending = vec![root.to_owned()];
    while let Some(dir) = pending.pop() {
        if dir.canonicalize()? != dir {
            return Err(denied());
        }
        for entry in fs::read_dir(dir)? {
            if files.len() >= 1024 {
                return Err(denied());
            }
            let path = entry?.path();
            if fs::symlink_metadata(&path)?.is_dir() {
                pending.push(path.clone())
            }
            files.insert(path.clone(), identity(&path)?);
        }
    }
    Ok(files)
}
fn parent_of(node: &Location) -> io::Result<PathBuf> {
    let mut parent = node.clone();
    parent.folder = true;
    if !parent.rel.pop() {
        return Err(denied());
    }
    parent.checked()
}
pub(super) fn returned(receipt: &Receipt) -> io::Result<PathBuf> {
    let path = receipt.url.to_file_path().map_err(|_| denied())?;
    // Windows file: URLs lose the verbatim drive prefix. Re-create the
    // canonical form and compare it to the path bound to the Shell item.
    #[cfg(windows)]
    let path = path.canonicalize()?;
    #[cfg(windows)]
    if let Some(ticket) = &receipt.ticket {
        ticket.verify(&path)?;
    }
    if !path.is_absolute() || path.canonicalize()? != path {
        return Err(denied());
    }
    #[cfg(any(target_os = "linux", all(test, unix)))]
    if let Some(info) = &receipt.proof {
        info.verify(&path)?;
    }
    Ok(path)
}
pub(super) fn restore(receipt: &Receipt, target: &Path, expected: &Identity) -> io::Result<()> {
    let source = returned(receipt)?;
    #[cfg(any(target_os = "linux", all(test, unix)))]
    if let Some(info) = &receipt.proof
        && info.original != target
    {
        return Err(denied());
    }
    if identity(&source)? != *expected {
        return Err(denied());
    }
    #[cfg(windows)]
    if let Some(ticket) = &receipt.ticket {
        return ticket.restore(target, expected);
    }
    // Production Windows receipts must never use a plain filesystem
    // move, which would leave Shell-owned recycling metadata behind.
    if cfg!(all(windows, not(test))) {
        return Err(denied());
    }
    exclusive(&source, target)?;
    #[cfg(any(target_os = "linux", all(test, unix)))]
    if let Some(info) = &receipt.proof {
        info.finish(&source, expected);
    }
    Ok(())
}
impl Workspace {
    pub fn trash_entry(&mut self, request: Trash, active: Option<&Path>) -> Value {
        if !self.latest.is_empty() {
            return error(request.id, "请等目录刷新完成后重试");
        }
        if platform().is_none() {
            return error(request.id, "此平台暂不支持安全移入废纸篓");
        }
        if cfg!(windows)
            && self
                .by_key
                .get(&request.key)
                .is_some_and(|node| node.folder)
        {
            return error(request.id, "Windows 仅支持将本地普通文件移入回收站");
        }
        let creation = request.created.is_some();
        self.perform_trash(
            request,
            active,
            |path, folder| confirm(path, folder, creation),
            send,
        )
    }
    fn perform_trash(
        &mut self,
        request: Trash,
        active: Option<&Path>,
        approve: impl FnOnce(&Path, bool) -> bool,
        transport: impl FnOnce(&Path, bool) -> io::Result<Option<Receipt>>,
    ) -> Value {
        let Trash {
            id,
            key,
            undo,
            created,
        } = request;
        if created.is_some() && undo.is_some() {
            return error(id, "撤销请求无效");
        }
        if let Some(token) = undo {
            return match self.untrash(token, &key, active) {
                Ok(entry) => json!({"type":"entryCreated","id":id,"entry":entry}),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                    error(id, "原位置已存在同名项目，未覆盖")
                }
                Err(e) if cfg!(windows) && e.kind() == io::ErrorKind::Other => {
                    error(id, &e.to_string())
                }
                Err(_) if cfg!(windows) => {
                    error(id, "原位置或回收站中的项目已变化，请检查 Windows 回收站")
                }
                Err(_) => error(id, "原位置或废纸篓中的项目已变化，请在系统废纸篓中检查"),
            };
        }
        let changed = || error(id, "目录或项目已变化，请刷新后重试");
        let Some(node) = self
            .by_key
            .get(&key)
            .filter(|n| !n.rel.as_os_str().is_empty())
            .cloned()
        else {
            return changed();
        };
        let Ok(path) = node.checked() else {
            return changed();
        };
        if active.is_some_and(|current| current.starts_with(&path)) {
            return error(id, "请先切换到其他文稿，再移走当前文稿或其所在目录");
        }
        let Ok(parent) = parent_of(&node).and_then(|p| identity(&p)) else {
            return changed();
        };
        let Ok(initial) = identity(&path) else {
            return changed();
        };
        let can_reverse = || {
            created.is_none_or(|token| {
                self.last_create.as_ref().is_some_and(|ticket| {
                    ticket.token == token && ticket.key == key && ticket.identity == initial
                }) && (!node.folder
                    || fs::read_dir(&path).is_ok_and(|mut dir| dir.next().is_none()))
            })
        };
        if !can_reverse() {
            return error(id, "项目已替换、修改或文件夹不为空，无法撤销新建或复制");
        }
        if !approve(&path, node.folder) {
            return json!({"type":"entryCreated","id":id,"cancelled":true});
        }
        if node.checked().as_ref().ok() != Some(&path)
            || !parent_of(&node)
                .and_then(|p| identity(&p))
                .is_ok_and(|p| p.same_node(&parent))
            || !identity(&path).is_ok_and(|s| s == initial)
            || !can_reverse()
        {
            return changed();
        }
        let result = match transport(&path, node.folder) {
            Ok(value) => value,
            Err(err) if cfg!(windows) => return error(id, &err.to_string()),
            Err(_) => return error(id, "系统未能移入废纸篓，请检查权限或设备支持"),
        };
        self.file_request += 1;
        self.stop_search();
        self.latest.clear();
        self.last_move = None;
        self.last_create = None;
        self.by_rel.retain(|rel, k| {
            if !rel.starts_with(&node.rel) {
                return true;
            }
            self.by_key.remove(k);
            false
        });
        self.last_trash = result.and_then(|receipt| {
            let moved_path = returned(&receipt).ok()?;
            if moved_path == path {
                return None;
            }
            let moved = identity(&moved_path).ok()?;
            if !initial.same_moved(&moved) {
                return None;
            }
            let children = children(&moved_path, node.folder).ok()?;
            #[cfg(target_os = "linux")]
            if let Some(proof) = &receipt.proof {
                for path in children.keys() {
                    let meta = fs::symlink_metadata(path).ok()?;
                    if meta.is_dir() || meta.is_file() {
                        proof.watch(path).ok()?;
                    }
                }
                proof.verify(&moved_path).ok()?;
            }
            Some(Undo {
                id: self.file_request,
                key,
                original: node,
                parent,
                receipt,
                moved,
                children,
            })
        });
        json!({"type":"entryCreated","id":id,"trashed":true,
            "undo":self.last_trash.as_ref().map(|u|u.id)})
    }
    fn untrash(&mut self, id: u64, key: &str, active: Option<&Path>) -> io::Result<Value> {
        let item = self
            .last_trash
            .as_ref()
            .filter(|u| u.id == id && u.key == key)
            .ok_or_else(denied)?;
        let parent = parent_of(&item.original)?;
        let name = item
            .original
            .rel
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(denied)?;
        let target = parent.join(name);
        if !identity(&parent)?.same_node(&item.parent)
            || active.is_some_and(|path| path.starts_with(&target))
        {
            return Err(denied());
        }
        let source = returned(&item.receipt)?;
        if identity(&source)? != item.moved
            || children(&source, item.original.folder)? != item.children
            || identity(&source)? != item.moved
        {
            return Err(denied());
        }
        let entry = Entry::new(name.to_owned(), item.original.folder)
            .with_times(&fs::symlink_metadata(&source)?);
        let location = item.original.clone();
        // Exclusivity is enforced in the rename syscall, even if another
        // process recreates the old name during the checks above.
        if parent_of(&location)? != parent || !identity(&parent)?.same_node(&item.parent) {
            return Err(denied());
        }
        restore(&item.receipt, &target, &item.moved)?;
        self.file_request += 1;
        self.last_trash = None;
        self.stop_search();
        self.latest.clear();
        let key = self.remember(location);
        Ok(json!({"key":key,"name":entry.name,"folder":entry.folder,
            "modified":entry.modified,"created":entry.created}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Real Shell integration. Never run as part of the normal test suite.
    /// Use only an isolated Windows account with an NTFS-backed temp root.
    #[cfg(windows)]
    #[test]
    #[ignore = "explicit disposable Windows Recycle Bin test only"]
    fn windows_shell_round_trip() {
        assert_eq!(
            std::env::var("RILLMARK_WINDOWS_RECYCLE_TEST").as_deref(),
            Ok("disposable")
        );
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let path = root.join("样稿 100%.md");
        let example = "# 自建文稿\r\n\r\n末尾";
        fs::write(&path, example).unwrap();
        let initial = identity(&path).unwrap();
        let receipt = send(&path, false)
            .expect("this configuration refused recycling")
            .expect("the Shell did not supply a verifiable item for app undo");
        assert!(!path.exists());
        let bin = returned(&receipt).unwrap();
        let moved = identity(&bin).unwrap();
        assert!(initial.same_moved(&moved));
        fs::write(&path, "occupied").unwrap();
        let err = restore(&receipt, &path, &moved).unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read(&path).unwrap(), b"occupied");
        let other = root.join("other.md");
        exclusive(&path, &other).unwrap();
        restore(&receipt, &path, &moved).unwrap();
        assert_eq!(fs::read(&path).unwrap(), example.as_bytes());
        assert_eq!(fs::read(&other).unwrap(), b"occupied");
        assert!(initial.same_moved(&identity(&path).unwrap()));
        assert!(returned(&receipt).is_err());
        assert_eq!(fs::read_dir(root).unwrap().count(), 2);
    }
    fn setup(path: &Path) -> (Workspace, String) {
        let mut ws = Workspace::default();
        let root = ws.choose(path.into()).execute();
        let info = ws.accept(root).unwrap();
        let key = info["entries"][0]["key"].as_str().unwrap().to_owned();
        (ws, key)
    }
    fn request(key: &str, undo: Option<u64>) -> Trash {
        Trash {
            id: 42,
            key: key.to_owned(),
            created: None,
            undo,
        }
    }
    #[test]
    fn undo_create_uses_the_original_unchanged_identity_and_never_removes_children() {
        for (mode, action, name) in [
            ("accept", "file", "新文件.md"),
            ("copy", "duplicate", "复制.md"),
            ("cancel", "file", "取消.md"),
            ("changed", "file", "已修改.md"),
            ("replaced", "duplicate", "替换.md"),
            ("empty", "folder", "空目录"),
            ("child", "folder", "子目录"),
            ("race", "folder", "较晚写入"),
            ("active", "file", "当前稿.md"),
        ] {
            if cfg!(windows) && action == "folder" {
                continue;
            }
            let tmp = tempfile::tempdir().unwrap();
            let root = tmp.path().canonicalize().unwrap();
            let original = root.join("源.md");
            fs::write(&original, "源文稿").unwrap();
            let mut ws = Workspace::default();
            let job = ws.choose(root.clone()).execute();
            let listing = ws.accept(job).unwrap();
            let parent = if action == "duplicate" {
                &listing["entries"][0]["key"]
            } else {
                &listing["key"]
            };
            let start =
                serde_json::from_value(json!({"id":4,"key":parent,"name":name,"action":action}))
                    .unwrap();
            let done = ws.start_create(start).unwrap().execute();
            let path = root.join(name);
            if mode == "changed" {
                fs::write(&path, "外部编辑").unwrap();
            }
            let result = ws.finish_create(done);
            let key = result["entry"]["key"].as_str().unwrap();
            let token = result["createdUndo"].as_u64().unwrap();
            let req = |token| Trash {
                id: 9,
                key: key.to_owned(),
                undo: None,
                created: Some(token),
            };
            let bad = ws.perform_trash(req(token + 1), None, |_, _| panic!(), |_, _| panic!());
            assert!(bad["message"].is_string());
            if mode == "child" {
                fs::write(path.join(".隐藏"), "内容").unwrap();
            }
            if mode == "replaced" {
                fs::rename(&path, root.join("原副本.md")).unwrap();
                fs::write(&path, "源文稿").unwrap();
            }
            let bin = root.join("模拟废纸篓");
            let outcome = ws.perform_trash(
                req(token),
                (mode == "active").then_some(path.as_path()),
                |p, dir| {
                    assert_eq!(p, path);
                    assert_eq!(dir, action == "folder");
                    assert!(!matches!(mode, "active" | "child" | "replaced" | "changed"));
                    if mode == "race" {
                        fs::write(p.join("刚刚保存.md"), "保留").unwrap();
                    }
                    mode != "cancel"
                },
                |p, _| {
                    assert!(matches!(mode, "accept" | "copy" | "empty"));
                    fs::rename(p, &bin)?;
                    Ok(Some(Url::from_file_path(&bin).unwrap().into()))
                },
            );
            if matches!(mode, "accept" | "copy" | "empty") {
                assert_eq!(outcome["trashed"], true);
                assert!(!path.exists());
                assert!(ws.last_create.is_none());
                let restored = ws.perform_trash(
                    request(key, outcome["undo"].as_u64()),
                    None,
                    |_, _| panic!(),
                    |_, _| panic!(),
                );
                assert!(restored["entry"].is_object(), "{restored}");
                if mode == "copy" {
                    assert_eq!(fs::read_to_string(&path).unwrap(), "源文稿");
                }
            } else if mode == "cancel" {
                assert_eq!(outcome["cancelled"], true)
            } else {
                assert!(outcome["message"].is_string(), "{mode}: {outcome}");
            }
            assert!(path.exists());
            assert_eq!(fs::read_to_string(&original).unwrap(), "源文稿");
        }
    }

    #[test]
    fn trash_uses_the_returned_url_and_never_overwrites_an_existing_name() {
        for scenario in [
            "restore",
            "conflict",
            "modified",
            "changed_child",
            "wrong_token",
        ] {
            let parent = tempfile::tempdir().unwrap();
            let base = parent.path().canonicalize().unwrap();
            let root = base.join("notes");
            fs::create_dir(&root).unwrap();
            let original = root.join("标题 2.md");
            let moved = base.join("mock trash 100% - 3.md");
            let folder = scenario == "changed_child";
            if folder {
                fs::create_dir(&original).unwrap();
                fs::write(original.join("leaf"), "inside").unwrap();
            } else {
                fs::write(&original, "original").unwrap()
            }
            let (mut ws, key) = setup(&root);
            let result = ws.perform_trash(
                request(&key, None),
                None,
                |_, _| true,
                |path, is_directory| {
                    assert_eq!(is_directory, folder);
                    fs::rename(path, &moved)?;
                    Ok(Some(Url::from_file_path(&moved).unwrap().into()))
                },
            );
            assert_eq!(result["trashed"], true);
            assert!(!result.to_string().contains("mock"));
            let mut token = result["undo"].as_u64().unwrap();
            assert!(ws.for_window(&key).is_err() && !original.exists());
            match scenario {
                "conflict" => fs::write(&original, "new").unwrap(),
                "modified" => fs::write(&moved, "externally changed").unwrap(),
                "changed_child" => fs::write(moved.join("leaf"), "external").unwrap(),
                "wrong_token" => token += 1,
                _ => {}
            }
            let response = ws.perform_trash(
                request(&key, Some(token)),
                None,
                |_, _| panic!(),
                |_, _| panic!(),
            );
            if scenario == "restore" {
                assert_eq!(response["entry"]["name"], "标题 2.md");
                assert_ne!(response["entry"]["key"], key);
                assert_eq!(fs::read_to_string(&original).unwrap(), "original");
                assert!(!moved.exists());
            } else {
                assert!(response["message"].is_string() && moved.exists());
                if scenario == "conflict" {
                    assert_eq!(fs::read_to_string(&original).unwrap(), "new")
                }
            }
        }
    }
    #[test]
    fn trash_cancellation_races_and_system_failures_never_delete_the_original() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("note.md");
        fs::write(&file, "original").unwrap();
        let (mut ws, key) = setup(tmp.path());
        let cancelled = ws.perform_trash(request(&key, None), None, |_, _| false, |_, _| panic!());
        assert_eq!(cancelled["cancelled"], true);
        let failed = ws.perform_trash(request(&key, None), None, |_, _| true, |_, _| Err(denied()));
        assert!(failed["message"].is_string());
        assert_eq!(fs::read_to_string(&file).unwrap(), "original");
        let race = ws.perform_trash(
            request(&key, None),
            None,
            |path, _| {
                fs::write(path, "new text during confirmation").unwrap();
                true
            },
            |_, _| panic!(),
        );
        assert!(race["message"].is_string());
        assert_eq!(
            fs::read_to_string(&file).unwrap(),
            "new text during confirmation"
        );
    }
    #[test]
    fn linux_trash_receives_one_literal_path_and_no_permanent_fallback() {
        let file = Path::new("/tmp/a b;$x.md");
        let cmd = gio(file);
        assert_eq!(cmd.get_program(), "/usr/bin/gio");
        assert_eq!(
            cmd.get_args().collect::<Vec<_>>(),
            ["trash", "--", "/tmp/a b;$x.md"]
        );
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join("x.md"), "test").unwrap();
        let (mut ws, key) = setup(tmp.path());
        let response = ws.perform_trash(
            request(&key, None),
            None,
            |_, _| true,
            |path, _| {
                fs::rename(path, tmp.path().join(".mock"))?;
                Ok(None)
            },
        );
        assert_eq!(response["trashed"], true);
        assert!(response["undo"].is_null());
    }
}
