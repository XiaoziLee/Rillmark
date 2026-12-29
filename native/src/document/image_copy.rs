//! A user-selected folder receives a new raster file. Neither the source nor
//! a destination path is taken from the renderer. Never overwrite an entry.
use super::{Document, Path, PathBuf, Value, Write, fs, io, json};
use base64::{Engine as _, engine::general_purpose::STANDARD};

#[derive(Debug, serde::Deserialize)]
pub struct ImageCopy {
    id: u64,
    name: String,
    data: String,
    folder: Option<String>,
    #[serde(default)]
    absolute: bool,
}

fn invalid() -> io::Error {
    io::Error::other("图片名称或数据无效")
}

impl Document {
    /// A portable Markdown spelling shared with the absolute preview path.
    pub fn picture_directory(&self) -> Option<String> {
        let parent = self.source_path().parent()?.to_str()?;
        #[cfg(windows)]
        let parent = parent
            .strip_prefix(r"\\?\")
            .unwrap_or(parent)
            .replace('\\', "/");
        let base = format!("{}/", parent.trim_end_matches('/'));
        if base.starts_with("//")
            || base.contains(['?', '#', '<', '>', '"', '|', '\\'])
            || base.chars().any(char::is_control)
        {
            return None;
        }
        Some(base)
    }
}

impl ImageCopy {
    fn decode(&self) -> io::Result<(&str, &str, Vec<u8>)> {
        let (stem, ext) = self.name.rsplit_once('.').ok_or_else(invalid)?;
        if stem.is_empty()
            || self.name.len() > 180
            || stem.starts_with('.')
            || !stem
                .chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | ' '))
        {
            return Err(invalid());
        }
        let (prefix, encoded) = self.data.split_once(";base64,").ok_or_else(invalid)?;
        if encoded.len() > 12 * 1024 * 1024 {
            return Err(invalid());
        }
        let bytes = STANDARD.decode(encoded).map_err(|_| invalid())?;
        if bytes.len() > 8 * 1024 * 1024 {
            return Err(invalid());
        }
        let mime = crate::image::media_type(ext, &bytes)?;
        if prefix.strip_prefix("data:") != Some(mime) {
            return Err(invalid());
        }
        Ok((stem, ext, bytes))
    }

    pub fn copy(
        self,
        document: Option<&Document>,
        choose: impl FnOnce(Option<&Path>) -> Option<PathBuf>,
    ) -> Value {
        let id = self.id;
        let Ok((stem, ext, bytes)) = self.decode() else {
            return json!({"type":"imageCopy","id":id,"message":"图片无效或超过 8 MiB"});
        };
        let base = document.and_then(|doc| doc.path.parent());
        let selected = if let Some(relative) = self.folder.as_deref() {
            let Some(doc) = document else {
                return json!({"type":"imageCopy","id":id,"message":"请先保存文稿，再复制图片"});
            };
            let Ok(destination) = subdirectory(doc, relative) else {
                return json!({"type":"imageCopy","id":id,"message":"无法使用图片目录，请确认它在文稿目录下且可以写入"});
            };
            Some(destination)
        } else {
            choose(base)
        };
        let Some(folder) = selected else {
            return json!({"type":"imageCopy","id":id,"cancelled":true});
        };
        let Ok(target) = write_new(&folder, stem, ext, &bytes) else {
            return json!({"type":"imageCopy","id":id,"message":"无法写入图片，请检查所选文件夹和权限"});
        };
        // Every returned link must have a checked document-relative destination.
        let relative = base
            .and_then(|dir| target.strip_prefix(dir).ok())
            .and_then(|path| path.to_str())
            .map(|s| s.replace(std::path::MAIN_SEPARATOR, "/"))
            .filter(|s| {
                !s.split('/').any(|segment| segment.starts_with('.'))
                    && !s.contains(['<', '>', '\\', ':', '?', '#', '%'])
                    && !s.contains(char::is_control)
            })
            .map(|s| format!("./{s}"));
        let mut response = json!({"type":"imageCopy","id":id,"name":target.file_name().and_then(|s|s.to_str()),"relative":relative});
        // A folder picker may have selected an unrelated destination. Never
        // disclose it, even if asked to return an absolute address.
        if self.absolute
            && self.folder.is_some()
            && let Some(base) = document.and_then(Document::picture_directory)
            && let Some(tail) = relative.as_deref().and_then(|s| s.strip_prefix("./"))
            && (base.starts_with('/') || base.as_bytes().get(1) == Some(&b':'))
            && base.len() + tail.len() <= 4096
        {
            response["absolute"] = Value::String(format!("{base}{tail}"));
        }
        response
    }
}

// Grant only descendants of the active, saved document. Check every
// component before creating the next, including initially missing folders.
fn subdirectory(doc: &Document, relative: &str) -> io::Result<PathBuf> {
    let base = doc.source_path().parent().ok_or_else(invalid)?;
    let mut cursor = base.to_owned();
    let path = relative.strip_prefix("./").unwrap_or(relative);
    if path == "." {
        doc.source()?;
        return Ok(cursor);
    }
    let parts = path.split('/').collect::<Vec<_>>();
    if path.len() > 512
        || parts.len() > 8
        || parts.iter().any(|name| {
            name.is_empty()
                || name.trim() != *name
                || name.starts_with('.')
                || name.ends_with('.')
                || name.len() > 160
                || !name
                    .chars()
                    .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | ' ' | '.' | '(' | ')'))
        })
    {
        return Err(invalid());
    }
    doc.source()?;
    for name in parts {
        cursor.push(name);
        if !cursor.try_exists()? {
            match fs::create_dir(&cursor) {
                Err(e) if e.kind() != io::ErrorKind::AlreadyExists => return Err(e),
                _ => {}
            }
        }
        let m = fs::symlink_metadata(&cursor)?;
        if !m.is_dir() || cursor.canonicalize()? != cursor {
            return Err(invalid());
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if m.file_attributes() & 0x400 != 0 {
                return Err(invalid());
            }
        }
    }
    Ok(cursor)
}

