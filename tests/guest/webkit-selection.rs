// Built with rustc exclusively inside tests/linux-guest.py. The test runs in
// a private Xvfb with a single GTK window; no keys go to a host display.
#[path = "webkit-page.rs"]
mod page;
use page::Ptr;
use std::{cell::Cell, ffi::c_ulong, process::exit};
#[cfg(ime)]
const LABEL: &str = "IME";
#[cfg(not(ime))]
const LABEL: &str = "SELECTION";

#[link(name = "gtk-3")]
#[link(name = "gdk-3")]
#[link(name = "X11")]
#[link(name = "Xtst")]
unsafe extern "C" {
    fn gtk_widget_get_window(view: Ptr) -> Ptr;
    fn gdk_window_get_toplevel(window: Ptr) -> Ptr;
    fn gdk_window_get_display(window: Ptr) -> Ptr;
    fn gdk_x11_window_get_xid(window: Ptr) -> c_ulong;
    fn gdk_x11_display_get_xdisplay(display: Ptr) -> Ptr;
    fn XSetInputFocus(d: Ptr, window: c_ulong, revert: i32, time: c_ulong) -> i32;
    fn XGetInputFocus(d: Ptr, window: *mut c_ulong, revert: *mut i32) -> i32;
    fn XKeysymToKeycode(d: Ptr, key: c_ulong) -> u8;
    fn XTestFakeKeyEvent(d: Ptr, key: u32, pressed: i32, delay: c_ulong) -> i32;
    fn XSync(d: Ptr, discard: i32) -> i32;
}

fn send(view: Ptr, keys: &[(u8, bool)]) {
    unsafe {
        let window = gdk_window_get_toplevel(gtk_widget_get_window(view));
        let display = gdk_x11_display_get_xdisplay(gdk_window_get_display(window));
        let xid = gdk_x11_window_get_xid(window);
        let (mut focused, mut revert) = (0, 0);
        XGetInputFocus(display, &mut focused, &mut revert);
        if focused != xid {
            XSetInputFocus(display, xid, 1, 0);
            XGetInputFocus(display, &mut focused, &mut revert);
        }
        if focused != xid || xid == 0 {
            eprintln!("Could not focus WebKitGTK test window");
            exit(1);
        }
        let emit = |key, pressed| {
            let code = XKeysymToKeycode(display, key);
            if code == 0 || XTestFakeKeyEvent(display, code.into(), pressed, 0) == 0 {
                eprintln!("Cannot send key {key} to test window");
                exit(1)
            }
        };
        for &(key, ctrl) in keys {
            if ctrl {
                emit(0xffe3, 1)
            }
            let shift = ctrl && key == b'u';
            if shift {
                emit(0xffe1, 1)
            }
            let code = match key {
                b'\r' => 0xff0d,
                0x1b => 0xff1b,
                _ => key.into(),
            };
            emit(code, 1);
            emit(code, 0);
            if shift {
                emit(0xffe1, 0)
            }
            if ctrl {
                emit(0xffe3, 0)
            }
        }
        XSync(display, 0);
    }
}

thread_local! {static STEP:Cell<usize>=const{Cell::new(0)};}
extern "C" fn ready(view: Ptr) -> i32 {
    let title = page::message(view);
    #[cfg(ime)]
    const STEPS: [(&str, &[(u8, bool)]); 2] = [
        (
            "preedit",
            &[
                (b'u', true),
                (b'9', false),
                (b'9', false),
                (b'9', false),
                (b'6', false),
            ],
        ),
        ("commit", &[(b'\r', false)]),
    ];
    #[cfg(not(ime))]
    const STEPS: [(&str, &[(u8, bool)]); 3] = [
        (
            "type",
            &[
                (b'a', false),
                (b'b', false),
                (b'c', false),
                (b's', true),
                (b'/', true),
            ],
        ),
        ("undo", &[(b'z', true)]),
        ("redo", &[(b'y', true)]),
    ];
    let index = STEP.get();
    if let Some(&(name, keys)) = STEPS.get(index) {
        if name == "commit" && title == "selection-cancel" {
            STEP.set(index + 1);
            send(view, &[(0x1b, false)]);
            println!("RILLMARK_{LABEL}_KEYS cancel");
        } else if title == format!("selection-{name}") {
            STEP.set(index + 1);
            send(view, keys);
            println!("RILLMARK_{LABEL}_KEYS {name}");
        }
    } else if let Some(result) = title.strip_prefix("probe-ready ") {
        println!("RILLMARK_{LABEL}_OK {result}");
        exit(0)
    }
    1
}

fn main() {
    assert_eq!(std::env::var("HOME").as_deref(), Ok("/home/probe"));
    assert_eq!(std::env::var("DISPLAY").as_deref(), Ok(":99"));
    page::run(LABEL, include_str!(env!("RILLMARK_WEBKIT_JS")), ready)
}
