//! Drive only the Xvfb display in the disposable, offline Ubuntu test image.
//! The packaged editor runs unmodified, without a JavaScript test bridge.
use std::{
    ffi::{CStr, c_char, c_int, c_uint, c_ulong, c_void},
    fs,
    path::Path,
    process::Command,
    thread::sleep,
    time::{Duration, Instant},
};
#[path = "linux-history.rs"]
mod history;
#[path = "linux-large-edit.rs"]
mod large_edit;
#[path = "wayland-view.rs"]
mod wayland_view;
type Display = *mut c_void;
type Window = c_ulong;
type Atom = c_ulong;
const CTRL: u64 = 0xffe3;
const HOME: u64 = 0xff50;
const RIGHT: u64 = 0xff53;
const DELETE: u64 = 0xffff;
const FILE: &str = "/home/probe/edge.md";
const CLEAN: &str = "edge.md — Rillmark";

// GTK creates temporary helper windows during startup. A child may vanish
// between XQueryTree and the synchronously read _NET_WM_NAME property.
#[repr(C)]
struct XError {
    kind: c_int,
    display: Display,
    resource: c_ulong,
    serial: c_ulong,
    code: u8,
    request: u8,
    minor: u8,
}
type Handler = unsafe extern "C" fn(Display, *mut XError) -> c_int;
unsafe extern "C" fn allow_expired_title(_: Display, event: *mut XError) -> c_int {
    // Only BadWindow during X_GetProperty, and only during discovery.
    if unsafe { (*event).code == 3 && (*event).request == 20 } {
        return 0;
    }
    std::process::abort()
}

#[link(name = "X11")]
unsafe extern "C" {
    fn XSetErrorHandler(handler: Option<Handler>) -> Option<Handler>;
    fn XOpenDisplay(name: *const c_char) -> Display;
    fn XDefaultRootWindow(d: Display) -> Window;
    fn XQueryTree(
        d: Display,
        w: Window,
        root: *mut Window,
        parent: *mut Window,
        children: *mut *mut Window,
        n: *mut c_uint,
    ) -> c_int;
    fn XFree(p: *mut c_void) -> c_int;
    fn XInternAtom(d: Display, name: *const c_char, existing: c_int) -> Atom;
    fn XGetWindowProperty(
        d: Display,
        w: Window,
        a: Atom,
        offset: i64,
        len: i64,
        delete: c_int,
        ty: Atom,
        actual: *mut Atom,
        format: *mut c_int,
        n: *mut c_ulong,
        remain: *mut c_ulong,
        data: *mut *mut u8,
    ) -> c_int;
    fn XSetInputFocus(d: Display, w: Window, revert: c_int, time: c_ulong) -> c_int;
    fn XKeysymToKeycode(d: Display, key: c_ulong) -> u8;
    fn XSync(d: Display, discard: c_int) -> c_int;
    fn XGetImage(
        d: Display,
        w: Window,
        x: c_int,
        y: c_int,
        width: c_uint,
        height: c_uint,
        planes: c_ulong,
        format: c_int,
    ) -> *mut c_void;
    fn XGetPixel(image: *mut c_void, x: c_int, y: c_int) -> c_ulong;
    fn XDestroyImage(image: *mut c_void) -> c_int;
    fn XSendEvent(
        d: Display,
        w: Window,
        propagate: c_int,
        mask: i64,
        event: *mut ClientMessage,
    ) -> c_int;
}
#[link(name = "Xtst")]
unsafe extern "C" {
    fn XTestFakeKeyEvent(d: Display, key: c_uint, pressed: c_int, delay: c_ulong) -> c_int;
    fn XTestFakeMotionEvent(d: Display, screen: c_int, x: c_int, y: c_int, delay: c_ulong)
    -> c_int;
    fn XTestFakeButtonEvent(d: Display, button: c_uint, pressed: c_int, delay: c_ulong) -> c_int;
}
#[repr(C)]
struct ClientMessage {
    kind: c_int,
    serial: c_ulong,
    send_event: c_int,
    display: Display,
    window: Window,
    protocol: Atom,
    format: c_int,
    data: [c_ulong; 5],
    padding: [c_ulong; 12],
}

fn ms(n: u64) {
    sleep(Duration::from_millis(n))
}
fn wait<T>(label: &str, mut poll: impl FnMut() -> Option<T>) -> T {
    let start = Instant::now();
    loop {
        if let Some(value) = poll() {
            return value;
        }
        assert!(
            start.elapsed() < Duration::from_secs(100),
            "timeout: {label}"
        );
        ms(180)
    }
}