fn write_new(folder: &Path, stem: &str, ext: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    if !folder.is_absolute() || !fs::symlink_metadata(folder)?.is_dir() {
        return Err(invalid());
    }
    let folder = folder.canonicalize()?;
    let mut temp = tempfile::NamedTempFile::new_in(&folder)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    for n in 1..=1000 {
        let name = if n == 1 {
            format!("{stem}.{ext}")
        } else {
            format!("{stem}-{n}.{ext}")
        };
        let target = folder.join(name);
        match temp.persist_noclobber(&target) {
            Ok(_) => return Ok(target),
            Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => temp = e.file,
            Err(e) => return Err(e.error),
        }
    }
    Err(invalid())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn photo(name: &str) -> ImageCopy {
        ImageCopy {
            id: 5,
            folder: None,
            absolute: false,
            name: name.into(),
            data: format!(
                "data:image/png;base64,{}",
                STANDARD.encode(include_bytes!("../../../docs/media/Rillmark.png"))
            ),
        }
    }
    #[test]
    fn image_copy_absolute_requires_explicit_request_and_fixed_subdirectory() {
        let tmp = tempfile::tempdir().unwrap();
        let md = tmp.path().join("讲义.md");
        fs::write(&md, "").unwrap();
        let doc = Document::open(&md).unwrap();
        let copy = |absolute| {
            let mut item = photo("图 一.png");
            item.folder = Some("插 图".into());
            item.absolute = absolute;
            item.copy(Some(&doc), |_| panic!("unexpected picker"))
        };
        let first = copy(false);
        assert!(first.get("absolute").is_none());
        let next = copy(true);
        let path = next["absolute"].as_str().unwrap();
        assert_eq!(
            path,
            format!(
                "{}{}",
                doc.picture_directory().unwrap(),
                &next["relative"].as_str().unwrap()[2..]
            )
        );
        assert!(!path.contains('\\'));
        assert!(path.ends_with("插 图/图 一-2.png"));
        let mut picker = photo("图.png");
        picker.absolute = true;
        let chosen = picker.copy(Some(&doc), |_| Some(tmp.path().to_owned()));
        assert!(chosen.get("absolute").is_none());
    }
    #[test]
    fn image_copy_subdirectories_are_document_relative_and_never_clobber() {
        let tmp = tempfile::tempdir().unwrap();
        let md = tmp.path().join("示例.md");
        fs::write(&md, "").unwrap();
        let doc = Document::open(&md).unwrap();
        let copy = |folder: &str| {
            let mut pic = photo("小图.png");
            pic.folder = Some(folder.into());
            pic.copy(Some(&doc), |_| panic!("unexpected file picker"))
        };
        for name in [
            "../outside",
            "/tmp",
            "images/../../other",
            "bad\\name",
            "C:folder",
            "../.x",
            "./bad//path",
            "one/%2e%2e",
            "./dir/~",
            "//server/share",
            "./.git",
        ] {
            assert!(copy(name)["message"].is_string(), "{name}");
        }
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
        assert_eq!(
            copy("./文档.assets/插 图")["relative"],
            "./文档.assets/插 图/小图.png"
        );
        assert_eq!(
            copy("./文档.assets/插 图")["relative"],
            "./文档.assets/插 图/小图-2.png"
        );
        assert_eq!(
            fs::read(tmp.path().join("文档.assets/插 图/小图.png")).unwrap(),
            include_bytes!("../../../docs/media/Rillmark.png")
        );
        #[cfg(unix)]
        {
            let other = tempfile::tempdir().unwrap();
            std::os::unix::fs::symlink(other.path(), tmp.path().join("redirect")).unwrap();
            assert!(copy("redirect/missing")["message"].is_string());
            assert_eq!(fs::read_dir(other.path()).unwrap().count(), 0);
        }
        fs::write(md, "externally changed").unwrap();
        assert!(copy("external")["message"].is_string());
        assert!(!tmp.path().join("external").exists());
    }
    #[test]
    fn image_copy_keeps_existing_bytes_and_exposes_only_usable_relative_names() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().join("页");
        let folder = base.join("图片 库");
        fs::create_dir_all(&folder).unwrap();
        let md = base.join("笔记.md");
        fs::write(&md, "").unwrap();
        let doc = Document::open(&md).unwrap();
        fs::write(folder.join("图.png"), b"old").unwrap();
        let result = photo("图.png").copy(Some(&doc), |_| Some(folder.clone()));
        assert_eq!(result["relative"], "./图片 库/图-2.png");
        assert_eq!(fs::read(folder.join("图.png")).unwrap(), b"old");
        assert_eq!(
            fs::read(folder.join("图-2.png")).unwrap(),
            include_bytes!("../../../docs/media/Rillmark.png")
        );
        let outside = photo("别处.png").copy(Some(&doc), |_| Some(tmp.path().to_owned()));
        assert!(outside["relative"].is_null());
        assert!(tmp.path().join("别处.png").is_file());
        assert_eq!(photo("取消.png").copy(None, |_| None)["cancelled"], true);
    }
    #[test]
    fn image_copy_rejects_paths_and_wrong_types_before_opening_picker() {
        for name in [
            "../图.png",
            "/tmp/图.png",
            "图.gif",
            "图.txt",
            "a:b.png",
            ".图.png",
            "a\\b.png",
        ] {
            let reply = photo(name).copy(None, |_| panic!("invalid request called picker"));
            assert!(reply["message"].is_string());
        }
    }
}
