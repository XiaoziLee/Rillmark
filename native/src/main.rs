#![cfg_attr(all(target_os = "windows", not(test)), windows_subsystem = "windows")]

use rillmark_native::document;
mod desktop;
#[path = "../../src/diagrams.rs"]
mod diagrams;
#[cfg(target_os = "macos")]
mod dictionary;
mod document_link;
mod drafts;
mod export;
mod export_location;
mod export_stream;
mod external;
mod folder;
#[path = "../../src/folder_hits.rs"]
mod folder_hits;
mod fullscreen;
#[cfg(target_os = "macos")]
mod grammar;
#[cfg(target_os = "macos")]
mod menu;
mod new_window;
mod picture_location;
mod recents;
#[cfg(target_os = "macos")]
mod replacement;
mod session;
#[cfg(target_os = "macos")]
mod spell;
#[cfg(target_os = "macos")]
mod spelling_language;
mod surfaces;
#[cfg(any(windows, test))]
mod taskbar;
#[cfg(target_os = "macos")]
mod titlebar;
mod versions;
#[cfg(any(target_os = "windows", test))]
mod web_profile;
mod window;
mod window_pin;
use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use serde::Deserialize;
use serde_json::json;
use std::borrow::Cow;
use wry::http::{Response, header};

#[cfg(editor_built)]
const EDITOR: &[u8] = include_bytes!("../../dist/index.html");
#[cfg(not(editor_built))]
const EDITOR: &[u8] = b"<!doctype html><meta charset=utf-8><p>Build dist/index.html, then rebuild the desktop shell.</p>";

const ENTRY: &str = "rillmark://localhost/index.html";

// Wry maps the private scheme to a reserved HTTP host on WebView2.
fn allowed(url: &str) -> bool {
    url == ENTRY || (cfg!(windows) && url == "http://rillmark.localhost/index.html")
}

// Refreshing an already loaded local document would also reset the editor.
fn initial_navigation() -> impl Fn(String) -> bool {
    let loaded = std::cell::Cell::new(false);
    move |url| allowed(&url) && !loaded.replace(true)
}

