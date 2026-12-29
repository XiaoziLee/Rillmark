//! Only native menu actions reach here. There is no IPC for asking
//! AppKit to read the clipboard or for specifying arbitrary paths.
use super::{Request, Value, json};
use objc2_app_kit::NSPasteboard;
use rillmark_native::finder_images::Selection;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

static BUSY: AtomicBool = AtomicBool::new(false);
static TICKET: AtomicU64 = AtomicU64::new(1);

pub(super) fn error(message: &str) -> Value {
    json!({"type":"picturePasteError","message":message})
}

pub(super) fn start(id: u64, complete: impl FnOnce(Request) + Send + 'static) -> Value {
    if BUSY.swap(true, Ordering::AcqRel) {
        return error("正在读取图片，请稍后再试");
    }
    struct Guard;
    impl Drop for Guard {
        fn drop(&mut self) {
            BUSY.store(false, Ordering::Release);
        }
    }
    let guard = Guard;
    let selection = match Selection::capture(&NSPasteboard::generalPasteboard()) {
        Ok(selection) => selection,
        Err(message) => return error(message),
    };
    let ticket = TICKET.fetch_add(1, Ordering::Relaxed);
    let task = std::thread::Builder::new()
        .name("finder-images".into())
        .spawn(move || {
            let _guard = guard;
            let mut value = json!({"type":"picturePaste","ticket":ticket,"documentId":id});
            match selection.read() {
                Ok(pictures) => value["pictures"] = pictures.into(),
                Err(message) => value["message"] = message.into(),
            }
            complete(Request::Scoped {
                id,
                request: Box::new(Request::FinderPictures(value)),
            });
        });
    if task.is_err() {
        return error("无法启动图片读取，请重试");
    }
    json!({"type":"picturePasteBegin","ticket":ticket,"documentId":id})
}

// Paths come only from the currently represented AppKit document. A
// recovered, imported or replaced file must not point at an unrelated item.
impl super::Session {
    fn current_file(&self) -> Option<(&crate::document::Document, std::fs::File)> {
        let doc = self.document.as_ref()?;
        let path = self.represented_path()?;
        if self.temporary_document.as_deref() == Some(path) || self.measurement.is_some() {
            return None;
        }
        Some((doc, doc.relocation_source().ok()?))
    }
    pub(super) fn mac_file_info(&self) -> Value {
        use std::io::Read;
        let mut result = json!({"type":"macFileInfo","documentId":self.document_id,
            "hasPath":self.represented_path().is_some()});
        if let Some((doc, mut file)) = self.current_file() {
            result["size"] = doc.size().into();
            let mut prefix = [0; 3];
            result["bom"] =
                (file.read_exact(&mut prefix).is_ok() && prefix == [0xef, 0xbb, 0xbf]).into();
            if let Ok(meta) = file.metadata() {
                let millis = |stamp: std::io::Result<std::time::SystemTime>| {
                    stamp
                        .ok()?
                        .duration_since(std::time::UNIX_EPOCH)
                        .ok()
                        .map(|t| t.as_millis() as u64)
                };
                result["modified"] = millis(meta.modified()).into();
                result["created"] = millis(meta.created()).into();
            }
        }
        result
    }
    pub(super) fn reveal_current(
        &self,
        done: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        let Some((doc, _)) = self.current_file() else {
            return Some(json!({"type":"revealError"}));
        };
        let doc = doc.clone();
        std::thread::Builder::new()
            .name("reveal-document".into())
            .spawn(move || {
                if doc.relocation_source().is_err()
                    || !crate::folder::locate::reveal_command(doc.source_path(), false)
                        .is_ok_and(|command| command.run())
                {
                    done(Request::RevealFailed);
                }
            })
            .err()
            .map(|_| json!({"type":"revealError"}))
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn info_does_not_expose_paths_or_attach_to_unsaved_or_replaced_documents() {
        use super::super::Session;
        use std::fs;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("保密名.md");
        let mut data = vec![b'a'; crate::document::LIMIT as usize + 1];
        data[..3].copy_from_slice(b"\xef\xbb\xbf");
        fs::write(&path, &data).unwrap();
        let mut s = Session {
            document_id: 72,
            ..Session::default()
        };
        assert_eq!(s.mac_file_info()["hasPath"], false);
        assert!(s.reveal_current(|_| panic!()).is_some());
        s.document = Some(crate::document::Document::open(&path).unwrap());
        let info = s.mac_file_info();
        assert_eq!(info["documentId"], 72);
        assert_eq!(info["size"], data.len());
        assert_eq!(info["bom"], true);
        assert!(info["modified"].is_number());
        assert!(!info.to_string().contains("保密名"));
        s.recovered = true;
        assert!(s.current_file().is_none());
        s.recovered = false;
        fs::rename(&path, dir.path().join("moved.md")).unwrap();
        fs::write(&path, data).unwrap();
        assert!(s.mac_file_info()["size"].is_null());
        assert!(s.reveal_current(|_| panic!()).is_some());
        assert!(
            crate::decode_ipc(r#"{"op":"menu","command":"mac-reveal","path":"other"}"#).is_err()
        );
    }

    #[test]
    fn ipc_cannot_initiate_or_complete_a_finder_paste() {
        for raw in [
            r#"{"op":"menu","command":"paste-picture-files"}"#,
            r#"{"op":"finderPictures","pictures":[]}"#,
        ] {
            assert!(crate::decode_ipc(raw).is_err());
        }
    }
}
