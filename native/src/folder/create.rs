//! Tree actions take one filename and an existing opaque key. Never use a
//! renderer-supplied path or silently overwrite a file, even on a race.
mod drop_copy;

use super::relocate::{Identity, identity};
use super::{Entry, Location, Workspace, denied, supported, valid_name};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{fs, io, path::Path};
use tempfile::NamedTempFile;

#[derive(Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    File,
    Folder,
    Duplicate,
    Import,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Create {
    pub id: u64,
    key: String,
    action: Kind,
    name: String,
    payload: Option<drop_copy::Payload>,
}

pub struct Job {
    generation: u64,
    request: Create,
    location: Location,
}

pub(super) struct Undo {
    pub token: u64,
    pub key: String,
    pub identity: Identity,
}

#[derive(Debug)]
pub struct Done {
    generation: u64,
    id: u64,
    result: io::Result<(Location, Entry, Option<Identity>)>,
}

pub(super) fn valid(name: &str, folder: bool) -> bool {
    if !valid_name(name)
        || name.trim() != name
        || name.ends_with('.')
        || name.len() > 240
        || name.contains(['*', '?', '"', '<', '>', '|'])
        || (!folder && !supported(name))
    {
        return false;
    }
    let stem = name
        .split('.')
        .next()
        .unwrap()
        .trim_end()
        .to_ascii_uppercase();
    !matches!(
        stem.as_str(),
        "CON" | "AUX" | "PRN" | "NUL" | "CONIN$" | "CONOUT$"
    ) && !((stem.starts_with("COM") || stem.starts_with("LPT"))
        && stem.len() == 4
        && stem.as_bytes()[3].is_ascii_digit())
}

pub fn failure(id: u64, e: io::Error) -> Value {
    let message = match e.kind() {
        io::ErrorKind::AlreadyExists => "名称已存在，请换一个名称",
        io::ErrorKind::InvalidData => "文稿须为完整的 UTF-8 纯文本，最大 8 MiB",
        io::ErrorKind::InvalidInput => "请输入有效的单个名称，文稿请使用 Markdown 或文本扩展名",
        _ => "操作未完成，请检查文件和目录权限后刷新",
    };
    json!({"type":"entryCreated","id":id,"message":message})
}

impl Workspace {
    pub fn start_create(&self, request: Create) -> io::Result<Job> {
        if (request.action == Kind::Import) != request.payload.is_some() {
            return Err(io::ErrorKind::InvalidData.into());
        }
        if !valid(&request.name, request.action == Kind::Folder) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let location = self
            .by_key
            .get(&request.key)
            .filter(|item| item.folder != (request.action == Kind::Duplicate))
            .ok_or_else(denied)?
            .clone();
        Ok(Job {
            generation: self.generation,
            location,
            request,
        })
    }

    pub fn finish_create(&mut self, job: Done) -> Value {
        let id = job.id;
        if self.generation != job.generation {
            return failure(id, denied());
        }
        match job.result {
            Err(error) => failure(id, error),
            Ok((parent, item, fingerprint)) => {
                self.last_move = None;
                self.last_trash = None;
                self.sequence += 1;
                let key = self.remember(parent.child(&item));
                self.last_create = fingerprint
                    .filter(|_| {
                        super::trash::platform().is_some() && !(cfg!(windows) && item.folder)
                    })
                    .map(|identity| Undo {
                        token: self.sequence,
                        key: key.clone(),
                        identity,
                    });
                json!({"type":"entryCreated","id":id,"createdUndo":self.last_create.as_ref().map(|undo|undo.token),
                    "entry":{"key":key,"name":item.name,
                    "folder":item.folder,"modified":item.modified,"created":item.created}})
            }
        }
    }
}

