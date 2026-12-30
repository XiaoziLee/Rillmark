mod closed;
mod conversion;
pub(super) mod disk;
mod draft_reply;
mod entries;
#[cfg(target_os = "macos")]
mod finder;
pub(super) mod live;
pub(super) mod local_history;
pub(super) mod pandoc_tool;
#[cfg(target_os = "macos")]
pub mod share;
mod shortcut_export;
mod write_ticket;
use super::{
    Request, can_discard, confirm_discard,
    document::Document,
    drafts::{self, Drafts},
    export_stream,
    folder::{self, Workspace},
    window,
};
use rfd::FileDialog;
use serde_json::{Value, json};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use std::{ffi::OsString, io, path::PathBuf, time::Instant};

struct Startup {
    started: Instant,
    expects_file: bool,
}

#[derive(Default)]
pub struct Session {
    document: Option<Document>,
    temporary_document: Option<PathBuf>,
    position: Option<(u64, super::recents::closed::Position)>,
    disk: disk::Monitor,
    imported_name: Option<String>,
    pandoc: pandoc_tool::Choice,
    converting: bool,
    uploading: bool,
    drafts: Drafts,
    workspace: Workspace,
    pictures: folder::picture::Pictures,
    player: folder::media::Player,
    recent: super::recents::Recent,
    versions: super::versions::Versions,
    version_job: Option<local_history::Token>,
    windows: window::Queue,
    export: export_stream::Manager,
    cleanup_warning: bool,
    recovered: bool,
    pub dirty: bool,
    saving: bool,
    live: Option<live::Active>,
    live_serial: u64,
    version: u64,
    document_id: u64,
    searching: Option<(u64, Arc<AtomicBool>)>,
    ready: bool,
    incoming: Option<PathBuf>,
    initial_entry: Option<folder::Location>,
    open_seq: u64,
    independent: bool,
    reopen: bool,
    restore_folder: Option<(u64, PathBuf)>,
    measurement: Option<Startup>,
}

fn search_error(id: u64, error: impl std::fmt::Display) -> Value {
    json!({"type":"findResult","id":id,"message":error.to_string()})
}

fn dialog() -> FileDialog {
    FileDialog::new()
        .add_filter(
            "Markdown 与文本",
            &["md", "markdown", "mdown", "mkd", "txt"],
        )
        .add_filter("所有文件", &["*"])
}

impl Session {
    pub fn child(entry: Option<folder::Location>) -> Self {
        Self {
            initial_entry: entry,
            ..Self::launch([OsString::from("--new-window")].into_iter(), Instant::now())
        }
    }

    pub fn window_entry(&self, key: Option<&str>) -> io::Result<Option<folder::Location>> {
        key.map(|key| self.workspace.for_window(key)).transpose()
    }

