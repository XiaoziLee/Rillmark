// Measure actual WebKitGTK script strokes at three font sizes.
#[path = "webkit-page.rs"]
mod page;
use page::Ptr;
use std::ffi::{CStr, c_char};
use std::fmt::Write;
use std::process::exit;
use std::ptr::null_mut;
type AsyncReady = extern "C" fn(Ptr, Ptr, Ptr);
#[repr(C)]
struct Error {
    domain: u32,
    code: i32,
    message: *const c_char,
}

#[link(name = "cairo")]
unsafe extern "C" {
    fn webkit_web_view_get_snapshot(
        view: Ptr,
        region: i32,
        options: i32,
        cancel: Ptr,
        callback: AsyncReady,
        data: Ptr,
    );
    fn webkit_web_view_get_snapshot_finish(view: Ptr, result: Ptr, error: *mut *mut Error) -> Ptr;
    fn cairo_surface_flush(surface: Ptr);
    fn cairo_surface_write_to_png(surface: Ptr, file: *const c_char) -> i32;
    fn cairo_image_surface_get_format(surface: Ptr) -> i32;
    fn cairo_image_surface_get_width(surface: Ptr) -> i32;
    fn cairo_image_surface_get_height(surface: Ptr) -> i32;
    fn cairo_image_surface_get_stride(surface: Ptr) -> i32;
    fn cairo_image_surface_get_data(surface: Ptr) -> *const u8;
}

fn checked(value: Ptr, error: *mut Error) -> Ptr {
    if !error.is_null() {
        eprintln!("WebKitGTK: {:?}", unsafe {
            CStr::from_ptr((*error).message)
        });
        exit(1);
    }
    if value.is_null() {
        eprintln!("WebKitGTK did not return a result");
        exit(1);
    }
    value
}

extern "C" fn paint(view: Ptr, result: Ptr, _: Ptr) {
    let mut error = null_mut();
    let image = checked(
        unsafe { webkit_web_view_get_snapshot_finish(view, result, &mut error) },
        error,
    );
    // Cairo's ARGB32 and RGB24 use the same B,G,R byte order on both
    // little-endian Linux architectures. The fixture has an opaque white grid.
    let (data, stride) = unsafe {
        cairo_surface_flush(image);
        let size = (
            cairo_image_surface_get_width(image),
            cairo_image_surface_get_height(image),
        );
        let stride = cairo_image_surface_get_stride(image);
        let format = cairo_image_surface_get_format(image);
        let pixels = cairo_image_surface_get_data(image);
        if size != (1000, 540) || !(0..=1).contains(&format) || stride < 4000 || pixels.is_null() {
            eprintln!("Unsupported Cairo image: {size:?} format={format} stride={stride}");
            exit(1);
        }
        (
            std::slice::from_raw_parts(pixels, stride as usize * 540),
            stride as usize,
        )
    };
    let mut red = [0_u32; 15];
    let mut blue = [0_u32; 15];
    for (y, row) in data.chunks_exact(stride).enumerate() {
        for (x, pixel) in row[..4000].chunks_exact(4).enumerate() {
            let (b, g, r) = (pixel[0], pixel[1], pixel[2]);
            let k = 5 * (y / 180) + x / 200;
            // Same > 0.15 channel difference as the system WKWebView test.
            red[k] += u32::from(r.saturating_sub(g.max(b)) >= 39);
            blue[k] += u32::from(b.saturating_sub(g.max(r)) >= 39);
        }
    }
    // The guest has no network or host mount. Copy the unmodified native
    // snapshot via the serial transcript, even for a missing-strokes failure.
    if unsafe { cairo_surface_write_to_png(image, c"/home/probe/ink.png".as_ptr()) } != 0 {
        eprintln!("Cairo snapshot encoding failed");
        exit(1)
    }
    let Ok(png) = std::fs::read("/home/probe/ink.png") else {
        exit(1)
    };
    for (index, bytes) in png.chunks(128).enumerate() {
        let mut line = format!("ink.png {index} ");
        for byte in bytes {
            let _ = write!(line, "{byte:02x}");
        }
        println!("{line}");
    }
    println!("RILLMARK_INK_RED {red:?}");
    println!("RILLMARK_INK_BLUE {blue:?}");
    if red.into_iter().chain(blue).any(|n| n < 2) {
        eprintln!("Missing script strokes");
        exit(1)
    }
    println!("RILLMARK_INK_OK");
    exit(0)
}

extern "C" fn snapshot(view: Ptr) -> i32 {
    unsafe { webkit_web_view_get_snapshot(view, 0, 0, null_mut(), paint, null_mut()) };
    0
}

extern "C" fn ready(view: Ptr) -> i32 {
    if page::message(view) == "probe-ready" {
        println!("RILLMARK_INK_READY");
        unsafe {
            page::g_timeout_add(300, snapshot, view);
        }
        return 0;
    }
    1
}

fn main() {
    page::run("INK", include_str!(env!("RILLMARK_WEBKIT_JS")), ready)
}
