use super::{Request, Session, can_discard, confirm_discard};
use crate::export_location::Kind;
use rfd::FileDialog;
use rillmark_native::convert::{ExportMedia, ExportSettings, Imported, Output, import_extensions};
use serde_json::{Value, json};
use std::{io, thread};

pub(super) fn message(text: impl std::fmt::Display) -> Value {
    // Keep exports separate from ordinary save and open callbacks. The
    // author may still be editing while the worker converts an older snapshot.
    json!({"type":"conversion","message":text.to_string()})
}

impl Session {
    // Both paths come from native dialogs, never from the rendered document.
    // Cancelling either dialog leaves the pending recipe available for retry.
    pub(super) fn pdf_copy(
        &mut self,
        plan: rillmark_native::pdf_copy::Plan,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        if self.converting || self.saving() || self.measurement.is_some() {
            return Some(message("请等待上一项任务结束"));
        }
        if let Err(reason) = plan.check() {
            return Some(message(reason));
        }
        let input = FileDialog::new()
            .set_title("选择本次打印时保存的完整 PDF")
            .add_filter("PDF", &["pdf"])
            .pick_file()?;
        let stem = input.file_stem()?.to_string_lossy();
        let output = FileDialog::new()
            .set_title("为副本选择新文件名，不覆盖原件或已有文件")
            .set_directory(input.parent()?)
            .set_file_name(format!("{stem}-副本.pdf"))
            .add_filter("PDF", &["pdf"])
            .save_file()?;
        let document = self.document_id;
        let spawned = thread::Builder::new()
            .name("pdf-copy".into())
            .spawn(move || {
                let result = std::panic::catch_unwind(|| {
                    rillmark_native::pdf_copy::save_copy(&input, &output, &plan)
                });
                let message = match result {
                    Ok(Ok(())) if plan.has_headings() => "已另存带标题书签和文稿属性的 PDF 副本",
                    Ok(Ok(())) => "已另存带文稿属性的 PDF 副本",
                    Ok(Err(reason)) => reason,
                    Err(_) => "无法处理 PDF，请重新打印",
                };
                complete(Request::PdfCopied {
                    document,
                    message: message.into(),
                });
            });
        if spawned.is_err() {
            return Some(message("无法启动 PDF 处理任务"));
        }
        self.converting = true;
        Some(message("正在生成 PDF 副本…"))
    }

