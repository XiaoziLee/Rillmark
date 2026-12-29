//! Disk operations on a displayed raster. Neither document contents nor a
//! web view alone can authorize a rename. Check the actual bytes, identity
//! and directory twice around the native confirmation. Never replace.
mod batch;
mod recycle;
use super::{
    relocate::{Identity, exclusive, identity},
    visible,
};
use crate::document::Document;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    fs, io,
    path::{Path, PathBuf},
};

#[derive(Debug, Deserialize)]
pub struct Command {
    pub id: u64,
    #[serde(flatten)]
    action: Action,
}
#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    Move {
        source: String,
        destination: String,
        data: String,
    },
    MoveBatch {
        items: Vec<batch::Item>,
    },
    UndoBatch {
        token: u64,
    },
    RedoBatch {
        token: u64,
    },
    Trash {
        source: String,
        data: String,
    },
    Restore {
        token: u64,
    },
    Retrash {
        token: u64,
    },
    Undo {
        token: u64,
    },
    Redo {
        token: u64,
    },
}

struct Record {
    token: u64,
    document: PathBuf,
    from: PathBuf,
    to: PathBuf,
    old_parent: Identity,
    new_parent: Identity,
    image: Identity,
    back: bool,
}
#[derive(Default)]
pub struct Pictures {
    serial: u64,
    history: VecDeque<Record>,
    bin: VecDeque<recycle::Item>,
    batches: VecDeque<Vec<Record>>,
}
fn invalid() -> io::Error {
    io::Error::other("请使用文稿目录内的图片与已有子目录，保留原扩展名")
}
fn stale() -> io::Error {
    io::Error::other("图片、文稿或目录已改变，未移动图片")
}

