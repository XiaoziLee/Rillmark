//! Test adapter for the editor embedded in a package. The peer may send
//! text and document messages, never a filesystem path. All I/O stays in
//! a fresh temporary directory. No GUI, networking or desktop settings.
#[path = "document_io/bands.rs"]
mod bands;

use rillmark_native::document::{Document, LiveSave, PageIndex, Patch};
use serde::Deserialize;
use serde_json::{Value, json};
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Action {
    Init {
        text: String,
    },
    InitBands {
        parts: [String; 3],
        gaps: [usize; 2],
    },
    CheckBands {
        parts: [String; 3],
        gaps: [usize; 2],
    },
    Open,
    Check {
        text: String,
    },
    CheckDisk {
        bases: Option<Vec<(u64, String)>>,
    },
    ReadWindow {
        first: u64,
        count: u64,
    },
    ReadMath {
        first: u64,
        count: u64,
        cursor: Option<Box<rillmark_native::document::MathCursor>>,
        #[serde(default)]
        patches: Vec<Patch>,
    },
    ReadReferences {
        first: u64,
        count: u64,
        cursor: Option<Box<rillmark_native::document::ScanCursor>>,
        #[serde(default)]
        patches: Vec<Patch>,
    },
    ReadIndex {
        first: u64,
        count: u64,
        #[serde(default)]
        patches: Vec<Patch>,
        #[serde(default, rename = "withMath")]
        with_math: bool,
    },
    Save {
        text: String,
    },
    SavePages {
        page: u64,
        patches: Vec<Patch>,
    },
    LiveSavePages {
        page: u64,
        patches: Vec<Patch>,
        #[serde(default)]
        history: Vec<Vec<Patch>>,
        #[serde(default)]
        redo: Vec<Vec<Patch>>,
    },
    FinishLiveSave {
        page: u64,
        patches: Vec<Patch>,
        checkpoint: Option<Vec<Patch>>,
    },
    AbortLiveSave,
    #[cfg(unix)]
    CopyImage {
        name: String,
        data: String,
        folder: String,
        #[serde(default)]
        denied: bool,
    },
    #[cfg(unix)]
    Images,
}

#[derive(Deserialize)]
struct Request {
    #[serde(default)]
    id: u64,
    #[serde(default, rename = "documentId")]
    document_id: u64,
    #[serde(flatten)]
    action: Action,
}

struct Host {
    path: PathBuf,
    doc: Document,
    version: u64,
    stage: Option<(u64, LiveSave)>,
    index: Option<PageIndex>,
}

impl Host {
    fn new(path: PathBuf) -> io::Result<Self> {
        fs::File::create_new(&path)?;
        Ok(Self {
            doc: Document::open(&path)?,
            path,
            version: 0,
            stage: None,
            index: None,
        })
    }

    fn opened(&mut self, mut reply: Value) -> Value {
        self.version += 1;
        reply["documentId"] = self.version.into();
        reply["liveSave"] = true.into();
        reply["liveUndo"] = true.into();
        reply["editedIndex"] = true.into();
        reply["mathIndex"] = true.into();
        reply["referenceIndex"] = true.into();
        self.index = None;
        reply
    }

