//! A single writer and a single outstanding chunk. A webview never receives
//! a filesystem path; only the native save dialog can select a destination.
use crate::{
    Request,
    document::{Document, ExportFile, ExportFormat},
    export_location::{Kind, Locations},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    io::{self, Write},
    path::{Path, PathBuf},
    sync::mpsc,
};

#[derive(Debug, Deserialize)]
pub struct Command {
    id: u64,
    #[serde(flatten)]
    action: Action,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Action {
    Text { text: String },
    Begin { format: ExportFormat },
    Write { index: u64, text: String },
    Finish { index: u64 },
    Cancel,
}

#[derive(Debug)]
pub struct Ack {
    id: u64,
    result: io::Result<Option<String>>,
}

type Reply = Box<dyn FnOnce(Request) + Send>;
struct Packet {
    text: Option<String>,
    complete: Reply,
}
struct Job {
    id: u64,
    queue: mpsc::SyncSender<Packet>,
    next: u64,
    pending: bool,
    finishing: bool,
}

#[derive(Default)]
pub struct Manager {
    job: Option<Job>,
    pub places: Locations,
}

fn failure(id: u64, message: impl std::fmt::Display) -> Value {
    json!({"type":"streamExport","id":id,"message":message.to_string()})
}
fn cancelled(id: u64) -> Value {
    json!({"type":"streamExport","id":id,"cancelled":true})
}

impl Command {
    pub fn refused(self, message: &str) -> Value {
        failure(self.id, message)
    }
}

// A regular document may be untitled, recovered or imported. It has no
// mandatory source handle to lock. Always publish to a NEW file only.
fn write_plain(path: &Path, text: &str) -> io::Result<()> {
    if !path
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("txt"))
    {
        return Err(io::Error::other("请选择新的 .txt 文件名"));
    }
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::other("导出位置无效"))?;
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    temp.write_all(text.as_bytes())?;
    temp.as_file().sync_all()?;
    temp.persist_noclobber(path)
        .map_err(|e| match e.error.kind() {
            io::ErrorKind::AlreadyExists => io::Error::other("文件已存在，请选择新的 .txt 文件名"),
            _ => e.error,
        })?;
    Ok(())
}

impl Manager {
    pub fn active(&self) -> bool {
        self.job.is_some()
    }

    fn plain(&mut self, doc: Option<&Document>, id: u64, text: String) -> io::Result<Value> {
        if self.active() || doc.is_some_and(Document::is_paged) {
            return Err(io::Error::other("请等待导出结束或打开普通文稿"));
        }
        if text.is_empty() || text.len() > 8 * 1024 * 1024 {
            return Err(io::Error::other("纯文本为空或超过 8 MiB"));
        }
        let name = doc.map(Document::name).unwrap_or_else(|| "未命名".into());
        let stem = Path::new(&name)
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy();
        let dialog = rfd::FileDialog::new()
            .set_title("导出纯文本到新文件")
            .set_file_name(format!("{stem}-导出.txt"))
            .add_filter("TXT", &["txt"]);
        let Some((path, _)) = self.places.pick(Kind::Stream, dialog)? else {
            return Ok(cancelled(id));
        };
        write_plain(&path, &text)?;
        self.places.remember(Kind::Stream, &path);
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        Ok(json!({"type":"streamExport","id":id,"name":name}))
    }

