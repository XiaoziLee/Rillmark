//! Tiny GTK 3 source for a real Wayland file drop, only in the Ubuntu guest.
//! It offers one local URI. No editor API or script injection is involved.
use std::{
    ffi::{CString, c_char, c_int, c_uint, c_void},
    path::Path,
};
type Ptr = *mut c_void;
#[repr(C)]
struct Entry {
    target: *const c_char,
    flags: c_uint,
    info: c_uint,
}
#[repr(C)]
struct Rect {
    x: c_int,
    y: c_int,
    width: c_int,
    height: c_int,
}

#[link(name = "gtk-3")]
unsafe extern "C" {
    fn gtk_init(argc: Ptr, argv: Ptr);
    fn gtk_window_new(kind: c_int) -> Ptr;
    fn gtk_window_set_decorated(widget: Ptr, decorated: c_int);
    fn gtk_window_set_default_size(widget: Ptr, w: c_int, h: c_int);
    fn gtk_window_maximize(widget: Ptr);
    fn gtk_widget_set_opacity(widget: Ptr, opacity: f64);
    fn gtk_widget_show_all(widget: Ptr);
    fn gtk_widget_input_shape_combine_region(widget: Ptr, region: Ptr);
    fn gtk_drag_source_set(
        widget: Ptr,
        buttons: c_uint,
        targets: *const Entry,
        n: c_int,
        action: c_uint,
    );
    fn gtk_selection_data_set_uris(selection: Ptr, uris: *const *const c_char) -> c_int;
    fn gtk_main();
    fn gtk_main_quit();
}
#[link(name = "cairo")]
unsafe extern "C" {
    fn cairo_region_create_rectangle(rect: *const Rect) -> Ptr;
    fn cairo_region_destroy(region: Ptr);
}
#[link(name = "gobject-2.0")]
unsafe extern "C" {
    fn g_signal_connect_data(
        widget: Ptr,
        signal: *const c_char,
        handler: *const c_void,
        data: Ptr,
        destroy: Ptr,
        flags: c_uint,
    ) -> usize;
}
unsafe extern "C" fn provide(_: Ptr, _: Ptr, selection: Ptr, _: c_uint, _: c_uint, data: Ptr) {
    let uris = [data.cast_const().cast::<c_char>(), std::ptr::null()];
    // SAFETY: selection belongs to this signal. The URI and terminator are valid until return.
    if unsafe { gtk_selection_data_set_uris(selection, uris.as_ptr()) } != 0 {
        println!("URI_SENT");
    }
}
unsafe extern "C" fn finish(_: Ptr, _: Ptr, _: Ptr) {
    println!("DRAG_END");
    unsafe {
        gtk_main_quit();
    }
}
fn main() {
    assert!(Path::new("/inputs/drag-test").is_file());
    assert!(std::env::var_os("DISPLAY").is_none());
    let name = match std::env::args().nth(1).as_deref() {
        Some("png") => "插图 1.png",
        Some("rtf") => "导入 1.rtf",
        _ => panic!("expected fixture type"),
    };
    let path = std::env::current_dir().unwrap().join(name);
    assert!(path.is_file() && path.starts_with("/home/probe"));
    let mut uri = "file://".to_owned();
    for b in path.as_os_str().as_encoded_bytes() {
        if b.is_ascii_alphanumeric() || b"/.-_".contains(b) {
            uri.push(*b as char);
        } else {
            uri.push_str(&format!("%{b:02X}"));
        }
    }
    let uri = CString::new(uri).unwrap();
    let entry = Entry {
        target: c"text/uri-list".as_ptr(),
        flags: 0,
        info: 1,
    };
    let none = std::ptr::null_mut();
    // SAFETY: GTK runs on this thread, owns the widget and copies the target table.
    // The URI passed to drag-data-get outlives the main loop. Both callbacks
    // match the documented GTK3 signal signatures including user_data.
    unsafe {
        gtk_init(none, none);
        let window = gtk_window_new(0);
        assert!(!window.is_null());
        gtk_window_set_decorated(window, 0);
        gtk_window_set_default_size(window, 160, 160);
        gtk_window_maximize(window);
        gtk_widget_set_opacity(window, 0.65);
        gtk_drag_source_set(window, 1 << 8, &entry, 1, 2);
        g_signal_connect_data(
            window,
            c"drag-data-get".as_ptr(),
            provide as *const c_void,
            uri.as_ptr().cast_mut().cast(),
            none,
            0,
        );
        g_signal_connect_data(
            window,
            c"drag-end".as_ptr(),
            finish as *const c_void,
            none,
            none,
            0,
        );
        gtk_widget_show_all(window);
        // Only the upper-left square accepts input. The editor beneath
        // this translucent surface remains a separate drag destination.
        let region = cairo_region_create_rectangle(&Rect {
            x: 0,
            y: 0,
            width: 160,
            height: 160,
        });
        gtk_widget_input_shape_combine_region(window, region);
        cairo_region_destroy(region);
        println!("SOURCE_READY");
        gtk_main();
    }
}