struct Screen(Display);
impl Screen {
    fn find_document(&self) -> Option<Window> {
        // The driver is single-threaded. Restore Xlib's normal handler
        // before directing any input or querying any document pixels.
        let old = unsafe { XSetErrorHandler(Some(allow_expired_title)) };
        let found = self.windows().into_iter().find(|w| self.title(*w) == CLEAN);
        unsafe {
            XSetErrorHandler(old);
        }
        found
    }
    fn atom(&self, name: &CStr) -> Atom {
        unsafe { XInternAtom(self.0, name.as_ptr(), 0) }
    }
    fn windows(&self) -> Vec<Window> {
        let (mut root, mut parent, mut children, mut n) = (0, 0, std::ptr::null_mut(), 0);
        // SAFETY: XQueryTree owns exactly n entries until XFree.
        unsafe {
            assert_ne!(
                XQueryTree(
                    self.0,
                    XDefaultRootWindow(self.0),
                    &mut root,
                    &mut parent,
                    &mut children,
                    &mut n
                ),
                0
            );
            if children.is_null() {
                return Vec::new();
            }
            let list = std::slice::from_raw_parts(children, n as usize).to_vec();
            XFree(children.cast());
            list
        }
    }
    fn title(&self, w: Window) -> String {
        let (mut actual, mut format, mut n, mut rest, mut data) =
            (0, 0, 0, 0, std::ptr::null_mut());
        // Read at most 256 bytes of the UTF-8 title, never the document.
        unsafe {
            let status = XGetWindowProperty(
                self.0,
                w,
                self.atom(c"_NET_WM_NAME"),
                0,
                64,
                0,
                0,
                &mut actual,
                &mut format,
                &mut n,
                &mut rest,
                &mut data,
            );
            if data.is_null() {
                return String::new();
            }
            let value = if status == 0 && format == 8 && n <= 256 {
                String::from_utf8_lossy(std::slice::from_raw_parts(data, n as usize)).into_owned()
            } else {
                String::new()
            };
            XFree(data.cast());
            value
        }
    }
    fn send(&self, key: u64, ctrl: bool) {
        let d = self.0;
        let emit = |key, down| unsafe {
            let code = XKeysymToKeycode(d, key);
            assert_ne!(code, 0);
            assert_ne!(XTestFakeKeyEvent(d, code.into(), down, 0), 0);
        };
        if ctrl {
            emit(CTRL, 1)
        }
        emit(key, 1);
        emit(key, 0);
        if ctrl {
            emit(CTRL, 0)
        }
        unsafe {
            XSync(d, 0);
        }
    }
    fn view(&self, w: Window) -> Vec<u64> {
        // Central document region, excluding the title, status and scroll
        // bars. Compare samples only in RAM to confirm the viewport moved.
        unsafe {
            let image = XGetImage(self.0, w, 340, 260, 360, 220, !0, 2);
            assert!(!image.is_null());
            let mut pixels = Vec::new();
            for y in (0..220).step_by(3) {
                for x in (0..360).step_by(3) {
                    pixels.push(XGetPixel(image, x, y))
                }
            }
            XDestroyImage(image);
            pixels
        }
    }
    fn scroll(&self) {
        unsafe {
            assert_ne!(XTestFakeMotionEvent(self.0, 0, 530, 510, 0), 0);
            for _ in 0..144 {
                assert_ne!(XTestFakeButtonEvent(self.0, 5, 1, 0), 0);
                assert_ne!(XTestFakeButtonEvent(self.0, 5, 0, 0), 0);
                XSync(self.0, 0);
                ms(20);
            }
        }
    }
    fn close(&self, w: Window) {
        // The standard ICCCM request only addresses the ready test window.
        let mut event = ClientMessage {
            kind: 33,
            serial: 0,
            send_event: 1,
            display: self.0,
            window: w,
            protocol: self.atom(c"WM_PROTOCOLS"),
            format: 32,
            data: [self.atom(c"WM_DELETE_WINDOW"), 0, 0, 0, 0],
            padding: [0; 12],
        };
        unsafe {
            assert_ne!(XSendEvent(self.0, w, 0, 0, &mut event), 0);
            XSync(self.0, 0);
        }
    }
}

