//! Snapshot Finder's ordered file URLs during an explicit AppKit paste.
//! Only the bounded raster payload and leaf names go to the web view.
use base64::{Engine as _, engine::general_purpose::STANDARD};
use objc2_app_kit::{NSPasteboard, NSPasteboardTypeFileURL};
use rustix::fs::{Mode, OFlags, open};
use serde_json::{Value, json};
use std::{
    fs::{File, Metadata},
    io::Read,
    os::unix::fs::MetadataExt,
    path::PathBuf,
};
use url::Url;

const LIMIT: u64 = 8 * 1024 * 1024;
const EMPTY: &str = "请先在 Finder 中复制图片文件";
const INVALID: &str = "只支持本地 PNG、JPEG、GIF 和 WebP 普通图片文件";
const SIZE: &str = "每次最多粘贴 16 张图片，合计不超过 8 MiB";

const CHANGED: &str = "图片在读取期间已更改，请核对文件后重新粘贴";

pub struct Selection(Vec<PathBuf>);

// Pin every source before reading the first one. A later file may be
// replaced while an earlier file is being loaded, and vice versa.
struct Source {
    path: PathBuf,
    file: File,
    snapshot: Metadata,
}

fn same_snapshot(a: &Metadata, b: &Metadata) -> bool {
    b.is_file()
        && a.dev() == b.dev()
        && a.ino() == b.ino()
        && a.len() == b.len()
        && a.mtime() == b.mtime()
        && a.mtime_nsec() == b.mtime_nsec()
        && a.ctime() == b.ctime()
        && a.ctime_nsec() == b.ctime_nsec()
}

impl Source {
    fn open(path: PathBuf) -> Result<Self, &'static str> {
        let snapshot = path.symlink_metadata().map_err(|_| INVALID)?;
        if !snapshot.is_file() {
            return Err(INVALID);
        }
        let file = File::from(
            open(
                &path,
                OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::NONBLOCK,
                Mode::empty(),
            )
            .map_err(|_| INVALID)?,
        );
        if !same_snapshot(&snapshot, &file.metadata().map_err(|_| CHANGED)?) {
            return Err(CHANGED);
        }
        Ok(Self {
            path,
            file,
            snapshot,
        })
    }

    fn check(&self) -> Result<(), &'static str> {
        if !same_snapshot(&self.snapshot, &self.file.metadata().map_err(|_| CHANGED)?)
            || !same_snapshot(
                &self.snapshot,
                &self.path.symlink_metadata().map_err(|_| CHANGED)?,
            )
        {
            return Err(CHANGED);
        }
        Ok(())
    }
}

fn read_batch(mut files: Vec<Source>) -> Result<Vec<Value>, &'static str> {
    let mut remaining = LIMIT;
    let mut pictures = Vec::with_capacity(files.len());
    for item in &mut files {
        let len = item.snapshot.len();
        if len > remaining {
            return Err(SIZE);
        }
        let mut bytes = Vec::with_capacity(len as usize);
        (&mut item.file)
            .take(len + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| INVALID)?;
        if bytes.len() as u64 != len {
            return Err(CHANGED);
        }
        remaining -= len;
        let mime = crate::image::media_type(&extension(&item.path), &bytes).map_err(|_| INVALID)?;
        let name = item
            .path
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or(INVALID)?;
        pictures.push(json!({"name":name,"mime":mime,"bytes":STANDARD.encode(bytes)}));
    }
    for item in &files {
        item.check()?;
    }
    Ok(pictures)
}

fn path_for(raw: &str) -> Result<PathBuf, &'static str> {
    // A URL parser can collapse leading slashes on a file URL. Reject
    // network-shaped paths before normalization as well as after decoding.
    if !raw.starts_with("file:///") || raw.starts_with("file:////") || raw.contains('\\') {
        return Err(INVALID);
    }
    let url = Url::parse(raw).map_err(|_| INVALID)?;
    if url.scheme() != "file"
        || url.host().is_some()
        || url.fragment().is_some()
        || url.query().is_some()
        || url.path().starts_with("//")
    {
        return Err(INVALID);
    }
    let path = url.to_file_path().map_err(|_| INVALID)?;
    if path.as_os_str().as_encoded_bytes().starts_with(b"//") {
        return Err(INVALID);
    }
    let name = path.file_name().and_then(|s| s.to_str()).ok_or(INVALID)?;
    if name.starts_with('.')
        || name.chars().any(char::is_control)
        || !matches!(
            extension(&path).as_str(),
            "png" | "jpg" | "jpeg" | "gif" | "webp"
        )
    {
        return Err(INVALID);
    }
    Ok(path)
}

fn extension(path: &std::path::Path) -> String {
    path.extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
}

