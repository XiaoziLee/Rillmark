//! The WebView never chooses a document path. Paths enter through the OS dialog,
//! a command-line argument, or the platform's open-document event.
mod backup;
pub use backup::PendingBackup;
mod context;
mod directory;
pub use directory::sync_parent;
mod disk;
pub use disk::{DiskState, DiskVersion};
#[cfg(target_os = "macos")]
mod finder_metadata;
mod heading_batch;
mod image_copy;
mod image_header;
#[cfg(target_os = "macos")]
mod paged_generation;
pub use image_copy::ImageCopy;
mod index;
mod math_batch;
mod pages;
mod recovery;
mod reference_batch;
mod replace;
mod scan_batch;
pub use context::PageContext;
pub use index::{IndexedPages, PageIndex};
pub use math_batch::MathBatch;
pub(crate) use pages::ScanWindow;
pub use recovery::Origin;
pub use reference_batch::{ReferenceBatch, ReferenceCandidate};
pub use save_pages::{ExportFile, ExportFormat, LiveSave, PreparedSave};
pub use scan_batch::{ScanCursor, ScanCursor as MathCursor};
mod save_lock;
mod save_pages;
mod snapshot;
mod verify;
use serde_json::{Value, json};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Arc,
};
pub(crate) use verify::Stamp;

pub const LIMIT: u64 = 2 * 1024 * 1024;

pub const PAGE: u64 = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Patch {
    pub page: u64,
    pub original: String,
    pub text: String,
}

#[derive(Debug, Clone)]
pub struct Document {
    path: PathBuf,
    // Disk checks share the immutable saved bytes with their worker.
    original: Option<Arc<String>>,
    size: u64,
    stamp: Option<Stamp>,
    #[cfg(target_os = "macos")]
    generation: Option<Vec<u8>>,
    directory_warning: bool,
}

fn regular(path: &Path) -> io::Result<fs::Metadata> {
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() {
        return Err(io::Error::other("请打开普通文本文件"));
    }
    Ok(meta)
}

