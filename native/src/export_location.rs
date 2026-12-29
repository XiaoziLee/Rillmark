//! Session-scoped export preferences. Only a native picker supplies a path.
//! Replies expose display names and non-reused IDs, never write capabilities.
use rfd::{FileDialog, MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    fs, io,
    path::{Path, PathBuf},
    time::SystemTime,
};

#[derive(Debug, Clone, Copy, Default, Deserialize, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Mode {
    #[default]
    Auto,
    Beside,
    Folder,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    Read,
    Choose,
    Apply {
        mode: Mode,
        repeat: bool,
        ticket: Option<u64>,
    },
    Reveal {
        receipt: u64,
    },
    Launch {
        receipt: u64,
    },
}

#[derive(Debug, Deserialize)]
pub struct Request {
    id: u64,
    #[serde(flatten)]
    action: Action,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Kind {
    Html,
    PlainHtml,
    Png,
    Jpeg,
    Diagram,
    Stream,
    Converted,
}
impl Kind {
    fn reusable(self) -> bool {
        matches!(self, Self::Html | Self::PlainHtml | Self::Png | Self::Jpeg)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Stamp {
    len: u64,
    modified: SystemTime,
    #[cfg(unix)]
    identity: (u64, u64, i64, i64),
    #[cfg(windows)]
    identity: (u64, u64, u32),
}
impl Stamp {
    pub fn from(meta: &fs::Metadata) -> io::Result<Self> {
        #[cfg(unix)]
        use std::os::unix::fs::MetadataExt;
        #[cfg(windows)]
        use std::os::windows::fs::MetadataExt;
        if !meta.is_file() {
            return Err(changed());
        }
        Ok(Self {
            len: meta.len(),
            modified: meta.modified()?,
            #[cfg(unix)]
            identity: (meta.dev(), meta.ino(), meta.ctime(), meta.ctime_nsec()),
            #[cfg(windows)]
            identity: (
                meta.creation_time(),
                meta.last_write_time(),
                meta.file_attributes(),
            ),
        })
    }
    fn read(path: &Path) -> io::Result<Self> {
        Self::from(&fs::symlink_metadata(path).map_err(|_| changed())?)
    }
}

fn changed() -> io::Error {
    io::Error::other("上次导出结果已被修改、替换或移走，请重新选择保存位置。")
}

struct File {
    id: u64,
    path: PathBuf,
    kind: Kind,
    stamp: Stamp,
}
impl File {
    fn check(&self) -> io::Result<()> {
        if Stamp::read(&self.path)? != self.stamp || self.path.canonicalize()? != self.path {
            return Err(changed());
        }
        Ok(())
    }
}

#[derive(Default)]
pub struct Locations {
    serial: u64,
    mode: Mode,
    folder: Option<(u64, PathBuf)>,
    proposal: Option<(u64, PathBuf)>,
    repeat: bool,
    owner: (u64, Option<PathBuf>),
    files: Vec<File>,
    pending: Vec<(Kind, PathBuf)>,
}

fn display(id: u64, path: &Path) -> Value {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("所选目录");
    json!({"id":id,"name":name})
}

impl Locations {
    pub fn enter(&mut self, id: u64, source: Option<&Path>) {
        if id != self.owner.0 || source != self.owner.1.as_deref() {
            self.owner = (id, source.map(Path::to_path_buf));
            self.reset();
        }
    }
    fn reset(&mut self) {
        self.proposal = None;
        self.files.clear();
        self.pending.clear();
    }

    fn propose(&mut self, path: &Path) -> io::Result<Value> {
        let dir = path.canonicalize()?;
        if !dir.is_dir() {
            return Err(io::Error::other("请选择文件夹"));
        }
        self.serial += 1;
        let folder = display(self.serial, &dir);
        self.proposal = Some((self.serial, dir));
        Ok(folder)
    }

    fn apply(&mut self, mode: Mode, repeat: bool, ticket: Option<u64>) -> io::Result<()> {
        let next = if mode == Mode::Folder {
            let dir = self
                .proposal
                .iter()
                .chain(self.folder.iter())
                .find(|(id, _)| ticket == Some(*id))
                .ok_or_else(|| io::Error::other("请先选择导出文件夹"))?;
            valid_directory(&dir.1)?;
            Some(dir.clone())
        } else {
            None
        };
        if self.mode != mode || self.folder != next {
            self.reset();
        }
        self.folder = next;
        self.mode = mode;
        self.repeat = repeat;
        self.proposal = None;
        Ok(())
    }

    fn snapshot(&self) -> Value {
        json!({"mode":self.mode,"repeat":self.repeat,
            "folder":self.folder.as_ref().map(|(id,p)|display(*id,p)),
            "last":self.files.last().map(|f|display(f.id,&f.path))})
    }

    pub fn handle(
        &mut self,
        request: Request,
        complete: impl FnOnce(crate::Request) + Send + 'static,
    ) -> Value {
        let id = request.id;
        let mut reply = (|| -> io::Result<Value> {
            match request.action {
                Action::Read => {
                    self.proposal = None;
                }
                Action::Choose => {
                    let Some(path) = FileDialog::new()
                        .set_title("选择本窗口的默认导出文件夹")
                        .pick_folder()
                    else {
                        return Ok(json!({"cancelled":true}));
                    };
                    return Ok(json!({"folder":self.propose(&path)?}));
                }
                Action::Apply {
                    mode,
                    repeat,
                    ticket,
                } => self.apply(mode, repeat, ticket)?,
                Action::Reveal { receipt } | Action::Launch { receipt } => {
                    let file = self
                        .files
                        .last()
                        .filter(|f| f.id == receipt)
                        .ok_or_else(changed)?;
                    file.check()?;
                    let path = file.path.clone();
                    let launch = matches!(request.action, Action::Launch { .. });
                    std::thread::Builder::new()
                        .name("show-export".into())
                        .spawn(move || {
                            let ok = if launch {
                                crate::folder::locate::display(&path)
                                    .is_ok_and(|file| crate::external::launch(&file))
                            } else {
                                crate::folder::locate::reveal_command(&path, false)
                                    .is_ok_and(|request| request.run())
                            };
                            if !ok {
                                complete(crate::Request::RevealFailed);
                            }
                        })?;
                }
            }
            Ok(self.snapshot())
        })()
        .unwrap_or_else(|e| json!({"message":e.to_string()}));
        reply["type"] = "exportLocation".into();
        reply["id"] = id.into();
        reply
    }

    fn directory(&self) -> io::Result<Option<&Path>> {
        let dir = match self.mode {
            Mode::Auto => None,
            Mode::Beside => self.owner.1.as_deref().and_then(Path::parent),
            Mode::Folder => self.folder.as_ref().map(|(_, dir)| dir.as_path()),
        };
        if let Some(dir) = dir {
            valid_directory(dir)?;
        }
        Ok(dir)
    }
    pub fn dialog(&self, dialog: FileDialog) -> io::Result<FileDialog> {
        Ok(if let Some(dir) = self.directory()? {
            dialog.set_directory(dir)
        } else {
            dialog
        })
    }

    fn previous(
        &mut self,
        kind: Kind,
        confirm: impl FnOnce(&Path) -> bool,
    ) -> io::Result<Option<PathBuf>> {
        if !self.repeat || !kind.reusable() {
            return Ok(None);
        }
        let Some(index) = self.files.iter().position(|file| file.kind == kind) else {
            return Ok(None);
        };
        let file = &self.files[index];
        let path = file.path.clone();
        let result = file.check().and_then(|()| {
            if !confirm(&path) {
                return Ok(None);
            }
            file.check()?;
            Ok(Some(path))
        });
        if result.is_err() {
            self.files.remove(index);
        }
        result
    }

    pub fn pick(
        &mut self,
        kind: Kind,
        dialog: FileDialog,
    ) -> io::Result<Option<(PathBuf, Option<Stamp>)>> {
        let prior = self.previous(kind, |path| {
            MessageDialog::new()
                .set_level(MessageLevel::Warning)
                .set_title("替换上次导出结果？")
                .set_description(format!(
                    "替换以下文件？选择“否”将另选保存位置。\n\n{}",
                    path.display()
                ))
                .set_buttons(MessageButtons::YesNo)
                .show()
                == MessageDialogResult::Yes
        })?;
        let selected = match prior {
            Some(path) => {
                let stamp = self
                    .files
                    .iter()
                    .find(|f| f.kind == kind)
                    .ok_or_else(changed)?
                    .stamp
                    .clone();
                Some((path, Some(stamp)))
            }
            None => self.dialog(dialog)?.save_file().map(|path| (path, None)),
        };
        if let Some((path, _)) = &selected {
            self.protect_source(path)?;
        }
        Ok(selected)
    }
    fn protect_source(&self, path: &Path) -> io::Result<()> {
        if let Some(source) = self.owner.1.as_deref()
            && (source == path
                || path.canonicalize().is_ok_and(|p| p == source)
                || (path.exists()
                    && Stamp::read(source)
                        .is_ok_and(|stamp| Stamp::read(path).is_ok_and(|other| other == stamp))))
        {
            return Err(io::Error::other("导出不能覆盖原文稿，请另选文件"));
        }
        Ok(())
    }
    pub fn remember(&mut self, kind: Kind, path: &Path) {
        self.files.retain(|f| f.kind != kind);
        if let Ok(stamp) = Stamp::read(path)
            && let Ok(path) = path.canonicalize()
        {
            self.serial += 1;
            self.files.push(File {
                id: self.serial,
                path,
                kind,
                stamp,
            });
        }
    }
    pub fn pending(&mut self, kind: Kind, path: &Path) {
        self.pending.retain(|(k, _)| *k != kind);
        self.pending.push((kind, path.to_owned()));
    }
    pub fn finished(&mut self, kind: Kind) {
        if let Some(index) = self.pending.iter().position(|(k, _)| *k == kind) {
            let (_, path) = self.pending.remove(index);
            self.remember(kind, &path);
        }
    }
}

fn valid_directory(path: &Path) -> io::Result<()> {
    if !path.is_dir() || !path.canonicalize().is_ok_and(|p| p == path) {
        return Err(io::Error::other("导出目录已移走，请重新选择。"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn reply(places: &mut Locations, data: Value) -> Value {
        let request = serde_json::from_value(data).unwrap();
        places.handle(request, |_| panic!("must not invoke system tools"))
    }
    #[test]
    fn directory_is_native_selected_and_revalidated_without_paths_in_ipc() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let source = root.join("原文.md");
        let folder = root.join("导出 子目录");
        fs::create_dir(&folder).unwrap();
        let mut places = Locations::default();
        places.enter(1, Some(&source));
        assert!(places.directory().unwrap().is_none());
        places.apply(Mode::Beside, true, None).unwrap();
        assert_eq!(places.directory().unwrap(), Some(root.as_path()));
        assert!(places.apply(Mode::Folder, false, None).is_err());
        let ticket = places.propose(&folder).unwrap();
        assert_eq!(ticket["name"], "导出 子目录");
        assert_eq!(places.directory().unwrap(), Some(root.as_path()));
        let id = ticket["id"].as_u64().unwrap();
        assert!(places.apply(Mode::Folder, true, Some(id + 1)).is_err());
        let msg = reply(
            &mut places,
            json!({"id":14,"action":"apply","mode":"folder","repeat":false,"ticket":id}),
        );
        assert_eq!(msg["type"], "exportLocation");
        assert_eq!(msg["mode"], "folder");
        assert_eq!(msg["folder"], ticket);
        assert!(
            !msg.to_string()
                .contains(&root.to_string_lossy().to_string())
        );
        assert_eq!(places.directory().unwrap(), Some(folder.as_path()));
        fs::remove_dir(folder).unwrap();
        assert!(places.directory().is_err());
        places.apply(Mode::Beside, false, None).unwrap();
        places.enter(2, None);
        assert_eq!(places.directory().unwrap(), None);
        for raw in [
            r#"{"op":"exportLocation","id":3,"action":"apply","mode":"folder","repeat":true,"path":"file:///tmp"}"#,
            r#"{"op":"exportLocation","id":4,"action":"launch","receipt":1,"path":"/tmp/other"}"#,
        ] {
            assert!(crate::decode_ipc(raw).is_err());
        }
        assert!(
            crate::decode_ipc(r#"{"op":"exportLocation","id":1,"action":"read","documentId":4}"#)
                .is_ok()
        );
    }

    #[test]
    fn prior_results_are_bound_to_document_format_and_explicit_confirmation() {
        let temp = tempfile::tempdir().unwrap();
        let mut places = Locations::default();
        let root = temp.path().canonicalize().unwrap();
        let source = root.join("同名.md");
        let target = root.join("同名.html");
        fs::write(&source, "markdown").unwrap();
        fs::write(&target, "html").unwrap();
        places.enter(1, Some(&source));
        assert!(places.protect_source(&source).is_err());
        places.protect_source(&target).unwrap();
        places.remember(Kind::Html, &target);
        assert!(places.previous(Kind::Html, |_| panic!()).unwrap().is_none());
        places.apply(Mode::Auto, true, None).unwrap();
        for kind in [
            Kind::PlainHtml,
            Kind::Png,
            Kind::Jpeg,
            Kind::Diagram,
            Kind::Converted,
            Kind::Stream,
        ] {
            assert!(places.previous(kind, |_| panic!()).unwrap().is_none());
        }
        assert!(places.previous(Kind::Html, |_| false).unwrap().is_none());
        assert_eq!(
            places.previous(Kind::Html, |p| p == target).unwrap(),
            Some(target.clone())
        );
        let id = places.snapshot()["last"]["id"].as_u64().unwrap();
        places.enter(1, Some(&root.join("子目录/同名.md")));
        assert!(places.previous(Kind::Html, |_| panic!()).unwrap().is_none());
        assert!(
            reply(&mut places, json!({"id":3,"action":"launch","receipt":id}))["message"]
                .is_string()
        );
        places.pending(Kind::Converted, &target);
        places.enter(2, Some(&source));
        places.finished(Kind::Converted);
        assert!(places.snapshot()["last"].is_null());
        places.pending(Kind::Stream, &target);
        places.finished(Kind::Stream);
        assert_eq!(places.snapshot()["last"]["name"], "同名.html");
        places.apply(Mode::Beside, true, None).unwrap();
        assert!(places.snapshot()["last"].is_null());
        assert_eq!(fs::read_to_string(source).unwrap(), "markdown");
    }

    #[test]
    fn stale_results_never_launch_or_reuse_even_if_changed_during_prompt() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("报告.html");
        fs::write(&file, "old").unwrap();
        let mut places = Locations::default();
        places.apply(Mode::Auto, true, None).unwrap();
        places.remember(Kind::Html, &file);
        let id = places.snapshot()["last"]["id"].as_u64().unwrap();
        fs::write(&file, "external").unwrap();
        for action in ["launch", "reveal"] {
            assert!(
                reply(&mut places, json!({"id":5,"action":action,"receipt":id}))["message"]
                    .is_string()
            );
        }
        assert!(places.previous(Kind::Html, |_| panic!()).is_err());
        assert!(places.previous(Kind::Html, |_| panic!()).unwrap().is_none());
        places.remember(Kind::Html, &file);
        assert!(
            places
                .previous(Kind::Html, |p| {
                    fs::write(p, "changed during prompt").unwrap();
                    true
                })
                .is_err()
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), "changed during prompt");
        places.remember(Kind::Html, &file);
        fs::remove_file(file).unwrap();
        assert!(places.previous(Kind::Html, |_| panic!()).is_err());
    }
}