impl Selection {
    pub fn capture(board: &NSPasteboard) -> Result<Self, &'static str> {
        let generation = board.changeCount();
        let items = board.pasteboardItems().ok_or(EMPTY)?;
        if items.is_empty() {
            return Err(EMPTY);
        }
        if items.len() > 16 {
            return Err(SIZE);
        }
        let mut paths = Vec::with_capacity(items.len());
        for item in items.iter() {
            // SAFETY: The exported AppKit constant is immutable.
            let raw = item
                .stringForType(unsafe { NSPasteboardTypeFileURL })
                .ok_or(EMPTY)?;
            paths.push(path_for(&raw.to_string())?);
        }
        if board.changeCount() != generation {
            return Err("剪贴板已更改，请重新复制");
        }
        Ok(Self(paths))
    }

    pub fn read(self) -> Result<Vec<Value>, &'static str> {
        let files = self
            .0
            .into_iter()
            .map(Source::open)
            .collect::<Result<Vec<_>, _>>()?;
        read_batch(files)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::runtime::ProtocolObject;
    use objc2_app_kit::NSPasteboardWriting;
    use objc2_foundation::{NSArray, NSString, NSURL};
    use std::{fs, os::unix::fs::symlink};

    #[test]
    fn reject_nonlocal_hidden_and_non_image_inputs() {
        for raw in [
            "https://example.org/a.png",
            "file://host/p.png",
            "file:////share/a.png",
            "file:///tmp/a.svg",
            "file:///tmp/a.png?q",
            "file:///tmp/.hidden.jpg",
            "file:///tmp/a%0D.gif",
        ] {
            assert!(path_for(raw).is_err(), "{raw}");
        }
        assert_eq!(
            path_for("file:///tmp/%E7%94%B2%20%23.PNG").unwrap(),
            PathBuf::from("/tmp/甲 #.PNG")
        );
    }

    #[test]
    fn changes_to_any_pinned_source_cancel_the_entire_paste() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("早.png");
        let b = dir.path().join("晚.png");
        let tmp = dir.path().join("replacement.png");
        let first = b"\x89PNG\r\n\x1a\nA";
        let later = b"\x89PNG\r\n\x1a\nB";
        fs::write(&a, first).unwrap();
        fs::write(&b, later).unwrap();
        let pin = || {
            vec![
                Source::open(a.clone()).unwrap(),
                Source::open(b.clone()).unwrap(),
            ]
        };
        let batch = pin();
        fs::write(&tmp, first).unwrap();
        fs::rename(&tmp, &b).unwrap();
        assert_eq!(read_batch(batch), Err(CHANGED));

        let batch = pin();
        fs::write(&a, &first[..8]).unwrap();
        assert_eq!(read_batch(batch), Err(CHANGED));

        let batch = pin();
        fs::write(&a, first).unwrap();
        assert_eq!(read_batch(batch), Err(CHANGED));

        let batch = pin();
        fs::remove_file(&a).unwrap();
        symlink(&b, &a).unwrap();
        assert_eq!(read_batch(batch), Err(CHANGED));
    }

    #[test]
    fn identical_leaf_names_keep_bytes_in_capture_order() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("图.png");
        let b = dir.path().join("其他").join("图.png");
        fs::create_dir(b.parent().unwrap()).unwrap();
        let first = include_bytes!("../../assets/Rillmark-64.png");
        let second = include_bytes!("../../docs/media/Rillmark.png");
        fs::write(&a, first).unwrap();
        fs::write(&b, second).unwrap();
        let values = Selection(vec![b, a]).read().unwrap();
        assert_eq!(values.len(), 2);
        for (picture, data) in values.iter().zip([second.as_slice(), first.as_slice()]) {
            assert_eq!(picture["name"], "图.png");
            assert_eq!(
                STANDARD.decode(picture["bytes"].as_str().unwrap()).unwrap(),
                data
            );
            assert_eq!(picture.as_object().unwrap().len(), 3);
        }
    }

    #[test]
    fn one_bad_file_rejects_the_whole_batch_with_no_paths_in_the_error() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.png");
        let b = dir.path().join("b.png");
        fs::write(&a, b"\x89PNG\r\n\x1a\n").unwrap();
        symlink(&a, &b).unwrap();
        let read = || Selection(vec![a.clone(), b.clone()]).read();
        assert_eq!(read(), Err(INVALID));
        fs::remove_file(&b).unwrap();
        fs::write(&b, b"GIF89a").unwrap();
        assert_eq!(read(), Err(INVALID));
        File::create(&b).unwrap().set_len(LIMIT).unwrap();
        assert_eq!(read(), Err(SIZE));
        fs::remove_file(&b).unwrap();
        fs::create_dir(&b).unwrap();
        assert_eq!(read(), Err(INVALID));
    }

    #[test]
    #[ignore = "requires the AppKit pasteboard service, uses an isolated named board"]
    fn private_board_preserves_order_bytes_and_leaf_names() {
        objc2::rc::autoreleasepool(|_| {
            let dir = tempfile::tempdir().unwrap();
            let first = dir.path().join("甲 #.PNG");
            let second = dir.path().join("100% 蓝.png");
            let png = include_bytes!("../../docs/media/Rillmark.png");
            let other = include_bytes!("../../assets/Rillmark-64.png");
            fs::write(&first, png).unwrap();
            fs::write(&second, other).unwrap();
            let board = NSPasteboard::pasteboardWithUniqueName();
            let url = |path: &PathBuf| {
                NSURL::fileURLWithPath(&NSString::from_str(path.to_str().unwrap()))
            };
            let a = url(&first);
            let b = url(&second);
            let list: [&ProtocolObject<dyn NSPasteboardWriting>; 2] =
                [ProtocolObject::from_ref(&*b), ProtocolObject::from_ref(&*a)];
            assert!(board.writeObjects(&NSArray::from_slice(&list)));
            let selection = Selection::capture(&board).unwrap();
            board.clearContents();
            let values = selection.read().unwrap();
            assert_eq!(values.len(), 2);
            assert_eq!(values[0]["name"], "100% 蓝.png");
            assert_eq!(values[1]["name"], "甲 #.PNG");
            for (picture, expected) in values.iter().zip([other.as_slice(), png.as_slice()]) {
                assert_eq!(picture["mime"], "image/png");
                assert_eq!(
                    STANDARD.decode(picture["bytes"].as_str().unwrap()).unwrap(),
                    expected
                );
                assert_eq!(picture.as_object().unwrap().len(), 3);
            }
        });
    }
}