    fn apply(&mut self, req: Request) -> io::Result<Value> {
        let id = req.id;
        let version = self.version;
        match req.action {
            Action::Init { text } if version == 0 => {
                fs::write(&self.path, text)?;
                self.doc = Document::open(&self.path)?;
                Ok(self.opened(self.doc.opened(0)?))
            }
            Action::InitBands { parts, gaps } if version == 0 => {
                bands::create(&self.path, &parts, gaps)?;
                self.doc = Document::open(&self.path)?;
                Ok(self.opened(self.doc.opened(0)?))
            }
            Action::CheckBands { parts, gaps } => bands::check(&self.path, &parts, gaps),
            Action::Open if self.stage.is_none() => {
                self.doc = Document::open(&self.path)?;
                Ok(self.opened(self.doc.opened(0)?))
            }
            Action::Check { text } => {
                let disk = fs::read(&self.path)?;
                let expected = text.as_bytes();
                let mismatch = disk
                    .iter()
                    .zip(expected)
                    .position(|(a, b)| a != b)
                    .or_else(|| {
                        (disk.len() != expected.len()).then_some(disk.len().min(expected.len()))
                    });
                Ok(json!({"length":disk.len(),"firstDifference":mismatch}))
            }
            _ if version == 0 || req.document_id != version => {
                Err(io::Error::other("stale document"))
            }
            Action::CheckDisk { bases } if self.stage.is_none() => {
                let (state, checked) = self.doc.inspect_disk(bases)();
                let mut reply = json!(state);
                reply["type"] = "diskCheck".into();
                reply["id"] = id.into();
                reply["documentId"] = version.into();
                if let Some(count) = checked {
                    reply["checked"] = count.into();
                }
                Ok(reply)
            }
            Action::ReadWindow { first, count } => Ok(
                json!({"type":"windowData","documentId":version,"id":id,"pages":self.doc.read_window(first,count)?}),
            ),
            Action::ReadMath {
                first,
                count,
                cursor,
                patches,
            } => {
                let batch = self
                    .doc
                    .math_pages(first, count, cursor.map(|c| *c), patches)?;
                Ok(json!({"type":"mathData","documentId":version,"id":id,"pages":batch}))
            }
            Action::ReadReferences {
                first,
                count,
                cursor,
                patches,
            } => {
                let batch = self
                    .doc
                    .reference_pages(first, count, cursor.map(|c| *c), patches)?;
                Ok(json!({"type":"referenceData","documentId":version,"id":id,"pages":batch}))
            }
            Action::ReadIndex {
                first,
                count,
                patches,
                with_math,
            } => {
                if self.index.is_none() {
                    self.index = Some(PageIndex::new(&self.doc)?);
                }
                let index = self.index.as_ref().unwrap();
                let rows = if with_math {
                    json!(index.lookup(first, count, patches, true)?)
                } else {
                    json!(index.read_edited(first, count, patches)?)
                };
                Ok(json!({"type":"indexData","documentId":version,"id":id,"pages":rows}))
            }
            #[cfg(unix)]
            Action::CopyImage {
                name,
                data,
                folder,
                denied,
            } if folder == "assets" && self.stage.is_none() => {
                use std::os::unix::fs::PermissionsExt;
                let request: rillmark_native::document::ImageCopy = serde_json::from_value(
                    json!({"name":name,"data":data,"id":id,"folder":"assets"}),
                )?;
                let directory = self.path.parent().unwrap().join("assets");
                if !directory.exists() {
                    fs::create_dir(&directory)?
                }
                let mode = fs::symlink_metadata(&directory)?;
                if !mode.is_dir() {
                    return Err(io::ErrorKind::InvalidInput.into());
                }
                if denied {
                    fs::set_permissions(&directory, fs::Permissions::from_mode(0o500))?;
                }
                let reply = request.copy(Some(&self.doc), |_| unreachable!());
                if denied {
                    fs::set_permissions(&directory, mode.permissions())?
                }
                Ok(reply)
            }
            #[cfg(unix)]
            Action::Images => {
                let folder = self.path.parent().unwrap().join("assets");
                let mut files = Vec::new();
                for item in fs::read_dir(folder)? {
                    let item = item?;
                    let same = item.file_type()?.is_file()
                        && fs::read(item.path())?
                            == include_bytes!("../../docs/media/Rillmark.png");
                    files.push((item.file_name().to_string_lossy().into_owned(), same));
                }
                files.sort();
                Ok(json!(files))
            }
            Action::Save { text } if self.stage.is_none() => {
                self.doc.save(text)?;
                Ok(json!({"type":"saved","name":self.doc.name()}))
            }
            Action::SavePages { page, patches } if self.stage.is_none() => {
                let (doc, reply) = self.doc.save_pages(None, page, patches)?;
                self.doc = doc;
                Ok(self.opened(reply))
            }
            Action::LiveSavePages {
                page,
                patches,
                history,
                redo,
            } if self.stage.is_none() => {
                self.stage = Some((
                    id,
                    self.doc
                        .stage_live(page, patches)?
                        .with_history(history, redo),
                ));
                Ok(json!({"type":"liveSave","status":"prepared","documentId":version,"id":id}))
            }
            Action::FinishLiveSave {
                page,
                patches,
                checkpoint,
            } if self.stage.as_ref().is_some_and(|s| s.0 == id) => {
                let (doc, mut reply) = self
                    .stage
                    .take()
                    .unwrap()
                    .1
                    .prepare(page, patches)?
                    .with_checkpoint(checkpoint)?
                    .commit()?;
                self.doc = doc;
                reply["live"]["documentId"] = version.into();
                reply["live"]["id"] = id.into();
                Ok(self.opened(reply))
            }
            Action::AbortLiveSave if self.stage.as_ref().is_some_and(|s| s.0 == id) => {
                self.stage = None;
                Ok(json!({"type":"liveSave","status":"aborted","documentId":version,"id":id}))
            }
            _ => Err(io::Error::other("unexpected request")),
        }
    }
}

