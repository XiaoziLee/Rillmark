// Shared, single-window GTK host for isolated, non-interactive Linux guests.
use std::ffi::{CStr, CString, c_char, c_void};
use std::process::exit;
use std::ptr::null_mut;
pub type Ptr = *mut c_void;
type Timer = extern "C" fn(Ptr) -> i32;
const ENTRY: &CStr = c"rillmark://localhost/index.html";
#[link(name = "gtk-3")]
#[link(name = "glib-2.0")]
#[link(name = "gio-2.0")]
#[link(name = "webkit2gtk-4.1")]

unsafe extern "C" {
    fn gtk_init(argc: Ptr, argv: Ptr);
    fn gtk_window_new(kind: i32) -> Ptr;
    fn gtk_window_set_default_size(window: Ptr, width: i32, height: i32);
    fn gtk_container_add(container: Ptr, child: Ptr);
    fn gtk_widget_show_all(widget: Ptr);
    fn gtk_main();
    pub fn g_timeout_add(ms: u32, callback: Timer, data: Ptr) -> u32;
    fn g_memory_input_stream_new_from_data(data: *const u8, len: isize, destroy: Ptr) -> Ptr;
    fn webkit_get_major_version() -> u32;
    fn webkit_get_minor_version() -> u32;
    fn webkit_get_micro_version() -> u32;
    fn webkit_web_view_new() -> Ptr;
    fn webkit_web_view_load_uri(view: Ptr, uri: *const c_char);
    fn webkit_web_view_get_title(view: Ptr) -> *const c_char;
    fn webkit_web_view_get_context(view: Ptr) -> Ptr;
    fn webkit_web_view_get_settings(view: Ptr) -> Ptr;
    fn webkit_settings_set_enable_write_console_messages_to_stdout(settings: Ptr, yes: i32);
    fn webkit_web_context_get_security_manager(context: Ptr) -> Ptr;
    fn webkit_security_manager_register_uri_scheme_as_secure(manager: Ptr, scheme: *const c_char);
    fn webkit_web_context_register_uri_scheme(
        context: Ptr,
        scheme: *const c_char,
        callback: extern "C" fn(Ptr, Ptr),
        data: Ptr,
        destroy: Ptr,
    );
    fn webkit_uri_scheme_request_get_uri(request: Ptr) -> *const c_char;
    fn webkit_uri_scheme_request_finish(request: Ptr, stream: Ptr, len: i64, mime: *const c_char);
    fn webkit_web_view_get_user_content_manager(view: Ptr) -> Ptr;
    fn webkit_user_script_new(
        script: *const c_char,
        frame: i32,
        time: i32,
        allow: Ptr,
        block: Ptr,
    ) -> Ptr;
    fn webkit_user_content_manager_add_script(manager: Ptr, script: Ptr);

    fn gtk_widget_grab_focus(view: Ptr);
}

pub fn message(view: Ptr) -> String {
    let title = unsafe { webkit_web_view_get_title(view) };
    if title.is_null() {
        return String::new();
    }
    let text = unsafe { CStr::from_ptr(title) }
        .to_string_lossy()
        .into_owned();
    if text.starts_with("probe-failed") {
        eprintln!("{text}");
        exit(1)
    }
    text
}
// Match the application's local scheme. The guest browser receives no file
// access, arbitrary URL mapping or IPC. It can request just the checked page.
extern "C" fn serve(request: Ptr, _: Ptr) {
    let uri = unsafe { webkit_uri_scheme_request_get_uri(request) };
    if uri.is_null() || unsafe { CStr::from_ptr(uri) } != ENTRY {
        eprintln!("Unexpected local URL");
        exit(1)
    }
    let Ok(page) = std::fs::read("/ink/index.html") else {
        exit(1)
    };
    let bytes = page.leak();
    unsafe {
        let stream =
            g_memory_input_stream_new_from_data(bytes.as_ptr(), bytes.len() as isize, null_mut());
        webkit_uri_scheme_request_finish(
            request,
            stream,
            bytes.len() as i64,
            c"text/html; charset=utf-8".as_ptr(),
        );
    }
}

extern "C" fn expired(_: Ptr) -> i32 {
    eprintln!("WebKitGTK probe timeout");
    exit(2)
}

pub fn run(label: &str, fixture: &str, ready: Timer) {
    unsafe {
        gtk_init(null_mut(), null_mut());
        println!(
            "RILLMARK_{label}_WEBKIT {}.{}.{}",
            webkit_get_major_version(),
            webkit_get_minor_version(),
            webkit_get_micro_version()
        );
        let window = gtk_window_new(0);
        gtk_window_set_default_size(window, 1000, 540);
        let view = webkit_web_view_new();
        let context = webkit_web_view_get_context(view);
        let security = webkit_web_context_get_security_manager(context);
        webkit_security_manager_register_uri_scheme_as_secure(security, c"rillmark".as_ptr());
        webkit_web_context_register_uri_scheme(
            context,
            c"rillmark".as_ptr(),
            serve,
            null_mut(),
            null_mut(),
        );
        webkit_settings_set_enable_write_console_messages_to_stdout(
            webkit_web_view_get_settings(view),
            1,
        );
        // Inject the shared JS at top-frame document end in the page world.
        let body=CString::new([
            r#"(async()=>{
              if(location.href!=='rillmark://localhost/index.html'||typeof state!=='object'||typeof loadFile!=='function')
                throw Error('missing editor '+location.href+' '+typeof state+' '+typeof loadFile);
              const done=await (async()=>{
            "#,
            fixture,
            r#"
              })();
              if((done!==true&&typeof done!=='string')||document.body.dataset.ready!=='true')throw Error('editor not ready');
              document.title=done===true?'probe-ready':'probe-ready '+done;
            })().catch(error=>{document.title='probe-failed '+error.message});"#
        ].concat()).unwrap();
        let script = webkit_user_script_new(body.as_ptr(), 1, 1, null_mut(), null_mut());
        webkit_user_content_manager_add_script(
            webkit_web_view_get_user_content_manager(view),
            script,
        );
        gtk_container_add(window, view);
        gtk_widget_show_all(window);
        gtk_widget_grab_focus(view);
        g_timeout_add(100, ready, view);
        g_timeout_add(75_000, expired, null_mut());
        webkit_web_view_load_uri(view, ENTRY.as_ptr());
        gtk_main()
    }
    exit(2)
}
