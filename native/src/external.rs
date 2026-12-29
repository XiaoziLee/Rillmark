//! User-confirmed web links are launched outside the document WebView.
//! Pass a validated URL as one argument to the OS, never to a command shell.
use serde_json::{Value, json};
use url::Url;

fn address(raw: &str) -> Option<Url> {
    if raw.len() > 8192
        || raw
            .chars()
            .any(|ch| ch.is_control() || ch.is_whitespace() || matches!(ch, '\\' | '"' | '<' | '>'))
    {
        return None;
    }
    let (_, rest) = raw.split_once("://")?;
    let host = rest.split(['/', '?', '#']).next()?;
    if host.is_empty() || host.contains('@') {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    (matches!(url.scheme(), "http" | "https")
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
        && url.as_str().len() <= 8192)
        .then_some(url)
}

#[cfg(not(windows))]
pub(crate) fn launch(url: &str) -> bool {
    #[cfg(target_os = "macos")]
    let command = "/usr/bin/open";
    #[cfg(not(target_os = "macos"))]
    let command = "/usr/bin/xdg-open";
    use std::process::{Command, Stdio};
    Command::new(command)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

#[cfg(windows)]
pub(crate) fn launch(url: &str) -> bool {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let address = url.encode_utf16().chain([0]).collect::<Vec<_>>();
    // SAFETY: URL and verb are NUL-terminated and live through this synchronous call.
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            windows_sys::core::w!("open"),
            address.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    result as isize > 32
}

fn open(raw: &str, handler: impl FnOnce(&str) -> bool) -> bool {
    address(raw).is_some_and(|url| handler(url.as_str()))
}

pub fn failure() -> Value {
    json!({"type":"externalError","message":"无法在浏览器打开，请检查网址和默认浏览器设置"})
}

pub fn dispatch(
    raw: String,
    complete: impl FnOnce(super::Request) + Send + 'static,
) -> Option<Value> {
    std::thread::Builder::new()
        .name("open-browser".into())
        .spawn(move || {
            if !open(&raw, launch) {
                complete(super::Request::ExternalFailed)
            }
        })
        .err()
        .map(|_| failure())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn external_browser_receives_a_single_normalized_web_address() {
        let input = "HTTPS://Example.Invalid:443/中文?x=%26&y=2#section";
        assert!(open(input, |address| address
            == "https://example.invalid/%E4%B8%AD%E6%96%87?x=%26&y=2#section"));
        assert!(!open("http://a.invalid", |_| false));
    }
    #[test]
    fn external_browser_rejects_invalid_or_ambiguous_destinations_before_dispatch() {
        for raw in [
            "file:///local",
            "javascript:alert(1)",
            "data:text/plain,hello",
            "https:foo",
            "//example.invalid",
            "https://a@b.invalid",
            "https://@a.invalid",
            "https://a.invalid/\n",
            "http:///a.invalid",
            "http://a.invalid/a b",
            "https://a.invalid\\x",
            "rillmark://localhost/",
        ] {
            assert!(!open(raw, |_| panic!("{raw}")));
        }
        assert!(!open(
            &format!("https://a.invalid/{}", "x".repeat(8192)),
            |_| panic!()
        ));
        assert!(super::super::decode_ipc(r#"{"op":"externalFailed"}"#).is_err());
    }
}
