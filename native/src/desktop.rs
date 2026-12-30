//! Every IPC sender, asynchronous read and worker completion carries the
//! lifetime of its originating WebView. Only OS opens use current focus.
mod closing;
mod diagnostics;
pub(super) mod picker;
#[cfg(target_os = "macos")]
mod tabs;
use crate::{
    ENTRY, Request, allowed, asset, decode_ipc, fullscreen, initial_navigation, print_result,
    session::Session,
    surfaces::{Id, Routes},
};
use rfd::{MessageDialog, MessageLevel};
use serde_json::json;
use std::{error::Error, time::Instant};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy, EventLoopWindowTarget},
    window::{Window, WindowBuilder, WindowId},
};
use wry::{NewWindowResponse, PermissionResponse, WebView, WebViewBuilder};

pub struct Message {
    pub owner: Id,
    pub request: Request,
}

struct Editor {
    // Drop WebView before its host window and WebContext.
    view: WebView,
    #[cfg(target_os = "macos")]
    _tab_button: tabs::Button,
    window: Window,
    #[cfg(windows)]
    _context: wry::WebContext,
    session: Session,
    screen: fullscreen::State,
    #[cfg(target_os = "macos")]
    titlebar: crate::titlebar::Titlebar,
}

type Editors = Routes<WindowId, Editor>;

fn separate_windows() -> bool {
    std::env::args_os()
        .skip(1)
        .take_while(|arg| arg != "--")
        .any(|arg| arg == "--separate-windows")
        || std::env::var_os("RILLMARK_SEPARATE_WINDOWS").is_some_and(|v| v == "1")
}

// A sibling owns a fresh WebView, session, command history and draft lease.
// No document text or directory authority is copied to that editor.
fn add_sibling(
    editors: &mut Editors,
    target: &EventLoopWindowTarget<Message>,
    proxy: &EventLoopProxy<Message>,
    session: Session,
    tab_parent: Option<Id>,
) -> Result<Id, Box<dyn Error>> {
    let id = editors.add(|id| build(target, proxy.clone(), id, session, false, |_| {}))?;
    // Binding is optional. A genuine sibling with its own session is also
    // the fallback if AppKit or this platform does not support tab groups.
    #[cfg(target_os = "macos")]
    if let Some(parent) = tab_parent {
        tabs::attach(editors, parent, id);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = tab_parent;
    if let Some(editor) = editors.get_mut(id) {
        editor.window.set_focus();
        let _ = editor.view.focus();
    }
    Ok(id)
}

fn build(
    target: &EventLoopWindowTarget<Message>,
    proxy: EventLoopProxy<Message>,
    owner: Id,
    session: Session,
    tracing: bool,
    milestone: impl Fn(&str) + Copy + Send + Sync + 'static,
) -> Result<(WindowId, Editor), Box<dyn Error>> {
    let builder = WindowBuilder::new();
    #[cfg(windows)]
    let builder = {
        use tao::{
            dpi::PhysicalSize,
            platform::windows::{IconExtWindows, WindowBuilderExtWindows},
            window::Icon,
        };
        // Load small (caption) and large (taskbar / task switcher) icons
        // directly from the executable, including for secondary windows.
        let icon = |side| Icon::from_resource(1, Some(PhysicalSize::new(side, side))).ok();
        builder
            .with_window_icon(icon(32))
            .with_taskbar_icon(icon(64))
    };
    #[cfg(target_os = "macos")]
    let builder = tabs::independent(builder, owner);
    let window = builder
        .with_title("Rillmark")
        .with_inner_size(LogicalSize::new(1040., 800.))
        .with_min_inner_size(LogicalSize::new(520., 380.))
        .build(target)?;
    milestone("window");
    #[cfg(target_os = "macos")]
    let tab_button = tabs::Button::install(&window, proxy.clone(), owner);
    #[cfg(target_os = "macos")]
    milestone("tab-button");
    #[cfg(windows)]
    let mut context = wry::WebContext::new(Some(crate::web_profile::local()?));
    #[cfg(windows)]
    milestone("profile");
    #[cfg(windows)]
    let builder = WebViewBuilder::new_with_web_context(&mut context);
    #[cfg(not(windows))]
    let builder = WebViewBuilder::new();
    #[cfg(target_os = "macos")]
    let builder = builder.with_initialization_script("window.__rillMac=true;");
    let builder = if tracing {
        builder.with_initialization_script("window.__rillWebMs=Object.create(null);")
    } else {
        builder
    };
    // An empty startup window receives no "opened" message. Announce
    // receipt support before its first possible keystroke as well.
    let builder = builder
        .with_initialization_script("window.__rillFileTickets=1;")
        .with_custom_protocol("rillmark".into(), move |_, req| {
            let path = req.uri().path();
            if tracing && path == "/index.html" {
                milestone("editor-request");
            }
            asset(path)
        })
        .with_navigation_handler(initial_navigation())
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_permission_handler(|_| PermissionResponse::Deny)
        .with_download_started_handler(|_, _| false)
        .with_devtools(false)
        .with_ipc_handler(move |request| {
            if allowed(&request.uri().to_string())
                && let Ok(message) = decode_ipc(request.body())
            {
                if tracing && matches!(message, Request::Ready) {
                    milestone("ready-ipc");
                }
                let _ = proxy.send_event(Message {
                    owner,
                    request: message,
                });
            }
        })
        .with_url(ENTRY);
    #[cfg(target_os = "linux")]
    let view = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        builder.build_gtk(window.default_vbox().ok_or("Missing GTK container")?)?
    };
    #[cfg(not(target_os = "linux"))]
    let view = builder.build(&window)?;

    milestone("webview");

    Ok((
        window.id(),
        Editor {
            view,
            #[cfg(target_os = "macos")]
            _tab_button: tab_button,
            window,
            session,
            #[cfg(windows)]
            _context: context,
            screen: fullscreen::State::default(),
            #[cfg(target_os = "macos")]
            titlebar: crate::titlebar::Titlebar::default(),
        },
    ))
}

