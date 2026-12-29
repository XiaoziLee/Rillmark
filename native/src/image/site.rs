//! Site paths starting with one slash use a local YAML base. Keep the
//! selected directory separate from the narrower root declared by the file.
use std::{
    fs, io,
    path::{Path, PathBuf},
};

fn denied() -> io::Error {
    io::Error::other("站点图片超出已授权目录或路径无效")
}

fn component(name: &str) -> io::Result<()> {
    if name.is_empty()
        || name.starts_with('.')
        || name.ends_with([' ', '.'])
        || name.contains(['\\', ':', '/', '?', '#'])
        || name.contains(char::is_control)
    {
        return Err(denied());
    }
    Ok(())
}

fn visible(path: &Path, directory: bool) -> io::Result<()> {
    let meta = fs::symlink_metadata(path)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & (0x400 | 0x2) != 0 {
            return Err(denied());
        }
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        if meta.st_flags() & 0x8000 != 0 {
            return Err(denied());
        }
    }
    if meta.is_symlink() || (directory && !meta.is_dir()) || (!directory && !meta.is_file()) {
        return Err(denied());
    }
    Ok(())
}

fn resolve(base: &Path, scope: &Path, root: &str, image: &str) -> io::Result<String> {
    if !base.starts_with(scope) || root.is_empty() || root.len() > 4096 || image.len() > 4096 {
        return Err(denied());
    }
    let mut dir = base.to_owned();
    for name in root.strip_suffix('/').unwrap_or(root).split('/') {
        match name {
            "." => continue,
            ".." => {
                if dir == scope || !dir.pop() {
                    return Err(denied());
                }
            }
            _ => {
                component(name)?;
                dir.push(name);
                visible(&dir, true)?;
            }
        }
    }
    let dir = dir.canonicalize()?;
    if !dir.starts_with(scope) {
        return Err(denied());
    }
    let mut file = dir.clone();
    let mut segments = image.split('/').peekable();
    while let Some(name) = segments.next() {
        component(name)?;
        file.push(name);
        visible(&file, segments.peek().is_some())?;
    }
    // Call the checked reader directly. A second decode after the path
    // checks could otherwise change the meaning of a literal percent sign.
    super::read_relative(&dir, image)
}

pub(crate) fn load(
    document: &Path,
    scope: Option<(PathBuf, PathBuf)>,
    root: &str,
    path: &str,
) -> io::Result<String> {
    let base = document.parent().ok_or_else(denied)?;
    let allowed = match &scope {
        Some((folder, owner)) if owner == document => folder.as_path(),
        Some(_) => return Err(denied()),
        None => base,
    };
    let image = path.strip_prefix('/').ok_or_else(denied)?;
    match resolve(base, allowed, root, image) {
        Err(error) if error.kind() == io::ErrorKind::NotFound && image.contains('%') => {
            let decoded = percent_encoding::percent_decode_str(image)
                .decode_utf8()
                .map_err(|_| denied())?;
            if decoded.matches('/').count() != image.matches('/').count() {
                return Err(denied());
            }
            resolve(base, allowed, root, &decoded)
        }
        result => result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn site_cannot_outgrow_authority_or_use_another_document_key() {
        let tmp = tempfile::tempdir().unwrap();
        let selected = tmp.path().canonicalize().unwrap().join("站点");
        let chapter = selected.join("正文");
        fs::create_dir_all(&chapter).unwrap();
        let doc = chapter.join("页.md");
        fs::write(&doc, "").unwrap();
        let auth = || Some((selected.clone(), doc.clone()));
        fs::write(selected.join("公 图.gif"), b"GIF89a").unwrap();
        fs::write(chapter.join("例.gif"), b"GIF89a").unwrap();
        fs::write(tmp.path().join("外.gif"), b"GIF89a").unwrap();
        assert!(load(&doc, None, "./", "/例.gif").is_ok());
        assert!(load(&doc, None, "..", "/公 图.gif").is_err());
        assert!(
            load(&doc, auth(), "../", "/公%20图.gif")
                .unwrap()
                .starts_with("data:image/gif")
        );
        assert!(load(&chapter.join("另.md"), auth(), "..", "/公 图.gif").is_err());
        for (root, path) in [
            ("../..", "/外.gif"),
            ("..", "/../外.gif"),
            ("..", "/%2e%2e/外.gif"),
            ("..", "//公 图.gif"),
            ("..", "/正文%2F例.gif"),
            ("file:/", "/例.gif"),
            ("/", "/例.gif"),
            (".", "例.gif"),
            ("..", "/正文\\例.gif"),
            ("..", "/.隐藏.gif"),
        ] {
            assert!(load(&doc, auth(), root, path).is_err(), "{root} {path}");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(tmp.path(), selected.join("链接")).unwrap();
            assert!(load(&doc, auth(), "../链接", "/外.gif").is_err());
            assert!(load(&doc, auth(), "..", "/链接/外.gif").is_err());
        }
    }
}