fn asset(path: &str) -> Response<Cow<'static, [u8]>> {
    if path != "/index.html" {
        return Response::builder()
            .status(404)
            .body(Cow::Borrowed(&[][..]))
            .unwrap();
    }
    Response::builder()
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(
            header::CONTENT_SECURITY_POLICY,
            concat!(
                "default-src 'none'; base-uri 'none'; form-action 'none'; ",
                "worker-src blob:; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; ",
                "img-src data: blob:; media-src blob:; font-src data:; object-src 'none'; frame-src 'none'"
            ),
        )
        .header(
            "Permissions-Policy",
            "microphone=(), camera=(), geolocation=()",
        )
        .header(header::CACHE_CONTROL, "no-store")
        .body(Cow::Borrowed(EDITOR))
        .unwrap()
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Request {
    #[serde(skip)]
    TrackedWrite {
        ticket: u64,
        request: Box<Request>,
    },
    #[serde(skip)]
    Scoped {
        id: u64,
        request: Box<Request>,
    },
    #[cfg(target_os = "macos")]
    #[serde(skip)]
    Menu(String),
    #[cfg(target_os = "macos")]
    #[serde(skip)]
    FinderPictures(serde_json::Value),
    #[cfg(target_os = "macos")]
    Share(session::share::Item),
    NewWindow {
        key: Option<String>,
        #[serde(default)]
        tab: bool,
    },
    SwitchWindow(desktop::picker::Action),
    WindowPin {
        active: bool,
    },
    Fullscreen {
        action: fullscreen::Action,
    },
    #[serde(skip)]
    WindowLaunchFailed,
    Open,
    OpenLink {
        destination: String,
    },
    #[serde(skip)]
    DirectoryFound {
        id: u64,
        version: u64,
        path: std::path::PathBuf,
    },
    #[serde(skip)]
    FileLoaded {
        id: u64,
        version: u64,
        temporary: bool,
        closed: Option<Box<recents::closed::Ticket>>,
        result: Box<std::io::Result<(document::Document, serde_json::Value)>>,
    },
    CancelOpen {
        id: u64,
    },
    Versions(versions::Operation),
    #[serde(skip)]
    HistoryFinished(Box<session::local_history::Completion>),
    CheckDisk {
        id: u64,
        #[serde(default)]
        bases: Option<Vec<(u64, String)>>,
    },
    #[serde(skip)]
    DiskChecked(session::disk::Checked),
    PreviewDisk {
        id: u64,
        page: u64,
    },
    #[serde(skip)]
    DiskPreviewed(Box<session::disk::Previewed>),
    DiskAction(session::disk::Action),
    #[serde(skip)]
    DiskCompleted(Box<session::disk::Completed>),
    OpenExternal {
        url: String,
    },
    #[serde(skip)]
    ExternalFailed,
    Recents {
        action: String,
        key: Option<String>,
    },
    ReopenClosed,
    RememberSelection(recents::closed::Position),
    OpenRecent {
        key: String,
        folder: bool,
    },
    RevealEntry {
        key: String,
    },
    #[serde(skip)]
    RevealFailed,
    EntryPath {
        key: String,
        id: u64,
    },
    CreateEntry(folder::create::Create),
    RelocateEntry(folder::relocate::Relocate),
    TrashEntry(folder::trash::Trash),
    #[serde(skip)]
    EntryCreated(Box<folder::create::Done>),
    ChooseFolder,
    DocumentFolder,
    FolderVisibility {
        key: String,
        hidden: bool,
    },
    OpenEntry {
        key: String,
    },
    #[serde(skip)]
    EntryLoaded {
        version: u64,
        opened: Box<folder::OpenResult>,
    },
    SearchEntry {
        id: u64,
        key: String,
        query: String,
        sensitive: bool,
        #[serde(default)]
        whole: bool,
        #[serde(default)]
        regex: bool,
    },
    StopEntrySearch,
    #[serde(skip)]
    EntryMatches(folder::Matches),
    ListFolder {
        key: String,
    },
    WatchFolder(folder::watch::Watch),
    #[serde(skip)]
    FolderWatched(Box<folder::watch::Outcome>),
    #[serde(skip)]
    FolderListed(Box<folder::Listing>),
    Draft {
        text: String,
        #[serde(default, rename = "draftTicket")]
        ticket: Option<u64>,
    },
    DraftPages {
        #[serde(default, rename = "draftTicket")]
        ticket: Option<u64>,
        #[serde(flatten)]
        update: drafts::Update,
    },
    #[serde(skip)]
    PageDraftDone {
        version: u64,
        ticket: Option<u64>,
        success: bool,
    },
    ExportHtml {
        html: String,
    },
    // Keep malformed profiles in this request's reply channel, too.
    ExportShortcuts(serde_json::Value),
    ExportLocation(export_location::Request),
    ExportDiagram(export::Diagram),
    ExportImage(export::PageImage),
    PandocTool(session::pandoc_tool::Request),
    ImportDocument,
    ImportDropped {
        name: String,
        data: String,
    },
    ExportDocument {
        format: rillmark_native::convert::Output,
        text: String,
        #[serde(default)]
        diagrams: Vec<rillmark_native::convert::DiagramBitmap>,
        #[serde(rename = "coverPng")]
        cover: Option<rillmark_native::convert::CoverBitmap>,
        #[serde(default)]
        settings: rillmark_native::convert::ExportSettings,
    },
    #[serde(skip)]
    Imported {
        id: u64,
        version: u64,
        result: Box<std::io::Result<rillmark_native::convert::Imported>>,
    },
    #[serde(skip)]
    Converted(serde_json::Value),
    PdfCopy {
        plan: Box<rillmark_native::pdf_copy::Plan>,
    },
    #[serde(skip)]
    PdfCopied {
        document: u64,
        message: String,
    },
    StreamExport(export_stream::Command),
    #[serde(skip)]
    ExportWritten(export_stream::Ack),
    Print,
    #[cfg(target_os = "macos")]
    SpellWord(spell::Lookup),
    #[cfg(target_os = "macos")]
    CheckGrammar(grammar::Query),
    #[cfg(target_os = "macos")]
    SystemPhrase(replacement::Query),
    #[cfg(target_os = "macos")]
    LookupDefinition(dictionary::Query),
    #[cfg(target_os = "macos")]
    #[serde(skip)]
    DefinitionReady(dictionary::Reply),
    CopyImage(document::ImageCopy),
    MovePicture(folder::picture::Command),
    UploadImage(rillmark_native::uploader::Upload),
    #[serde(skip)]
    UploadedImage(serde_json::Value),
    LocalMedia(folder::media::Query),
    #[serde(skip)]
    MediaReady(Box<folder::media::Reply>),
    Image {
        #[serde(default, rename = "localPath")]
        local_path: bool,
        #[serde(rename = "locationId")]
        location_id: Option<u64>,
        path: String,
        base: Option<u64>,
        #[serde(rename = "siteRoot")]
        site_root: Option<String>,
        #[serde(rename = "entryKey")]
        entry_key: Option<String>,
    },
    SaveAs {
        text: String,
    },
    Save {
        text: String,
    },
    FindPages {
        request: rillmark_native::scan::Find,
    },
    CancelFindPages {
        id: u64,
    },
    #[serde(skip)]
    SearchDone {
        id: u64,
        version: u64,
        cancelled: std::sync::Arc<std::sync::atomic::AtomicBool>,
        result: serde_json::Value,
    },
    SavePages {
        #[serde(rename = "asNew")]
        as_new: bool,
        page: u64,
        patches: Vec<document::Patch>,
    },
    LiveSavePages {
        #[serde(default)]
        history: Vec<Vec<document::Patch>>,
        #[serde(default)]
        redo: Vec<Vec<document::Patch>>,
        id: u64,
        page: u64,
        patches: Vec<document::Patch>,
    },
    FinishLiveSave {
        id: u64,
        page: u64,
        patches: Vec<document::Patch>,
        checkpoint: Option<Vec<document::Patch>>,
    },
    AbortLiveSave {
        id: u64,
    },
    #[serde(skip)]
    LiveResult(Box<session::live::Completion>),
    #[serde(skip)]
    PagesSaved(Box<std::io::Result<(document::Document, serde_json::Value)>>),
    Page {
        offset: u64,
    },
    ReadWindow(window::Span),
    ReadIndex {
        #[serde(flatten)]
        span: window::Span,
        #[serde(default)]
        patches: Vec<document::Patch>,
        #[serde(default, rename = "withMath")]
        with_math: bool,
    },
    ReadMath {
        #[serde(flatten)]
        span: window::Span,
        cursor: Option<Box<document::MathCursor>>,
        #[serde(default)]
        patches: Vec<document::Patch>,
    },
    ReadReferences {
        #[serde(flatten)]
        span: window::Span,
        cursor: Option<Box<document::ScanCursor>>,
        #[serde(default)]
        patches: Vec<document::Patch>,
    },
    ReadMetrics {
        #[serde(flatten)]
        span: window::Span,
        #[serde(default)]
        metrics: rillmark_native::metrics::Metrics,
        #[serde(default, rename = "linesOnly")]
        lines_only: bool,
        #[serde(default)]
        patches: Vec<document::Patch>,
    },
    ReadHeadings {
        #[serde(flatten)]
        span: window::Span,
        #[serde(default)]
        scanner: Box<rillmark_native::headings::Scanner>,
        #[serde(default)]
        patches: Vec<document::Patch>,
    },
    #[serde(skip)]
    WindowDone(window::Done),
    Ready,
    #[serde(skip)]
    ProbeHidden,
    #[serde(skip)]
    ProbeFailed,
    Painted {
        loaded: bool,
        large: bool,
        name: String,
        #[serde(default, rename = "webMs")]
        web_ms: Option<Box<serde_json::Value>>,
    },
    #[serde(skip)]
    Incoming(std::path::PathBuf),
    Dirty {
        dirty: bool,
    },
    New,
    #[serde(skip)]
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Close,
    #[serde(skip)]
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Quit,
    #[serde(skip)]
    CloseReply {
        serial: u64,
        state: u8,
    },
}