    pub(super) fn conversion(
        &mut self,
        req: Request,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> io::Result<Option<Value>> {
        match req {
            Request::Imported {
                id,
                version,
                result,
            } => {
                self.converting = false;
                if id != self.open_seq {
                    return Ok(None);
                }
                self.open_seq += 1;
                if version != self.version || self.saving() {
                    return Ok(Some(json!({"type":"cancelled"})));
                }
                Ok(Some(self.accept_import((*result)?, confirm_discard)))
            }
            Request::Converted(reply) => {
                self.converting = false;
                if reply["exported"] == true {
                    self.export.places.finished(Kind::Converted);
                }
                Ok(Some(reply))
            }
            Request::ImportDocument => {
                if self.converting || self.saving() {
                    return Err(io::Error::other("请等待上一项转换或保存结束"));
                }
                let engine = self.pandoc.engine()?;
                let Some(path) = FileDialog::new()
                    .set_title("导入为新的 Markdown 副本")
                    .add_filter("可导入的文稿", &import_extensions())
                    .pick_file()
                else {
                    return Ok(Some(json!({"type":"cancelled"})));
                };
                self.start_import(move || engine.import(&path), complete)
                    .map(Some)
            }
            Request::ImportDropped { name, data } => {
                if self.converting || self.saving() {
                    return Err(io::Error::other("请等待上一项转换或保存结束"));
                }
                let engine = self.pandoc.engine()?;
                self.start_import(move || engine.import_dropped(&name, &data), complete)
                    .map(Some)
            }
            Request::ExportDocument {
                format,
                text,
                settings,
                diagrams,
                cover,
            } => Ok(self
                .start_export(
                    format,
                    text,
                    settings,
                    ExportMedia { diagrams, cover },
                    complete,
                )
                .unwrap_or_else(|error| Some(message(error)))),
            _ => unreachable!("only conversion messages are routed here"),
        }
    }

    fn start_import(
        &mut self,
        read: impl FnOnce() -> io::Result<Imported> + Send + 'static,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> io::Result<Value> {
        self.open_seq += 1;
        let id = self.open_seq;
        let version = self.version;
        thread::Builder::new()
            .name("import-document".into())
            .spawn(move || {
                let result = Box::new(read());
                complete(Request::Imported {
                    id,
                    version,
                    result,
                });
            })?;
        self.converting = true;
        Ok(json!({"type":"openingFile","id":id}))
    }

    fn accept_import(&mut self, imported: Imported, confirm: impl FnOnce() -> bool) -> Value {
        if !can_discard(self.dirty, confirm) {
            return json!({"type":"cancelled"});
        }
        self.remember_close();
        self.advance_version();
        self.document_id += 1;
        self.document = None;
        self.clean();
        self.imported_name = Some(imported.name.clone());
        self.dirty = true;
        // No path, file size or workspace key. Until the first Save As there
        // can be no implicit save, recent-file entry or relative-file reads.
        json!({"type":"opened","name":imported.name,"text":imported.text,"imported":true,
            "simplified":imported.simplified,"large":false,"page":0,"paged":false})
    }

    fn start_export(
        &mut self,
        format: Output,
        text: String,
        settings: ExportSettings,
        media: ExportMedia,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> io::Result<Option<Value>> {
        if self.converting || self.saving() {
            return Err(io::Error::other("请等待上一项转换或保存结束"));
        }
        if self.document.as_ref().is_some_and(|d| d.is_paged()) {
            return Err(io::Error::other("请使用大文稿的分块导出"));
        }
        settings.validate(format)?;
        if let Some(image) = &media.cover {
            image.validate(format)?;
        }
        let engine = self.pandoc.engine()?;
        let ext = format.extension();
        let reference = if settings.reference {
            let Some(path) = FileDialog::new()
                .set_title("选择参考样式文稿")
                .add_filter(ext.to_uppercase(), &[ext])
                .pick_file()
            else {
                return Ok(None);
            };
            Some(path)
        } else {
            None
        };
        let Some(path) = self
            .export
            .places
            .dialog(FileDialog::new())?
            .set_title("导出为新文件")
            .set_file_name(format!("文稿副本.{ext}"))
            .add_filter(ext.to_uppercase(), &[ext])
            .save_file()
        else {
            return Ok(None);
        };
        self.export.places.pending(Kind::Converted, &path);
        thread::Builder::new()
            .name("export-document".into())
            .spawn(move || {
                let reply = match engine.export_with_media(
                    format,
                    &text,
                    &path,
                    settings,
                    reference.as_deref(),
                    media,
                ) {
                    Ok(n) => {
                        let name = path.file_name().unwrap_or_default().to_string_lossy();
                        let mut done = if n == 0 {
                            message(format!("已导出 {name}"))
                        } else {
                            message(format!("已导出 {name}，已简化 {n} 处图片、链接或原始标记"))
                        };
                        done["exported"] = true.into();
                        done
                    }
                    Err(error) => message(error),
                };
                complete(Request::Converted(reply));
            })?;
        self.converting = true;
        Ok(Some(message("正在转换文稿，请稍候…")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_copy_uses_native_paths_and_only_notifies_the_matching_edit_session() {
        let mut session = Session {
            converting: true,
            dirty: true,
            document_id: 4,
            ..Default::default()
        };
        let mut request = json!({
            "op":"pdfCopy", "documentId":4,
            "plan":{"stamp":"1".repeat(32),"headings":[],
                "fields":{"title":"风","author":"","subject":"","creator":"","keywords":""}}
        });
        let send = |session: &mut Session, value: &Value| {
            session
                .dispatch(crate::decode_ipc(&value.to_string()).unwrap(), |_| {
                    panic!("must not start a worker")
                })
                .unwrap()
                .unwrap()
        };
        let reply = send(&mut session, &request);
        assert_eq!(reply["type"], "conversion");
        assert!(reply["message"].as_str().unwrap().contains("等待"));
        let finish = |session: &mut Session, document| {
            session
                .dispatch(
                    Request::PdfCopied {
                        document,
                        message: "ok".into(),
                    },
                    |_| panic!("unexpected worker"),
                )
                .unwrap()
        };
        assert!(finish(&mut session, 3).is_none());
        assert!(!session.converting);
        request["documentId"] = json!(3);
        assert_eq!(send(&mut session, &request)["type"], "staleDocument");
        request["documentId"] = json!(4);
        request["plan"]["stamp"] = json!("");
        assert_eq!(send(&mut session, &request)["type"], "conversion");
        assert!(session.dirty && !session.saving() && !session.converting);
        session.converting = true;
        assert_eq!(finish(&mut session, 4), Some(message("ok")));
        assert!(session.dirty && !session.converting);
        request["plan"]["output"] = json!("/tmp/path.pdf");
        assert!(crate::decode_ipc(&request.to_string()).is_err());
        assert!(crate::decode_ipc(r#"{"op":"pdfCopied","document":4,"message":"ok"}"#).is_err());
    }

    fn imported() -> Imported {
        Imported {
            name: "中文 · 导入.md".into(),
            text: "中文稿".into(),
            simplified: 1,
        }
    }
    #[test]
    fn import_is_a_dirty_new_copy_only_after_confirmation() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("原件.md");
        std::fs::write(&file, "未编辑原件").unwrap();
        let mut session = Session::default();
        session.handle(Request::Incoming(file.clone())).unwrap();
        session.handle(Request::Ready).unwrap();
        let id = session.document_id;
        session.dirty = true;
        assert_eq!(
            session.accept_import(imported(), || false)["type"],
            "cancelled"
        );
        assert!(session.dirty && session.document.is_some());
        assert_eq!(session.document_id, id);
        let msg = session.accept_import(imported(), || true);
        assert_eq!(msg["type"], "opened");
        assert_eq!(msg["imported"], true);
        assert!(msg.get("size").is_none() && msg.get("entryKey").is_none());
        assert!(session.document.is_none() && session.dirty && !session.recovered);
        assert_eq!(session.document_id, id + 1);
        assert!(session.title().contains("中文 · 导入.md"));
        assert_eq!(std::fs::read_to_string(file).unwrap(), "未编辑原件");
    }
    #[test]
    fn cancelled_and_superseded_imports_do_not_replace_active_text() {
        let mut session = Session {
            converting: true,
            open_seq: 4,
            dirty: true,
            ..Default::default()
        };
        let response = || Request::Imported {
            id: 4,
            version: 0,
            result: Box::new(Ok(imported())),
        };
        session.handle(Request::CancelOpen { id: 4 }).unwrap();
        assert!(session.handle(response()).unwrap().is_none());
        assert!(session.dirty && !session.converting);
        session.open_seq = 4;
        session.advance_version();
        assert_eq!(
            session.handle(response()).unwrap().unwrap()["type"],
            "cancelled"
        );
        assert_eq!(session.document_id, 0);
        let notice = session
            .handle(Request::Converted(message("已完成")))
            .unwrap()
            .unwrap();
        assert_eq!(notice["type"], "conversion");
        assert!(session.dirty);
    }
    #[test]
    fn failed_drops_do_not_switch_the_active_document_or_clear_other_edits() {
        let mut session = Session {
            dirty: true,
            document_id: 8,
            ..Default::default()
        };
        let (tx, rx) = std::sync::mpsc::channel();
        let start = session
            .start_import(
                || Err(io::Error::other("格式无效")),
                move |request| tx.send(request).unwrap(),
            )
            .unwrap();
        assert_eq!(start["type"], "openingFile");
        let duplicate = Request::ImportDropped {
            name: "x.tex".into(),
            data: "YQ==".into(),
        };
        assert!(session.handle(duplicate).is_err());
        assert!(session.handle(rx.recv().unwrap()).is_err());
        assert!(session.dirty && !session.converting && session.document_id == 8);
    }
    #[test]
    fn ipc_never_accepts_worker_replies_or_external_writers() {
        for json in [
            r#"{"op":"converted","message":"伪造"}"#,
            r#"{"op":"imported"}"#,
            r#"{"op":"exportDocument","format":"../writer.lua","text":"x"}"#,
            r#"{"op":"exportDocument","format":"docx","text":"x","settings":{"reference":"/path.docx"}}"#,
            r#"{"op":"exportDocument","format":"docx","text":"x","settings":{"args":["--filter=x"]}}"#,
            r#"{"op":"exportDocument","format":"epub","text":"x","settings":{"cover":"local.jpg"}}"#,
            r#"{"op":"exportDocument","format":"epub","text":"x","coverPng":{"path":"local.jpg"}}"#,
        ] {
            assert!(crate::decode_ipc(json).is_err());
        }
        assert!(
            crate::decode_ipc(
                r#"{"op":"exportDocument","format":"docx","text":"x","documentId":8}"#
            )
            .is_ok()
        );
        assert!(
            crate::decode_ipc(
                r#"{"op":"exportDocument","format":"docx","text":"x","documentId":8,"settings":{"reference":true,"tocDepth":3}}"#
            )
            .is_ok()
        );
    }
}
