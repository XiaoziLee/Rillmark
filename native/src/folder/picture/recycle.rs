//! A trash operation never falls back to deleting a file. Restore depends on
//! the actual URL returned by the OS and exclusive rename into the same parent.
use super::*;
use crate::folder::trash;

pub(super) struct Item {
    token: u64,
    document: PathBuf,
    path: PathBuf,
    parent: Identity,
    image: Identity,
    bin: Option<trash::Receipt>,
}
enum Outcome {
    Cancel,
    Trashed(Option<u64>),
    Restored(u64),
}
impl Item {
    fn check(&self, doc: &Document) -> io::Result<PathBuf> {
        doc.relocation_source()?;
        let base = doc.source_path().parent().ok_or_else(invalid)?;
        if self.document != doc.source_path()
            || !identity(self.path.parent().ok_or_else(invalid)?)?.same_node(&self.parent)
        {
            return Err(stale());
        }
        let part = self
            .path
            .strip_prefix(base)
            .map_err(|_| invalid())?
            .to_str()
            .ok_or_else(invalid)?;
        if local(base, &part.replace('\\', "/"))? != self.path {
            return Err(stale());
        }
        let current = if let Some(url) = &self.bin {
            if self.path.try_exists()? {
                return Err(io::Error::other("原位置已有文件，未覆盖"));
            }
            trash::returned(url)?
        } else {
            self.path.clone()
        };
        if !fs::symlink_metadata(&current)?.is_file() || identity(&current)? != self.image {
            return Err(stale());
        }
        Ok(current)
    }
}
impl Pictures {
    fn remove_picture(
        &mut self,
        doc: &Document,
        action: Action,
        ask: impl FnOnce(&Path, bool) -> bool,
        transport: impl FnOnce(&Path) -> io::Result<Option<trash::Receipt>>,
    ) -> io::Result<Outcome> {
        doc.ensure_editable()?;
        let item = match action {
            Action::Trash { source, data } => {
                let path = original(doc, &source, &data)?;
                self.serial += 1;
                Item {
                    token: self.serial,
                    document: doc.source_path().to_owned(),
                    parent: identity(path.parent().ok_or_else(invalid)?)?,
                    image: identity(&path)?,
                    path,
                    bin: None,
                }
            }
            Action::Restore { token } | Action::Retrash { token } => {
                let restore = matches!(action, Action::Restore { .. });
                let i = self
                    .bin
                    .iter()
                    .position(|item| item.token == token && item.bin.is_some() == restore)
                    .ok_or_else(stale)?;
                let item = &self.bin[i];
                let current = item.check(doc)?;
                if !ask(&item.path, restore) {
                    return Ok(Outcome::Cancel);
                }
                if current != item.check(doc)? {
                    return Err(stale());
                }
                if restore {
                    trash::restore(
                        item.bin.as_ref().ok_or_else(stale)?,
                        &item.path,
                        &item.image,
                    )?;
                    let mut old = self.bin.remove(i).unwrap();
                    if let Ok(image) = identity(&old.path)
                        && old.image.same_moved(&image)
                    {
                        old.bin = None;
                        old.image = image;
                        self.bin.push_back(old);
                    }
                    return Ok(Outcome::Restored(token));
                }
                let url = transport(&current)?;
                let item = self.bin.remove(i).unwrap();
                return Ok(self.tracked(item, url));
            }
            _ => return Err(invalid()),
        };
        item.check(doc)?;
        if !ask(&item.path, false) {
            return Ok(Outcome::Cancel);
        }
        let path = item.check(doc)?;
        let url = transport(&path)?;
        Ok(self.tracked(item, url))
    }
    fn tracked(&mut self, mut item: Item, url: Option<trash::Receipt>) -> Outcome {
        let Some(url) = url else {
            return Outcome::Trashed(None);
        };
        let Ok(path) = trash::returned(&url) else {
            return Outcome::Trashed(None);
        };
        let Ok(moved) = identity(&path) else {
            return Outcome::Trashed(None);
        };
        if path == item.path || !item.image.same_moved(&moved) {
            return Outcome::Trashed(None);
        }
        let token = item.token;
        item.bin = Some(url);
        item.image = moved;
        self.bin.push_back(item);
        // A Linux restore receipt owns one inotify instance. Leave room
        // for other windows and desktop applications under per-user limits.
        let limit = if cfg!(target_os = "linux") { 12 } else { 350 };
        if self.bin.len() > limit {
            self.bin.pop_front();
        }
        Outcome::Trashed(Some(token))
    }
    pub(super) fn recycle(&mut self, doc: Option<&Document>, cmd: Command) -> Value {
        let id = cmd.id;
        let result = doc
            .filter(|_| trash::platform().is_some())
            .ok_or_else(stale)
            .and_then(|doc| {
                self.remove_picture(doc, cmd.action, confirm, |path| trash::send(path, false))
            });
        match result {
            Ok(Outcome::Cancel) => json!({"type":"pictureMoved","id":id,"cancelled":true}),
            Ok(Outcome::Trashed(token)) => {
                json!({"type":"pictureMoved","id":id,"trashed":true,"token":token})
            }
            Ok(Outcome::Restored(token)) => json!({"type":"pictureMoved","id":id,"token":token}),
            Err(error) => json!({"type":"pictureMoved","id":id,"message":error.to_string()}),
        }
    }
}
fn confirm(path: &Path, restore: bool) -> bool {
    if cfg!(test) {
        panic!("inject a test trash transport")
    }
    use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
    let action = if restore && cfg!(windows) {
        "从 Windows 回收站恢复到原位置"
    } else if restore {
        "从废纸篓恢复到原位置"
    } else if cfg!(windows) {
        "将原图移入系统回收站"
    } else {
        "将原图移入系统废纸篓"
    };
    let message = format!(
        "确定要{action}吗？\n{}\n\n此操作会影响其他使用这张图片的文稿。",
        path.display()
    );
    MessageDialog::new()
        .set_level(MessageLevel::Warning)
        .set_title("Rillmark · 图片文件")
        .set_description(message)
        .set_buttons(MessageButtons::YesNo)
        .show()
        == MessageDialogResult::Yes
}
#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> (tempfile::TempDir, Document, PathBuf, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().canonicalize().unwrap();
        let doc = base.join("稿.md");
        let img = base.join("甲.png");
        fs::write(&doc, "![](甲.png)").unwrap();
        fs::write(&img, b"\x89PNG\r\n\x1a\n123").unwrap();
        let bin = base.join("fake-bin.png");
        (tmp, Document::open(&doc).unwrap(), img, bin)
    }
    fn command(doc: &Document) -> Action {
        Action::Trash {
            source: "甲.png".into(),
            data: doc.image("甲.png").unwrap(),
        }
    }
    #[test]
    fn picture_trash_restores_only_verified_receipts_and_preserves_existing_files() {
        let (_tmp, doc, img, bin) = sample();
        let mut p = Pictures::default();
        let mock = |path: &Path| {
            exclusive(path, &bin)?;
            Ok(url::Url::from_file_path(&bin).ok().map(Into::into))
        };
        let Outcome::Trashed(Some(token)) = p
            .remove_picture(&doc, command(&doc), |_, _| true, mock)
            .unwrap()
        else {
            panic!()
        };
        assert!(!img.exists() && bin.exists());
        fs::write(&img, b"new").unwrap();
        assert!(
            p.remove_picture(&doc, Action::Restore { token }, |_, _| panic!(), mock)
                .is_err()
        );
        assert_eq!(fs::read(&img).unwrap(), b"new");
        fs::remove_file(&img).unwrap();
        p.remove_picture(&doc, Action::Restore { token }, |_, restore| restore, mock)
            .unwrap();
        assert!(img.exists() && !bin.exists());
        p.remove_picture(&doc, Action::Retrash { token }, |_, restore| !restore, mock)
            .unwrap();
        fs::write(&bin, b"changed").unwrap();
        assert!(
            p.remove_picture(&doc, Action::Restore { token }, |_, _| panic!(), mock)
                .is_err()
        );
        assert!(!img.exists());
    }
    #[test]
    fn picture_trash_cancel_failure_and_missing_receipt_have_no_permanent_fallback() {
        let (_tmp, doc, img, bin) = sample();
        let mut p = Pictures::default();
        assert!(matches!(
            p.remove_picture(&doc, command(&doc), |_, _| false, |_| panic!())
                .unwrap(),
            Outcome::Cancel
        ));
        assert!(
            p.remove_picture(&doc, command(&doc), |_, _| true, |_| Err(stale()))
                .is_err()
        );
        assert!(img.exists());
        assert!(matches!(
            p.remove_picture(
                &doc,
                command(&doc),
                |_, _| true,
                |p| {
                    exclusive(p, &bin)?;
                    Ok(None)
                }
            )
            .unwrap(),
            Outcome::Trashed(None)
        ));
        assert!(p.bin.is_empty() && bin.exists());
    }
}