fn duplicate(src: &Path, dst: &Path) -> io::Result<()> {
    let mut input = fs::File::open(src)?;
    let original = input.metadata()?;
    if !original.is_file() {
        return Err(denied());
    }
    let mut temp = NamedTempFile::new_in(dst.parent().ok_or_else(denied)?)?;
    let n = io::copy(&mut input, temp.as_file_mut())?;
    if n != original.len() || original.modified().ok() != input.metadata()?.modified().ok() {
        return Err(io::Error::other("源文稿已变化"));
    }
    temp.as_file().sync_all()?;
    temp.persist_noclobber(dst).map_err(|e| e.error)?;
    Ok(())
}

impl Job {
    fn create(&self) -> io::Result<(Location, Entry, Option<Identity>)> {
        let here = self.location.checked()?;
        let req = &self.request;
        let mut parent = self.location.clone();
        if !parent.folder {
            parent.rel.pop();
            parent.folder = true
        }
        let dir = parent.checked()?;
        let path = dir.join(&req.name);
        if path.parent() != Some(&dir) {
            return Err(denied());
        }
        match req.action {
            Kind::Folder => fs::create_dir(&path)?,
            Kind::File => {
                fs::File::create_new(&path)?;
            }
            Kind::Duplicate => duplicate(&here, &path)?,
            Kind::Import => req
                .payload
                .as_ref()
                .ok_or_else(denied)?
                .publish(&parent, &path)?,
        }
        let entry = Entry::new(req.name.clone(), req.action == Kind::Folder)
            .with_times(&fs::symlink_metadata(&path)?);
        parent.child(&entry).checked()?;
        // Capture the identity here in the worker, before the asynchronous
        // result can wait in the event loop or be followed by a user edit.
        // An external copy is never eligible for a later file-deleting undo.
        let fingerprint = if req.action == Kind::Import {
            None
        } else {
            identity(&path).ok()
        };
        Ok((parent, entry, fingerprint))
    }
    pub fn execute(self) -> Done {
        Done {
            generation: self.generation,
            id: self.request.id,
            result: self.create(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn action(w: &mut Workspace, key: &Value, action: Kind, name: &str) -> Value {
        let request = Create {
            id: 4,
            key: key.as_str().unwrap().to_owned(),
            action,
            name: name.into(),
            payload: None,
        };
        match w.start_create(request) {
            Ok(job) => w.finish_create(job.execute()),
            Err(e) => failure(4, e),
        }
    }
    #[test]
    fn no_overwrite_or_path_injection_and_created_keys_open_normally() {
        let tmp = tempfile::tempdir().unwrap();
        let mut w = Workspace::default();
        let root = w.choose(tmp.path().into()).execute();
        let root = w.accept(root).unwrap();
        for name in [
            "../bad.md",
            "bad/no.md",
            "a\\b.md",
            "file.exe",
            "x:bad.md",
            "nul.md",
            ".hidden.md",
            "bad?.md",
        ] {
            assert!(action(&mut w, &root["key"], Kind::File, name)["message"].is_string())
        }
        let dir = action(&mut w, &root["key"], Kind::Folder, "章节");
        let key = &dir["entry"]["key"];
        let file = action(&mut w, key, Kind::File, "第一节.md");
        let child = tmp.path().join("章节/第一节.md");
        let data = "\u{feff}甲🌏\r\n";
        fs::write(&child, data).unwrap();
        assert!(action(&mut w, key, Kind::File, "第一节.md")["message"].is_string());
        assert_eq!(fs::read_to_string(&child).unwrap(), data);
        assert_ne!(file["entry"]["key"], *key);
        let copy = action(&mut w, &file["entry"]["key"], Kind::Duplicate, "副本.md");
        assert!(
            action(&mut w, &file["entry"]["key"], Kind::Duplicate, "副本.md")["message"]
                .is_string()
        );
        let result = w
            .open_entry(copy["entry"]["key"].as_str().unwrap().into())
            .unwrap()
            .execute();
        assert_eq!(result.result.unwrap().1["text"], data);
        assert_eq!(fs::read_dir(child.parent().unwrap()).unwrap().count(), 2);
        assert!(!copy.to_string().contains(tmp.path().to_str().unwrap()));
    }
}