fn read_text(file: &File) -> io::Result<String> {
    let mut bytes = Vec::new();
    file.take(LIMIT + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > LIMIT {
        return Err(io::Error::other("文件过大，无法作为可编辑文档打开"));
    }
    String::from_utf8(bytes).map_err(|_| io::Error::other("无法读取，文档必须使用 UTF-8 编码"))
}

impl Document {
    pub fn open(path: &Path) -> io::Result<Self> {
        let path = path.canonicalize()?;
        regular(&path)?;
        let file = File::open(&path)?;
        let stamp = Stamp::of_file(&file)?;
        let original = (stamp.size <= LIMIT)
            .then(|| read_text(&file))
            .transpose()?;
        let doc = Self {
            #[cfg(target_os = "macos")]
            generation: if original.is_none() {
                paged_generation::read(&path)
            } else {
                None
            },
            path,
            original: original.map(Arc::new),
            size: stamp.size,
            stamp: Some(stamp),
            directory_warning: false,
        };
        // Bind any content identifier to exactly the version just opened.
        doc.verify_exact(&file)?;
        Ok(doc)
    }

    pub fn source_path(&self) -> &Path {
        &self.path
    }
    /// The exact UTF-8 bytes bound to the last successful open or save.
    pub fn saved_text(&self) -> Option<&str> {
        self.original.as_deref().map(String::as_str)
    }
    pub fn size(&self) -> u64 {
        self.size
    }

    pub fn ensure_editable(&self) -> io::Result<()> {
        if self.original.is_none() {
            return Err(io::Error::other(
                "大文件必须按修改页保存，不能用单页覆盖全文",
            ));
        }
        Ok(())
    }

    // A timestamp alone is not enough, e.g. two same-size edits in a
    // filesystem's timestamp granularity. Check the original bytes last.
    fn check_original(&self, mut file: &File, stamp: &Stamp) -> io::Result<()> {
        let conflict = || io::Error::other("磁盘上的文件已被修改，请另存为其他文件");
        let expected = self.original.as_ref().ok_or_else(conflict)?.as_bytes();
        if stamp.size != expected.len() as u64 {
            return Err(conflict());
        }
        let mut chunk = [0; PAGE as usize];
        for bytes in expected.chunks(chunk.len()) {
            file.read_exact(&mut chunk[..bytes.len()])?;
            if &chunk[..bytes.len()] != bytes {
                return Err(conflict());
            }
        }
        if file.read(&mut chunk[..1])? != 0
            || Stamp::of_file(file)? != *stamp
            || Stamp::at_path(&self.path)? != *stamp
        {
            return Err(conflict());
        }
        Ok(())
    }

    pub fn save(&mut self, text: String) -> io::Result<()> {
        self.ensure_editable()?;
        // Hold the same exclusion as paged saves, including when a different
        // window has selected this file as its Save As destination.
        let meta = regular(&self.path)?;
        let stamp = Stamp::with_meta(&self.path, &meta)?;
        if !self
            .stamp
            .as_ref()
            .is_some_and(|saved| saved.same_file(&stamp))
        {
            return Err(io::Error::other("原文件已被替换，请另存为其他文件"));
        }
        let permission = meta.permissions();
        if permission.readonly() {
            return Err(io::Error::other("文档为只读，请另存为其他文件"));
        }
        let input = save_lock::open(&self.path)?;
        let mut tmp = replace::stage(self.path.parent().unwrap())?;
        tmp.write_all(text.as_bytes())?;
        #[cfg(target_os = "macos")]
        finder_metadata::preserve(&input, tmp.as_file())?;
        tmp.as_file().set_permissions(permission)?;
        tmp.as_file().sync_all()?;
        let prepared = Stamp::of_file(tmp.as_file())?;
        self.check_original(&input, &stamp)?;
        let written = replace::commit(tmp, &self.path, &stamp, input)?;
        self.directory_warning = sync_parent(&self.path).is_err();
        self.stamp = prepared.moved(&written, &self.path);
        self.size = text.len() as u64;
        self.original = Some(Arc::new(text));
        Ok(())
    }

    /// The destination comes only from the native save dialog. New files
    /// must not clobber a path that appeared after that dialog returned.
    pub fn save_as(current: Option<&Self>, destination: &Path, text: String) -> io::Result<Self> {
        if let Some(doc) = current {
            doc.ensure_editable()?;
        }
        let parent = destination
            .parent()
            .ok_or_else(|| io::Error::other("保存位置无效"))?
            .canonicalize()?;
        let name = destination
            .file_name()
            .ok_or_else(|| io::Error::other("文件名无效"))?;
        let path = parent.join(name);
        if path.try_exists()? {
            regular(&path)?;
            let mut target = Self::open(&path)?;
            if let Some(doc) = current.filter(|doc| doc.path == target.path) {
                // Bind the comparison to the actual original, even when the
                // destination picker points back at the current document.
                target = doc.clone();
            }
            target.save(text)?;
            return Ok(target);
        }
        if current.is_some_and(|doc| doc.path == path) {
            return Err(io::Error::other("原文件已被移动或删除，请选择新位置"));
        }
        let mut tmp = tempfile::NamedTempFile::new_in(&parent)?;
        tmp.write_all(text.as_bytes())?;
        tmp.as_file().sync_all()?;
        let prepared = Stamp::of_file(tmp.as_file())?;
        let written = tmp.persist_noclobber(&path).map_err(|err| err.error)?;
        let stamp = prepared.moved(&written, &path);
        Ok(Self {
            directory_warning: sync_parent(&path).is_err(),
            path,
            size: text.len() as u64,
            original: Some(Arc::new(text)),
            #[cfg(target_os = "macos")]
            generation: None,
            stamp,
        })
    }

    pub fn image(&self, raw: &str) -> io::Result<String> {
        super::image::load(self.path.parent().unwrap(), raw)
    }

    pub fn site_image(
        &self,
        scope: Option<(PathBuf, PathBuf)>,
        root: &str,
        path: &str,
    ) -> io::Result<String> {
        super::image::site::load(&self.path, scope, root, path)
    }

    pub fn name(&self) -> String {
        self.path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    }

    pub fn opened(&self, requested: u64) -> io::Result<Value> {
        let (offset, text) = self.read_page(requested)?;
        let size = self.original.as_ref().map_or(self.size, |s| s.len() as u64);
        let mut reply = json!({"type":"opened", "name":self.name(), "text":text, "size":size,
            "offset":offset, "next":offset+text.len() as u64, "large":self.is_paged(),
            "page":if self.is_paged(){requested/PAGE}else{0}, "paged":false});
        if offset != 0 {
            reply["imageHeader"] = self.image_header()?.into();
        }
        Ok(reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_original_utf8_bytes_without_losing_bom_or_newlines() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("稿件.md");
        let text = "\u{feff}# 晚上🌕\r\n\r\n  ";
        fs::write(&path, text).unwrap();
        let msg = Document::open(&path).unwrap().opened(0).unwrap();
        assert_eq!(
            msg,
            json!({"type":"opened", "name":"稿件.md", "text":text,
                 "size":text.len(), "offset":0, "next":text.len(), "large":false, "page":0, "paged":false})
        );
    }

    #[test]
    fn invalid_utf8_missing_file_and_folders_are_not_opened() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("bad.md");
        assert!(Document::open(&path).is_err());
        assert!(Document::open(dir.path()).is_err());
        fs::write(&path, [0xf0, 0x9f]).unwrap();
        assert!(Document::open(&path).is_err());
        fs::write(&path, "").unwrap();
        assert_eq!(Document::open(&path).unwrap().opened(0).unwrap()["next"], 0);
    }

    #[test]
    fn exact_limit_is_editable_then_utf8_pages_reconstruct_every_byte() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        fs::write(tmp.path(), vec![b'q'; LIMIT as usize]).unwrap();
        assert!(Document::open(tmp.path()).unwrap().original.is_some());
        let text = "a".repeat(PAGE as usize - 1) + &"🌅汉".repeat(310_000);
        fs::write(tmp.path(), &text).unwrap();
        let doc = Document::open(tmp.path()).unwrap();
        assert!(doc.original.is_none());
        assert_eq!(doc.opened(PAGE + 2).unwrap()["offset"], PAGE - 1);
        let mut offset = 0;
        let mut page = 0;
        let mut result = String::new();
        while offset < doc.size {
            let msg = doc.opened(page * PAGE).unwrap();
            assert_eq!(msg["page"], page);
            page += 1;
            assert_eq!(msg["large"], true);
            assert_eq!(msg["offset"], offset);
            let next = msg["next"].as_u64().unwrap();
            assert!(next > offset && next - offset <= PAGE + 3);
            result.push_str(msg["text"].as_str().unwrap());
            offset = next;
        }
        assert_eq!(result, text);
        assert!(doc.opened(u64::MAX).is_err());
        fs::write(tmp.path(), "文档被改写").unwrap();
        assert!(doc.opened(0).is_err());
    }

    #[test]
    fn sparse_gigabyte_preview_reads_only_requested_region_and_rejects_malformed_eof() {
        use std::io::{Seek, SeekFrom, Write};
        let mut tmp = tempfile::NamedTempFile::new().unwrap();
        let size = 1_u64 << 30;
        tmp.as_file().set_len(size).unwrap();
        tmp.seek(SeekFrom::End(-1)).unwrap();
        tmp.write_all(&[0xe4]).unwrap();
        let doc = Document::open(tmp.path()).unwrap();
        assert!(doc.original.is_none());
        assert_eq!(doc.opened(0).unwrap()["next"], PAGE);
        assert!(doc.opened(size - 1).is_err());
    }

    #[test]
    fn consecutive_saves_then_same_size_outside_edit_is_not_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.md");
        fs::write(&path, "original").unwrap();
        let mut doc = Document::open(&path).unwrap();
        doc.save("\u{feff}中文🌕\r\n".into()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "\u{feff}中文🌕\r\n");
        doc.save("aaa".into()).unwrap();
        fs::write(&path, "bbb").unwrap();
        assert!(doc.save("ccc".into()).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "bbb");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        assert_eq!(doc.opened(0).unwrap()["text"], "aaa");
        fs::remove_file(&path).unwrap();
        assert!(doc.save("deleted".into()).is_err());
        assert!(!path.exists());
    }

    #[test]
    fn rejects_preview_overwrite_even_if_the_frontend_requests_it() {
        let file = tempfile::NamedTempFile::new().unwrap();
        file.as_file().set_len(LIMIT + 1).unwrap();
        let mut doc = Document::open(file.path()).unwrap();
        assert!(doc.save("truncated".into()).is_err());
        assert_eq!(fs::metadata(file.path()).unwrap().len(), LIMIT + 1);
    }

    #[test]
    fn save_as_binds_new_path_without_changing_source() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("one.md");
        let b = dir.path().join("two.md");
        let doc = Document::save_as(None, &a, "original".into()).unwrap();
        let mut copy = Document::save_as(Some(&doc), &b, "copy".into()).unwrap();
        copy.save("updated".into()).unwrap();
        assert_eq!(fs::read(&a).unwrap(), b"original");
        assert_eq!(fs::read(&b).unwrap(), b"updated");
        assert_eq!(copy.name(), "two.md");
        fs::write(&a, "changed").unwrap();
        assert!(Document::save_as(Some(&doc), &a, "new".into()).is_err());
        assert_eq!(fs::read(&a).unwrap(), b"changed");
    }

    #[test]
    fn simultaneous_ordinary_and_paged_replacements_keep_the_first_writer() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("正文.md");
        let big = dir.path().join("大稿.md");
        let text = "标题\r\n原文🌕";
        fs::write(&path, text).unwrap();
        fs::write(&big, vec![b'x'; LIMIT as usize + 1]).unwrap();
        let mut first = Document::open(&path).unwrap();
        let stale = first.clone();
        let paged = Document::open(&big).unwrap();
        let held = File::open(&path).unwrap();
        save_lock::lock(&held).unwrap();
        assert!(first.save("写入 A".into()).is_err());
        assert!(Document::save_as(None, &path, "写入 B".into()).is_err());
        assert!(paged.save_pages(Some(&path), 0, vec![]).is_err());
        assert_eq!(fs::read(&path).unwrap(), text.as_bytes());
        assert_eq!(first.saved_text(), Some(text));
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
        drop(held);
        first.save("写入 A".into()).unwrap();
        assert!(Document::save_as(Some(&stale), &path, "陈旧的副本".into()).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "写入 A");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[test]
    fn preview_cannot_overwrite_through_save_as() {
        let dir = tempfile::tempdir().unwrap();
        let file = tempfile::NamedTempFile::new_in(dir.path()).unwrap();
        file.as_file().set_len(LIMIT + 1).unwrap();
        let doc = Document::open(file.path()).unwrap();
        let b = dir.path().join("copy.md");
        assert!(Document::save_as(Some(&doc), &b, "partial".into()).is_err());
        assert!(!b.exists());
    }

    #[test]
    fn crlf_and_multibyte_boundaries_are_stable_in_both_directions() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        let mut data = vec![b'a'; LIMIT as usize + 1];
        let n = PAGE as usize;
        data[n - 1..=n].copy_from_slice(b"\r\n");
        data[2 * n - 3..=2 * n].copy_from_slice("🌏".as_bytes());
        fs::write(tmp.path(), data).unwrap();
        let doc = Document::open(tmp.path()).unwrap();
        assert_eq!(doc.opened(PAGE - 1).unwrap()["next"], PAGE - 1);
        let p2 = doc.opened(2 * PAGE).unwrap();
        assert!(p2["text"].as_str().unwrap().starts_with('🌏'));
        let p1 = doc.opened(PAGE + 20).unwrap();
        assert_eq!(p1["page"], 1);
        assert_eq!(p1["next"], p2["offset"]);
        assert_eq!(p1["next"], 2 * PAGE - 3);
        assert!(p1["text"].as_str().unwrap().starts_with("\r\n"));
        assert_eq!(doc.opened(LIMIT).unwrap()["text"], "a");
    }
}