fn local(base: &Path, raw: &str) -> io::Result<PathBuf> {
    if raw.len() > 2048 {
        return Err(invalid());
    }
    let name = raw.strip_prefix("./").unwrap_or(raw);
    let mut target = base.to_owned();
    let mut parts = name.split('/').peekable();
    while let Some(part) = parts.next() {
        if part.is_empty()
            || part.len() > 240
            || part.starts_with('.')
            || part.ends_with('.')
            || part.trim() != part
            || !part
                .chars()
                .all(|c| c.is_alphanumeric() || " _-.()".contains(c))
        {
            return Err(invalid());
        }
        target.push(part);
        if parts.peek().is_some() {
            let meta = fs::symlink_metadata(&target)?;
            if !meta.is_dir() || !visible(&meta) {
                return Err(invalid());
            }
        }
    }
    let parent = target.parent().ok_or_else(invalid)?;
    if !parent.canonicalize()?.starts_with(base) {
        return Err(invalid());
    }
    Ok(target)
}
pub(super) fn ext(name: &Path) -> io::Result<String> {
    let value = name
        .extension()
        .and_then(|s| s.to_str())
        .ok_or_else(invalid)?
        .to_ascii_lowercase();
    if !matches!(value.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp") {
        return Err(invalid());
    }
    Ok(value)
}
fn original(doc: &Document, raw: &str, data: &str) -> io::Result<PathBuf> {
    let base = doc.source_path().parent().ok_or_else(invalid)?;
    if raw.len() > 4096 || data.len() > 12 * 1024 * 1024 {
        return Err(invalid());
    }
    let decoded = percent_encoding::percent_decode_str(raw)
        .decode_utf8()
        .map_err(|_| invalid())?;
    if decoded.matches('/').count() != raw.matches('/').count() {
        return Err(invalid());
    }
    let path = local(base, &decoded)?;
    if decoded != raw && base.join(raw).try_exists()? {
        return Err(invalid());
    }
    ext(&path)?;
    let meta = fs::symlink_metadata(&path)?;
    if !meta.is_file() || !visible(&meta) || doc.image(&decoded)? != data {
        return Err(stale());
    }
    Ok(path)
}
impl Record {
    fn validate(&self, doc: &Document) -> io::Result<(&Path, &Path)> {
        if self.document != doc.source_path() {
            return Err(stale());
        }
        doc.relocation_source()?;
        let base = self.document.parent().ok_or_else(invalid)?;
        for (path, owner) in [(&self.from, &self.old_parent), (&self.to, &self.new_parent)] {
            let relative = path
                .strip_prefix(base)
                .map_err(|_| invalid())?
                .to_str()
                .ok_or_else(invalid)?;
            if local(base, &relative.replace('\\', "/"))? != *path
                || !owner.same_node(&identity(path.parent().ok_or_else(invalid)?)?)
            {
                return Err(stale());
            }
        }
        let (source, destination) = if self.back {
            (&self.to, &self.from)
        } else {
            (&self.from, &self.to)
        };
        if fs::symlink_metadata(destination).is_ok() {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "目标已存在，未覆盖",
            ));
        }
        if !self.image.same_moved(&identity(source)?) || !visible(&fs::symlink_metadata(source)?) {
            return Err(stale());
        }
        Ok((source, destination))
    }
    fn execute(
        &mut self,
        doc: &Document,
        confirm: impl FnOnce(&Path, &Path) -> bool,
    ) -> io::Result<bool> {
        let (a, b) = self.validate(doc)?;
        let checked = identity(a)?;
        if !confirm(a, b) {
            return Ok(false);
        }
        let (a, b) = self.validate(doc)?;
        if identity(a)? != checked {
            return Err(stale());
        }
        exclusive(a, b)?;
        self.back = !self.back;
        Ok(true)
    }
}
fn confirm_move(source: &Path, dest: &Path) -> bool {
    use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
    MessageDialog::new()
        .set_level(MessageLevel::Warning)
        .set_title("Rillmark · 移动或重命名图片")
        .set_description(format!(
            "确定移动磁盘上的原图吗？\n\n从 {}\n到 {}\n\n其他文稿中的引用可能失效。请保存当前文稿中的链接修改。",
            source.display(),dest.display()
        ))
        .set_buttons(MessageButtons::YesNo)
        .show()==MessageDialogResult::Yes
}
impl Pictures {
    fn apply(
        &mut self,
        doc: &Document,
        action: Action,
        confirm: impl FnOnce(&Path, &Path) -> bool,
    ) -> io::Result<Option<u64>> {
        doc.ensure_editable()?;
        match action {
            Action::Move {
                source,
                destination,
                data,
            } => {
                let base = doc.source_path().parent().ok_or_else(invalid)?;
                let from = original(doc, &source, &data)?;
                let to = local(base, &destination)?;
                if ext(&from)? != ext(&to)? {
                    return Err(invalid());
                }
                self.serial += 1;
                let mut entry = Record {
                    token: self.serial,
                    document: doc.source_path().to_owned(),
                    image: identity(&from)?,
                    old_parent: identity(from.parent().ok_or_else(invalid)?)?,
                    new_parent: identity(to.parent().ok_or_else(invalid)?)?,
                    from,
                    to,
                    back: false,
                };
                if !entry.execute(doc, confirm)? {
                    return Ok(None);
                }
                self.history.push_back(entry);
                if self.history.len() > 350 {
                    self.history.pop_front();
                }
                Ok(Some(self.serial))
            }
            Action::MoveBatch { .. }
            | Action::UndoBatch { .. }
            | Action::RedoBatch { .. }
            | Action::Trash { .. }
            | Action::Restore { .. }
            | Action::Retrash { .. } => Err(invalid()),
            Action::Undo { token } | Action::Redo { token } => {
                let back = matches!(action, Action::Undo { .. });
                let entry = self
                    .history
                    .iter_mut()
                    .find(|r| r.token == token && r.back == back)
                    .ok_or_else(stale)?;
                Ok(entry.execute(doc, confirm)?.then_some(token))
            }
        }
    }
    pub fn perform(&mut self, doc: Option<&Document>, cmd: Command) -> Value {
        let id = cmd.id;
        if matches!(
            cmd.action,
            Action::Trash { .. } | Action::Restore { .. } | Action::Retrash { .. }
        ) {
            return self.recycle(doc, cmd);
        }
        let result = doc.ok_or_else(stale).and_then(|doc| {
            if matches!(
                cmd.action,
                Action::MoveBatch { .. } | Action::UndoBatch { .. } | Action::RedoBatch { .. }
            ) {
                return self.move_batch(doc, cmd.action, batch::confirm);
            }
            self.apply(doc, cmd.action, confirm_move)
        });
        match result {
            Ok(Some(token)) => json!({"type":"pictureMoved","id":id,"token":token}),
            Ok(None) => json!({"type":"pictureMoved","id":id,"cancelled":true}),
            Err(error) => json!({"type":"pictureMoved","id":id,"message":error.to_string()}),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> (tempfile::TempDir, Document, PathBuf) {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().canonicalize().unwrap();
        fs::create_dir(dir.join("插图")).unwrap();
        fs::write(dir.join("笔记.md"), "![甲](图%20一.gif)").unwrap();
        fs::write(dir.join("图 一.gif"), b"GIF89a sample").unwrap();
        let doc = Document::open(&dir.join("笔记.md")).unwrap();
        (temp, doc, dir)
    }
    fn command(doc: &Document, name: &str) -> Action {
        Action::Move {
            source: "图%20一.gif".into(),
            data: doc.image("图%20一.gif").unwrap(),
            destination: name.into(),
        }
    }
    #[test]
    fn picture_move_cancel_confirm_undo_redo_and_refuse_collision() {
        let (_temp, doc, base) = sample();
        let mut p = Pictures::default();
        let name = "./插图/图 (二).gif";
        let old = base.join("图 一.gif");
        let next = base.join(name);
        assert!(
            p.apply(&doc, command(&doc, name), |_, _| false)
                .unwrap()
                .is_none()
        );
        assert!(old.exists() && !next.exists());
        let token = p
            .apply(&doc, command(&doc, name), |a, b| a == old && b == next)
            .unwrap()
            .unwrap();
        assert!(!old.exists() && next.exists());
        fs::write(&old, b"keep").unwrap();
        assert!(p.apply(&doc, Action::Undo { token }, |_, _| true).is_err());
        assert_eq!(fs::read(&old).unwrap(), b"keep");
        fs::remove_file(&old).unwrap();
        p.apply(&doc, Action::Undo { token }, |_, _| true).unwrap();
        assert!(old.exists() && !next.exists());
        assert!(p.apply(&doc, Action::Undo { token }, |_, _| true).is_err());
        p.apply(&doc, Action::Redo { token }, |_, _| true).unwrap();
        assert_eq!(fs::read(&next).unwrap(), b"GIF89a sample");
        assert_eq!(
            fs::read_to_string(doc.source_path()).unwrap(),
            "![甲](图%20一.gif)"
        );
    }
    #[test]
    fn picture_move_rejects_stale_preview_escaped_components_and_changed_inputs() {
        let (_temp, doc, base) = sample();
        let mut p = Pictures::default();
        for name in [
            "../图.gif",
            "/tmp/图.gif",
            "abc.jpg",
            ".隐/图.gif",
            "./%2e%2e/图.gif",
            "a\\b.gif",
            "a:xx.gif",
            "图 一.gif",
        ] {
            assert!(p.apply(&doc, command(&doc, name), |_, _| panic!()).is_err());
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(base.join("插图"), base.join("别名")).unwrap();
            assert!(
                p.apply(&doc, command(&doc, "别名/图.gif"), |_, _| panic!())
                    .is_err()
            );
        }
        let stale = command(&doc, "新.gif");
        fs::write(base.join("图 一.gif"), b"GIF89a changed").unwrap();
        assert!(p.apply(&doc, stale, |_, _| panic!()).is_err());
        assert!(
            p.apply(&doc, command(&doc, "新.gif"), |a, _| {
                fs::write(a, b"GIF89a changed again").unwrap();
                true
            })
            .is_err()
        );
        assert!(!base.join("新.gif").exists());
    }
    #[test]
    fn picture_move_unknown_token_or_missing_document_never_confirms() {
        let mut p = Pictures::default();
        let msg = Command {
            id: 7,
            action: Action::Redo { token: 3 },
        };
        assert!(p.perform(None, msg)["message"].is_string());
        let (_temp, doc, _base) = sample();
        assert!(
            p.apply(&doc, Action::Undo { token: 1 }, |_, _| panic!())
                .is_err()
        );
    }
}
