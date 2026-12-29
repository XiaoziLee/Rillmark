//! Only serve bounded, document-relative raster images. Verify content as
//! well as the extension and never return a file URL to the WebView.
pub(crate) mod site;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use std::{
    fs::File,
    io::{self, Read},
    path::{Component, Path},
};

const MAX_BYTES: u64 = 8 * 1024 * 1024;

pub(crate) fn media_type(ext: &str, bytes: &[u8]) -> io::Result<&'static str> {
    match ext {
        "png" if bytes.starts_with(b"\x89PNG\r\n\x1a\n") => Ok("image/png"),
        "jpg" | "jpeg" if bytes.starts_with(&[0xff, 0xd8, 0xff]) => Ok("image/jpeg"),
        "gif" if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") => Ok("image/gif"),
        "webp" if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") => {
            Ok("image/webp")
        }
        _ => Err(io::Error::other("不支持该图片格式")),
    }
}

pub fn load(parent: &Path, raw: &str) -> io::Result<String> {
    // Prefer literal filenames such as "100%20.png". A URL-encoded
    // fallback must pass the same directory and content checks.
    match read_relative(parent, raw) {
        Err(e) if e.kind() == io::ErrorKind::NotFound && raw.contains('%') => {
            let Ok(decoded) = percent_encoding::percent_decode_str(raw).decode_utf8() else {
                return Err(e);
            };
            read_relative(parent, &decoded)
        }
        result => result,
    }
}

fn read_relative(parent: &Path, raw: &str) -> io::Result<String> {
    let path = Path::new(raw);
    if raw.contains([':', '\\'])
        || path
            .components()
            .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
    {
        return Err(io::Error::other("图片必须使用当前文档目录下的相对路径"));
    }
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "gif" | "webp") {
        return Err(io::Error::other("仅支持 PNG、JPEG、GIF 和 WebP 图片"));
    }
    let path = parent.join(path).canonicalize()?;
    if !path.starts_with(parent) || !path.is_file() {
        return Err(io::Error::other("图片必须位于文档目录内"));
    }
    let file = File::open(path)?;
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(io::Error::other("图片超过 8 MiB"));
    }
    let mime = media_type(&ext, &bytes)?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn accepts_only_supported_signatures_and_relative_paths() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        fs::create_dir(dir.join("图")).unwrap();
        for (ext, header, mime) in [
            ("PNG", b"\x89PNG\r\n\x1a\n".as_slice(), "png"),
            ("jpg", &[255, 216, 255], "jpeg"),
            ("jpeg", &[255, 216, 255], "jpeg"),
            ("gif", b"GIF89a", "gif"),
            ("webp", b"RIFF1234WEBP", "webp"),
        ] {
            let relative = format!("./图/有 空格.{ext}");
            fs::write(dir.join(&relative), header).unwrap();
            assert_eq!(
                load(&dir, &relative).unwrap(),
                format!("data:image/{mime};base64,{}", STANDARD.encode(header))
            );
        }
        fs::write(dir.join("fake.png"), b"<svg/>").unwrap();
        for bad in [
            "fake.png",
            "./图/../图/有 空格.PNG",
            "../fake.png",
            "https://x/y.gif",
            "file:///x.gif",
            "C:\\t.gif",
        ] {
            assert!(load(&dir, bad).is_err());
        }
        assert!(load(&dir, dir.join("图/有 空格.PNG").to_str().unwrap()).is_err());
        File::create(dir.join("huge.gif"))
            .unwrap()
            .set_len(MAX_BYTES + 1)
            .unwrap();
        assert!(
            load(&dir, "huge.gif")
                .unwrap_err()
                .to_string()
                .contains("8 MiB")
        );
    }

    #[test]
    fn decoded_spaces_and_non_ascii_files_preserve_literal_names_and_scope() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        let doc = dir.join("文稿");
        fs::create_dir(&doc).unwrap();
        let image = include_bytes!("../../docs/media/Rillmark.png");
        fs::write(doc.join("插 图.png"), image).unwrap();
        fs::write(dir.join("外部.png"), image).unwrap();
        let bytes = load(&doc, "./%E6%8F%92%20%E5%9B%BE.png").unwrap();
        assert_eq!(
            bytes,
            format!("data:image/png;base64,{}", STANDARD.encode(image))
        );
        assert!(load(&doc, "%2e%2e%2f外部.png").is_err());
        fs::write(doc.join("插%20图.png"), b"Not an image").unwrap();
        assert!(load(&doc, "插%20图.png").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn symlink_cannot_escape_the_document_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let parent = tmp.path().canonicalize().unwrap();
        let root = parent.join("doc");
        fs::create_dir(&root).unwrap();
        fs::write(parent.join("outside.gif"), b"GIF87a").unwrap();
        std::os::unix::fs::symlink(parent.join("outside.gif"), root.join("x.gif")).unwrap();
        assert!(load(&root, "x.gif").is_err());
    }
}
