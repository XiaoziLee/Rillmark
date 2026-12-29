//! A streamed export is an independent copy. Neither a cancelled stream
//! nor an error may replace the destination, clear edits, or touch the source.
use super::{Destination, Document, File, NamedTempFile, Path, Write, io};

#[derive(Debug, serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    Text,
    Html,
}

impl ExportFormat {
    pub fn extension(self) -> &'static str {
        match self {
            Self::Text => "txt",
            Self::Html => "html",
        }
    }
}

pub struct ExportFile {
    document: Document,
    source: File,
    destination: Destination,
    temp: NamedTempFile,
}

impl ExportFile {
    pub fn new(document: Document, path: &Path, format: ExportFormat) -> io::Result<Self> {
        if !document.is_paged()
            || !path
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case(format.extension()))
        {
            return Err(io::Error::other("请选择与导出格式相符的扩展名"));
        }
        let source = document.source()?;
        let destination = Destination::choose(&document, Some(path), &source)?;
        if destination.path == document.path
            || destination
                .existing
                .as_ref()
                .is_some_and(|(_, stamp)| Some(stamp) == document.stamp.as_ref())
        {
            return Err(io::Error::other("导出不能覆盖原文件，请选择其他文件名"));
        }
        let folder = destination
            .path
            .parent()
            .ok_or_else(|| io::Error::other("导出位置无效"))?;
        let temp = super::replace::stage(folder)?;
        Ok(Self {
            document,
            source,
            destination,
            temp,
        })
    }

    pub fn append(&mut self, text: &str) -> io::Result<()> {
        if text.len() > 512 * 1024 {
            return Err(io::Error::other("单次导出数据超过 512 KiB"));
        }
        self.temp.write_all(text.as_bytes())
    }

    pub fn finish(mut self) -> io::Result<String> {
        if let Some((target, _)) = &self.destination.existing {
            self.temp
                .as_file()
                .set_permissions(target.metadata()?.permissions())?;
        }
        self.temp.as_file().sync_all()?;
        self.document.verify(&self.source)?;
        self.destination.commit(self.temp, self.source)?;
        Ok(self
            .destination
            .path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn source(dir: &Path) -> Document {
        let path = dir.join("原稿.txt");
        File::create(&path)
            .unwrap()
            .set_len(crate::document::LIMIT + 1)
            .unwrap();
        Document::open(&path).unwrap()
    }

    #[test]
    fn streams_utf8_atomically_and_drop_cancels() {
        let dir = tempfile::tempdir().unwrap();
        let doc = source(dir.path());
        let target = dir.path().join("文本.txt");
        fs::write(&target, "旧").unwrap();
        let begin = || ExportFile::new(doc.clone(), &target, ExportFormat::Text).unwrap();
        let mut cancelled = begin();
        cancelled.append("取消").unwrap();
        drop(cancelled);
        assert_eq!(fs::read_to_string(&target).unwrap(), "旧");
        let mut file = begin();
        file.append("新\n").unwrap();
        file.append("段落🌛").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "旧");
        assert_eq!(file.finish().unwrap(), "文本.txt");
        assert_eq!(fs::read_to_string(&target).unwrap(), "新\n段落🌛");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[test]
    fn refuses_source_wrong_extension_late_files_and_changes_during_export() {
        let dir = tempfile::tempdir().unwrap();
        let doc = source(dir.path());
        let target = dir.path().join("文本.html");
        assert!(ExportFile::new(doc.clone(), &doc.path, ExportFormat::Text).is_err());
        assert!(ExportFile::new(doc.clone(), &target, ExportFormat::Text).is_err());
        let begin = || ExportFile::new(doc.clone(), &target, ExportFormat::Html).unwrap();
        let mut file = begin();
        assert!(file.append(&"a".repeat(512 * 1024 + 1)).is_err());
        fs::write(&target, "其他进程新建").unwrap();
        assert!(file.finish().is_err());
        let file = begin();
        fs::write(&target, "目标变化").unwrap();
        assert!(file.finish().is_err());
        let file = begin();
        fs::write(&doc.path, "源变化").unwrap();
        assert!(file.finish().is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "目标变化");
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), "源变化");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }
}
