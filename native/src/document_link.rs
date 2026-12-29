//! A link can identify a file, never grant access to it. Validate the
//! spelling without touching the filesystem until the native prompt returns.
use percent_encoding::percent_decode_str;
use rfd::{MessageButtons, MessageDialog, MessageDialogResult};
use std::{
    io,
    path::{Path, PathBuf},
};

fn segment(part: &str, windows: bool) -> Option<std::borrow::Cow<'_, str>> {
    let name = percent_decode_str(part).decode_utf8().ok()?;
    if name.is_empty()
        || name.trim() != name
        || name.starts_with('.')
        || name == "~"
        || name.contains(['/', '\\', ':', '?', '*', '|', '<', '>', '"'])
        || name
            .chars()
            .any(|c| c.is_control() || matches!(c,'\u{2028}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
    {
        return None;
    }
    if windows {
        let stem = name.split('.').next()?.trim_end().to_ascii_uppercase();
        if name.ends_with('.')
            || matches!(
                stem.as_str(),
                "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
            )
            || (stem.starts_with("LPT") || stem.starts_with("COM"))
                && stem.len() == 4
                && stem.as_bytes()[3].is_ascii_digit()
        {
            return None;
        }
    }
    Some(name)
}

fn local_path(raw: &str, windows: bool) -> Option<String> {
    let file_url = raw
        .get(..8)
        .is_some_and(|s| s.eq_ignore_ascii_case("file:///"));
    let path = if file_url { &raw[7..] } else { raw };
    let path = if windows && file_url {
        path.strip_prefix('/')?
    } else {
        path
    };
    let (prefix, body) = if windows {
        if !path.as_bytes().first()?.is_ascii_alphabetic() || path.get(1..3) != Some(":/") {
            return None;
        }
        path.split_at(3)
    } else {
        path.strip_prefix('/')?;
        path.split_at(1)
    };
    let mut segments = Vec::new();
    for part in body.split('/') {
        segments.push(segment(part, windows)?);
    }
    if !crate::folder::supported(segments.last()?) {
        return None;
    }
    Some(format!("{}{}", prefix, segments.join("/")))
}

// The base comes exclusively from the active native document. Resolve
// lexical steps before prompting, without listing directories or probing
// for a file. Encoded "." and ".." are never treated as parent steps.
#[cfg(target_os = "macos")]
fn relative_path(origin: &Path, raw: &str) -> Option<PathBuf> {
    let mut base = origin.parent()?.to_owned();
    if !base.is_absolute() || raw.starts_with('/') {
        return None;
    }
    let mut parts = raw.split('/').peekable();
    while let Some(part) = parts.next() {
        match part {
            "." if parts.peek().is_some() => continue,
            ".." if parts.peek().is_some() => {
                if !base.pop() {
                    return None;
                }
            }
            _ => {
                let name = segment(part, false)?;
                if parts.peek().is_none() && !crate::folder::supported(&name) {
                    return None;
                }
                base.push(name.as_ref());
            }
        }
    }
    Some(base)
}

pub fn request(
    raw: &str,
    origin: Option<&Path>,
    confirm: impl FnOnce(&Path) -> bool,
) -> io::Result<Option<(PathBuf, String)>> {
    let invalid = || io::Error::other("请检查本机 Markdown 或文本文件的链接路径");
    if raw.len() > 4096 || raw.chars().any(char::is_control) {
        return Err(invalid());
    }
    let (source, anchor) = raw.split_once('#').unwrap_or((raw, ""));
    let path = local_path(source, cfg!(windows)).map(PathBuf::from);
    #[cfg(target_os = "macos")]
    let path = path.or_else(|| relative_path(origin?, source));
    #[cfg(not(target_os = "macos"))]
    let _ = origin;
    let path = path.ok_or_else(invalid)?;
    if !path.is_absolute() {
        return Err(invalid());
    }
    Ok(confirm(&path).then(|| (path, anchor.to_owned())))
}

pub fn prompt(path: &Path) -> bool {
    MessageDialog::new()
        .set_title("打开文稿链接")
        .set_description(format!(
            "当前文稿请求打开以下本机文件，确认后才会读取。请核对完整路径。\n\n{}",
            path.display()
        ))
        .set_buttons(MessageButtons::YesNo)
        .show()
        == MessageDialogResult::Yes
}

pub fn verify(path: &Path) -> io::Result<()> {
    if !path.symlink_metadata()?.is_file() {
        return Err(io::Error::other(
            "链接目标不是普通文稿，请通过打开面板选择文件",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hostless_urls_and_literal_paths_support_both_platforms() {
        for (url, windows, name) in [
            ("/Users/例/书 稿.MD", false, "/Users/例/书 稿.MD"),
            ("file:///tmp/a%20b.md", false, "/tmp/a b.md"),
            ("C:/Users/A%23B.txt", true, "C:/Users/A#B.txt"),
            ("file:///C:/资料/一.markdown", true, "C:/资料/一.markdown"),
        ] {
            assert_eq!(local_path(url, windows).as_deref(), Some(name));
        }
        for raw in [
            "//host/other.md",
            "file://host/a.md",
            "file:////host/a.md",
            "/tmp/../a.md",
            "/tmp/%2Fetc.md",
            "/tmp/%2e%2e/a.md",
            "/tmp/a.md?x",
            "C:/docs/%00a.md",
            "C:/AUX.md",
            "C://example.md",
            "C:/a.md:more.txt",
            "file:///C:/nul.txt",
            "/tmp/.x.md",
            "/tmp/图.png",
            "/tmp/a%0D.md",
            "/tmp/b%E2%80%AE.md",
            "relative.md",
            "https://example.org/a.md",
        ] {
            assert!(
                local_path(raw, false).is_none() && local_path(raw, true).is_none(),
                "{raw}"
            );
        }
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn resolve_sibling_and_parent_notes_without_disclosing_the_folder_to_the_page() {
        let start = Path::new("/Users/读者/a%20b/章节/README.md");
        let expected = Path::new("/Users/读者/a%20b/图说/第 一章.md");
        let raw = "./上篇/../../图说/第%20一章.md#图%20一";
        assert!(
            request(raw, Some(start), |p| {
                assert_eq!(p, expected);
                false
            })
            .unwrap()
            .is_none()
        );
        let (path, fragment) = request(raw, Some(start), |_| true).unwrap().unwrap();
        assert_eq!(path, expected);
        assert_eq!(fragment, "图%20一");
        assert!(request("附近.md", None, |_| panic!()).is_err());
        for bad in [
            "../../../../../根.md",
            "a//b.md",
            "./.hidden/c.md",
            "%2E%2E/y.md",
            "./a%2fb.md",
            "%00.md",
            "file:foo.md",
            "/tmp/../b.md",
            "https://example.org/one.md",
            "../图.png",
            "子/..",
            "子/",
            "a%2Etxt/../.",
            "./b%E2%80%AE.md",
        ] {
            assert!(
                request(bad, Some(start), |_| panic!("unexpected prompt {bad}")).is_err(),
                "{bad}"
            );
        }
    }
    #[test]
    fn cancellation_precedes_disk_io_and_fragments_stay_separate() {
        let raw = if cfg!(windows) {
            "file:///C:/未创建/甲%20乙.md#第%20一章"
        } else {
            "file:///未创建/甲%20乙.md#第%20一章"
        };
        assert!(
            request(raw, None, |p| {
                assert!(p.ends_with("甲 乙.md"));
                false
            })
            .unwrap()
            .is_none()
        );
        let (_path, fragment) = request(raw, None, |_| true).unwrap().unwrap();
        assert_eq!(fragment, "第%20一章");
        assert!(request("https://example.org/a.md", None, |_| panic!()).is_err());
        let dir = tempfile::tempdir().unwrap();
        assert!(verify(dir.path()).is_err());
        let file = dir.path().join("一.md");
        std::fs::write(&file, "# 一").unwrap();
        verify(&file).unwrap();
        #[cfg(unix)]
        {
            let link = dir.path().join("链接.md");
            std::os::unix::fs::symlink(file, &link).unwrap();
            assert!(verify(&link).is_err());
        }
    }
}