    fn open_initial(
        &mut self,
        entry: folder::Location,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> io::Result<Option<Value>> {
        self.open_seq += 1;
        let id = self.open_seq;
        let version = self.version;
        std::thread::Builder::new()
            .name("open-in-window".into())
            .spawn(move || {
                let mut temporary = false;
                let result = entry.read_selected().map(|(doc, msg, private)| {
                    temporary = private;
                    (doc, msg)
                });
                complete(Request::FileLoaded {
                    id,
                    version,
                    temporary,
                    closed: None,
                    result: Box::new(result),
                });
            })?;
        Ok(Some(json!({"type":"openingFile","id":id})))
    }
    pub fn launch(args: impl Iterator<Item = OsString>, started: Instant) -> Self {
        Self::launch_batch(args, started).0
    }

    pub fn launch_batch(
        args: impl Iterator<Item = OsString>,
        started: Instant,
    ) -> (Self, std::collections::VecDeque<PathBuf>) {
        let mut args = args.peekable();
        let measure = args.next_if(|s| s == "--measure-startup").is_some();
        let independent = args
            .next_if(|s| s == "--new-window" || s == "--new")
            .is_some();
        // A Jump List "new window" launches the regular startup preference,
        // including optional recovery. The separate "--new" task stays blank.
        let startup =
            cfg!(any(windows, test)) && args.next_if(|s| s == "--startup-window").is_some();
        let reopen = !startup && args.next_if(|s| s == "--reopen").is_some();
        let mut literal = false;
        let mut seen = std::collections::HashSet::new();
        let mut files = args.filter_map(|arg| {
            if arg.is_empty() {
                return None;
            }
            if !literal && arg == "--" {
                literal = true;
                return None;
            }
            if !literal && arg.to_string_lossy().starts_with('-') {
                return None;
            }
            let path = PathBuf::from(arg);
            seen.insert(path.clone()).then_some(path)
        });
        let incoming = if startup { None } else { files.next() };
        let rest = if startup || measure {
            Default::default()
        } else {
            files.collect()
        };
        let measurement = measure.then_some(Startup {
            started,
            expects_file: incoming.is_some(),
        });
        (
            Self {
                incoming,
                independent,
                reopen,
                #[cfg(not(test))]
                versions: if measure {
                    super::versions::Versions::default()
                } else {
                    super::versions::Versions::local()
                },
                #[cfg(not(test))]
                recent: if measure {
                    super::recents::Recent::default()
                } else {
                    super::recents::Recent::local()
                },
                #[cfg(not(test))]
                drafts: if measure {
                    Drafts::default()
                } else {
                    Drafts::local()
                },
                measurement,
                ..Self::default()
            },
            rest,
        )
    }

    /// No frame was observed. Never publish the deadline as a timing or
    /// close a regular editor, a dirty window or a disarmed measurement.
    pub fn skip_hidden(&mut self) -> Option<Value> {
        let measurement = self.measurement.as_ref()?;
        if !self.ready || self.dirty || measurement.expects_file != self.document.is_some() {
            return None;
        }
        self.measurement = None;
        Some(json!({"skipped":"hidden","loaded":self.document.is_some(),
            "large":self.document.as_ref().is_some_and(Document::is_paged),
            "name":self.document.as_ref().map_or_else(||"未命名.md".to_string(),Document::name)
        }))
    }

    /// Only accept the first double-animation-frame notification that matches
    /// the requested launch. The blank editor can paint before a file arrives.
    pub fn painted(&mut self, loaded: bool, large: bool, name: String) -> Option<Value> {
        let measurement = self.measurement.as_ref()?;
        let elapsed = measurement.started.elapsed();
        if self.dirty || !self.ready || loaded != measurement.expects_file {
            return None;
        }
        match &self.document {
            Some(doc) if loaded && doc.name() == name && doc.is_paged() == large => {}
            None if !loaded && !large => (),
            _ => return None,
        }
        self.measurement = None;
        Some(
            json!({"elapsed_ms":elapsed.as_secs_f64()*1000., "loaded":loaded, "large":large, "name":name}),
        )
    }

    fn recover(
        &mut self,
        choose: impl FnMut(std::time::SystemTime, u64) -> drafts::Decision,
    ) -> Option<Value> {
        match self.drafts.recover_any(choose) {
            Ok(Some(candidate)) => {
                let (document, reply) = match candidate {
                    drafts::Recovered::Text(text) => (
                        None,
                        json!({"type":"opened","recovered":true,"name":"恢复副本.md","size":text.len(),
                        "offset":0,"next":text.len(),"page":0,"paged":false,"large":false,"text":text}),
                    ),
                    drafts::Recovered::Pages(pair) => {
                        let (doc, response) = *pair;
                        (Some(doc), response)
                    }
                };
                self.document = document;
                self.dirty = true;
                self.recovered = true;
                self.document_id += 1;
                self.advance_version();
                Some(reply)
            }
            Ok(None) => None,
            Err(_) => Some(
                json!({"type":"draftNotice","reason":"recovery","message":"无法恢复，原件可能已移动、断开或修改。草稿和原件已保留。"}),
            ),
        }
    }

    pub fn clear_draft(&mut self) -> io::Result<()> {
        self.drafts.clear()
    }

    fn clean(&mut self) {
        self.imported_name = None;
        self.dirty = false;
        self.recovered = false;
        self.cleanup_warning |= self.clear_draft().is_err();
    }

    pub fn take_cleanup_warning(&mut self) -> Option<Value> {
        std::mem::take(&mut self.cleanup_warning).then(|| {
            json!({
                "type":"draftNotice","reason":"cleanup","message":"本机恢复草稿未能清除，下次启动可能再次提示恢复"
            })
        })
    }

    #[cfg(target_os = "macos")]
    pub fn represented_path(&self) -> Option<&std::path::Path> {
        self.document
            .as_ref()
            .filter(|_| !self.recovered && self.imported_name.is_none())
            .map(Document::source_path)
    }

    pub fn document_label(&self) -> Option<String> {
        if self.recovered {
            return Some("恢复副本.md".into());
        }
        self.document
            .as_ref()
            .map(Document::name)
            .or_else(|| self.imported_name.clone())
    }
    pub fn title(&self) -> String {
        let marker = if self.saving {
            "正在保存… "
        } else if self.dirty {
            "• "
        } else {
            ""
        };
        match self.document_label() {
            Some(name) => format!("{marker}{name} — Rillmark"),
            None => format!("{marker}Rillmark"),
        }
    }

    fn saved_location(&self, next: &Document, msg: &mut Value) {
        if self
            .document
            .as_ref()
            .is_none_or(|doc| doc.source_path() != next.source_path())
        {
            msg["pathChanged"] = true.into();
            msg["entryKey"] = self.workspace.file_key(next.source_path()).into();
            self.recent.record(next.source_path(), false);
        }
    }

    fn save(&mut self, text: String, save_as: bool) -> io::Result<Option<Value>> {
        if let Some(doc) = &self.document {
            doc.ensure_editable()?;
        }
        let mut msg = json!({"type":"saved"});
        let name = if let Some(doc) = self.document.as_mut().filter(|_| !save_as) {
            doc.save(text)?;
            doc.name()
        } else {
            let suggested = self.document.as_ref().map_or_else(
                || {
                    if self.recovered {
                        "恢复副本.md".to_owned()
                    } else {
                        self.imported_name
                            .clone()
                            .unwrap_or_else(|| "未命名.md".to_owned())
                    }
                },
                Document::name,
            );
            let Some(path) = dialog().set_file_name(suggested).save_file() else {
                return Ok(Some(json!({"type":"cancelled"})));
            };
            if self.imported_name.is_some() {
                rillmark_native::convert::Output::Gfm.check_target(&path)?;
            }
            let saved = Document::save_as(self.document.as_ref(), &path, text)?;
            self.saved_location(&saved, &mut msg);
            self.document.insert(saved).name()
        };
        if let Some(current) = &self.document {
            current.report_directory_warning(&mut msg);
        }
        self.advance_version();
        self.clean();
        msg["name"] = name.into();
        if let Some(current) = &self.document
            && !self.versions.after_save(self.document_id, current)
        {
            msg["versionWarning"] = true.into();
        }
        Ok(Some(msg))
    }

    pub fn document_id(&self) -> u64 {
        self.document_id
    }

    fn advance_version(&mut self) {
        if let Some((_, token)) = self.searching.take() {
            token.store(true, Ordering::Relaxed);
        }
        self.version += 1;
        self.disk = disk::Monitor::default();
        self.windows = window::Queue::default();
    }

    pub fn saving(&self) -> bool {
        self.saving || self.export.active()
    }

    pub fn finish_window(&mut self, done: window::Done) -> String {
        self.windows.finish(done, self.document_id, self.version)
    }

    #[cfg(test)]
    fn handle(&mut self, req: Request) -> io::Result<Option<Value>> {
        let (tx, rx) = std::sync::mpsc::channel();
        let reply = self.dispatch(req, move |result| tx.send(result).unwrap())?;
        if reply
            .as_ref()
            .is_some_and(|msg| msg["type"] == "openingFile")
        {
            let result = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
            return self.dispatch(result, |_| panic!("unexpected nested operation"));
        }
        Ok(reply)
    }

    fn enumerate(
        job: folder::Job,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        std::thread::Builder::new()
            .name("list-folder".into())
            .spawn(move || {
                complete(Request::FolderListed(Box::new(job.execute())));
            })
            .err()
            .map(|_| folder::failure())
    }

    fn dispatch_inner(
        &mut self,
        req: Request,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> io::Result<Option<Value>> {
        let (document_id, req) = match req {
            Request::Scoped { id, request } => (id, *request),
            req => (self.document_id, req),
        };
        if let Request::ExportShortcuts(data) = req {
            return Ok(Some(self.export_shortcuts(document_id, data)));
        }
        if let Request::RememberSelection(position) = req {
            if document_id == self.document_id
                && self.measurement.is_none()
                && !self.recovered
                && self.imported_name.is_none()
                && let Some(doc) = &self.document
                && self.temporary_document.as_deref() != Some(doc.source_path())
                && position.valid(doc)
            {
                self.position = Some((document_id, position));
            }
            return Ok(None);
        }
        if matches!(
            req,
            Request::LiveSavePages { .. }
                | Request::FinishLiveSave { .. }
                | Request::AbortLiveSave { .. }
                | Request::LiveResult(_)
        ) {
            return Ok(self.live_request(document_id, req, complete));
        }
        // Prefetch is not an edit or a navigation. It can run concurrently
        // with searches, saves and startup probes, including before first paint.
        if matches!(
            req,
            Request::ReadWindow(_)
                | Request::ReadIndex { .. }
                | Request::ReadHeadings { .. }
                | Request::ReadMath { .. }
                | Request::ReadReferences { .. }
                | Request::ReadMetrics { .. }
        ) {
            let (span, channel, scan) = match req {
                Request::ReadWindow(span) => (span, window::Channel::Text, None),
                Request::ReadIndex {
                    span,
                    patches,
                    with_math,
                } => (
                    span,
                    window::Channel::Index,
                    (with_math || !patches.is_empty())
                        .then_some(window::Scan::Index(patches, with_math)),
                ),
                Request::ReadHeadings {
                    span,
                    scanner,
                    patches,
                } => (
                    span,
                    window::Channel::Headings,
                    Some(window::Scan::Headings(scanner, patches)),
                ),
                Request::ReadMath {
                    span,
                    cursor,
                    patches,
                } => (
                    span,
                    window::Channel::Math,
                    Some(window::Scan::Math(cursor, patches)),
                ),
                Request::ReadReferences {
                    span,
                    cursor,
                    patches,
                } => (
                    span,
                    window::Channel::References,
                    Some(window::Scan::References(cursor, patches)),
                ),
                Request::ReadMetrics {
                    span,
                    metrics,
                    lines_only,
                    patches,
                } => (
                    span,
                    window::Channel::Metrics,
                    Some(window::Scan::Metrics(metrics, lines_only, patches)),
                ),
                _ => unreachable!(),
            };
            let query = window::Query {
                span,
                document_id,
                version: self.version,
                channel,
            };
            if document_id != self.document_id {
                return Ok(Some(query.error("文档已更改")));
            }
            return Ok(self
                .windows
                .start(query, self.document.as_ref(), scan, complete));
        }
        if let Request::TrashEntry(action) = req {
            if document_id != self.document_id || self.saving() || self.measurement.is_some() {
                return Ok(Some(folder::trash::error(
                    action.id,
                    "文稿状态已变化，请稍后重试",
                )));
            }
            let current = self.document.as_ref().map(Document::source_path);
            return Ok(Some(self.workspace.trash_entry(action, current)));
        }
        if let Request::CheckDisk { id, bases } = req {
            return Ok(self.check_disk(document_id, id, bases, complete));
        }
        if let Request::DiskChecked(result) = req {
            return Ok(self.disk_checked(result));
        }
        if let Request::PreviewDisk { id, page } = req {
            return Ok(self.preview_disk(document_id, id, page, complete));
        }
        if let Request::DiskPreviewed(result) = req {
            return Ok(self.disk_previewed(*result));
        }
        if let Request::LocalMedia(query) = req {
            let owner = self
                .document
                .as_ref()
                .filter(|_| document_id == self.document_id && !self.recovered)
                .map(Document::source_path);
            return Ok(self.player.fetch(query, self.document_id, owner, complete));
        }
        if let Request::MediaReady(reply) = req {
            return Ok(Some(self.player.accept(self.document_id, *reply)));
        }
        if let Request::MovePicture(command) = req {
            let source = self.document.as_ref().filter(|_| {
                document_id == self.document_id
                    && !self.recovered
                    && !self.saving()
                    && self.measurement.is_none()
            });
            return Ok(Some(self.pictures.perform(source, command)));
        }
        if let Request::FolderVisibility { key, hidden } = req {
            if document_id != self.document_id
                || self.saving()
                || self.converting
                || self.measurement.is_some()
            {
                return Ok(Some(folder::visibility::refused()));
            }
            return Ok(
                match self
                    .workspace
                    .visibility(&key, hidden, folder::visibility::confirm)
                {
                    Ok(Some(job)) => Self::enumerate(job, complete),
                    Ok(None) => Some(json!({"type":"cancelled"})),
                    Err(_) => Some(folder::visibility::refused()),
                },
            );
        }
        // Resolve the parent here. A display name or path from the WebView
        // must never determine which folder gets enumerated.
        if let Request::DocumentFolder = req {
            let Some(parent) = self
                .document
                .as_ref()
                .filter(|_| {
                    document_id == self.document_id
                        && !self.recovered
                        && self.imported_name.is_none()
                        && !self.saving()
                        && !self.converting
                        && self.measurement.is_none()
                })
                .and_then(|doc| doc.source_path().parent())
            else {
                return Ok(Some(json!({"type":"folderError","retain":true,
                    "message":"请在当前本机文稿打开或保存完成后重试"})));
            };
            return Ok(Self::enumerate(
                self.workspace.restore(parent.to_owned()),
                complete,
            ));
        }
        if document_id != self.document_id {
            #[cfg(target_os = "macos")]
            if matches!(req, Request::FinderPictures(_)) {
                return Ok(None);
            }
            if let Request::StreamExport(command) = req {
                return Ok(Some(command.refused("文稿已切换，请重新导出")));
            }
            if let Request::CreateEntry(item) = req {
                return Ok(Some(
                    json!({"type":"entryCreated","id":item.id,"message":"文稿已切换，请重新选择目标目录"}),
                ));
            }
            return Ok(Some(json!({"type":"staleDocument"})));
        }
        #[cfg(target_os = "macos")]
        match req {
            Request::Menu(ref command) if command == "mac-file-info" => {
                return Ok(Some(self.mac_file_info()));
            }
            Request::Menu(ref command) if command == "mac-reveal" => {
                return Ok(self.reveal_current(complete));
            }
            Request::Menu(ref command) if command == "paste-picture-files" => {
                if self.saving() || self.measurement.is_some() {
                    return Ok(Some(finder::error("操作进行中，请稍后再粘贴")));
                }
                return Ok(Some(finder::start(document_id, complete)));
            }
            Request::FinderPictures(reply) => return Ok(Some(reply)),
            _ => {}
        }
        #[cfg(target_os = "macos")]
        if let Request::SystemPhrase(query) = req {
            return Ok(Some(crate::replacement::answer(query, document_id)));
        }
        #[cfg(target_os = "macos")]
        if let Request::CheckGrammar(query) = req {
            return Ok(Some(crate::grammar::answer(query, document_id)));
        }
        #[cfg(target_os = "macos")]
        if let Request::SpellWord(query) = req {
            return Ok(Some(crate::spell::answer(query, document_id)));
        }
        #[cfg(target_os = "macos")]
        if let Request::LookupDefinition(query) = req {
            return Ok(crate::dictionary::dispatch(query, document_id, complete));
        }
        #[cfg(target_os = "macos")]
        if let Request::DefinitionReady(reply) = req {
            return Ok(reply.current(document_id));
        }
        if let Request::DiskAction(action) = req {
            return self.disk_action(action, complete);
        }
        if let Request::DiskCompleted(result) = req {
            return Ok(self.disk_completed(*result));
        }
        if let Request::OpenExternal { url } = req {
            return Ok(super::external::dispatch(url, complete));
        }
        if let Request::ExternalFailed = req {
            return Ok(Some(super::external::failure()));
        }
        if let Request::Versions(op) = req {
            return Ok(self.version_request(document_id, op, complete));
        }
        if let Request::HistoryFinished(done) = req {
            return Ok(self.accept_version(*done));
        }
        if let Request::PdfCopy { plan } = req {
            return Ok(self.pdf_copy(*plan, complete));
        }
        if let Request::PdfCopied { document, message } = req {
            self.converting = false;
            return Ok((document == self.document_id).then(|| conversion::message(message)));
        }
        if let Request::UploadedImage(reply) = req {
            self.uploading = false;
            return Ok(Some(reply));
        }
        if let Request::UploadImage(item) = req {
            use rillmark_native::uploader::failure;
            let id = item.id;
            if self.uploading || self.saving() || self.measurement.is_some() {
                return Ok(Some(failure(id, "请等待上一项任务结束")));
            }
            let started = std::thread::Builder::new()
                .name("image-upload".into())
                .spawn(move || complete(Request::UploadedImage(item.execute())));
            if started.is_err() {
                return Ok(Some(failure(id, "无法启动上传器")));
            }
            self.uploading = true;
            return Ok(None);
        }
        if matches!(
            req,
            Request::ExportLocation(_)
                | Request::ExportHtml { .. }
                | Request::ExportDiagram(_)
                | Request::ExportImage(_)
                | Request::StreamExport(_)
                | Request::ExportWritten(_)
                | Request::ExportDocument { .. }
                | Request::Converted(_)
        ) {
            let source = self
                .document
                .as_ref()
                .filter(|_| !self.recovered)
                .map(Document::source_path);
            self.export.places.enter(self.document_id, source);
        }
        if let Request::ExportLocation(action) = req {
            return Ok(Some(self.export.places.handle(action, complete)));
        }
        if let Request::PandocTool(action) = req {
            let busy = self.converting || self.saving() || self.measurement.is_some();
            return Ok(Some(self.pandoc.handle(action, busy)));
        }
        if matches!(
            req,
            Request::ImportDocument
                | Request::ImportDropped { .. }
                | Request::ExportDocument { .. }
                | Request::Imported { .. }
                | Request::Converted(_)
        ) {
            self.measurement = None;
            return self.conversion(req, complete);
        }
        if let Request::CancelOpen { id } = req {
            if id != self.open_seq {
                return Ok(None);
            }
            self.open_seq += 1;
            self.restore_folder = None;
            self.measurement = None;
            return Ok(Some(json!({"type":"cancelled"})));
        }
        if let Request::DirectoryFound { id, version, path } = req {
            if id != self.open_seq {
                return Ok(None);
            }
            self.open_seq += 1;
            if version != self.version || self.saving() {
                return Ok(Some(json!({"type":"cancelled"})));
            }
            return Ok(Self::enumerate(self.workspace.choose(path), complete)
                .or_else(|| Some(json!({"type":"openingFolder"}))));
        }
        if let Request::FileLoaded {
            id,
            version,
            temporary,
            closed,
            result,
        } = req
        {
            if id != self.open_seq {
                return Ok(None);
            }
            self.open_seq += 1;
            if version != self.version || self.saving() {
                return Ok(Some(json!({"type":"cancelled"})));
            }
            if let Some((seq, folder)) = self.restore_folder.take()
                && seq == id
            {
                let mut info = match *result {
                    Ok((doc, msg)) => self.accept_document(doc, msg, confirm_discard),
                    Err(_) => {
                        json!({"type":"error","message":"未能恢复上次文稿，原文件可能已移动"})
                    }
                };
                if Self::enumerate(self.workspace.restore(folder), complete).is_none() {
                    info["openingFolder"] = true.into();
                }
                return Ok(Some(info));
            }
            let (document, msg) = (*result)?;
            if temporary {
                return Ok(Some(self.accept_open(
                    document,
                    msg,
                    false,
                    confirm_discard,
                )));
            }
            if let Some(ticket) = closed {
                return Ok(Some(self.accept_reopened(
                    document,
                    msg,
                    &ticket,
                    confirm_discard,
                )?));
            }
            return Ok(Some(self.accept_document(document, msg, confirm_discard)));
        }
        if matches!(req, Request::OpenLink { .. })
            && (self.saving()
                || self.converting
                || self.export.active()
                || self.measurement.is_some()
                || !self.ready)
        {
            return Ok(Some(json!({"type":"cancelled"})));
        }
        if matches!(req, Request::ReopenClosed) && (self.saving() || self.converting) {
            return Ok(Some(json!({"type":"cancelled"})));
        }
        if self.export.active()
            && matches!(
                req,
                Request::Open
                    | Request::New
                    | Request::Incoming(_)
                    | Request::Page { .. }
                    | Request::Save { .. }
                    | Request::SaveAs { .. }
                    | Request::SavePages { .. }
                    | Request::OpenEntry { .. }
                    | Request::EntryLoaded { .. }
            )
        {
            return Ok(None);
        }
        // File-changing operations remain locked while a worker copies a
        // snapshot. Commands with a waiting dialog always get a response.
        if self.saving {
            match req {
                Request::CreateEntry(item) => {
                    return Ok(Some(
                        json!({"type":"entryCreated","id":item.id,"message":"请等待保存结束"}),
                    ));
                }
                Request::StreamExport(command) => {
                    return Ok(Some(command.refused("请等待保存结束")));
                }
                Request::CopyImage(item) => return Ok(Some(item.copy(None, |_| None))),
                Request::OpenRecent { folder: true, .. } => return Ok(Some(folder::failure())),
                Request::PagesSaved(_) if self.live.is_some() => return Ok(None),
                #[cfg(target_os = "macos")]
                Request::Menu(command) if self.live.is_some() => {
                    return Ok(Some(json!({"type":"menu","command":command})));
                }
                _ => {}
            }
        }
        if self.saving
            && !(self.live.is_some()
                && matches!(
                    req,
                    Request::DraftPages { .. }
                        | Request::PageDraftDone { .. }
                        | Request::Image { .. }
                        | Request::Recents { .. }
                ))
            && !matches!(
                &req,
                Request::PagesSaved(_)
                    | Request::FindPages { .. }
                    | Request::CancelFindPages { .. }
                    | Request::SearchDone { .. }
                    | Request::ChooseFolder
                    | Request::SearchEntry { .. }
                    | Request::StopEntrySearch
                    | Request::EntryMatches(_)
                    | Request::ListFolder { .. }
                    | Request::WatchFolder(_)
                    | Request::FolderWatched(_)
                    | Request::FolderListed(_)
                    | Request::RevealFailed
                    | Request::RevealEntry { .. }
                    | Request::EntryPath { .. }
                    | Request::RelocateEntry(_)
                    | Request::EntryCreated(_)
                    | Request::OpenEntry { .. }
                    | Request::EntryLoaded { .. }
            )
        {
            return Ok(None);
        }
        // User activity, including an edit followed by Undo, must disarm
        // automatic closing permanently for this process.
        if !matches!(
            &req,
            Request::Ready
                | Request::Image { .. }
                | Request::Dirty { dirty: false }
                | Request::WatchFolder(_)
                | Request::FolderWatched(_)
        ) {
            self.measurement = None;
        }
        let mut allow_folder = matches!(&req, Request::Incoming(_) | Request::Ready);
        let mut from_recent = matches!(&req, Request::OpenRecent { .. } | Request::ReopenClosed);
        let mut closed = None;
        let mut resume = None;
        let mut linked_heading = None;
        let path = match req {
            Request::CancelOpen { .. }
            | Request::DirectoryFound { .. }
            | Request::FileLoaded { .. } => {
                unreachable!("file open route")
            }
            #[cfg(target_os = "macos")]
            Request::Share(_) => unreachable!("sharing handled by native window"),
            Request::LocalMedia(_) | Request::MediaReady(_) => {
                unreachable!("media dispatched earlier")
            }
            Request::MovePicture(_) => unreachable!("picture move handled before saving guards"),
            Request::Scoped { .. } | Request::TrackedWrite { .. } => {
                unreachable!("IPC envelopes cannot nest")
            }
            Request::PandocTool(_)
            | Request::ImportDocument
            | Request::ImportDropped { .. }
            | Request::ExportDocument { .. }
            | Request::PdfCopy { .. }
            | Request::PdfCopied { .. }
            | Request::Imported { .. }
            | Request::Converted(_) => unreachable!("conversion route"),
            Request::OpenExternal { .. } | Request::ExternalFailed => {
                unreachable!("external browser route")
            }
            Request::CheckDisk { .. } | Request::DiskChecked(_) => unreachable!("disk monitor"),
            Request::PreviewDisk { .. } | Request::DiskPreviewed(_) => unreachable!("disk preview"),
            Request::DiskAction(_) | Request::DiskCompleted(_) => unreachable!("disk reload"),
            Request::Versions(_) | Request::HistoryFinished(_) => unreachable!("history route"),
            Request::UploadImage(_) | Request::UploadedImage(_) => {
                unreachable!("upload route")
            }
            Request::LiveSavePages { .. }
            | Request::FinishLiveSave { .. }
            | Request::AbortLiveSave { .. }
            | Request::LiveResult(_) => unreachable!("dedicated save channel"),
            Request::ReadWindow(_)
            | Request::ReadIndex { .. }
            | Request::ReadHeadings { .. }
            | Request::ReadMath { .. }
            | Request::ReadReferences { .. }
            | Request::ReadMetrics { .. }
            | Request::WindowDone(_) => {
                unreachable!("window read route")
            }
            #[cfg(target_os = "macos")]
            Request::FinderPictures(_) => unreachable!("handled before save lock"),
            #[cfg(target_os = "macos")]
            Request::Menu(command) => return Ok(Some(json!({"type":"menu","command":command}))),
            Request::RevealEntry { key } => {
                if self
                    .workspace
                    .reveal(&key, move || complete(Request::RevealFailed))
                    .is_ok()
                {
                    return Ok(None);
                }
                return Ok(Some(json!({"type":"revealError"})));
            }
            Request::RevealFailed => return Ok(Some(json!({"type":"revealError"}))),
            Request::EntryPath { key, id } => return Ok(Some(self.workspace.full_path(&key, id))),
            Request::WindowPin { .. } => unreachable!("window pin route"),
            Request::Fullscreen { .. } => unreachable!("window fullscreen route"),
            Request::SwitchWindow(_) => unreachable!("native window list"),
            Request::NewWindow { key, .. } => {
                let entry = self.window_entry(key.as_deref())?;
                super::new_window::launch(entry, complete)?;
                return Ok(None);
            }
            Request::WindowLaunchFailed => return Ok(Some(json!({"type":"windowError"}))),
            Request::OpenEntry { key } => {
                if self.saving {
                    return Ok(Some(folder::failure()));
                }
                let Ok(job) = self.workspace.open_entry(key) else {
                    return Ok(Some(folder::failure()));
                };
                let version = self.version;
                return Ok(std::thread::Builder::new()
                    .name("open-entry".into())
                    .spawn(move || {
                        complete(Request::EntryLoaded {
                            version,
                            opened: Box::new(job.execute()),
                        });
                    })
                    .err()
                    .map(|_| folder::failure()));
            }
            Request::EntryLoaded { version, opened } => {
                if !self.workspace.current(&opened) || version != self.version {
                    return Ok(None);
                }
                if self.saving {
                    return Ok(Some(folder::failure()));
                }
                let Ok((document, msg)) = opened.result else {
                    return Ok(Some(folder::failure()));
                };
                return Ok(Some(self.accept_open(
                    document,
                    msg,
                    !opened.hidden,
                    confirm_discard,
                )));
            }
            Request::Recents { action, key } => {
                let msg = self
                    .recent
                    .update_in(&action, key.as_deref(), self.workspace.root_path())
                    .unwrap_or_else(|_| json!({"type":"recents","failed":true}));
                return Ok(Some(msg));
            }
            Request::ReopenClosed => {
                let ticket = self.recent.closed(self.current_path())?;
                let path = ticket.path.clone();
                closed = Some(Box::new(ticket));
                path
            }
            Request::RememberSelection(_) => unreachable!("scoped cursor update"),
            #[cfg(target_os = "macos")]
            Request::SystemPhrase(_) => unreachable!("scoped text replacement"),
            #[cfg(target_os = "macos")]
            Request::CheckGrammar(_) => unreachable!("scoped grammar query"),
            #[cfg(target_os = "macos")]
            Request::SpellWord(_) => unreachable!("scoped spelling query"),
            #[cfg(target_os = "macos")]
            Request::LookupDefinition(_) | Request::DefinitionReady(_) => {
                unreachable!("scoped dictionary request")
            }
            Request::OpenRecent { key, folder } => {
                let location = self.recent.target(&key, folder);
                if folder {
                    let Ok(path) = location else {
                        return Ok(Some(folder::failure()));
                    };
                    return Ok(Self::enumerate(self.workspace.restore(path), complete));
                }
                location?
            }
            Request::RelocateEntry(request) => return Ok(Some(self.move_entry(request))),
            Request::TrashEntry(_) => unreachable!("trash has a dedicated response"),
            Request::CreateEntry(request) => {
                let id = request.id;
                let job = match self.workspace.start_create(request) {
                    Ok(job) => job,
                    Err(e) => return Ok(Some(folder::create::failure(id, e))),
                };
                return Ok(std::thread::Builder::new()
                    .name("create-entry".into())
                    .spawn(move || {
                        complete(Request::EntryCreated(Box::new(job.execute())));
                    })
                    .err()
                    .map(|e| folder::create::failure(id, e)));
            }
            Request::EntryCreated(done) => return Ok(Some(self.workspace.finish_create(*done))),
            Request::DocumentFolder => unreachable!("scoped document folder"),
            Request::FolderVisibility { .. } => unreachable!("scoped folder visibility"),
            Request::ChooseFolder => {
                let Some(path) = FileDialog::new().set_title("打开文件夹").pick_folder()
                else {
                    return Ok(Some(json!({"type":"cancelled"})));
                };
                return Ok(Self::enumerate(self.workspace.choose(path), complete));
            }
            Request::SearchEntry {
                id,
                key,
                query,
                sensitive,
                whole,
                regex,
            } => {
                let Ok(job) = self
                    .workspace
                    .search(&key, id, &query, sensitive, whole, regex)
                else {
                    return Ok(Some(folder::search_failure(id)));
                };
                return Ok(std::thread::Builder::new()
                    .name("search-entry".into())
                    .spawn(move || complete(Request::EntryMatches(job.execute())))
                    .err()
                    .map(|_| folder::search_failure(id)));
            }
            Request::StopEntrySearch => {
                self.workspace.stop_search();
                return Ok(None);
            }
            Request::EntryMatches(result) => return Ok(self.workspace.matches(result)),
            Request::WatchFolder(request) => {
                let id = request.id;
                let Ok(probe) = self.workspace.watch(request) else {
                    return Ok(Some(folder::watch::failure(id)));
                };
                return Ok(std::thread::Builder::new()
                    .name("watch-folder".into())
                    .spawn(move || complete(Request::FolderWatched(Box::new(probe.execute()))))
                    .err()
                    .map(|_| self.workspace.watch_failed(id)));
            }
            Request::FolderWatched(result) => {
                let mut msg = self.workspace.finish_watch(*result);
                if msg["entries"].is_array() {
                    let key = self
                        .document
                        .as_ref()
                        .filter(|_| !self.recovered)
                        .and_then(|doc| self.workspace.file_key(doc.source_path()));
                    msg["activeKey"] = key.into();
                }
                return Ok(Some(msg));
            }
            Request::ListFolder { key } => {
                let Ok(job) = self.workspace.list(key) else {
                    return Ok(Some(folder::failure()));
                };
                return Ok(Self::enumerate(job, complete));
            }
            Request::FolderListed(result) => {
                let mut info = self.workspace.accept(*result);
                if let Some(msg) = info.as_mut().filter(|m| m["type"] == "folder") {
                    let key = self
                        .document
                        .as_ref()
                        .filter(|_| !self.recovered)
                        .and_then(|doc| self.workspace.file_key(doc.source_path()));
                    msg["activeKey"] = key.into();
                }
                if info.as_ref().is_some_and(|m| m["root"] == true)
                    && let Some(root) = self.workspace.root_path()
                {
                    self.recent.record(root, true);
                }
                return Ok(info);
            }
            Request::DraftPages { update, ticket } => {
                self.disk.edits += 1;
                let Some(doc) = self
                    .document
                    .as_ref()
                    .filter(|doc| doc.is_paged() && self.dirty)
                else {
                    return Ok(None);
                };
                let version = self.version;
                let result = self.drafts.write_pages(doc, update, move |success| {
                    if !success || ticket.is_some() {
                        complete(Request::PageDraftDone {
                            version,
                            ticket,
                            success,
                        })
                    }
                });
                return Ok(result
                    .err()
                    .and_then(|_| draft_reply::receipt(ticket, false, true)));
            }
            Request::PageDraftDone {
                version,
                ticket,
                success,
            } => {
                if version != self.version || !self.dirty {
                    return Ok(None);
                }
                return Ok(draft_reply::receipt(ticket, success, true));
            }
            Request::Draft { text, ticket } => {
                self.disk.edits += 1;
                if !self.dirty || self.document.as_ref().is_some_and(Document::is_paged) {
                    return Ok(None);
                }
                return Ok(draft_reply::receipt(
                    ticket,
                    self.drafts.write(&text).is_ok(),
                    false,
                ));
            }
            Request::CancelFindPages { id } => {
                if self.searching.as_ref().is_some_and(|(live, _)| *live == id)
                    && let Some((_, token)) = self.searching.take()
                {
                    token.store(true, Ordering::Relaxed);
                }
                return Ok(None);
            }
            Request::FindPages { request } => {
                let id = request.id;
                if self.saving || self.searching.is_some() {
                    return Ok(Some(search_error(id, "正在保存或查找，请稍后重试")));
                }
                let Some(doc) = self.document.as_ref().filter(|doc| doc.is_paged()).cloned() else {
                    return Ok(Some(search_error(id, "当前文档未分页")));
                };
                let version = self.version;
                let token = Arc::new(AtomicBool::new(false));
                let cancelled = token.clone();
                let spawned =
                    std::thread::Builder::new()
                        .name("find-pages".into())
                        .spawn(move || {
                            let result = std::panic::catch_unwind(|| {
                                rillmark_native::scan::find_until(&doc, request, || {
                                    cancelled.load(Ordering::Relaxed)
                                })
                            })
                            .unwrap_or_else(|_| Err(io::Error::other("查找线程中断")))
                            .unwrap_or_else(|e| search_error(id, e));
                            complete(Request::SearchDone {
                                id,
                                version,
                                cancelled,
                                result,
                            });
                        });
                if let Err(error) = spawned {
                    return Ok(Some(search_error(id, error)));
                }
                self.searching = Some((id, token));
                return Ok(None);
            }
            Request::SearchDone {
                id,
                version,
                cancelled,
                result,
            } => {
                if let Some((_, active)) = &self.searching {
                    if !Arc::ptr_eq(active, &cancelled) {
                        return Ok(None);
                    }
                    self.searching = None;
                } else if self.version == version {
                    return Ok(None);
                }
                if self.saving || self.version != version {
                    return Ok(Some(search_error(id, "文档已更改，请重新查找")));
                }
                return Ok(Some(result));
            }
            Request::SavePages {
                as_new,
                page,
                patches,
            } => {
                let doc = self
                    .document
                    .as_ref()
                    .filter(|d| d.is_paged())
                    .ok_or_else(|| io::Error::other("当前文档未分页"))?
                    .clone();
                let copy = self.recovered;
                let target = if as_new || copy {
                    let suggested = if copy {
                        "恢复副本.md".to_string()
                    } else {
                        doc.name()
                    };
                    let Some(path) = dialog().set_file_name(suggested).save_file() else {
                        return Ok(Some(json!({"type":"cancelled"})));
                    };
                    Some(path)
                } else {
                    None
                };
                let mut versions = self.versions.clone();
                std::thread::Builder::new()
                    .name("save-pages".into())
                    .spawn(move || {
                        let result = std::panic::catch_unwind(move || {
                            if copy {
                                let path = target
                                    .as_deref()
                                    .ok_or_else(|| io::Error::other("请为恢复副本选择新文件名"))?;
                                doc.save_recovered_pages(path, page, patches)
                            } else {
                                let (doc, mut reply) =
                                    doc.save_pages(target.as_deref(), page, patches)?;
                                versions.committed(document_id, &doc, &mut reply);
                                Ok((doc, reply))
                            }
                        })
                        .unwrap_or_else(|_| Err(io::Error::other("保存线程中断，请检查磁盘文件")));
                        complete(Request::PagesSaved(Box::new(result)));
                    })?;
                self.saving = true;
                return Ok(None);
            }
            Request::PagesSaved(result) => {
                if !self.saving {
                    return Ok(None);
                }
                self.saving = false;
                let (doc, mut msg) = (*result)?;
                self.advance_version();
                self.document_id += 1;
                self.versions
                    .advance(self.document_id - 1, self.document_id, doc.source_path());
                self.saved_location(&doc, &mut msg);
                self.document = Some(doc);
                self.clean();
                return Ok(Some(msg));
            }
            Request::ExportShortcuts(_) => unreachable!("shortcut export route"),
            Request::ExportLocation(_) => unreachable!("export location route"),
            Request::ExportHtml { html } => {
                return super::export::save_html(html, &mut self.export.places);
            }
            Request::StreamExport(command) => {
                return Ok(self
                    .export
                    .handle(self.document.as_ref(), command, complete));
            }
            Request::ExportWritten(ack) => return Ok(self.export.reply(ack)),
            Request::ExportDiagram(item) => {
                return super::export::save_diagram(item, &mut self.export.places);
            }
            Request::ExportImage(item) => {
                return super::export::save_image(item, &mut self.export.places);
            }
            Request::CopyImage(item) => {
                return Ok(Some(item.copy(self.document.as_ref(), |base| {
                    let dialog = FileDialog::new().set_title("选择图片副本的存放文件夹");
                    if let Some(path) = base {
                        dialog.set_directory(path).pick_folder()
                    } else {
                        dialog.pick_folder()
                    }
                })));
            }
            Request::Image {
                local_path,
                location_id,
                path,
                base,
                site_root,
                entry_key,
            } => {
                if local_path || location_id.is_some() {
                    let doc = self
                        .document
                        .as_ref()
                        .filter(|_| !self.recovered && site_root.is_none());
                    return Ok(Some(crate::picture_location::reply(
                        doc,
                        &path,
                        base,
                        location_id,
                    )));
                }
                let image = self
                    .document
                    .as_ref()
                    .ok_or_else(|| io::Error::other("请先保存文档"))
                    .and_then(|doc| {
                        if let Some(root) = &site_root {
                            let scope = entry_key
                                .as_deref()
                                .map(|key| self.workspace.image_scope(key))
                                .transpose()?;
                            doc.site_image(scope, root, &path)
                        } else {
                            doc.image(&path)
                        }
                    });
                return Ok(Some(match image {
                    Ok(url) => {
                        json!({"type":"image","base":base,"path":path,"url":url,"siteRoot":site_root})
                    }
                    Err(e) => {
                        json!({"type":"image","base":base,"path":path,"url":null,"siteRoot":site_root,"message":e.to_string()})
                    }
                }));
            }
            Request::Save { text } => return self.save(text, false),
            Request::SaveAs { text } => return self.save(text, true),
            Request::Page { offset } => {
                let doc = self
                    .document
                    .as_ref()
                    .ok_or_else(|| io::Error::other("请先打开文档"))?;
                if !doc.is_paged() {
                    return Err(io::Error::other("当前文档未分页"));
                }
                let mut msg = doc.opened(offset)?;
                msg["paged"] = true.into();
                return Ok(Some(msg));
            }
            Request::Dirty { dirty } => {
                self.disk.edits += 1;
                if dirty {
                    self.dirty = true;
                } else {
                    let copy = self.recovered;
                    self.clean();
                    // Reverting all changes removes the journal, but a later
                    // edit of the recovery copy still cannot overwrite source.
                    self.recovered = copy;
                }
                return Ok(None);
            }
            Request::New => {
                self.remember_close();
                self.advance_version();
                self.document_id += 1;
                self.document = None;
                self.clean();
                return Ok(Some(
                    json!({"type":"opened","name":"未命名.md","text":"","large":false,"page":0,"paged":false}),
                ));
            }
            Request::Ready => {
                let first = !self.ready;
                self.ready = true;
                if let Some(entry) = self.initial_entry.take() {
                    return self.open_initial(entry, complete);
                } else if let Some(path) = self.incoming.take() {
                    path
                } else if first
                    && !self.independent
                    && self.measurement.is_none()
                    && !self.dirty
                    && self.document.is_none()
                {
                    if let Some(recovery) = self.recover(drafts::prompt) {
                        return Ok(Some(recovery));
                    }
                    let restore = self.recent.restore(self.reopen);
                    match (restore.file, restore.folder) {
                        (None, None) => return Ok(None),
                        (None, Some(folder)) => {
                            return Ok(Self::enumerate(self.workspace.restore(folder), complete)
                                .or_else(|| Some(json!({"type":"openingFolder"}))));
                        }
                        (Some(file), folder) => {
                            from_recent = true;
                            allow_folder = false;
                            resume = restore.resume;
                            self.restore_folder = folder.map(|f| (self.open_seq + 1, f));
                            file
                        }
                    }
                } else {
                    return Ok(None);
                }
            }
            Request::Incoming(path) if !self.ready => {
                self.incoming = Some(path);
                return Ok(None);
            }
            Request::Incoming(path) => path,
            Request::OpenLink { destination } => {
                let origin = self.current_path().filter(|p| {
                    !self.recovered
                        && self.imported_name.is_none()
                        && self.temporary_document.as_deref() != Some(*p)
                });
                let Some((path, fragment)) = crate::document_link::request(
                    &destination,
                    origin,
                    crate::document_link::prompt,
                )?
                else {
                    return Ok(Some(json!({"type":"cancelled"})));
                };
                if self.current_path() == Some(path.as_path()) {
                    return Ok(Some(json!({"type":"linkedHeading","fragment":fragment})));
                }
                linked_heading = Some(fragment);
                path
            }
            Request::Open => {
                let Some(path) = dialog().pick_file() else {
                    return Ok(Some(json!({"type":"cancelled"})));
                };
                path
            }
            Request::Print
            | Request::Close
            | Request::Quit
            | Request::CloseReply { .. }
            | Request::ProbeHidden
            | Request::ProbeFailed
            | Request::Painted { .. } => {
                return Ok(None);
            }
        };
        // Even a tiny path can block inside open(2) on network volumes or
        // while the operating system resolves access. Never wait on AppKit.
        self.open_seq += 1;
        let id = self.open_seq;
        let version = self.version;
        std::thread::Builder::new()
            .name("open-document".into())
            .spawn(move || {
                if allow_folder && path.is_dir() {
                    let path = std::path::absolute(&path).unwrap_or(path);
                    return complete(Request::DirectoryFound { id, version, path });
                }
                let read = || {
                    if linked_heading.is_some() {
                        crate::document_link::verify(&path)?;
                    }
                    if from_recent && path.canonicalize()? != path {
                        return Err(io::Error::other("原路径已更新，请重新选择文稿"));
                    }
                    Document::open(&path)
                };
                let result = read().and_then(|doc| {
                    let mut msg = match (&closed, &resume) {
                        (Some(ticket), _) => ticket.opened(&doc)?,
                        // Startup follows the configured recent path. Reuse
                        // the bounded position reader without popping a
                        // different window's close ticket or bypassing folder
                        // restoration. Ordinary opens still begin at page 0.
                        (None, Some(ticket)) if ticket.path == doc.source_path() => {
                            let mut msg = ticket.opened(&doc)?;
                            msg["reopened"] = true.into();
                            msg
                        }
                        _ => doc.opened(0)?,
                    };
                    if let Some(fragment) = linked_heading {
                        msg["linkedHeading"] = fragment.into();
                    }
                    Ok((doc, msg))
                });
                complete(Request::FileLoaded {
                    id,
                    version,
                    temporary: false,
                    closed,
                    result: Box::new(result),
                });
            })?;
        Ok(Some(json!({"type":"openingFile","id":id})))
    }

    fn accept_document(
        &mut self,
        next: Document,
        msg: Value,
        confirm: impl FnOnce() -> bool,
    ) -> Value {
        // A reload is not a new user selection. In particular it must not
        // turn a temporary hidden entry into a future startup document.
        let record = msg["reloaded"] != true;
        self.accept_open(next, msg, record, confirm)
    }

    fn accept_open(
        &mut self,
        next: Document,
        msg: Value,
        record: bool,
        confirm: impl FnOnce() -> bool,
    ) -> Value {
        if !can_discard(self.dirty, confirm) {
            return json!({"type":"cancelled"});
        }
        if msg["reloaded"] != true {
            if self.current_path() != Some(next.source_path()) {
                self.remember_close();
            }
            self.temporary_document = (!record).then(|| next.source_path().to_owned());
        }
        if record {
            self.recent.record(next.source_path(), false);
        }
        self.publish_open(next, msg)
    }

    fn publish_open(&mut self, next: Document, mut msg: Value) -> Value {
        self.advance_version();
        self.document_id += 1;
        if let Some(key) = self.workspace.file_key(next.source_path()) {
            msg["entryKey"] = key.into();
        }
        self.document = Some(next);
        self.clean();
        msg
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordinary_text_export_replies_to_busy_and_stale_requests_by_id() {
        let mut session = Session {
            saving: true,
            dirty: true,
            document_id: 6,
            ..Default::default()
        };
        for (id, note) in [(5, "文稿已切换"), (6, "请等待保存结束")] {
            let data = json!({
                "op":"streamExport", "action":"text", "text":"", "documentId":id, "id":17,
            });
            let request = crate::decode_ipc(&data.to_string()).unwrap();
            let result = session.handle(request).unwrap().unwrap();
            assert_eq!(result["type"], "streamExport");
            assert_eq!(result["id"], 17);
            assert!(result["message"].as_str().unwrap().contains(note));
            assert!(session.dirty && session.saving && !session.export.active());
        }
    }

    #[test]
    fn uploads_are_serial_scoped_and_never_contain_commands_or_disk_paths() {
        let mut session = Session {
            uploading: true,
            dirty: true,
            document_id: 9,
            ..Default::default()
        };
        let request =
            crate::decode_ipc(r#"{"op":"uploadImage","id":19,"check":true,"documentId":9}"#)
                .unwrap();
        let busy = session.handle(request).unwrap().unwrap();
        assert_eq!(busy["type"], "uploadedImage");
        assert_eq!(busy["id"], 19);
        assert!(busy["message"].is_string());
        for bad in [
            r#"{"op":"uploadImage","id":1,"path":"file"}"#,
            r#"{"op":"uploadImage","id":2,"command":"run"}"#,
            r#"{"op":"uploadedImage","url":"file"}"#,
        ] {
            assert!(crate::decode_ipc(bad).is_err())
        }
        let request =
            crate::decode_ipc(r#"{"op":"uploadImage","id":20,"check":true,"documentId":8}"#)
                .unwrap();
        assert_eq!(
            session.handle(request).unwrap().unwrap()["type"],
            "staleDocument"
        );
        session
            .handle(Request::UploadedImage(
                json!({"type":"uploadedImage","id":1}),
            ))
            .unwrap();
        assert!(!session.uploading && session.dirty);
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn local_definition_never_accepts_an_external_reply_or_stale_selection() {
        let mut session = Session::default();
        let request = |id| {
            let message = json!({
                "op":"lookupDefinition","serial":23,"documentId":id,"term":"private/file"
            });
            crate::decode_ipc(&message.to_string()).unwrap()
        };
        assert!(!format!("{:?}", request(0)).contains("private"));
        assert_eq!(
            session.handle(request(2)).unwrap().unwrap()["type"],
            "staleDocument"
        );
        assert_eq!(
            session.handle(request(0)).unwrap().unwrap(),
            json!({"type":"definition","serial":23,"documentId":0,"status":"invalid","text":""})
        );
        assert!(crate::decode_ipc(r#"{"op":"definitionReady","documentId":0}"#).is_err());
        assert!(!session.dirty);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn spelling_requests_never_ignore_document_identity_or_echo_text() {
        let mut session = Session::default();
        let request = |id| {
            let message = json!({
                "op":"spellWord","serial":17,"documentId":id,"word":"two words","lang":"auto"
            });
            crate::decode_ipc(&message.to_string()).unwrap()
        };
        assert!(!format!("{:?}", request(0)).contains("two words"));
        assert_eq!(
            session.handle(request(3)).unwrap().unwrap()["type"],
            "staleDocument"
        );
        let result = session.handle(request(0)).unwrap().unwrap();
        assert_eq!(
            result,
            json!({"type":"spellWord","serial":17,"documentId":0,"status":"invalid","suggestions":[]})
        );
        assert!(!session.dirty);
    }

    #[test]
    fn local_media_round_trip_rejects_stale_documents_and_pending_chunks() {
        let root = tempfile::tempdir().unwrap();
        let name = root.path().join("文稿.md");
        std::fs::write(&name, "<audio src=\"静 音.wav\"></audio>").unwrap();
        let mut bytes = b"RIFF1234WAVE".to_vec();
        bytes.resize(256 * 1024 + 12, 0);
        std::fs::write(root.path().join("静 音.wav"), bytes).unwrap();
        let mut s = Session::default();
        s.accept_document(Document::open(&name).unwrap(), json!({}), || true);
        let open = || {
            crate::decode_ipc(
                r#"{"op":"localMedia","id":9,"documentId":1,"offset":0,"path":"静%20音.wav"}"#,
            )
            .unwrap()
        };
        let send = |s: &mut Session, request| {
            let (tx, rx) = std::sync::mpsc::channel();
            assert!(
                s.dispatch(request, move |result| tx.send(result).unwrap())
                    .unwrap()
                    .is_none()
            );
            rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap()
        };
        let first = send(&mut s, open());
        let row = s.handle(first).unwrap().unwrap();
        assert_eq!(row["type"], "mediaData");
        assert_eq!(row["id"], 9);
        assert_eq!(row["mime"], "audio/wav");
        assert_eq!(row["offset"], 0);
        assert_eq!(row["size"], 256 * 1024 + 12);
        assert!(
            row["data"]
                .as_str()
                .unwrap()
                .starts_with("UklGRjEyMzRXQVZF")
        );
        let next =
            crate::decode_ipc(r#"{"op":"localMedia","id":9,"documentId":1,"offset":262144}"#)
                .unwrap();
        let pending = send(&mut s, next);
        s.accept_document(Document::open(&name).unwrap(), json!({}), || true);
        for request in [pending, open()] {
            let error = s.handle(request).unwrap().unwrap();
            assert_eq!(error["id"], 9);
            assert!(error["message"].is_string());
            assert!(error.get("data").is_none());
        }
    }

    #[test]
    fn explicit_image_conversion_returns_paths_only_for_the_current_manuscript() {
        let dir = tempfile::tempdir().unwrap();
        let name = dir.path().join("本稿.md");
        std::fs::write(&name, "").unwrap();
        std::fs::write(dir.path().join("a.gif"), b"GIF89a").unwrap();
        let mut s = Session::default();
        s.accept_document(Document::open(&name).unwrap(), json!({}), || true);
        let request = |id| {
            crate::decode_ipc(
                &json!({"op":"image","documentId":id,"locationId":7,"path":"./a.gif"}).to_string(),
            )
            .unwrap()
        };
        let item = s.handle(request(1)).unwrap().unwrap();
        assert_eq!(item["type"], "pictureLocation");
        assert_eq!(item["relative"], "./a.gif");
        let path = item["absolute"].as_str().unwrap();
        let load = crate::decode_ipc(
            &json!({"op":"image","documentId":1,"path":path,"localPath":true,"base":2}).to_string(),
        )
        .unwrap();
        let data = s.handle(load).unwrap().unwrap();
        assert!(data["url"].as_str().unwrap().starts_with("data:image/gif;"));
        assert!(data.get("absolute").is_none());
        s.recovered = true;
        assert!(s.handle(request(1)).unwrap().unwrap()["absolute"].is_null());
        assert!(
            s.handle(request(0))
                .unwrap()
                .is_none_or(|row| row["absolute"].is_null())
        );
    }
    #[test]
    fn image_site_scope_expires_when_folder_selection_changes() {
        let tmp = tempfile::tempdir().unwrap();
        let pages = tmp.path().join("页");
        std::fs::create_dir(&pages).unwrap();
        let name = pages.join("页面.md");
        std::fs::write(&name, "").unwrap();
        std::fs::write(tmp.path().join("图.gif"), b"GIF89a").unwrap();
        let mut session = Session::default();
        let doc = Document::open(&name).unwrap();
        session.accept_document(doc, json!({}), || true);
        let list = session.workspace.choose(tmp.path().to_owned()).execute();
        let root = session.workspace.accept(list).unwrap();
        let key = root["entries"][0]["key"].as_str().unwrap();
        let list = session.workspace.list(key.into()).unwrap().execute();
        let children = session.workspace.accept(list).unwrap();
        let request = || {
            super::super::decode_ipc(
                &json!({
                    "op":"image","documentId":1,"path":"/图.gif","siteRoot":"..",
                    "entryKey":children["entries"][0]["key"]
                })
                .to_string(),
            )
            .unwrap()
        };
        let first = session.handle(request()).unwrap().unwrap();
        assert!(first["url"].as_str().unwrap().starts_with("data:image/gif"));
        assert_eq!(first["siteRoot"], "..");
        let _ = session.workspace.choose(pages);
        assert!(session.handle(request()).unwrap().unwrap()["url"].is_null());
    }

    #[test]
    fn stale_renderer_messages_never_overwrite_another_document() {
        let dir = tempfile::tempdir().unwrap();
        let mut session = Session::default();
        for (i, body) in ["A", "B"].into_iter().enumerate() {
            let sub = dir.path().join(i.to_string());
            std::fs::create_dir(&sub).unwrap();
            let path = sub.join("同名.md");
            std::fs::write(&path, body).unwrap();
            let doc = Document::open(&path).unwrap();
            let opened = doc.opened(0).unwrap();
            session.accept_document(doc, opened, || true);
            assert_eq!(session.document_id(), i as u64 + 1);
        }
        let b = dir.path().join("1/同名.md");
        for op in ["save", "saveAs", "new", "dirty", "draft", "open"] {
            let req = super::super::decode_ipc(
                &json!({"op":op,"text":"旧正文","dirty":true,"documentId":1}).to_string(),
            )
            .unwrap();
            assert_eq!(
                session.handle(req).unwrap().unwrap()["type"],
                "staleDocument"
            );
            assert!(!session.dirty);
            assert_eq!(std::fs::read_to_string(&b).unwrap(), "B");
        }
        for text in ["修改", "二次修改"] {
            let req = super::super::decode_ipc(
                &json!({"op":"save","text":text,"documentId":2}).to_string(),
            )
            .unwrap();
            assert_eq!(session.handle(req).unwrap().unwrap()["type"], "saved");
            assert_eq!(std::fs::read_to_string(&b).unwrap(), text);
        }
        assert!(
            super::super::decode_ipc(r#"{"op":"scoped","id":2,"request":{"op":"new"}}"#).is_err()
        );
        let blank = session
            .handle(super::super::decode_ipc(r#"{"op":"new","documentId":2}"#).unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(blank["text"], "");
        assert_eq!(session.document_id(), 3);
    }

    #[test]
    fn local_versions_follow_successful_saves_not_in_flight_edits_or_rejected_writes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("初稿.md");
        std::fs::write(&path, "第一版").unwrap();
        let mut session = Session {
            incoming: Some(path.clone()),
            versions: crate::versions::Versions::at(dir.path()),
            ..Session::default()
        };
        session.handle(Request::Ready).unwrap();
        let req = |name: &str, revision: Option<&str>| {
            serde_json::from_value(
                json!({"op":"versions","id":4,"action":name,"revision":revision}),
            )
            .unwrap()
        };
        let start = session.handle(req("enable", None)).unwrap().unwrap();
        assert_eq!(start["rows"].as_array().unwrap().len(), 1);
        for text in ["第二版", "第三版"] {
            session.handle(Request::Save { text: text.into() }).unwrap();
        }
        std::fs::write(&path, "外部修改").unwrap();
        assert!(
            session
                .handle(Request::Save {
                    text: "第四版".into()
                })
                .is_err()
        );
        let list = session.handle(req("list", None)).unwrap().unwrap();
        assert_eq!(list["rows"].as_array().unwrap().len(), 3);
        let preview = session
            .handle(req("read", list["rows"][1]["id"].as_str()))
            .unwrap()
            .unwrap();
        assert_eq!(preview["text"], "第二版");
        assert_eq!(std::fs::read_to_string(path).unwrap(), "外部修改");
        assert_eq!(
            session.document.as_ref().unwrap().saved_text(),
            Some("第三版")
        );
    }
    #[test]
    fn save_as_matches_by_location_and_rebinds_only_to_known_workspace_keys() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let other = tempfile::tempdir().unwrap();
        let old = root.join("A/x.md");
        let new = root.join("B/x.md");
        for path in [&old, &new] {
            std::fs::create_dir(path.parent().unwrap()).unwrap();
            std::fs::write(path, "初稿").unwrap();
        }
        let mut s = Session {
            document: Some(Document::open(&old).unwrap()),
            ..Session::default()
        };
        let scan = s.workspace.choose(root).execute();
        let dirs = s.workspace.accept(scan).unwrap();
        let mut keys = Vec::new();
        for dir in dirs["entries"].as_array().unwrap() {
            let sub = s
                .workspace
                .list(dir["key"].as_str().unwrap().into())
                .unwrap()
                .execute();
            keys.push(s.workspace.accept(sub).unwrap()["entries"][0]["key"].clone());
        }
        let mut msg = json!({});
        s.saved_location(s.document.as_ref().unwrap(), &mut msg);
        assert!(msg["pathChanged"].is_null());
        let saved = Document::save_as(s.document.as_ref(), &new, "新稿".into()).unwrap();
        s.saved_location(&saved, &mut msg);
        assert_eq!(msg["pathChanged"], true);
        assert_eq!(msg["entryKey"], keys[1]);
        let outside =
            Document::save_as(Some(&saved), &other.path().join("x.md"), "副本".into()).unwrap();
        s.saved_location(&outside, &mut msg);
        assert!(msg["entryKey"].is_null());
        assert_eq!(std::fs::read_to_string(&old).unwrap(), "初稿");
    }
    #[test]
    fn startup_restores_both_without_overriding_files_new_windows_or_missing_sources() {
        let d = tempfile::tempdir().unwrap();
        let folder = d.path().canonicalize().unwrap();
        let last = folder.join("最近.md");
        let picked = folder.join("指定.md");
        std::fs::write(&last, "上次").unwrap();
        std::fs::write(&picked, "本次").unwrap();
        let history = || crate::recents::Recent::at(d.path());
        let mut h = history();
        h.record(&folder, true);
        h.record(&last, false);
        h.update("startupBoth", None).unwrap();
        let launch = |args: Vec<OsString>| {
            let mut s = Session::launch(args.into_iter(), Instant::now());
            s.recent = history();
            s
        };
        for flag in ["--new", "--new-window", "--measure-startup"] {
            let mut blank = launch(vec![flag.into()]);
            assert!(blank.handle(Request::Ready).unwrap().is_none());
        }
        let startup = vec!["--startup-window".into(), picked.clone().into_os_string()];
        let mut explicit = launch(vec!["--reopen".into(), picked.into_os_string()]);
        let msg = explicit.handle(Request::Ready).unwrap().unwrap();
        assert_eq!(msg["text"], "本次");
        assert!(msg["openingFolder"].is_null());
        h.record(&last, false);
        for (present, args, remove) in [
            (true, startup, false),
            (true, vec![], true),
            (false, vec![], false),
        ] {
            let mut s = launch(args);
            assert!(s.incoming.is_none() && !s.independent && !s.reopen);
            let (tx, rx) = std::sync::mpsc::channel();
            let start = s
                .dispatch(Request::Ready, move |r| tx.send(r).unwrap())
                .unwrap()
                .unwrap();
            assert_eq!(start["type"], "openingFile");
            let (send, rx2) = std::sync::mpsc::channel();
            let reply = s
                .dispatch(rx.recv().unwrap(), move |r| send.send(r).unwrap())
                .unwrap()
                .unwrap();
            assert_eq!(reply["openingFolder"], true);
            assert_eq!(reply["type"], if present { "opened" } else { "error" });
            let tree = s.handle(rx2.recv().unwrap()).unwrap().unwrap();
            assert_eq!(tree["root"], true);
            if present {
                assert_eq!(reply["text"], "上次");
                let row = tree["entries"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|v| v["name"] == "最近.md")
                    .unwrap();
                assert_eq!(tree["activeKey"], row["key"]);
            } else {
                assert!(tree["activeKey"].is_null());
            }
            assert!(s.handle(Request::Ready).unwrap().is_none());
            if remove {
                std::fs::remove_file(&last).unwrap()
            }
        }
    }
    #[test]
    fn directory_argument_and_os_folder_launch_preserve_the_active_document() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().join("中文 目录");
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(dir.join("第一.md"), "第一").unwrap();
        let mut s = Session::launch([dir.clone().into_os_string()].into_iter(), Instant::now());
        let step = |s: &mut Session, req| {
            let (tx, rx) = std::sync::mpsc::channel();
            let reply = s
                .dispatch(req, move |r| tx.send(r).unwrap())
                .unwrap()
                .unwrap();
            (
                reply,
                rx.recv_timeout(std::time::Duration::from_secs(3)).unwrap(),
            )
        };
        let (initial, found) = step(&mut s, Request::Ready);
        assert_eq!(initial["type"], "openingFile");
        let (transition, listed) = step(&mut s, found);
        assert_eq!(transition["type"], "openingFolder");
        let msg = s.handle(listed).unwrap().unwrap();
        assert_eq!(msg["name"], "中文 目录");
        assert_eq!(msg["entries"][0]["name"], "第一.md");
        assert!(s.document.is_none());
        s.handle(Request::Incoming(dir.join("第一.md"))).unwrap();
        s.dirty = true;
        let (opening, late) = step(&mut s, Request::Incoming(dir.clone()));
        s.handle(Request::CancelOpen {
            id: opening["id"].as_u64().unwrap(),
        })
        .unwrap();
        assert!(s.handle(late).unwrap().is_none());
        let (_, found) = step(&mut s, Request::Incoming(dir));
        let (_, listed) = step(&mut s, found);
        s.handle(listed).unwrap();
        assert!(s.dirty);
        assert_eq!(s.document.as_ref().unwrap().name(), "第一.md");
    }
    #[test]
    fn document_folder_uses_current_document_without_resetting_edits() {
        let tmp = tempfile::tempdir().unwrap();
        let parent = tmp.path().join("我的 笔记");
        std::fs::create_dir(&parent).unwrap();
        let path = parent.join("甲.md");
        std::fs::write(&path, "原文").unwrap();
        std::fs::write(parent.join(".隐藏.md"), "").unwrap();
        std::fs::write(parent.join("插图.jpg"), "").unwrap();
        std::fs::write(tmp.path().join("外部.md"), "").unwrap();
        let mut editor = Session {
            recent: crate::recents::Recent::at(tmp.path()),
            document: Some(Document::open(&path).unwrap()),
            document_id: 19,
            dirty: true,
            ..Session::default()
        };
        assert!(editor.workspace.root_path().is_none());
        let request =
            crate::decode_ipc(r#"{"op":"documentFolder","documentId":19,"path":"/"}"#).unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        assert!(
            editor
                .dispatch(request, move |event| tx.send(event).unwrap())
                .unwrap()
                .is_none()
        );
        let reply = editor
            .handle(rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(reply["name"], "我的 笔记");
        assert_eq!(reply["entries"].as_array().unwrap().len(), 1);
        assert_eq!(reply["entries"][0]["name"], "甲.md");
        assert!(reply["activeKey"].is_string());
        assert_eq!(reply["activeKey"], reply["entries"][0]["key"]);
        assert!(editor.dirty);
        assert_eq!(editor.document_id, 19);
        assert_eq!(editor.document.as_ref().unwrap().saved_text(), Some("原文"));
    }
    #[test]
    fn document_folder_refuses_stale_unbound_recovery_and_busy_requests_without_resetting_keys() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("本机.md");
        std::fs::write(&path, "").unwrap();
        let mut editor = Session {
            document_id: 3,
            ..Session::default()
        };
        let job = editor.workspace.choose(tmp.path().to_owned()).execute();
        let previous = editor.workspace.accept(job).unwrap();
        let reject = |editor: &mut Session, id: u64| {
            let req =
                crate::decode_ipc(&json!({"op":"documentFolder","documentId":id}).to_string())
                    .unwrap();
            let reply = editor.handle(req).unwrap().unwrap();
            assert_eq!(reply["type"], "folderError");
            assert_eq!(reply["retain"], true);
            assert!(
                editor
                    .workspace
                    .list(previous["key"].as_str().unwrap().to_owned())
                    .is_ok()
            );
        };
        reject(&mut editor, 3);
        editor.document = Some(Document::open(&path).unwrap());
        reject(&mut editor, 2);
        editor.recovered = true;
        reject(&mut editor, 3);
        editor.recovered = false;
        editor.imported_name = Some("导入.md".into());
        reject(&mut editor, 3);
        editor.imported_name = None;
        editor.saving = true;
        reject(&mut editor, 3);
    }

    #[test]
    fn temporary_hidden_folder_entries_are_not_persisted_or_reopened_at_startup() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().join("笔记");
        std::fs::create_dir_all(dir.join(".临时")).unwrap();
        let visible = dir.join("公开.md");
        let hidden = dir.join(".临时/正文.md");
        std::fs::write(&visible, "公开").unwrap();
        std::fs::write(&hidden, "私人").unwrap();
        let mut s = Session {
            recent: crate::recents::Recent::at(temp.path()),
            ..Session::default()
        };
        s.recent.update("startupBoth", None).unwrap();
        let first = s.workspace.choose(dir).execute();
        let key = s.workspace.accept(first).unwrap()["key"]
            .as_str()
            .unwrap()
            .to_owned();
        let second = s
            .workspace
            .visibility(&key, true, |_| true)
            .unwrap()
            .unwrap()
            .execute();
        let shown = s.workspace.accept(second).unwrap();
        let sub = s
            .workspace
            .list(shown["entries"][0]["key"].as_str().unwrap().into())
            .unwrap()
            .execute();
        let sub = s.workspace.accept(sub).unwrap();
        for row in [&shown["entries"][1], &sub["entries"][0]] {
            let key = row["key"].as_str().unwrap().to_string();
            let selected = s.window_entry(Some(&key)).unwrap().unwrap();
            let private = row["name"] == "正文.md";
            assert_eq!(selected.file().is_err(), private);
            let mut sibling = Session::child(Some(selected));
            sibling.recent = crate::recents::Recent::at(temp.path());
            let child = sibling.handle(Request::Ready).unwrap().unwrap();
            assert_eq!(child["name"], row["name"]);
            assert!(child["entryKey"].is_null());
            assert!(sibling.workspace.root_path().is_none());
            assert_eq!(sibling.temporary_document.is_some(), private);
            assert!(sibling.handle(Request::Ready).unwrap().is_none());
            let opened = s.workspace.open_entry(key.clone()).unwrap().execute();
            let info = s
                .handle(Request::EntryLoaded {
                    version: s.version,
                    opened: Box::new(opened),
                })
                .unwrap()
                .unwrap();
            assert_eq!(info["entryKey"], key);
        }
        assert_eq!(s.document.as_ref().unwrap().saved_text(), Some("私人"));
        s.accept_document(
            Document::open(&hidden).unwrap(),
            json!({"reloaded":true}),
            || true,
        );
        let rows = s.recent.update("list", None).unwrap();
        assert_eq!(rows["rows"].as_array().unwrap().len(), 1);
        let visible = visible.canonicalize().unwrap();
        for reopen in [false, true] {
            assert_eq!(s.recent.restore(reopen).file.as_ref(), Some(&visible));
        }
    }

    #[test]
    fn recents_follow_accepted_documents_and_folders_only() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("local.md");
        std::fs::write(&path, "world").unwrap();
        let mut editor = Session {
            ready: true,
            recent: crate::recents::Recent::at(dir.path()),
            ..Session::default()
        };
        let show = |editor: &mut Session| {
            editor
                .handle(Request::Recents {
                    action: "list".into(),
                    key: None,
                })
                .unwrap()
                .unwrap()
        };
        assert!(
            editor
                .handle(Request::Incoming(dir.path().join("missing.md")))
                .is_err()
        );
        assert_eq!(show(&mut editor)["rows"], json!([]));
        editor.handle(Request::Incoming(path)).unwrap();
        let job = editor.workspace.choose(dir.path().into()).execute();
        editor.handle(Request::FolderListed(Box::new(job))).unwrap();
        let rows = show(&mut editor);
        assert_eq!(rows["rows"][0]["folder"], true);
        let doc = &rows["rows"][1];
        assert_eq!(doc["name"], "local.md");
        editor.handle(Request::New).unwrap();
        let opened = editor
            .handle(Request::OpenRecent {
                key: doc["key"].as_str().unwrap().into(),
                folder: false,
            })
            .unwrap()
            .unwrap();
        assert_eq!(opened["text"], "world");
    }

    #[test]
    fn additional_windows_skip_recovery_and_have_their_own_draft_and_document() {
        let mut first = Session {
            dirty: true,
            ..Session::default()
        };
        let mut other =
            Session::launch([OsString::from("--new-window")].into_iter(), Instant::now());
        assert!(other.independent && other.incoming.is_none());
        assert!(other.handle(Request::Ready).unwrap().is_none());
        assert!(
            first
                .handle(Request::NewWindow {
                    tab: false,
                    key: Some("../../note.md".into())
                })
                .is_err()
        );
        assert!(first.dirty && !other.dirty);
        assert_eq!(other.document_id(), 0);
    }
    #[test]
    fn slow_opens_cancel_out_of_order_and_leave_the_current_buffer_intact() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.md");
        std::fs::write(&path, "opened").unwrap();
        let mut session = Session {
            ready: true,
            dirty: true,
            ..Session::default()
        };
        let begin = |session: &mut Session| {
            let (tx, rx) = std::sync::mpsc::channel();
            let reply = session
                .dispatch(Request::Incoming(path.clone()), move |r| {
                    tx.send(r).unwrap()
                })
                .unwrap()
                .unwrap();
            assert_eq!(reply["type"], "openingFile");
            (
                reply["id"].as_u64().unwrap(),
                rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap(),
            )
        };
        let (first, a) = begin(&mut session);
        let (second, b) = begin(&mut session);
        assert!(
            session
                .handle(Request::CancelOpen { id: first })
                .unwrap()
                .is_none()
        );
        assert!(session.handle(a).unwrap().is_none());
        assert_eq!(
            session
                .handle(Request::CancelOpen { id: second })
                .unwrap()
                .unwrap()["type"],
            "cancelled"
        );
        assert!(session.handle(b).unwrap().is_none());
        assert!(session.dirty && session.document.is_none());
        session.dirty = false;
        let (_, stale) = begin(&mut session);
        session.handle(Request::New).unwrap();
        assert_eq!(session.handle(stale).unwrap().unwrap()["type"], "cancelled");
        assert!(session.document.is_none());
    }

    #[test]
    fn launch_batch_preserves_literal_names_and_independent_sessions() {
        let dir = tempfile::tempdir().unwrap();
        let first = dir.path().join("第一 稿.md");
        let other = dir.path().join("第二&稿.md");
        for (path, text) in [(&first, "甲"), (&other, "乙")] {
            std::fs::write(path, text).unwrap();
        }
        let files = [
            OsString::from("--new"),
            first.clone().into_os_string(),
            first.clone().into_os_string(),
            other.clone().into_os_string(),
            "--".into(),
            "-文件.md".into(),
            "--reopen".into(),
        ];
        let (mut initial, mut queue) = Session::launch_batch(files.into_iter(), Instant::now());
        assert!(initial.independent);
        assert_eq!(queue.len(), 3);
        assert_eq!(queue.front(), Some(&other));
        let mut sibling = Session::launch(
            [
                "--new-window".into(),
                "--".into(),
                queue.pop_front().unwrap().into_os_string(),
            ]
            .into_iter(),
            Instant::now(),
        );
        assert_eq!(
            initial.handle(Request::Ready).unwrap().unwrap()["text"],
            "甲"
        );
        initial.handle(Request::Dirty { dirty: true }).unwrap();
        assert_eq!(
            sibling.handle(Request::Ready).unwrap().unwrap()["text"],
            "乙"
        );
        assert_eq!(
            initial.current_path(),
            Some(first.canonicalize().unwrap().as_path())
        );
        assert!(initial.dirty && !sibling.dirty);
        assert_eq!(queue[0], PathBuf::from("-文件.md"));
        assert_eq!(queue[1], PathBuf::from("--reopen"));
    }
    #[test]
    fn diagnostic_and_task_startup_do_not_fan_out_windows() {
        for flag in ["--measure-startup", "--startup-window"] {
            let (session, queue) = Session::launch_batch(
                [flag, "first.md", "second.md"]
                    .into_iter()
                    .map(OsString::from),
                Instant::now(),
            );
            assert!(queue.is_empty());
            assert_eq!(session.incoming.is_some(), flag == "--measure-startup");
        }
    }
    #[test]
    fn launch_waits_for_the_editor_and_never_discards_after_read_failure() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("test.md");
        std::fs::write(&file, "编辑中").unwrap();
        let mut session = Session::default();
        assert!(
            session
                .handle(Request::Incoming(file.clone()))
                .unwrap()
                .is_none()
        );
        assert!(session.document.is_none());
        assert_eq!(
            session.handle(Request::Ready).unwrap().unwrap()["text"],
            "编辑中"
        );
        assert!(session.handle(Request::Ready).unwrap().is_none());
        session.handle(Request::Dirty { dirty: true }).unwrap();
        assert!(
            session
                .handle(Request::Incoming(dir.path().join("missing.md")))
                .is_err()
        );
        assert!(session.dirty);
        assert_eq!(session.title(), "• test.md — Rillmark");
        session.handle(Request::New).unwrap();
        assert_eq!(session.title(), "Rillmark");
        assert!(session.document.is_none());
        assert!(serde_json::from_str::<Request>(r#"{"op":"incoming","path":"test.md"}"#).is_err());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn titlebar_never_attaches_a_recovery_or_import_to_an_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("正文.md");
        std::fs::write(&path, "文件").unwrap();
        let mut s = Session::default();
        assert!(s.represented_path().is_none());
        s.document = Some(Document::open(&path).unwrap());
        let path = path.canonicalize().unwrap();
        assert_eq!(s.represented_path(), Some(path.as_path()));
        s.recovered = true;
        assert!(s.represented_path().is_none());
        s.recovered = false;
        s.imported_name = Some("别人.md".into());
        assert!(s.represented_path().is_none());
    }

    #[test]
    fn ipc_save_ignores_untrusted_paths_and_does_not_mark_conflicts_as_saved() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("draft.md");
        std::fs::write(&path, "v1").unwrap();
        let mut session = Session {
            incoming: Some(path.clone()),
            ..Session::default()
        };
        session.handle(Request::Ready).unwrap();
        let request =
            serde_json::from_str(r#"{"op":"save","text":"v2","path":"ignored"}"#).unwrap();
        assert_eq!(
            session.handle(request).unwrap().unwrap(),
            json!({"type":"saved","name":"draft.md"})
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "v2");
        std::fs::write(&path, "v3").unwrap();
        session.handle(Request::Dirty { dirty: true }).unwrap();
        assert!(session.handle(Request::Save { text: "v4".into() }).is_err());
        assert!(session.dirty);
    }

    #[test]
    fn blank_startup_reports_once_only_with_explicit_flag_after_ready() {
        for args in [vec![], vec!["--other", "--measure-startup"]] {
            let mut session = Session::launch(args.into_iter().map(OsString::from), Instant::now());
            session.handle(Request::Ready).unwrap();
            assert!(session.painted(false, false, String::new()).is_none());
        }
        let mut session = Session::launch(
            [OsString::from("--measure-startup")].into_iter(),
            Instant::now(),
        );
        assert!(session.painted(false, false, String::new()).is_none());
        session.handle(Request::Ready).unwrap();
        assert!(session.painted(true, false, "other.md".into()).is_none());
        let report = session.painted(false, false, "未命名.md".into()).unwrap();
        assert_eq!(report["loaded"], false);
        assert_eq!(report["name"], "未命名.md");
        assert!(report["elapsed_ms"].as_f64().unwrap() >= 0.);
        assert!(session.painted(false, false, String::new()).is_none());
    }

    #[test]
    fn file_measurement_ignores_blank_and_stale_frame_notifications() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("当前.md");
        for large in [false, true] {
            let file = std::fs::File::create(&path).unwrap();
            if large {
                file.set_len(rillmark_native::document::LIMIT + 1).unwrap();
            }
            let args = [
                OsString::from("--measure-startup"),
                path.clone().into_os_string(),
            ];
            let mut session = Session::launch(args.into_iter(), Instant::now());
            session.handle(Request::Ready).unwrap();
            assert!(session.painted(false, false, String::new()).is_none());
            assert!(session.painted(true, large, "other.md".into()).is_none());
            assert!(session.painted(true, !large, "当前.md".into()).is_none());
            let report = session.painted(true, large, "当前.md".into()).unwrap();
            assert_eq!(report["name"], "当前.md");
            assert_eq!(report["large"], large);
            assert_eq!(report["loaded"], true);
        }
        let mut ordinary = Session::launch([path.into_os_string()].into_iter(), Instant::now());
        assert_eq!(
            ordinary.handle(Request::Ready).unwrap().unwrap()["name"],
            "当前.md"
        );
        assert!(ordinary.painted(true, true, "当前.md".into()).is_none());
    }

    #[test]
    fn linked_files_cannot_act_on_replaced_or_busy_documents() {
        let request = || {
            super::super::decode_ipc(
                r#"{"op":"openLink","documentId":4,"destination":"file:///tmp/one.md#x"}"#,
            )
            .unwrap()
        };
        let mut s = Session::default();
        assert_eq!(
            s.handle(request()).unwrap().unwrap()["type"],
            "staleDocument"
        );
        s.document_id = 4;
        assert_eq!(s.handle(request()).unwrap().unwrap()["type"], "cancelled");
        s.ready = true;
        s.saving = true;
        assert_eq!(s.handle(request()).unwrap().unwrap()["type"], "cancelled");
    }

    #[test]
    fn hidden_windows_never_publish_a_frame_time_or_close_a_user_document() {
        let launch = || {
            Session::launch(
                [OsString::from("--measure-startup")].into_iter(),
                Instant::now(),
            )
        };
        let mut probe = launch();
        assert!(probe.skip_hidden().is_none());
        probe.handle(Request::Ready).unwrap();
        let skipped = probe.skip_hidden().unwrap();
        assert!(skipped.get("elapsed_ms").is_none());
        assert_eq!(skipped["skipped"], "hidden");
        assert!(probe.painted(false, false, "".into()).is_none());
        let mut ordinary = Session::default();
        ordinary.handle(Request::Ready).unwrap();
        assert!(ordinary.skip_hidden().is_none());
        let mut dirty = launch();
        dirty.handle(Request::Ready).unwrap();
        dirty.handle(Request::Dirty { dirty: true }).unwrap();
        dirty.handle(Request::Dirty { dirty: false }).unwrap();
        assert!(dirty.skip_hidden().is_none());
        assert!(super::super::decode_ipc(r#"{"op":"probeHidden"}"#).is_err());
    }

    #[test]
    fn user_edits_cancel_auto_exit_even_after_undo() {
        let mut session = Session::launch(
            [OsString::from("--measure-startup")].into_iter(),
            Instant::now(),
        );
        session.handle(Request::Ready).unwrap();
        session.handle(Request::Dirty { dirty: true }).unwrap();
        session.handle(Request::Dirty { dirty: false }).unwrap();
        assert!(session.painted(false, false, String::new()).is_none());
        assert!(matches!(
            serde_json::from_str(
                r#"{"op":"painted","large":false,"name":"未命名.md","loaded":false}"#
            ),
            Ok(Request::Painted { loaded: false, .. })
        ));
    }

    #[test]
    fn page_requests_do_not_clear_unsaved_changes() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut session = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        assert_eq!(
            session.handle(Request::Ready).unwrap().unwrap()["paged"],
            false
        );
        session.handle(Request::Dirty { dirty: true }).unwrap();
        let msg = session
            .handle(Request::Page { offset: 65536 })
            .unwrap()
            .unwrap();
        assert_eq!(msg["paged"], true);
        assert_eq!(msg["page"], 1);
        assert!(session.dirty);
    }

    #[test]
    fn background_save_blocks_switches_and_failure_retains_changes() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        let end = super::super::document::LIMIT;
        tmp.as_file().set_len(end + 1).unwrap();
        let mut session = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        session.handle(Request::Ready).unwrap();
        session.handle(Request::Dirty { dirty: true }).unwrap();
        for original in ["stale", "\0"] {
            let req = serde_json::from_value(json!({"op":"savePages","asNew":false,
                "page":32, "patches":[{"page":32,"original":original,"text":"🌕"}]}))
            .unwrap();
            let (tx, rx) = std::sync::mpsc::channel();
            session
                .dispatch(req, move |outcome| tx.send(outcome).unwrap())
                .unwrap();
            assert!(session.saving());
            session.handle(Request::Open).unwrap();
            session.handle(Request::New).unwrap();
            session.handle(Request::Dirty { dirty: false }).unwrap();
            assert!(session.document.is_some() && session.dirty);
            let result = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
            let response = session.handle(result);
            assert!(!session.saving());
            if original == "stale" {
                assert!(response.is_err());
                assert_eq!(session.document_id(), 1);
                assert!(session.dirty);
                assert_eq!(std::fs::metadata(tmp.path()).unwrap().len(), end + 1);
            } else {
                let msg = response.unwrap().unwrap();
                assert_eq!(msg["saved"], true);
                assert_eq!(session.document_id(), 2);
                assert_eq!(msg["page"], 32);
                assert_eq!(msg["text"], "🌕");
                assert_eq!(msg["size"], end + 4);
                assert!(!session.dirty);
            }
        }
        assert!(serde_json::from_str::<Request>(r#"{"op":"pagesSaved"}"#).is_err());
    }

    fn read_request(id: u64, document: u64) -> Request {
        super::super::decode_ipc(
            &json!({
                "op":"readWindow","id":id,"documentId":document,"first":32,"count":16
            })
            .to_string(),
        )
        .unwrap()
    }

    fn queued_window(session: &mut Session, request: Request) -> window::Done {
        let (tx, rx) = std::sync::mpsc::channel();
        assert!(
            session
                .dispatch(request, move |result| tx.send(result).unwrap())
                .unwrap()
                .is_none()
        );
        let result = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
        let Request::WindowDone(done) = result else {
            panic!("expected window reply")
        };
        done
    }

    #[test]
    fn equation_scans_are_scoped_to_the_native_generation_and_do_not_leak_into_edits() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut s = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        s.handle(Request::Ready).unwrap();
        s.dirty = true;
        let query = |cursor: Value, first: u64, count: u64, edited: bool| {
            let patches = if edited {
                json!([{"page":32,"original":"\0","text":"$$x$$\r\n"}])
            } else {
                json!([])
            };
            super::super::decode_ipc(
                &json!({
                    "op":"readMath","documentId":1,"id":17,"first":first,"count":count,
                    "patches":patches,"cursor":cursor
                })
                .to_string(),
            )
            .unwrap()
        };
        let done = queued_window(&mut s, query(Value::Null, 0, 17, false));
        let reply: Value = serde_json::from_str(&s.finish_window(done)).unwrap();
        assert_eq!(reply["type"], "mathData");
        assert_eq!(reply["id"], 17);
        assert_eq!(reply["pages"]["cursor"]["nextPage"], 16);
        let cursor = reply["pages"]["cursor"].clone();
        let done = queued_window(&mut s, query(cursor.clone(), 16, 17, true));
        let reply: Value = serde_json::from_str(&s.finish_window(done)).unwrap();
        let rows = reply["pages"]["candidates"].as_array().unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["page"], 31);
        assert_eq!(rows[1]["page"], 32);
        assert_eq!(rows[1]["breaks"], 1);
        let clean = queued_window(&mut s, query(cursor.clone(), 16, 17, false));
        let reply: Value = serde_json::from_str(&s.finish_window(clean)).unwrap();
        assert_eq!(reply["pages"]["candidates"], json!([]));
        let invalid = queued_window(&mut s, query(cursor.clone(), 15, 18, false));
        let error: Value = serde_json::from_str(&s.finish_window(invalid)).unwrap();
        assert!(error["message"].is_string() && error["pages"].is_null());
        assert!(s.dirty && !s.saving() && s.searching.is_none());
        let late = queued_window(&mut s, query(cursor, 16, 17, true));
        s.handle(Request::New).unwrap();
        let stale: Value = serde_json::from_str(&s.finish_window(late)).unwrap();
        assert_eq!(stale["type"], "mathData");
        assert!(stale["message"].is_string() && stale["pages"].is_null());
    }

    #[test]
    fn reference_scans_use_pending_edits_and_discard_late_results_after_switching_files() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut s = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        s.handle(Request::Ready).unwrap();
        s.dirty = true;
        let query = |cursor: Value, first: u64, patches: Value| {
            super::super::decode_ipc(
                &json!({
                    "op":"readReferences","documentId":1,"id":53,"first":first,"count":17,
                    "patches":patches,"cursor":cursor
                })
                .to_string(),
            )
            .unwrap()
        };
        let done = queued_window(&mut s, query(Value::Null, 0, json!([])));
        let reply: Value = serde_json::from_str(&s.finish_window(done)).unwrap();
        assert_eq!(reply["type"], "referenceData");
        assert_eq!(reply["id"], 53);
        assert_eq!(reply["pages"]["tail"]["page"], 15);
        let cursor = reply["pages"]["cursor"].clone();
        let edits = json!([{"page":32,"original":"\0","text":"[bay]: #Port\n"}]);
        let done = queued_window(&mut s, query(cursor.clone(), 16, edits.clone()));
        let reply: Value = serde_json::from_str(&s.finish_window(done)).unwrap();
        let rows = reply["pages"]["candidates"].as_array().unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["page"], 32);
        assert_eq!(rows[0]["prior"]["page"], 31);
        let clean = queued_window(&mut s, query(cursor.clone(), 16, json!([])));
        let reply: Value = serde_json::from_str(&s.finish_window(clean)).unwrap();
        assert_eq!(reply["pages"]["candidates"], json!([]));
        assert!(s.dirty && !s.saving() && s.searching.is_none());
        let late = queued_window(&mut s, query(cursor, 16, edits));
        s.handle(Request::New).unwrap();
        let stale: Value = serde_json::from_str(&s.finish_window(late)).unwrap();
        assert_eq!(stale["type"], "referenceData");
        assert!(stale["message"].is_string() && stale["pages"].is_null());
    }

    #[test]
    fn streaming_metrics_count_unsaved_changes_without_altering_session_state() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut s = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        s.handle(Request::Ready).unwrap();
        s.dirty = true;
        for lines in [false, true] {
            let req = super::super::decode_ipc(
                &json!({
                    "op":"readMetrics","documentId":1,"id":10,"first":32,"count":1,
                    "metrics":{"breaks":12},"linesOnly":lines,
                    "patches":[{"page":32,"original":"\0","text":"小舟\r\nNotebook"}]
                })
                .to_string(),
            )
            .unwrap();
            let done = queued_window(&mut s, req);
            let result: Value = serde_json::from_str(&s.finish_window(done)).unwrap();
            assert_eq!(result["type"], "metricsData");
            assert_eq!(result["pages"][0]["breaks"], 13);
            assert_eq!(result["pages"][0]["words"], if lines { 0 } else { 3 });
            assert_eq!(result["pages"][0]["characters"], if lines { 0 } else { 11 });
            assert!(s.dirty && !s.saving() && s.searching.is_none());
        }
    }

    #[test]
    fn outline_replies_keep_ids_and_drop_stale_title_data() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(tmp.path(), "## 标题\n").unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 4)
            .unwrap();
        let mut s = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        s.handle(Request::Ready).unwrap();
        s.dirty = true;
        let query = || {
            super::super::decode_ipc(
                r#"{"op":"readHeadings","documentId":1,"id":29,"first":0,"count":2}"#,
            )
            .unwrap()
        };
        let done = queued_window(&mut s, query());
        let result: Value = serde_json::from_str(&s.finish_window(done)).unwrap();
        assert_eq!(result["id"], 29);
        assert_eq!(result["type"], "headingData");
        assert_eq!(result["headings"][0]["source"], "标题");
        assert_eq!(result["next"], 2);
        assert!(s.dirty && !s.saving() && s.searching.is_none());
        let late = queued_window(&mut s, query());
        s.handle(Request::New).unwrap();
        let stale: Value = serde_json::from_str(&s.finish_window(late)).unwrap();
        assert_eq!(stale["type"], "headingData");
        assert!(stale["message"].is_string() && stale["headings"].is_null());
    }

    #[test]
    fn seek_hint_is_opt_in_and_expires_with_the_document() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(tmp.path(), "$$x$$\n").unwrap();
        tmp.as_file()
            .set_len(130 * super::super::document::PAGE)
            .unwrap();
        let mut s = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        s.handle(Request::Ready).unwrap();
        let query =
            |id, include| {
                super::super::decode_ipc(&json!({
            "op":"readIndex","documentId":1,"id":id,"first":128,"count":1,"withMath":include
        }).to_string()).unwrap()
            };
        let done = queued_window(&mut s, query(1, true));
        let result: Value = serde_json::from_str(&s.finish_window(done)).unwrap();
        assert_eq!(result["type"], "indexData");
        assert_eq!(result["pages"]["rows"][0]["page"], 128);
        assert_eq!(result["pages"]["math"]["cursor"]["nextPage"], 128);
        assert_eq!(result["pages"]["math"]["candidates"][0]["page"], 0);
        let plain = queued_window(&mut s, query(2, false));
        let legacy: Value = serde_json::from_str(&s.finish_window(plain)).unwrap();
        assert_eq!(legacy["pages"], result["pages"]["rows"]);
        let late = queued_window(&mut s, query(3, true));
        s.handle(Request::New).unwrap();
        let stale: Value = serde_json::from_str(&s.finish_window(late)).unwrap();
        assert!(stale["message"].is_string() && stale["pages"].is_null());
    }

    #[test]
    fn edited_index_replies_use_pending_fences_only_for_the_current_request() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut session = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        session.handle(Request::Ready).unwrap();
        let query = |id, patches: Value| {
            super::super::decode_ipc(
            &json!({"op":"readIndex","documentId":1,"id":id,"first":1,"count":1,"patches":patches}).to_string()
        ).unwrap()
        };
        let edit = json!([{"page":0,"original":"\0".repeat(65536),"text":"~~~js\r\n上一页🌙\n"}]);
        let read = |session: &mut Session, req| -> Value {
            let done = queued_window(session, req);
            serde_json::from_str(&session.finish_window(done)).unwrap()
        };
        let active = read(&mut session, query(3, edit.clone()));
        assert_eq!(active["pages"][0]["fence"], "~~~");
        assert_eq!(active["pages"][0]["language"], "js");
        assert_eq!(active["pages"][0]["line"], 3);
        assert_eq!(active["pages"][0]["offset"], 65536);
        let clean = read(&mut session, query(4, json!([])));
        assert_eq!(clean["pages"][0]["line"], 1);
        assert_eq!(clean["pages"][0]["fence"], "");
        let stale = read(
            &mut session,
            query(5, json!([{"page":0,"original":"wrong","text":""}])),
        );
        assert!(stale["message"].is_string() && stale["pages"].is_null());
        let late = queued_window(&mut session, query(6, edit));
        session.handle(Request::New).unwrap();
        let reply: Value = serde_json::from_str(&session.finish_window(late)).unwrap();
        assert!(reply["message"].is_string() && reply["pages"].is_null());
    }