fn main() -> io::Result<()> {
    let dir = tempfile::tempdir()?;
    let mut host = Host::new(dir.path().join("连续编辑.md"))?;
    let mut out = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let req: Request = serde_json::from_str(&line?)?;
        let reply = host
            .apply(req)
            .unwrap_or_else(|e| json!({"failure":e.to_string()}));
        serde_json::to_writer(&mut out, &reply)?;
        writeln!(out)?;
        out.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rillmark_native::document::PAGE;

    #[test]
    fn disk_checks_compare_exact_late_page_bytes_without_writes() {
        let dir = tempfile::tempdir().unwrap();
        let mut host = Host::new(dir.path().join("检查.md")).unwrap();
        let mut ask = |msg| host.apply(serde_json::from_value(msg).unwrap());
        let original = "x".repeat(42 * PAGE as usize) + "尾\r\n";
        ask(json!({"op":"init","text":original})).unwrap();
        let probe =
            |doc, tail| json!({"op":"checkDisk","id":77,"documentId":doc,"bases":[[42,tail]]});
        assert!(ask(probe(2, "尾\r\n")).is_err());
        let reply = ask(probe(1, "尾\r\n")).unwrap();
        assert_eq!(reply["status"], "current");
        assert_eq!(reply["checked"], 1);
        assert_eq!(reply["id"], 77);
        assert!(reply.get("mismatchPage").is_none());
        let mismatch = ask(probe(1, "改\r\n")).unwrap();
        assert_eq!(mismatch["status"], "modified");
        assert_eq!(mismatch["mismatchPage"], 42);
        assert_eq!(fs::read(host.path).unwrap(), original.as_bytes());
    }

    #[test]
    fn ordinary_and_locked_saves_cross_the_threshold_only_on_open() {
        let dir = tempfile::tempdir().unwrap();
        let mut host = Host::new(dir.path().join("阈值.md")).unwrap();
        let mut ask = |msg| host.apply(serde_json::from_value(msg).unwrap());
        let limit = "a".repeat(32 * PAGE as usize);
        let above = format!("{limit}甲");
        assert_eq!(
            ask(json!({"op":"init","text":limit})).unwrap()["large"],
            false
        );
        assert_eq!(
            ask(json!({"op":"save","text":above,"documentId":1})).unwrap()["type"],
            "saved"
        );
        assert_eq!(ask(json!({"op":"open"})).unwrap()["large"], true);
        assert!(ask(json!({"op":"save","text":"stale","documentId":1})).is_err());
        let reply = ask(json!({"op":"savePages","page":32,"documentId":2,
            "patches":[{"page":32,"original":"甲","text":""}]}))
        .unwrap();
        assert_eq!(reply["large"], false);
        assert_eq!(reply["documentId"], 3);
        assert_eq!(
            ask(json!({"op":"check","text":limit})).unwrap()["firstDifference"],
            Value::Null
        );
    }

    #[test]
    #[cfg(unix)]
    fn read_only_picture_directory_never_reports_a_link_or_leaves_a_partial_copy() {
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        if rustix::process::geteuid().is_root() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let mut host = Host::new(dir.path().join("测试.md")).unwrap();
        let mut ask = |msg| host.apply(serde_json::from_value(msg).unwrap());
        ask(json!({"op":"init","text":"甲"})).unwrap();
        let data = format!(
            "data:image/png;base64,{}",
            STANDARD.encode(include_bytes!("../../docs/media/Rillmark.png"))
        );
        let copy = |denied| {
            json!({"op":"copyImage","id":1,"name":"图.png","data":data,
            "folder":"assets","documentId":1,"denied":denied})
        };
        let list = json!({"op":"images","documentId":1});
        let mut other = copy(true);
        other["folder"] = "../other".into();
        assert!(ask(other).is_err());
        assert_eq!(ask(copy(false)).unwrap()["relative"], "./assets/图.png");
        let failed = ask(copy(true)).unwrap();
        assert!(failed["message"].is_string() && failed.get("relative").is_none());
        assert_eq!(ask(list.clone()).unwrap(), json!([["图.png", true]]));
        assert_eq!(ask(copy(false)).unwrap()["relative"], "./assets/图-2.png");
        assert_eq!(
            ask(list).unwrap(),
            json!([["图-2.png", true], ["图.png", true]])
        );
        assert_eq!(
            fs::read_to_string(dir.path().join("测试.md")).unwrap(),
            "甲"
        );
    }

    #[test]
    fn stale_acknowledgements_and_cancelled_stages_never_change_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let mut host = Host::new(dir.path().join("窗口.md")).unwrap();
        let text = "x".repeat(3 << 20);
        let mut ask = |msg| host.apply(serde_json::from_value(msg).unwrap());
        ask(json!({"op":"init","text":text})).unwrap();
        let page = "x".repeat(PAGE as usize);
        ask(json!({"op":"liveSavePages","id":4,"documentId":1,"page":0,
            "patches":[{"page":0,"original":page,"text":"已删"}]}))
        .unwrap();
        for (id, version) in [(5, 1), (4, 2)] {
            assert!(ask(json!({"op":"finishLiveSave","id":id,"documentId":version,"page":0,"patches":[]})).is_err());
        }
        ask(json!({"op":"abortLiveSave","id":4,"documentId":1})).unwrap();
        assert_eq!(
            ask(json!({"op":"check","text":text})).unwrap(),
            json!({"length":text.len(),"firstDifference":null})
        );
        assert_eq!(
            ask(json!({"op":"check","text":"x"})).unwrap()["firstDifference"],
            1
        );
    }
}