// An opt-in, disposable filesystem. Refuse to allocate the reserve on
// /home, /tmp or any other pre-existing mount, even if guest setup failed.
mod quota {
    use super::*;
    use std::{
        io::{Read, Write},
        os::{fd::FromRawFd, unix::fs::MetadataExt},
        sync::mpsc,
    };
    pub const SAMPLE: usize = 2304 * 1024;
    pub const PATH: &str = "/rillmark-quota/edge.md";
    const DIR: &str = "/rillmark-quota";
    const RESERVE: &str = "/rillmark-quota/reserve";
    const PARTIAL: usize = 1280 * 1024;

    pub fn reserve() {
        assert!(
            fs::read_to_string("/proc/self/mounts")
                .unwrap()
                .lines()
                .any(|line| {
                    line.strip_prefix("rillmark-quota /rillmark-quota tmpfs ")
                        .is_some_and(|flags| {
                            flags
                                .split_whitespace()
                                .next()
                                .unwrap_or_default()
                                .split(',')
                                .any(|v| v == "size=5120k")
                        })
                }),
            "missing dedicated 5 MiB tmpfs"
        );
        assert_ne!(
            fs::metadata(DIR).unwrap().dev(),
            fs::metadata("/").unwrap().dev()
        );
        assert!(fs::read_dir(DIR).unwrap().next().is_none());
        fs::File::create_new(RESERVE)
            .unwrap()
            .write_all(&vec![0; 1536 * 1024])
            .unwrap();
    }

    // Hold a read-only reference to the editor's staging inode. This
    // preserves the failed write for inspection even after unlink, without
    // modifying the editor or obstructing its cleanup.
    fn watch() -> mpsc::Receiver<fs::File> {
        unsafe extern "C" {
            fn inotify_init() -> c_int;
            fn inotify_add_watch(fd: c_int, path: *const c_char, mask: u32) -> c_int;
        }
        const IN_CREATE: u32 = 0x100;
        let fd = unsafe { inotify_init() };
        assert!(fd >= 0);
        let mut watcher = unsafe { fs::File::from_raw_fd(fd) };
        assert!(unsafe { inotify_add_watch(fd, c"/rillmark-quota".as_ptr(), IN_CREATE) } >= 0);
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut event = [0; 4096];
            let len = watcher.read(&mut event).unwrap();
            // The fixed Linux inotify_event header is 16 bytes. Only one
            // process creates files in this initially empty test directory.
            let name = CStr::from_bytes_until_nul(&event[16..len])
                .unwrap()
                .to_str()
                .unwrap();
            assert!(name.starts_with(".tmp") && !name.contains('/'));
            tx.send(fs::File::open(Path::new(DIR).join(name)).unwrap())
                .unwrap();
        });
        rx
    }

    pub fn fail_save(s: &Screen, w: Window, original: &str, expected: &str, pace: u64) {
        let staged = watch();
        s.send('s' as u64, true);
        let mut partial = staged
            .recv_timeout(Duration::from_secs(100))
            .expect("staging file");
        wait("failed save cleanup", || {
            (partial.metadata().unwrap().nlink() == 0).then_some(())
        });
        let mut bytes = Vec::new();
        partial.read_to_end(&mut bytes).unwrap();
        assert!(
            bytes == expected.as_bytes()[..PARTIAL],
            "incorrect staged prefix: {} bytes",
            bytes.len()
        );
        // Confirm Linux errno 28 on this same full filesystem, using only
        // our own reservation file. Never write to the editor's file.
        let mut file = fs::OpenOptions::new().append(true).open(RESERVE).unwrap();
        assert_eq!(file.write_all(&[1]).unwrap_err().raw_os_error(), Some(28));
        ms(pace);
        assert!(
            s.title(w).starts_with('•'),
            "lost unsaved flag after failed save"
        );
        assert!(
            fs::read(PATH).unwrap() == original.as_bytes(),
            "original overwritten"
        );
        assert_eq!(fs::read_dir(DIR).unwrap().count(), 2);
        println!(
            "RILLMARK_ENOSPC errno=28 partial={} original={} unsaved=1",
            bytes.len(),
            original.len()
        );
        drop(partial);
        drop(file);
        fs::remove_file(RESERVE).unwrap();
        assert_eq!(fs::read_dir(DIR).unwrap().count(), 1);
    }
}

