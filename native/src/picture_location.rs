//! Convert addresses only after the raster has passed the same checked read
//! used by site roots. Never probe an absolute path outside the current folder.
use crate::document::Document;
use serde_json::{Value, json};

fn resolve(doc: &Document, path: &str) -> Option<(String, String, String)> {
    if path.len() > 4096
        || path.contains(['\\', '?', '#', '<', '>', '"', '|'])
        || path.chars().any(char::is_control)
    {
        return None;
    }
    let base = doc.picture_directory()?;
    let clean = path.strip_prefix("./").unwrap_or(path);
    let absolute = clean.starts_with('/') || clean.as_bytes().get(1) == Some(&b':');
    let relative = if absolute {
        if let Some(suffix) = clean.strip_prefix(&base) {
            suffix
        } else {
            // Only compare decoded parent segments, never turn encoded
            // separators or parent markers into extra path components.
            let mut rest = clean;
            for expected in base.trim_end_matches('/').split('/') {
                let (segment, next) = rest.split_once('/')?;
                let decoded = percent_encoding::percent_decode_str(segment)
                    .decode_utf8()
                    .ok()?;
                if decoded != expected {
                    return None;
                }
                rest = next;
            }
            rest
        }
    } else {
        clean
    };
    if relative.len() + base.len() > 4096
        || relative.is_empty()
        || relative
            .split('/')
            .any(|s| s.is_empty() || s.starts_with('.'))
    {
        return None;
    }
    let data = doc.site_image(None, ".", &format!("/{relative}")).ok()?;
    Some((format!("./{relative}"), format!("{base}{relative}"), data))
}
pub fn reply(doc: Option<&Document>, path: &str, base: Option<u64>, id: Option<u64>) -> Value {
    let resolved = doc.and_then(|doc| resolve(doc, path));
    let denied = "仅支持已保存文稿目录内的本地图片";
    if let Some(id) = id {
        return match resolved {
            Some((relative, absolute, _)) => {
                json!({"type":"pictureLocation","id":id,"relative":relative,"absolute":absolute})
            }
            None => json!({"type":"pictureLocation","id":id,"message":denied}),
        };
    }
    match resolved {
        Some((_, _, url)) => json!({"type":"image","path":path,"base":base,"url":url}),
        None => json!({"type":"image","path":path,"base":base,"url":null,"message":denied}),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn local_rasters_convert_both_ways_and_keep_percent_spellings() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("正文 目录");
        fs::create_dir_all(dir.join("图(一)")).unwrap();
        let name = dir.join("测试.md");
        fs::write(&name, "").unwrap();
        fs::write(dir.join("图(一)/空 格.gif"), b"GIF89a").unwrap();
        fs::write(dir.join("图(一)/100%20.gif"), b"GIF87a").unwrap();
        let doc = Document::open(&name).unwrap();
        for path in [
            "./图(一)/空 格.gif",
            "./图(一)/空%20格.gif",
            "./图(一)/100%20.gif",
        ] {
            let (relative, abs, bytes) = resolve(&doc, path).unwrap();
            assert_eq!(relative, path);
            assert!(abs.contains("/正文 目录/图(一)/"));
            assert_eq!(resolve(&doc, &abs).unwrap().2, bytes);
            assert_eq!(
                resolve(&doc, &abs.replace("正文 目录", "正文%20目录"))
                    .unwrap()
                    .0,
                relative
            );
        }
    }
    #[test]
    fn rejects_siblings_hidden_entries_dot_components_and_linked_folders() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("book");
        fs::create_dir(&dir).unwrap();
        let name = dir.join("test.md");
        fs::write(&name, "").unwrap();
        fs::write(dir.join(".private.gif"), b"GIF89a").unwrap();
        fs::write(tmp.path().join("other.gif"), b"GIF89a").unwrap();
        let doc = Document::open(&name).unwrap();
        let other = tmp.path().join("other.gif");
        #[cfg(unix)]
        std::os::unix::fs::symlink(tmp.path(), dir.join("alias")).unwrap();
        for path in [
            "../other.gif",
            "./%2E%2E/other.gif",
            "./a%2Fother.gif",
            "./.private.gif",
            "alias/other.gif",
            "file:///bad.gif",
            "//host/other.gif",
            other.to_str().unwrap(),
        ] {
            assert!(resolve(&doc, path).is_none(), "{path}");
            assert!(
                reply(Some(&doc), path, None, Some(3))
                    .get("absolute")
                    .is_none()
            );
        }
    }
}