    fn start(
        &mut self,
        id: u64,
        doc: Document,
        path: PathBuf,
        format: ExportFormat,
        complete: Reply,
    ) -> io::Result<()> {
        let (queue, rx) = mpsc::sync_channel::<Packet>(1);
        std::thread::Builder::new()
            .name("stream-export".into())
            .spawn(move || {
                let mut file = match ExportFile::new(doc, &path, format) {
                    Ok(file) => file,
                    Err(e) => {
                        complete(Request::ExportWritten(Ack { id, result: Err(e) }));
                        return;
                    }
                };
                complete(Request::ExportWritten(Ack {
                    id,
                    result: Ok(None),
                }));
                // Dropping the sender (cancel) drops the staged file. Only an
                // explicit finish packet can publish it.
                while let Ok(Packet { text, complete }) = rx.recv() {
                    let Some(text) = text else {
                        complete(Request::ExportWritten(Ack {
                            id,
                            result: file.finish().map(Some),
                        }));
                        return;
                    };
                    let result = file.append(&text).map(|_| None);
                    let failed = result.is_err();
                    complete(Request::ExportWritten(Ack { id, result }));
                    if failed {
                        return;
                    }
                }
            })?;
        self.job = Some(Job {
            id,
            queue,
            next: 0,
            pending: true,
            finishing: false,
        });
        Ok(())
    }

    pub fn handle(
        &mut self,
        doc: Option<&Document>,
        command: Command,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        let Command { id, action } = command;
        if let Action::Text { text } = action {
            return Some(
                self.plain(doc, id, text)
                    .unwrap_or_else(|error| failure(id, error)),
            );
        }
        if let Action::Begin { format } = action {
            let Some(doc) = doc.filter(|d| d.is_paged() && !self.active()) else {
                return Some(failure(id, "请等待当前导出结束或打开大文档"));
            };
            let name = doc.name();
            let stem = Path::new(&name)
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy();
            let ext = format.extension();
            let dialog = match self.places.dialog(rfd::FileDialog::new()) {
                Ok(dialog) => dialog,
                Err(e) => return Some(failure(id, e)),
            };
            let Some(path) = dialog
                .set_title("导出完整文档")
                .set_file_name(format!("{stem}-导出.{ext}"))
                .add_filter(ext.to_ascii_uppercase(), &[ext])
                .save_file()
            else {
                return Some(cancelled(id));
            };
            self.places.pending(Kind::Stream, &path);
            return self
                .start(id, doc.clone(), path, format, Box::new(complete))
                .err()
                .map(|e| failure(id, e));
        }
        let Some(job) = self.job.as_mut().filter(|job| job.id == id) else {
            return Some(failure(id, "本次导出已结束"));
        };
        let (index, text) = match action {
            Action::Begin { .. } | Action::Text { .. } => unreachable!(),
            Action::Write { index, text } => (index, Some(text)),
            Action::Finish { index } => (index, None),
            Action::Cancel => {
                if job.finishing {
                    return None;
                }
                self.job = None;
                return Some(cancelled(id));
            }
        };
        if job.pending || job.next != index {
            return Some(failure(id, "导出顺序错误，请重新导出"));
        }
        job.finishing = text.is_none();
        job.pending = true;
        job.next += 1;
        if job
            .queue
            .try_send(Packet {
                text,
                complete: Box::new(complete),
            })
            .is_err()
        {
            self.job = None;
            return Some(failure(id, "导出线程已停止"));
        }
        None
    }