fn weston_scroll() {
    assert!(Path::new("/inputs/wayland-test").is_file());
    assert_eq!(std::env::var("DISPLAY").unwrap(), ":98");
    let scale = std::env::args().nth(2).unwrap();
    assert!(matches!(scale.as_str(), "1" | "2"));
    assert_eq!(
        std::env::var("HOME").unwrap(),
        format!("/home/probe/browser-{scale}")
    );
    let output: Window = std::env::args().nth(3).unwrap().parse().unwrap();
    let screen = Screen(unsafe { XOpenDisplay(c":98".as_ptr()) });
    assert!(!screen.0.is_null());
    assert!(screen.windows().contains(&output));
    let sample = |backdrop| {
        use wayland_view::Grid;
        let grid = Grid::new(scale.parse().unwrap(), backdrop);
        // SAFETY: The Wayland probe owns this outer Xvfb output. Every
        // XGetPixel coordinate lies within this grid's XGetImage region.
        unsafe {
            let image = XGetImage(
                screen.0,
                output,
                grid.left,
                grid.top,
                grid.width(),
                grid.height(),
                !0,
                2,
            );
            assert!(!image.is_null());
            let mut pixels = Vec::with_capacity((Grid::ROWS * Grid::COLUMNS) as usize);
            for y in 0..Grid::ROWS {
                for x in 0..Grid::COLUMNS {
                    pixels.push(XGetPixel(image, x * grid.step_x, y * grid.step_y));
                }
            }
            XDestroyImage(image);
            pixels
        }
    };
    if std::env::args().nth(4).as_deref() == Some("--brightness") {
        assert!(Path::new("/inputs/drag-test").is_file());
        let pixels = sample(true);
        let sum: u64 = pixels
            .iter()
            .map(|p| (p & 255) + ((p >> 8) & 255) + ((p >> 16) & 255))
            .sum();
        println!("{}", sum / (pixels.len() as u64 * 3));
        return;
    }
    // Weston is Xvfb's only graphical client. XTest sends real wheel
    // button pairs to that compositor. The Wayland client is not an XID.
    let before = sample(false);
    screen.scroll();
    ms(1000);
    let after = sample(false);
    let changed = before.iter().zip(&after).filter(|(a, b)| a != b).count();
    println!("RILLMARK_WAYLAND_PIXELS {scale} {changed}");
    assert!(changed > 100, "nested compositor viewport did not move");
}

// Report the boundary directly and let the host independently verify every
// saved byte against its own fixture. No editor scripting API is involved.
fn emoji_check(path: &str, stage: &str) {
    use std::io::Read;
    let mut bytes = [0; 4100];
    fs::File::open(path)
        .unwrap()
        .read_exact(&mut bytes)
        .unwrap();
    assert!(bytes.starts_with(b"\xef\xbb\xbf"));
    let count = bytes[3..].iter().take_while(|&&b| b == b'x').count();
    assert_eq!(count, 4096, "changed x prefix at {stage}");
    let result = Command::new("sha256sum").arg(path).output().unwrap();
    assert!(result.status.success());
    let digest = std::str::from_utf8(&result.stdout)
        .unwrap()
        .split_whitespace()
        .next()
        .unwrap();
    println!(
        "RILLMARK_ZWJ {stage} leading_x={count} offset={} {digest}",
        count + 3
    );
}