// Bind renderer work to the document the user was actually seeing. Native
// workers and OS requests never supply this envelope through JSON.
#[derive(Deserialize)]
struct Envelope {
    #[serde(default, rename = "documentId")]
    id: u64,
    #[serde(default, rename = "writeTicket")]
    ticket: Option<u64>,
    #[serde(flatten)]
    request: Request,
}
fn decode_ipc(raw: &str) -> serde_json::Result<Request> {
    let Envelope {
        id,
        ticket,
        request,
    } = serde_json::from_str(raw)?;
    if let Some(ticket) = ticket {
        if !(1..=9_007_199_254_740_991).contains(&ticket)
            || !matches!(
                &request,
                Request::Save { .. } | Request::SaveAs { .. } | Request::SavePages { .. }
            )
        {
            return Err(serde::de::Error::custom("保存编号无效"));
        }
        return Ok(Request::TrackedWrite {
            ticket,
            request: Box::new(Request::Scoped {
                id,
                request: Box::new(request),
            }),
        });
    }
    Ok(match request {
        Request::Ready
        | Request::Painted { .. }
        | Request::Print
        | Request::Fullscreen { .. }
        | Request::WindowPin { .. }
        | Request::ChooseFolder
        | Request::SearchEntry { .. }
        | Request::StopEntrySearch
        | Request::WatchFolder(_)
        | Request::ListFolder { .. } => request,
        _ => Request::Scoped {
            id,
            request: Box::new(request),
        },
    })
}