impl Editor {
    fn resized(&mut self) {
        if let Some(reply) = self.screen.changed(self.window.fullscreen().is_some()) {
            let _ = self
                .view
                .evaluate_script(&format!("window.rillNative?.({reply});"));
        }
    }

    fn release(&mut self) {
        self.session.remember_close();
        if self.session.clear_draft().is_err() {
            MessageDialog::new()
                .set_title("Rillmark")
                .set_level(MessageLevel::Warning)
                .set_description("无法清除本机恢复草稿。下次启动时可能再次提示恢复。")
                .show();
        }
    }

    fn dispatch(
        &mut self,
        owner: Id,
        request: Request,
        proxy: &EventLoopProxy<Message>,
        tracing: bool,
        milestone: impl Fn(&str) + Copy + Send + 'static,
    ) {
        let Self {
            view,
            window,
            session,
            screen,
            #[cfg(target_os = "macos")]
            titlebar,
            ..
        } = self;
        if matches!(request, Request::Ready) {
            milestone("ready")
        }
        // Position hints are scoped and ephemeral. Do not make
        // AppKit or the window manager rebuild the title per caret.
        if matches!(&request, Request::Scoped {request, ..} if matches!(**request, Request::RememberSelection(_)))
        {
            let _ = session.dispatch(request, |_| {});
            return;
        }
        let completion = proxy.clone();
        let reply = match request {
            #[cfg(target_os = "macos")]
            Request::Scoped { id, request: inner } if matches!(&*inner, Request::Share(_)) => {
                let Request::Share(item) = *inner else {
                    unreachable!()
                };
                session.share(window, id, &item)
            }
            Request::Print if !session.saving() => print_result(view.print()),
            Request::WindowPin { active } => Some(crate::window_pin::apply(window, active)),
            Request::Fullscreen { action } => Some(screen.apply(window, action)),
            _ => session
                .dispatch(request, move |outcome| {
                    let _ = completion.send_event(Message {
                        owner,
                        request: outcome,
                    });
                })
                .unwrap_or_else(|err| {
                    Some(json!({
                        "type":"error","message":err.to_string()
                    }))
                }),
        };
        window.set_title(&session.title());
        #[cfg(target_os = "macos")]
        titlebar.refresh(window, session);
        for mut response in reply.into_iter().chain(session.take_cleanup_warning()) {
            if response["type"] == "opened" {
                response["documentId"] = session.document_id().into();
                response["writeTickets"] = true.into();
                response["draftTickets"] = true.into();
                // Older desktop hosts have no prepared/finish channel.
                // The page falls back to the locked save there.
                if response["large"] == true {
                    response["liveSave"] = true.into();
                    response["liveUndo"] = true.into();
                    #[cfg(target_os = "macos")]
                    {
                        response["editedIndex"] = true.into();
                        response["mathIndex"] = true.into();
                        response["referenceIndex"] = true.into();
                    }
                }
                milestone("document");
            }
            let script = format!("window.rillNative({response});");
            let evaluation = if tracing && response["type"] == "opened" {
                let command = diagnostics::script(&script);
                let reporter = proxy.clone();
                view.evaluate_script_with_callback(&command, move |status| {
                    if diagnostics::report(&status, milestone) {
                        let _ = reporter.send_event(Message {
                            owner,
                            request: Request::ProbeFailed,
                        });
                    }
                })
            } else {
                view.evaluate_script(&script)
            };
            if let Err(error) = evaluation {
                eprintln!("无法更新编辑器：{error}");
            }
        }
    }
}