fn main() {
    assert!(Path::new("/rillmark-edit-guest").is_file());
    if std::env::args().nth(1).as_deref() == Some("--weston-scroll") {
        return weston_scroll();
    }
    assert_eq!(std::env::var("HOME").unwrap(), "/home/probe");
    assert_eq!(std::env::var("DISPLAY").unwrap(), ":99");
    let limited = Path::new("/rillmark-enospc-guest").is_file();
    let fixture = ["/inputs/emoji.md", "/rillmark-emoji-guest"]
        .into_iter()
        .find(|p| Path::new(p).is_file());
    let (path, size) = if limited {
        quota::reserve();
        (quota::PATH, quota::SAMPLE)
    } else {
        let mib = if fixture.is_some() { 4 } else { 3 };
        (FILE, mib * 1024 * 1024)
    };
    assert!(!Path::new(path).exists());
    let s = Screen(unsafe { XOpenDisplay(c":99".as_ptr()) });
    assert!(!s.0.is_null());
    let (before, token, after) = if let Some(source) = fixture {
        let data = fs::read_to_string(source).unwrap();
        let before = "\u{feff}".to_owned() + &"x".repeat(4096);
        let token = "👩🏽‍💻";
        assert_eq!(data.len(), size);
        let after = data
            .strip_prefix(before.as_str())
            .and_then(|s| s.strip_prefix(token))
            .unwrap();
        assert!(after.starts_with('y'));
        (before, token, after.to_owned())
    } else {
        let before = "x".repeat(4096);
        let token = "e\u{0301}";
        let tail = "a".repeat(33600) + "\r\nB\n";
        let after = tail.clone() + &"y".repeat(size - before.len() - token.len() - tail.len());
        (before, token, after)
    };
    let original = format!("{before}{token}{after}");
    let disk = large_edit::Document::new(path, &original);
    let check = |stage: &str| {
        if fixture.is_some() {
            emoji_check(path, stage);
        }
    };
    check("open");
    let program = if Path::new("/portable.tar.gz").is_file() {
        assert!(!Path::new("/usr/bin/rillmark").exists());
        let executable = std::env::args().nth(1).unwrap();
        assert_eq!(executable, "/home/probe/试用 副本/改名 后/rillmark");
        executable
    } else {
        "/usr/bin/rillmark".to_owned()
    };
    let mut app = Command::new(&program).arg(path).spawn().unwrap();
    let w = wait("document", || s.find_document());
    println!("RILLMARK_EDIT_OPEN");
    let pace = if cfg!(target_arch = "aarch64") {
        1100
    } else {
        4500
    };
    ms(pace * 2);
    unsafe {
        XSetInputFocus(s.0, w, 1, 0);
        XSync(s.0, 0);
    }
    s.send('/' as u64, true);
    ms(pace);
    s.send(HOME, true);
    ms(pace);
    // This first source run is precisely one word and 4,096 UTF-16 units.
    s.send(RIGHT, true);
    ms(pace);
    let initial = s.view(w);
    s.scroll();
    if disk.large() {
        println!("RILLMARK_LARGE_WHEEL button=5 steps=144 original=104857600");
    }
    ms(pace * 2);
    let moved = s.view(w);
    let changed = initial.iter().zip(&moved).filter(|(a, b)| a != b).count();
    println!("RILLMARK_SCROLL_PIXELS {changed}");
    assert!(changed > 100, "document region did not move");
    let save = |expected: &str, label: &str, stage: &str| {
        wait("unsaved title", || {
            s.title(w).starts_with('•').then_some(())
        });
        s.send('s' as u64, true);
        wait("saved title", || (s.title(w) == CLEAN).then_some(()));
        let size = disk.verify(expected);
        println!("{label} bytes={size} first_difference=None");
        check(stage);
        ms(pace);
    };
    s.send(DELETE, false);
    wait("initial Delete", || {
        s.title(w).starts_with('•').then_some(())
    });
    s.send('z' as u64, true);
    wait("undo", || (s.title(w) == CLEAN).then_some(()));
    disk.verify(&original);
    println!("RILLMARK_UNDO_OK");
    ms(pace);
    s.send('y' as u64, true);
    let expected = format!("{before}{after}");
    if limited {
        wait("redo", || s.title(w).starts_with('•').then_some(()));
        quota::fail_save(&s, w, &original, &expected, pace);
    }
    save(&expected, "RILLMARK_WRITTEN", "delete");
    println!("RILLMARK_DELETE_OK");
    s.send('q' as u64, false);
    let edited = format!("{before}q{after}");
    save(&edited, "RILLMARK_WRITTEN", "typed");
    println!("RILLMARK_CARET_OK");
    let version = Path::new("/inputs/release.version");
    if Path::new("/rillmark-history-guest").is_file()
        || (version.is_file() && history::enabled(&fs::read_to_string(version).unwrap()))
    {
        history::replay(
            &original,
            &edited,
            |key, prior| {
                s.send(key as u64, true);
                wait("dirty during saved history replay", || {
                    s.title(w).starts_with('•').then_some(())
                });
                ms(pace);
                disk.verify(prior);
            },
            |next| {
                save(
                    next,
                    "RILLMARK_REPLAY",
                    if next == original { "undo" } else { "redo" },
                )
            },
        );
        println!("RILLMARK_HISTORY_OK");
    }
    s.close(w);
    assert!(wait("close", || app.try_wait().unwrap()).success());
    let mut reopened = Command::new(&program).arg(path).spawn().unwrap();
    let w = wait("reopen", || s.find_document());
    ms(pace * 2);
    disk.verify(&edited);
    check("reopen");
    if limited {
        assert_eq!(fs::read_dir("/rillmark-quota").unwrap().count(), 1);
    }
    s.close(w);
    assert!(wait("close reopened file", || reopened.try_wait().unwrap()).success());
    println!("RILLMARK_REOPEN_OK");
    println!("RILLMARK_EDIT_EXIT_OK");
}