fn print_result(result: Result<(), impl std::fmt::Display>) -> Option<serde_json::Value> {
    result
        .err()
        .map(|e| json!({"type":"error","message":format!("无法打开打印窗口：{e}")}))
}

fn can_discard(dirty: bool, confirm: impl FnOnce() -> bool) -> bool {
    !dirty || confirm()
}

fn confirm_discard() -> bool {
    MessageDialog::new()
        .set_level(MessageLevel::Warning)
        .set_title("Rillmark")
        .set_description("当前文档有未保存的更改。确定放弃这些更改吗？选择“否”可返回编辑器保存。")
        .set_buttons(MessageButtons::YesNo)
        .show()
        == MessageDialogResult::Yes
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let started = std::time::Instant::now();
    #[cfg(target_os = "macos")]
    if dictionary::worker() {
        return Ok(());
    }
    // Diagnostic mode only. Keep out document paths and user content.
    let tracing = std::env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == "--measure-startup");
    let milestone = move |name: &str| {
        if tracing {
            eprintln!(
                "rillmark {name} {:.3}",
                started.elapsed().as_secs_f64() * 1000.
            );
        }
    };
    milestone("main");
    desktop::run(started, tracing, milestone)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_closes_immediately_dirty_requires_explicit_acceptance() {
        assert!(can_discard(false, || panic!("must not prompt")));
        assert!(!can_discard(true, || false));
        assert!(can_discard(true, || true));
        assert!(serde_json::from_str::<Request>(r#"{"op":"close"}"#).is_err());
        assert!(matches!(
            serde_json::from_str(r#"{"op":"dirty","dirty":true}"#),
            Ok(Request::Dirty { dirty: true })
        ));
    }

    #[test]
    fn picture_move_requires_document_scope_and_replay_accepts_only_the_host_token() {
        let command=decode_ipc(r#"{"op":"movePicture","documentId":12,"id":8,"action":"move","source":"图.png","destination":"./新.png","data":"preview"}"#).unwrap();
        assert!(
            matches!(command,Request::Scoped{id:12,request} if matches!(*request,Request::MovePicture(_)))
        );
        assert!(
            decode_ipc(r#"{"op":"movePicture","documentId":12,"id":9,"action":"undo","token":1}"#)
                .is_ok()
        );
        assert!(decode_ipc(r#"{"op":"movePicture","documentId":12,"id":9,"action":"undo","token":1,"source":"x"}"#).is_err());
    }

    #[test]
    fn only_packaged_editor_can_navigate() {
        let navigate = initial_navigation();
        assert!(!navigate("about:blank".into()));
        assert!(navigate(ENTRY.into()));
        assert!(!navigate(ENTRY.into()));
        assert!(allowed(ENTRY));
        for url in [
            "https://example.org",
            "file:///tmp/index.html",
            "rillmark://localhost.evil/index.html",
            "rillmark://localhost/index.html?other",
        ] {
            assert!(!allowed(url));
        }
    }

    #[test]
    fn protocol_does_not_expose_files_or_remote_resources() {
        for path in ["/", "/../Cargo.toml", "/etc/hosts", "/index.html/.."] {
            assert_eq!(asset(path).status(), 404);
        }
        let page = asset("/index.html");
        assert_eq!(page.body().as_ref(), EDITOR);
        let policy = page.headers()[header::CONTENT_SECURITY_POLICY]
            .to_str()
            .unwrap();
        assert!(policy.contains("default-src 'none'"));
        assert!(policy.contains("frame-src 'none'"));
    }

    #[test]
    fn print_errors_reach_the_editor() {
        assert!(matches!(
            serde_json::from_str(r#"{"op":"print"}"#),
            Ok(Request::Print)
        ));
        assert_eq!(print_result(Ok::<(), &str>(())), None);
        let error = print_result(Err("print failure")).unwrap();
        assert_eq!(error["type"], "error");
        assert!(error["message"].as_str().unwrap().contains("print failure"));
    }

    #[test]
    fn export_accepts_html_without_exposing_destination_selection_to_webview() {
        let request = serde_json::from_str(r#"{"op":"exportHtml","html":"<p>导出</p>"}"#);
        assert!(matches!(request,Ok(Request::ExportHtml{html}) if html == "<p>导出</p>"));
    }
}
