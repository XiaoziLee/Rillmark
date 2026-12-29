//! Only AppKit presents the destinations. Rillmark does not choose a service,
//! recipient, file from a web-supplied path, or send the item on its own.
use super::Session;
use objc2::{AnyThread, MainThreadMarker, rc::Retained, runtime::AnyObject};
use objc2_app_kit::{NSMenu, NSSharingServicePicker, NSView};
use objc2_foundation::{NSArray, NSPoint, NSString, NSURL};
use serde_json::{Value, json};
use tao::{platform::macos::WindowExtMacOS, window::Window};

#[derive(Debug, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Item {
    File,
    Selection { text: String },
}

impl Session {
    fn share_item(&self, id: u64, item: &Item) -> Result<Retained<AnyObject>, &'static str> {
        if id != self.document_id || self.measurement.is_some() || self.saving() {
            return Err("文稿已切换或正在保存，请稍后重试");
        }
        match item {
            Item::File => {
                let msg = "请先将当前文稿保存到本机";
                let path = self.represented_path().filter(|_| !self.dirty).ok_or(msg)?;
                self.document
                    .as_ref()
                    .ok_or(msg)?
                    .relocation_source()
                    .map_err(|_| "磁盘文件已变化，请重新打开后再分享")?;
                Ok(NSURL::from_file_path(path).ok_or(msg)?.into())
            }
            Item::Selection { text } => {
                if text.trim().is_empty() || text.len() > 1024 * 1024 {
                    return Err("请选取 1 MiB 以内的文字");
                }
                Ok(NSString::from_str(text).into())
            }
        }
    }

    pub fn share(&self, window: &Window, id: u64, item: &Item) -> Option<Value> {
        let object = match self.share_item(id, item) {
            Ok(object) => object,
            Err(message) => return Some(json!({"type":"shareError","message":message})),
        };
        let mtm = MainThreadMarker::new().expect("Tao event loop must be on the AppKit thread");
        let items = NSArray::from_retained_slice(&[object]);
        // SAFETY: share_item exclusively constructs NSURL and NSString objects,
        // both conforming to NSPasteboardWriting. Keep the picker alive until
        // AppKit's synchronous menu tracking finishes, including cancellation.
        let picker = unsafe {
            NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &items)
        };
        let menu = NSMenu::new(mtm);
        let action = picker.standardShareMenuItem(mtm);
        menu.addItem(&action);
        // SAFETY: the event loop owns a live Tao window for this entire call.
        let view = unsafe { &*window.ns_view().cast::<NSView>() };
        let b = view.bounds();
        let y = if view.isFlipped() {
            42.
        } else {
            b.size.height - 42.
        };
        menu.popUpMenuPositioningItem_atLocation_inView(
            Some(&action),
            NSPoint::new(100., y),
            Some(view),
        );
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::Document;
    #[test]
    fn share_file_uses_only_the_current_saved_unchanged_document() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("测试.md");
        std::fs::write(&path, "提交").unwrap();
        let mut s = Session {
            document_id: 7,
            document: Some(Document::open(&path).unwrap()),
            ..Session::default()
        };
        assert!(s.share_item(6, &Item::File).is_err());
        let file = s
            .share_item(7, &Item::File)
            .unwrap()
            .downcast::<NSURL>()
            .unwrap();
        assert_eq!(file.to_file_path(), Some(path.canonicalize().unwrap()));
        s.dirty = true;
        assert!(s.share_item(7, &Item::File).is_err());
        s.dirty = false;
        s.recovered = true;
        assert!(s.share_item(7, &Item::File).is_err());
        s.recovered = false;
        std::fs::write(&path, "磁盘文件已被其他进程改写").unwrap();
        assert!(s.share_item(7, &Item::File).is_err());
    }
    #[test]
    fn share_selection_is_bounded_literal_text_even_for_paths() {
        let s = Session::default();
        let text = "中文\nfile:///tmp/demo.md";
        let item = Item::Selection { text: text.into() };
        let value = s
            .share_item(0, &item)
            .unwrap()
            .downcast::<NSString>()
            .unwrap();
        assert_eq!(value.to_string(), text);
        for text in [" ".into(), "文".repeat(350000)] {
            assert!(s.share_item(0, &Item::Selection { text }).is_err());
        }
        assert!(crate::decode_ipc(r#"{"op":"share","kind":"path","path":"/tmp/other"}"#).is_err());
    }
}