    pub fn reply(&mut self, ack: Ack) -> Option<Value> {
        let Ack { id, result } = ack;
        let job = self.job.as_mut().filter(|job| job.id == id)?;
        let reply = match result {
            Ok(None) => {
                job.pending = false;
                return Some(json!({"type":"streamExport","id":id,"next":job.next}));
            }
            Ok(Some(name)) => {
                self.places.finished(Kind::Stream);
                json!({"type":"streamExport","id":id,"name":name})
            }
            Err(e) => failure(id, e),
        };
        self.job = None;
        Some(reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn ordinary_text_export_is_an_independent_copy_and_never_replaces_an_entry() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("稿件.TXT");
        let other = dir.path().join("稿件.md");
        assert!(write_plain(&other, "不写入").is_err());
        assert!(!other.exists());
        let value = "未保存的正文\n🌙\t6\n";
        write_plain(&dest, value).unwrap();
        assert_eq!(fs::read_to_string(&dest).unwrap(), value);
        assert!(write_plain(&dest, "外改").is_err());
        assert_eq!(fs::read_to_string(&dest).unwrap(), value);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        #[cfg(unix)]
        {
            let link = dir.path().join("链接.txt");
            std::os::unix::fs::symlink(&dest, &link).unwrap();
            assert!(write_plain(&link, "覆盖").is_err());
            assert!(link.is_symlink());
            assert_eq!(fs::read_to_string(&dest).unwrap(), value);
        }
    }

    #[test]
    fn ordinary_text_export_rejects_empty_oversized_and_paged_output_before_dialog() {
        let mut manager = Manager::default();
        for text in [String::new(), "a".repeat(8 * 1024 * 1024 + 1)] {
            let action = Action::Text { text };
            let reply = manager
                .handle(None, Command { id: 42, action }, |_| unreachable!())
                .unwrap();
            assert_eq!(reply["id"], 42);
            assert!(reply["message"].as_str().unwrap().contains("8 MiB"));
        }
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("长稿.md");
        fs::File::create(&path)
            .unwrap()
            .set_len(crate::document::LIMIT + 1)
            .unwrap();
        let doc = Document::open(&path).unwrap();
        assert!(manager.plain(Some(&doc), 3, "正文".into()).is_err());
        assert!(!manager.active());
    }

    #[test]
    fn one_chunk_at_a_time_ipc_cannot_select_paths_or_reorder_output() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("orig.md");
        fs::File::create(&path)
            .unwrap()
            .set_len(crate::document::LIMIT + 1)
            .unwrap();
        let doc = Document::open(&path).unwrap();
        let target = dir.path().join("doc.txt");
        let mut manager = Manager::default();
        let (send, rx) = mpsc::channel();
        let cb = || {
            let send = send.clone();
            move |req| send.send(req).unwrap()
        };
        let reply = |manager: &mut Manager| {
            let Request::ExportWritten(ack) =
                rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap()
            else {
                panic!()
            };
            manager.reply(ack).unwrap()
        };
        manager
            .start(
                5,
                doc.clone(),
                target.clone(),
                ExportFormat::Text,
                Box::new(cb()),
            )
            .unwrap();
        assert_eq!(reply(&mut manager)["next"], 0);
        let raw = r#"{"op":"streamExport","id":5,"action":"write","index":0,"text":"月亮🌛","documentId":2}"#;
        let Request::Scoped { id: 2, request } = crate::decode_ipc(raw).unwrap() else {
            panic!()
        };
        let Request::StreamExport(command) = *request else {
            panic!()
        };
        assert!(manager.handle(Some(&doc), command, cb()).is_none());
        assert!(!target.exists());
        assert_eq!(reply(&mut manager)["next"], 1);
        let finish = |index| Command {
            id: 5,
            action: Action::Finish { index },
        };
        assert!(manager.handle(Some(&doc), finish(2), cb()).unwrap()["message"].is_string());
        assert!(manager.handle(Some(&doc), finish(1), cb()).is_none());
        assert_eq!(reply(&mut manager)["name"], "doc.txt");
        assert_eq!(fs::read_to_string(&target).unwrap(), "月亮🌛");
        manager
            .start(
                6,
                doc.clone(),
                target.clone(),
                ExportFormat::Text,
                Box::new(cb()),
            )
            .unwrap();
        assert_eq!(reply(&mut manager)["next"], 0);
        let cancel = |id| Command {
            id,
            action: Action::Cancel,
        };
        assert!(manager.handle(None, cancel(5), cb()).unwrap()["message"].is_string());
        assert!(manager.active());
        assert_eq!(
            manager.handle(None, cancel(6), cb()).unwrap()["cancelled"],
            true
        );
        assert!(!manager.active());
        assert_eq!(fs::read_to_string(&target).unwrap(), "月亮🌛");
    }
}
