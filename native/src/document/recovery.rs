//! Private origin metadata for recovery. The renderer never supplies or
//! receives an OS path. Reopen the exact file originally shown to the user.
use super::{Document, LIMIT, PAGE, Patch, Stamp};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{ffi::OsString, io, path::PathBuf};

#[derive(Serialize, Deserialize)]
pub struct Origin {
    #[cfg(unix)]
    path: Vec<u8>,
    #[cfg(windows)]
    path: Vec<u16>,
    stamp: Stamp,
    #[cfg(target_os = "macos")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    generation: Option<Vec<u8>>,
}

impl Origin {
    pub fn capture(doc: &Document) -> io::Result<Self> {
        if !doc.is_paged() {
            return Err(io::Error::other("当前文档未分页"));
        }
        #[cfg(unix)]
        let path = {
            use std::os::unix::ffi::OsStrExt;
            doc.path.as_os_str().as_bytes().to_vec()
        };
        #[cfg(windows)]
        let path = {
            use std::os::windows::ffi::OsStrExt;
            doc.path.as_os_str().encode_wide().collect()
        };
        Ok(Self {
            path,
            #[cfg(target_os = "macos")]
            generation: doc.generation.clone(),
            stamp: doc
                .stamp
                .clone()
                .ok_or_else(|| io::Error::other("缺少文件版本"))?,
        })
    }

    pub fn reopen(self) -> io::Result<Document> {
        self.reopen_checked(false)
    }
    /// Recovery only. The new checkpoint is durable before the atomic
    /// replacement but the final ctime cannot be known until afterwards.
    pub fn reopen_transition(self) -> io::Result<Document> {
        self.reopen_checked(true)
    }
    fn reopen_checked(self, transition: bool) -> io::Result<Document> {
        #[cfg(unix)]
        let path = {
            use std::os::unix::ffi::OsStringExt;
            PathBuf::from(OsString::from_vec(self.path))
        };
        #[cfg(windows)]
        let path = {
            use std::os::windows::ffi::OsStringExt;
            PathBuf::from(OsString::from_wide(&self.path))
        };
        if !path.is_absolute() || path.canonicalize()? != path {
            return Err(io::Error::other("原文件位置已改变"));
        }
        let stamp = Stamp::at_path(&path)?;
        let verified = self.stamp.recovers(&stamp, transition);
        #[cfg(target_os = "macos")]
        let generation = super::paged_generation::read(&path);
        // A content token also disambiguates rename ctime from a later
        // rewrite whose mtime was restored. Older drafts keep their rules.
        #[cfg(target_os = "macos")]
        let verified = if let Some(expected) = self.generation {
            (verified || self.stamp.only_status_time_differs(&stamp))
                && generation.as_ref() == Some(&expected)
        } else {
            verified
        };
        if stamp.size <= LIMIT || !verified {
            return Err(io::Error::other("原文件版本已改变"));
        }
        let doc = Document {
            #[cfg(target_os = "macos")]
            generation,
            path,
            size: stamp.size,
            stamp: Some(stamp),
            directory_warning: false,
            original: None,
        };
        doc.verify_exact(&std::fs::File::open(&doc.path)?)?;
        Ok(doc)
    }
}

impl Document {
    pub fn recovered<'a>(
        &self,
        page: u64,
        patches: impl Iterator<Item = &'a Patch>,
    ) -> io::Result<Value> {
        let anchor = page
            .checked_mul(PAGE)
            .ok_or_else(|| io::Error::other("草稿位置无效"))?;
        let mut response = self.opened(anchor)?;
        let mut restored = Vec::new();
        for patch in patches {
            let mut window = self.read_window(patch.page, 1)?;
            let original = window
                .pop()
                .ok_or_else(|| io::Error::other("无法读取原页"))?;
            if original.text != patch.original || original.text == patch.text {
                return Err(io::Error::other("草稿与原件不符"));
            }
            restored.push(
                json!({"page":patch.page,"offset":original.offset,"next":original.next,
                "original":patch.original,"text":patch.text}),
            );
        }
        if restored.is_empty() {
            return Err(io::Error::other("草稿内容为空"));
        }
        self.source()?;
        response["name"] = "恢复副本.md".into();
        response["recovered"] = true.into();
        response["patches"] = Value::Array(restored);
        Ok(response)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn recovered_save_cannot_replace_the_original_or_other_existing_files() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("source.md");
        let other = tmp.path().join("other.md");
        let fresh = tmp.path().join("new.md");
        fs::File::create(&src).unwrap().set_len(LIMIT + 1).unwrap();
        fs::write(&other, "keep").unwrap();
        let doc = Document::open(&src).unwrap();
        let patch = Patch {
            page: 32,
            original: "\0".into(),
            text: "末行\r\n".into(),
        };
        for path in [&src, &other] {
            assert!(
                doc.save_recovered_pages(path, 32, vec![patch.clone()])
                    .is_err()
            );
        }
        doc.save_recovered_pages(&fresh, 32, vec![patch]).unwrap();
        assert_eq!(fs::read_to_string(&other).unwrap(), "keep");
        assert_eq!(fs::metadata(&src).unwrap().len(), LIMIT + 1);
        assert!(fs::read(&fresh).unwrap().ends_with("末行\r\n".as_bytes()));
    }

    #[test]
    fn refuses_missing_or_replaced_sources_and_incorrect_original_bytes() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("私人文稿.md");
        fs::File::create(&path).unwrap().set_len(LIMIT + 1).unwrap();
        let doc = Document::open(&path).unwrap();
        let snapshot = serde_json::to_vec(&Origin::capture(&doc).unwrap()).unwrap();
        let restore = || {
            serde_json::from_slice::<Origin>(&snapshot)
                .unwrap()
                .reopen()
        };
        let recovered = restore().unwrap();
        let mut patch = Patch {
            page: 32,
            original: "?".into(),
            text: "⛄\r\n".into(),
        };
        assert!(recovered.recovered(32, [&patch].into_iter()).is_err());
        patch.original = "\0".into();
        let reply = recovered.recovered(32, [&patch].into_iter()).unwrap();
        assert_eq!(reply["patches"][0]["offset"], LIMIT);
        assert!(!reply.to_string().contains("私人文稿"));
        fs::rename(&path, tmp.path().join("moved")).unwrap();
        assert!(restore().is_err());
        fs::write(&path, "other").unwrap();
        assert!(restore().is_err());
        assert_eq!(fs::read(&path).unwrap(), b"other");
    }
}