    #[test]
    fn index_requests_are_scoped_and_do_not_depend_on_available_text_slots() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(tmp.path(), "~~~rust\r\n中文\n").unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut session = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        session.handle(Request::Ready).unwrap();
        let request = |id, doc, count| {
            super::super::decode_ipc(
                &json!({
                    "op":"readIndex","documentId":doc,"id":id,"first":1,"count":count
                })
                .to_string(),
            )
            .unwrap()
        };
        let pending: Vec<_> = (1..=4)
            .map(|id| queued_window(&mut session, read_request(id, 1)))
            .collect();
        let complete = queued_window(&mut session, request(5, 1, 1));
        let result: Value = serde_json::from_str(&session.finish_window(complete)).unwrap();
        assert_eq!(result["type"], "indexData");
        assert_eq!(result["documentId"], 1);
        assert_eq!(result["id"], 5);
        let row = &result["pages"][0];
        assert_eq!(row["page"], 1);
        assert_eq!(row["offset"], 65536);
        assert_eq!(row["column"], 65536 - "~~~rust\r\n中文\n".len());
        assert_eq!(row["line"], 3);
        assert_eq!(row["blockLine"], 1);
        assert_eq!(row["blockKind"], "code");
        assert_eq!(row["fence"], "~~~");
        assert_eq!(row["language"], "rust");
        for done in pending {
            session.finish_window(done);
        }
        let late = queued_window(&mut session, request(6, 1, 2));
        session.handle(Request::New).unwrap();
        let stale: Value = serde_json::from_str(&session.finish_window(late)).unwrap();
        assert_eq!(stale["type"], "indexData");
        assert_eq!(stale["documentId"], 1);
        assert!(stale["message"].is_string() && stale["pages"].is_null());
        let wrong_doc = session.handle(request(7, 1, 1)).unwrap().unwrap();
        assert_eq!(wrong_doc["type"], "indexData");
        assert_eq!(wrong_doc["id"], 7);
        assert!(wrong_doc["message"].is_string());
    }

    #[test]
    fn async_windows_never_lock_edits_or_disarm_startup() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut session = Session::launch(
            [
                OsString::from("--measure-startup"),
                tmp.path().as_os_str().into(),
            ]
            .into_iter(),
            Instant::now(),
        );
        let opened = session.handle(Request::Ready).unwrap().unwrap();
        let first = queued_window(&mut session, read_request(41, 1));
        let result: Value = serde_json::from_str(&session.finish_window(first)).unwrap();
        assert_eq!(
            result,
            json!({
                "type":"windowData","id":41,"documentId":1,
                "pages":[{"page":32,"offset":2097152,"next":2097153,"text":"\0"}]
            })
        );
        assert!(
            session
                .painted(true, true, opened["name"].as_str().unwrap().into())
                .is_some()
        );
        session.dirty = true;
        session.saving = true;
        session.searching = Some((9, Arc::default()));
        let next = queued_window(&mut session, read_request(42, 1));
        let result: Value = serde_json::from_str(&session.finish_window(next)).unwrap();
        assert_eq!(result["id"], 42);
        assert_eq!(result["pages"][0]["text"], "\0");
        assert!(session.dirty && session.saving && session.searching.is_some());
    }

    #[test]
    fn late_window_never_releases_current_generation_slots() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut session = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        session.handle(Request::Ready).unwrap();
        let late = queued_window(&mut session, read_request(0, 1));
        session
            .handle(Request::Incoming(tmp.path().to_owned()))
            .unwrap();
        let mut current: Vec<_> = (1..=4)
            .map(|id| queued_window(&mut session, read_request(id, 2)))
            .collect();
        let response: Value = serde_json::from_str(&session.finish_window(late)).unwrap();
        assert_eq!(response["documentId"], 1);
        assert_eq!(response["id"], 0);
        assert!(response["message"].is_string() && response["pages"].is_null());
        for (id, document) in [(5, 2), (6, 1)] {
            let err = session.handle(read_request(id, document)).unwrap().unwrap();
            assert_eq!(err["type"], "windowData");
            assert_eq!(err["id"], id);
            assert_eq!(err["documentId"], document);
            assert!(err["message"].is_string());
        }
        for id in (1..=4).rev() {
            let response: Value =
                serde_json::from_str(&session.finish_window(current.pop().unwrap())).unwrap();
            assert_eq!(response["id"], id);
        }
        let next = queued_window(&mut session, read_request(7, 2));
        let response: Value = serde_json::from_str(&session.finish_window(next)).unwrap();
        assert_eq!(response["id"], 7);
    }

    #[test]
    fn bad_window_bounds_and_io_failures_stay_on_the_window_channel() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut session = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        session.handle(Request::Ready).unwrap();
        for (first, count) in [(0, 0), (0, 17), (0, -1), (-1, 1), (33, 1)] {
            let request = super::super::decode_ipc(
                &json!({
                    "op":"readWindow","documentId":1,"id":90,"first":first,"count":count
                })
                .to_string(),
            )
            .unwrap();
            let response = session.handle(request).unwrap().unwrap();
            assert_eq!(response["type"], "windowData");
            assert_eq!(response["id"], 90);
            assert!(response["message"].is_string());
        }
        tmp.as_file().set_len(0).unwrap();
        let done = queued_window(&mut session, read_request(91, 1));
        let response: Value = serde_json::from_str(&session.finish_window(done)).unwrap();
        assert_eq!(response["type"], "windowData");
        assert_eq!(response["id"], 91);
        assert!(response["message"].is_string());
        assert!(super::super::decode_ipc(r#"{"op":"windowDone","json":"malformed"}"#).is_err());
    }

    #[test]
    fn cancelled_find_cannot_finish_or_release_a_new_search_with_the_same_id() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut session = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        session.handle(Request::Ready).unwrap();
        let start = |s: &mut Session| {
            let req=crate::decode_ipc(r#"{"op":"findPages","documentId":1,"request":{"id":3,"page":0,"start":0,"query":"词","reverse":false,"patches":[]}}"#).unwrap();
            let (tx, rx) = std::sync::mpsc::channel();
            assert!(
                s.dispatch(req, move |r| tx.send(r).unwrap())
                    .unwrap()
                    .is_none()
            );
            rx
        };
        let prior = start(&mut session);
        let token = session.searching.as_ref().unwrap().1.clone();
        session.handle(Request::CancelFindPages { id: 4 }).unwrap();
        assert!(!token.load(Ordering::Relaxed));
        let stop = crate::decode_ipc(r#"{"op":"cancelFindPages","documentId":1,"id":3}"#).unwrap();
        session.handle(stop).unwrap();
        assert!(token.load(Ordering::Relaxed));
        let next = start(&mut session);
        let timeout = std::time::Duration::from_secs(10);
        assert!(
            session
                .handle(prior.recv_timeout(timeout).unwrap())
                .unwrap()
                .is_none()
        );
        assert!(session.searching.is_some());
        let msg = session
            .handle(next.recv_timeout(timeout).unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(msg["id"], 3);
        assert!(msg["hit"].is_null() && msg["message"].is_null());
        assert!(session.searching.is_none());
    }
    #[test]
    fn async_find_includes_id_on_hits_failures_and_superseded_documents() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(tmp.path(), "aa中文🌍").unwrap();
        tmp.as_file()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut session = Session {
            incoming: Some(tmp.path().to_owned()),
            ..Session::default()
        };
        session.handle(Request::Ready).unwrap();
        let request = |id: u64, query: &str| {
            serde_json::from_value(json!({
           "op":"findPages","request":{"page":0,"start":0,"id":id,"query":query,"reverse":false,"patches":[]}
        })).unwrap()
        };
        for (id, query) in [(1, "🌍"), (2, ""), (3, "中文")] {
            let (tx, rx) = std::sync::mpsc::channel();
            session
                .dispatch(request(id, query), move |event| tx.send(event).unwrap())
                .unwrap();
            assert!(session.searching.is_some());
            let busy = session.handle(request(9, "busy")).unwrap().unwrap();
            assert_eq!(busy["id"], 9);
            assert!(busy["message"].is_string());
            let event = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
            if id == 3 {
                session.handle(Request::New).unwrap();
            }
            let result = session.handle(event).unwrap().unwrap();
            assert!(session.searching.is_none());
            assert_eq!(result["id"], id);
            assert_eq!(result["type"], "findResult");
            if id == 1 {
                assert_eq!(result["hit"]["start"], 4);
                assert_eq!(result["hit"]["end"], 6);
            } else {
                assert!(result["message"].is_string());
            }
        }
        let reply = session.handle(request(4, "no document")).unwrap().unwrap();
        assert_eq!(reply["id"], 4);
        assert!(reply["message"].is_string());
    }

    fn local_session(tmp: &std::path::Path) -> Session {
        Session {
            drafts: Drafts::at(tmp),
            ..Session::default()
        }
    }

    fn record(session: &mut Session, text: &str) {
        session.handle(Request::Dirty { dirty: true }).unwrap();
        let req = serde_json::from_value(json!({"op":"draft","text":text})).unwrap();
        assert!(session.handle(req).unwrap().is_none());
    }

    #[test]
    fn recovery_after_conflict_has_no_binding_to_the_original() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("original.md");
        std::fs::write(&path, "original").unwrap();
        let mut old = local_session(tmp.path());
        old.incoming = Some(path.clone());
        old.handle(Request::Ready).unwrap();
        record(&mut old, "新内容🌕\r\n");
        std::fs::write(&path, "changed outside").unwrap();
        assert!(old.handle(Request::Save { text: "new".into() }).is_err());
        assert!(old.dirty);
        drop(old);
        let mut recovered = local_session(tmp.path());
        let result = recovered.recover(|_, _| drafts::Decision::Recover).unwrap();
        assert_eq!(result["recovered"], true);
        assert_eq!(result["text"], "新内容🌕\r\n");
        assert_eq!(result["name"], "恢复副本.md");
        assert!(recovered.dirty && recovered.document.is_none());
        assert!(!result.to_string().contains("original.md"));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "changed outside");
        recovered.handle(Request::New).unwrap();
        assert!(!recovered.dirty);
        assert_eq!(
            std::fs::read_dir(tmp.path().join("Drafts"))
                .unwrap()
                .count(),
            0
        );
    }

    #[test]
    fn save_undo_and_explicit_close_each_clear_only_their_own_draft() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("saved.md");
        std::fs::write(&path, "start").unwrap();
        let mut session = local_session(tmp.path());
        session.incoming = Some(path.clone());
        session.handle(Request::Ready).unwrap();
        let mut other = local_session(tmp.path());
        record(&mut other, "other document");
        let count = || {
            std::fs::read_dir(tmp.path().join("Drafts"))
                .unwrap()
                .count()
        };
        record(&mut session, "updated");
        assert_eq!(count(), 4);
        session
            .handle(Request::Save {
                text: "updated".into(),
            })
            .unwrap();
        assert_eq!(count(), 2);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "updated");
        record(&mut session, "editing");
        session.handle(Request::Dirty { dirty: false }).unwrap();
        session
            .handle(Request::Draft {
                ticket: None,
                text: "stale".into(),
            })
            .unwrap();
        assert_eq!(count(), 2);
        record(&mut session, "discarded");
        session.clear_draft().unwrap();
        assert_eq!(count(), 2);
        drop(other);
        let mut check = local_session(tmp.path());
        assert_eq!(
            check.recover(|_, _| drafts::Decision::Recover).unwrap()["text"],
            "other document"
        );
    }

    #[test]
    fn file_launch_and_measurements_skip_recovery_and_paged_files_never_write_text_drafts() {
        let tmp = tempfile::tempdir().unwrap();
        let large = tmp.path().join("large.md");
        std::fs::File::create(&large)
            .unwrap()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut previous = local_session(tmp.path());
        record(&mut previous, "previous");
        drop(previous);
        let mut benchmark = Session::launch(
            [OsString::from("--measure-startup")].into_iter(),
            Instant::now(),
        );
        benchmark.drafts = Drafts::at(tmp.path());
        assert!(benchmark.handle(Request::Ready).unwrap().is_none());
        let mut cli = local_session(tmp.path());
        cli.incoming = Some(large);
        assert_eq!(cli.handle(Request::Ready).unwrap().unwrap()["large"], true);
        record(&mut cli, "unsaved page");
        assert_eq!(
            std::fs::read_dir(tmp.path().join("Drafts"))
                .unwrap()
                .count(),
            2
        );
        assert!(cli.handle(Request::Ready).unwrap().is_none());
    }

    #[test]
    fn restart_then_save_recovery_copy_preserves_every_unedited_byte() {
        let tmp = tempfile::tempdir().unwrap();
        let source = tmp.path().join("私人原稿.md");
        let destination = tmp.path().join("另存.md");
        let limit = super::super::document::LIMIT as usize;
        let page = super::super::document::PAGE as usize;
        let mut original = vec![b'x'; limit];
        original[page - 1..page + 1].copy_from_slice(b"\r\n");
        original.extend_from_slice("末行\r\n".as_bytes());
        std::fs::write(&source, &original).unwrap();
        let mut old = local_session(tmp.path());
        old.incoming = Some(source.clone());
        old.handle(Request::Ready).unwrap();
        old.handle(Request::Dirty { dirty: true }).unwrap();
        let edits = json!([
            {"page":0,"original":"x".repeat(page-1),"text":"\u{feff}首段\n新段\r"},
            {"page":32,"original":"末行\r\n","text":"末段新文\r\n"}
        ]);
        let req = super::super::decode_ipc(
            &json!({
                "op":"draftPages","documentId":1,"active":[0,32],"page":32,"patches":edits
            })
            .to_string(),
        )
        .unwrap();
        old.handle(req).unwrap();
        drop(old);
        let mut next = local_session(tmp.path());
        assert!(next.recover(|_, _| drafts::Decision::Later).is_none());
        let opened = next.recover(|_, _| drafts::Decision::Recover).unwrap();
        assert_eq!(opened["large"], true);
        assert_eq!(opened["recovered"], true);
        assert_eq!(opened["page"], 32);
        assert_eq!(opened["text"], "末行\r\n");
        assert_eq!(opened["patches"][0]["next"], page - 1);
        assert_eq!(opened["patches"][1]["text"], "末段新文\r\n");
        assert!(!opened.to_string().contains("私人原稿"));
        assert!(next.dirty && next.title().contains("恢复副本"));
        // A cancelled switch and a failed save must keep this lease.
        let other = Document::open(&source).unwrap();
        assert_eq!(
            next.accept_document(other, json!({}), || false)["type"],
            "cancelled"
        );
        next.saving = true;
        assert!(
            next.handle(Request::PagesSaved(Box::new(Err(io::Error::other(
                "cancel"
            )))))
            .is_err()
        );
        assert!(next.dirty && next.recovered);
        let count = || {
            std::fs::read_dir(tmp.path().join("Drafts"))
                .unwrap()
                .count()
        };
        assert_eq!(count(), 2);
        let patches = serde_json::from_value(opened["patches"].clone()).unwrap();
        let copied =
            next.document
                .as_ref()
                .unwrap()
                .save_recovered_pages(&destination, 32, patches);
        next.saving = true;
        let response = next
            .handle(Request::PagesSaved(Box::new(copied)))
            .unwrap()
            .unwrap();
        assert_eq!(response["saved"], true);
        assert_eq!(response["pathChanged"], true);
        assert_eq!(count(), 0);
        assert!(!next.dirty && !next.recovered);
        assert_eq!(std::fs::read(&source).unwrap(), original);
        let mut expected = "\u{feff}首段\n新段\r".as_bytes().to_vec();
        expected.extend_from_slice(&original[page - 1..limit]);
        expected.extend_from_slice("末段新文\r\n".as_bytes());
        assert_eq!(std::fs::read(destination).unwrap(), expected);
    }

    #[test]
    fn ignored_stale_draft_and_explicit_discard_leave_no_pending_journal() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("x.md");
        std::fs::File::create(&file)
            .unwrap()
            .set_len(super::super::document::LIMIT + 1)
            .unwrap();
        let mut s = local_session(tmp.path());
        s.incoming = Some(file);
        s.handle(Request::Ready).unwrap();
        s.handle(Request::Dirty { dirty: true }).unwrap();
        let draft = |id| {
            super::super::decode_ipc(
                &json!({
                    "op":"draftPages","documentId":id,"active":[32],"page":32,
                    "patches":[{"page":32,"original":"\0","text":"草稿"}]
                })
                .to_string(),
            )
            .unwrap()
        };
        assert_eq!(
            s.handle(draft(0)).unwrap().unwrap()["type"],
            "staleDocument"
        );
        assert!(!tmp.path().join("Drafts").exists());
        s.handle(draft(1)).unwrap();
        s.handle(Request::New).unwrap();
        assert_eq!(
            std::fs::read_dir(tmp.path().join("Drafts"))
                .unwrap()
                .count(),
            0
        );
        assert!(
            s.handle(Request::PageDraftDone {
                version: 1,
                ticket: None,
                success: false
            })
            .unwrap()
            .is_none()
        );
    }

    #[test]
    fn draft_failures_do_not_echo_document_text_or_paths() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("Drafts"), "blocked").unwrap();
        let mut session = local_session(tmp.path());
        session.handle(Request::Dirty { dirty: true }).unwrap();
        let msg = session
            .handle(Request::Draft {
                ticket: None,
                text: "private document".into(),
            })
            .unwrap()
            .unwrap();
        assert_eq!(msg["type"], "draftError");
        assert!(!msg.to_string().contains("private document"));
        assert!(!msg.to_string().contains(tmp.path().to_str().unwrap()));
        assert!(session.dirty);
    }

    #[test]
    fn dropped_file_reply_survives_stale_or_busy_dispatch_and_keeps_the_active_draft() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("active.md");
        std::fs::write(&path, b"original").unwrap();
        let mut session = Session {
            document_id: 45,
            dirty: true,
            document: Some(Document::open(&path).unwrap()),
            ..Session::default()
        };
        let selected = session.workspace.choose(tmp.path().into()).execute();
        let root = session.workspace.accept(selected).unwrap();
        let request = |document_id| {
            let message = json!({
                "op":"createEntry","documentId":document_id,"key":root["key"],
                "id":117,"name":"copy.md","action":"import","payload":{"size":3,"data":"YWJj"}
            });
            crate::decode_ipc(&message.to_string()).unwrap()
        };
        for (id, busy) in [(44, false), (45, true)] {
            session.saving = busy;
            let reply = session.handle(request(id)).unwrap().unwrap();
            assert_eq!(reply["type"], "entryCreated");
            assert_eq!(reply["id"], 117);
            assert!(reply["message"].is_string());
            assert!(!tmp.path().join("copy.md").exists());
        }
        session.saving = false;
        let (tx, rx) = std::sync::mpsc::channel();
        assert!(
            session
                .dispatch(request(45), move |r| tx.send(r).unwrap())
                .unwrap()
                .is_none()
        );
        let reply = session
            .handle(rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(reply["entry"]["name"], "copy.md");
        assert_eq!(reply["id"], 117);
        assert!(session.dirty);
        assert_eq!(session.document_id, 45);
        assert_eq!(std::fs::read(path).unwrap(), b"original");
        assert_eq!(std::fs::read(tmp.path().join("copy.md")).unwrap(), b"abc");
    }

    #[test]
    fn create_entry_works_off_thread_without_switching_active_document() {
        let tmp = tempfile::tempdir().unwrap();
        let mut session = Session {
            dirty: true,
            ..Session::default()
        };
        let selected = session.workspace.choose(tmp.path().into()).execute();
        let root = session.workspace.accept(selected).unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let request = serde_json::from_value(
            json!({"op":"createEntry","key":root["key"],"id":15,"action":"file","name":"note.md"}),
        )
        .unwrap();
        assert!(
            session
                .dispatch(request, move |r| tx.send(r).unwrap())
                .unwrap()
                .is_none()
        );
        let result = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
        let response = session.handle(result).unwrap().unwrap();
        assert_eq!(response["type"], "entryCreated");
        assert_eq!(response["id"], 15);
        assert!(response["entry"]["key"].is_string());
        assert!(session.dirty);
        assert!(tmp.path().join("note.md").is_file());
    }

    #[test]
    fn watched_directories_do_not_change_the_current_draft_or_emit_open_events() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("note.md");
        std::fs::write(&file, "previous").unwrap();
        let mut session = Session {
            dirty: true,
            document: Some(Document::open(&file).unwrap()),
            ..Session::default()
        };
        let selected = session.workspace.choose(tmp.path().into()).execute();
        let root = session.workspace.accept(selected).unwrap();
        let refresh = |s: &mut Session, id| {
            let msg = json!({"op":"watchFolder","documentId":999,"id":id,"key":root["key"]});
            let req = crate::decode_ipc(&msg.to_string()).unwrap();
            let (tx, rx) = std::sync::mpsc::channel();
            assert!(
                s.dispatch(req, move |r| tx.send(r).unwrap())
                    .unwrap()
                    .is_none()
            );
            let result = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
            s.handle(result).unwrap().unwrap()
        };
        let listed = refresh(&mut session, 1);
        assert_eq!(listed["watch"], 1);
        assert_eq!(listed["activeKey"], root["entries"][0]["key"]);
        std::fs::rename(&file, tmp.path().join("other.md")).unwrap();
        let moved = refresh(&mut session, 2);
        assert_eq!(moved["watch"], 2);
        assert_eq!(moved["type"], "folder");
        assert!(moved["activeKey"].is_null());
        assert_eq!(moved["entries"][0]["name"], "other.md");
        assert_eq!(
            session.document.as_ref().unwrap().saved_text(),
            Some("previous")
        );
        assert!(session.dirty);
    }

    #[test]
    fn folder_listing_is_async_and_root_key_refreshes_are_stable() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("note.md"), "file").unwrap();
        let mut session = Session {
            dirty: true,
            ..Session::default()
        };
        let root = session.workspace.choose(tmp.path().to_owned());
        let (tx, rx) = std::sync::mpsc::channel();
        Session::enumerate(root, move |r| tx.send(r).unwrap());
        let response = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
        let msg = session.handle(response).unwrap().unwrap();
        assert_eq!(msg["type"], "folder");
        assert!(session.dirty);
        let (tx, rx) = std::sync::mpsc::channel();
        let req = serde_json::from_value(json!({"op":"listFolder","key":msg["key"]})).unwrap();
        session.dispatch(req, move |r| tx.send(r).unwrap()).unwrap();
        let reply = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
        assert_eq!(session.handle(reply).unwrap().unwrap(), msg);
        let unauthorized = session
            .handle(Request::ListFolder { key: "/tmp".into() })
            .unwrap()
            .unwrap();
        assert_eq!(unauthorized["type"], "folderError");
        assert!(session.dirty);
    }

    #[test]
    fn workspace_search_is_background_bounded_cancellable_and_does_not_open_a_document() {
        let tmp = tempfile::tempdir().unwrap();
        let mut bytes = "\u{feff}🌍\r\n".as_bytes().to_vec();
        bytes.resize(65534, b'x');
        bytes.extend_from_slice(b"Needle");
        bytes.resize(2097170, b'x');
        bytes.extend_from_slice(b"\r\nneedle");
        std::fs::write(tmp.path().join("file.md"), bytes).unwrap();
        let mut session = Session {
            dirty: true,
            ..Session::default()
        };
        let folder = session.workspace.choose(tmp.path().into()).execute();
        let rows = session.workspace.accept(folder).unwrap();
        let req = |key: &Value| {
            serde_json::from_value(
                json!({"op":"searchEntry","id":17,"key":key,"query":"needle","sensitive":false}),
            )
            .unwrap()
        };
        let launch = |session: &mut Session| {
            let (tx, rx) = std::sync::mpsc::channel();
            session
                .dispatch(req(&rows["entries"][0]["key"]), move |r| {
                    tx.send(r).unwrap()
                })
                .unwrap();
            rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap()
        };
        let response = launch(&mut session);
        let data = session.handle(response).unwrap().unwrap();
        assert_eq!(data["hits"].as_array().unwrap().len(), 2);
        assert_eq!(data["hits"][0]["start"], 65528);
        assert_eq!(data["hits"][0]["endPage"], 1);
        assert_eq!(data["hits"][0]["end"], 4);
        assert_eq!(data["hits"][1]["page"], 32);
        assert!(data.to_string().len() < 1000);
        let stale = launch(&mut session);
        session.handle(Request::StopEntrySearch).unwrap();
        assert!(session.handle(stale).unwrap().is_none());
        let denied = session
            .handle(req(&json!(tmp.path().join("file.md"))))
            .unwrap()
            .unwrap();
        assert_eq!(denied, folder::search_failure(17));
        assert!(session.dirty && session.document.is_none());
    }

    #[test]
    fn selected_entry_opens_in_background_but_user_can_keep_the_old_draft() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("file.md"), "工作区").unwrap();
        let mut session = local_session(tmp.path());
        let root = session.workspace.choose(tmp.path().to_owned()).execute();
        let first = session.workspace.accept(root).unwrap();
        let key = &first["entries"][0]["key"];
        let request = || serde_json::from_value(json!({"op":"openEntry","key":key})).unwrap();
        let launch = |session: &mut Session| {
            let (tx, rx) = std::sync::mpsc::channel();
            session
                .dispatch(request(), move |response| tx.send(response).unwrap())
                .unwrap();
            rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap()
        };
        let mut old = launch(&mut session);
        session.handle(Request::New).unwrap();
        assert!(session.handle(old).unwrap().is_none());
        old = launch(&mut session);
        let opened = session.handle(old).unwrap().unwrap();
        assert_eq!(&opened["entryKey"], key);
        assert_eq!(opened["text"], "工作区");
        record(&mut session, "保留修改");
        let other = Document::open(&tmp.path().join("file.md")).unwrap();
        let msg = other.opened(0).unwrap();
        assert_eq!(
            session.accept_document(other, msg, || false)["type"],
            "cancelled"
        );
        assert!(session.dirty);
        assert_eq!(
            std::fs::read_dir(tmp.path().join("Drafts"))
                .unwrap()
                .count(),
            2
        );
        std::fs::remove_file(tmp.path().join("file.md")).unwrap();
        let missing = launch(&mut session);
        assert_eq!(
            session.handle(missing).unwrap().unwrap()["type"],
            "folderError"
        );
        assert!(session.dirty);
    }
}