pub fn run(
    started: Instant,
    tracing: bool,
    milestone: impl Fn(&str) + Copy + Send + Sync + 'static,
) -> Result<(), Box<dyn Error>> {
    let (session, mut pending_files) = Session::launch_batch(std::env::args_os().skip(1), started);
    milestone("session");
    let mut first_ready = false;
    #[cfg(windows)]
    let mut taskbar = (!tracing).then(crate::taskbar::identify).flatten();
    let event_loop = EventLoopBuilder::<Message>::with_user_event().build();
    milestone("event-loop");
    let proxy = event_loop.create_proxy();
    let mut editors = Editors::new();
    let focus = editors.focus();
    #[cfg(target_os = "macos")]
    let _menu = {
        let proxy = proxy.clone();
        let focus = focus.clone();
        crate::menu::install(move |command| {
            let Some(owner) = focus.current() else { return };
            let request = match command.as_str() {
                "quit" => Request::Quit,
                "close" => Request::Close,
                _ => Request::Menu(command),
            };
            let _ = proxy.send_event(Message { owner, request });
        })?
    };
    #[cfg(target_os = "macos")]
    milestone("menu");
    let first =
        editors.add(|id| build(&event_loop, proxy.clone(), id, session, tracing, milestone))?;
    // Occluded WebKit windows may suspend requestAnimationFrame indefinitely.
    let mut probe_deadline = None;
    let mut closing = closing::Close::default();
    let separate = tracing || separate_windows();
    event_loop.run(move |event, target, flow| {
        *flow = ControlFlow::Wait;
        if let Some(deadline) = probe_deadline {
            if Instant::now() < deadline {
                *flow = ControlFlow::WaitUntil(deadline);
            } else {
                probe_deadline = None;
                if let Some(editor) = editors.get_mut(first) {
                    let reporter = proxy.clone();
                    let _ = editor.view.evaluate_script_with_callback(
                        "document.hidden",
                        move |state| {
                            if state == "true" {
                                milestone("occluded");
                                let _ = reporter.send_event(Message {
                                    owner: first,
                                    request: Request::ProbeHidden,
                                });
                            }
                        },
                    );
                }
            }
        }
        closing.tick(&mut editors, flow);
        let Message { owner, request } = match event {
            // Pace creation through the event loop. Do not hold the first
            // window's read or any pending close replies behind a batch.
            Event::MainEventsCleared
                if first_ready && !closing.active() && !pending_files.is_empty() =>
            {
                let Some(owner) = focus.current() else { return };
                let path = pending_files.pop_front().unwrap();
                let sibling = !separate && {
                    let args = [
                        "--new-window".into(),
                        "--".into(),
                        path.clone().into_os_string(),
                    ];
                    let child = Session::launch(args.into_iter(), Instant::now());
                    add_sibling(&mut editors, target, &proxy, child, None).is_ok()
                };
                if !sibling {
                    let report = proxy.clone();
                    let warn = move |request| {
                        let _ = report.send_event(Message { owner, request });
                    };
                    if crate::new_window::open_path(path, warn).is_err() {
                        let _ = proxy.send_event(Message {
                            owner,
                            request: Request::WindowLaunchFailed,
                        });
                    }
                }
                if !pending_files.is_empty() {
                    *flow = ControlFlow::Poll;
                }
                return;
            }
            Event::WindowEvent {
                window_id,
                event: WindowEvent::Focused(true),
                ..
            } => {
                if let Some(owner) = editors.activate(&window_id)
                    && let Some(editor) = editors.get_mut(owner)
                {
                    editor.resized();
                }
                return;
            }
            Event::WindowEvent {
                window_id,
                event: WindowEvent::Resized(_),
                ..
            } => {
                if let Some(owner) = editors.owner(&window_id)
                    && let Some(editor) = editors.get_mut(owner)
                {
                    editor.resized();
                }
                return;
            }
            Event::WindowEvent {
                window_id,
                event: WindowEvent::CloseRequested,
                ..
            } => {
                let Some(owner) = editors.owner(&window_id) else {
                    return;
                };
                Message {
                    owner,
                    request: Request::Close,
                }
            }
            Event::Opened { urls } => {
                let Some(owner) = focus.current() else { return };
                let mut paths = urls.into_iter().filter_map(|u| u.to_file_path().ok());
                let Some(path) = paths.next() else {
                    return;
                };
                if !tracing {
                    pending_files.extend(paths);
                }
                Message {
                    owner,
                    request: Request::Incoming(path),
                }
            }
            Event::UserEvent(message) => message,
            _ => return,
        };
        match request {
            Request::Close | Request::Quit => {
                closing.begin(
                    &mut editors,
                    owner,
                    matches!(request, Request::Quit),
                    &proxy,
                );
                closing.tick(&mut editors, flow);
                return;
            }
            Request::CloseReply { serial, state } => {
                closing.answer(&mut editors, owner, serial, state);
                if focus.current().is_none() {
                    *flow = ControlFlow::Exit
                }
                return;
            }
            Request::Incoming(_) => closing.cancel(&mut editors),
            _ => {}
        }
        if let Request::Scoped { id, request: inner } = &request
            && let Request::SwitchWindow(action) = &**inner
        {
            if !closing.active() {
                picker::handle(&mut editors, owner, *id, action);
            }
            return;
        }
        if !separate
            && let Request::Scoped { id, request: inner } = &request
            && let Request::NewWindow { key, tab } = &**inner
        {
            if closing.active() {
                return;
            }
            let Some(editor) = editors.get_mut(owner) else {
                return;
            };
            if editor.session.document_id() == *id && !editor.session.saving() {
                match editor.session.window_entry(key.as_deref()) {
                    Ok(entry) => {
                        if add_sibling(
                            &mut editors,
                            target,
                            &proxy,
                            Session::child(entry),
                            tab.then_some(owner),
                        )
                        .is_ok()
                        {
                            return;
                        }
                        // Retain the original process launch when Wry cannot
                        // allocate a sibling on this platform or desktop.
                    }
                    Err(_) => {
                        editor.dispatch(
                            owner,
                            Request::WindowLaunchFailed,
                            &proxy,
                            tracing,
                            milestone,
                        );
                        return;
                    }
                }
            }
        }
        let Some(editor) = editors.get_mut(owner) else {
            return;
        };
        let session = &mut editor.session;
        let probe = match request {
            Request::WindowDone(done) => {
                let data = session.finish_window(done);
                if let Err(error) = editor
                    .view
                    .evaluate_script(&format!("window.rillNative({data});"))
                {
                    eprintln!("无法更新编辑器：{error}");
                }
                return;
            }
            Request::ProbeHidden => session.skip_hidden(),
            Request::ProbeFailed if tracing => {
                Some(json!({"error":"content-failed","loaded":false}))
            }
            Request::Painted {
                loaded,
                large,
                name,
                web_ms,
            } => {
                milestone(if loaded { "file-frame" } else { "blank-frame" });
                #[cfg(windows)]
                if let Some(id) = taskbar.take() {
                    crate::taskbar::publish(id);
                }
                let mut result = session.painted(loaded, large, name);
                if tracing
                    && owner == first
                    && let Some(input) = web_ms
                    && let Some(output) = result.as_mut()
                    && let Some(phases) = diagnostics::web_phases(&input)
                {
                    output["web_phases_ms"] = phases;
                }
                result
            }
            other => {
                let initial = owner == first && matches!(other, Request::Ready);
                first_ready |= initial;
                let arm = tracing && initial;
                editor.dispatch(owner, other, &proxy, tracing, milestone);
                if arm {
                    let due = diagnostics::visibility_deadline(started, Instant::now());
                    probe_deadline = Some(due);
                    *flow = ControlFlow::WaitUntil(due);
                }
                return;
            }
        };
        if let Some(result) = probe {
            use std::io::Write;
            let _ = writeln!(std::io::stdout().lock(), "{result}");
            *flow = ControlFlow::Exit;
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tab_intent_is_explicit_and_scoped_to_the_requesting_editor() {
        for (extra, expected) in [("", false), (r#","tab":true"#, true)] {
            let message = format!(r#"{{"op":"newWindow","documentId":2{extra}}}"#);
            assert!(
                matches!(decode_ipc(&message).unwrap(),Request::Scoped{id:2,request} if matches!(*request,Request::NewWindow{key:None,tab} if tab==expected))
            );
        }
    }
    #[test]
    fn concurrent_open_callbacks_with_identical_generations_are_routed_by_owner() {
        let dir = tempfile::tempdir().unwrap();
        let mut sessions = Routes::new();
        let (tx, rx) = std::sync::mpsc::channel();
        let mut ids = Vec::new();
        for name in ["甲.md", "乙.md", "丙.md"] {
            let path = dir.path().join(name);
            std::fs::write(&path, name).unwrap();
            let id = sessions
                .add(|_| {
                    Ok((
                        name,
                        Session::launch([path.into_os_string()].into_iter(), Instant::now()),
                    ))
                })
                .unwrap();
            ids.push(id);
            let sender = tx.clone();
            let info = sessions
                .get_mut(id)
                .unwrap()
                .dispatch(Request::Ready, move |request| {
                    sender.send(Message { owner: id, request }).unwrap()
                })
                .unwrap()
                .unwrap();
            assert_eq!(info["type"], "openingFile");
            assert_eq!(info["id"], 1);
        }
        sessions.remove(ids[0]);
        sessions.activate(&"乙.md");
        drop(tx);
        let mut accepted = 0;
        for message in rx {
            let Some(s) = sessions.get_mut(message.owner) else {
                continue;
            };
            let info = s
                .dispatch(message.request, |_| panic!("unexpected nested call"))
                .unwrap()
                .unwrap();
            assert_eq!(
                info["text"],
                if message.owner == ids[1] {
                    "乙.md"
                } else {
                    "丙.md"
                }
            );
            assert_eq!(s.document_id(), 1);
            accepted += 1;
        }
        assert_eq!(accepted, 2);
        assert_eq!(sessions.focus().current(), Some(ids[1]));
    }
}
