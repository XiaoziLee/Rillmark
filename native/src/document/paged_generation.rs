//! macOS can add file attributes after the user chooses Open or Save As.
//! A generation identifier tracks data fork writes on supporting volumes.
//! Keep it opaque and local. No page samples can prove an unread tail unchanged.
use super::{Document, Stamp};
use objc2::rc::autoreleasepool;
use objc2_foundation::{NSData, NSURL, NSURLGenerationIdentifierKey};
use std::{fs::File, path::Path};

/// Use a new URL for every observation to avoid Foundation's resource cache.
/// Only retain immutable NSData contents. Other representations and volumes
/// without this resource key continue to require a full stamp match.
pub(super) fn read(path: &Path) -> Option<Vec<u8>> {
    autoreleasepool(|_| {
        let url = NSURL::from_file_path(path)?;
        let mut value = None;
        // SAFETY: the key is a Foundation constant. The out parameter holds
        // an optional retained ObjC object, whose type is checked below.
        unsafe { url.getResourceValue_forKey_error(&mut value, NSURLGenerationIdentifierKey) }
            .ok()?;
        let bytes = value?.downcast::<NSData>().ok()?;
        (1..=256).contains(&bytes.length()).then(|| bytes.to_vec())
    })
}

impl Document {
    /// Only reconcile ctime. Bind the generation to the open descriptor on
    /// both sides of the URL lookup, and never reuse this for a save target.
    pub(super) fn verified_generation_stamp(&self, file: &File) -> Option<Stamp> {
        let generation = self.generation.as_deref()?;
        if !self.is_paged() {
            return None;
        }
        let now = Stamp::of_file(file).ok()?;
        if !self.stamp.as_ref()?.only_status_time_differs(&now)
            || self.path.canonicalize().ok()? != self.path
            || Stamp::at_path(&self.path).ok()? != now
            || read(&self.path)?.as_slice() != generation
            || Stamp::of_file(file).ok()? != now
            || Stamp::at_path(&self.path).ok()? != now
        {
            return None;
        }
        Some(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{DiskState, PAGE, Patch};
    use rustix::fs::{XattrFlags, fsetxattr};
    use std::fs;
    use std::os::unix::fs::FileExt;

    fn sample(path: &Path) -> (Document, File) {
        let file = File::options()
            .create_new(true)
            .read(true)
            .write(true)
            .open(path)
            .unwrap();
        file.set_len(45 * PAGE).unwrap();
        file.write_all_at(b"last word", 45 * PAGE - 9).unwrap();
        let doc = Document::open(path).unwrap();
        assert!(doc.is_paged());
        (doc, file)
    }

    #[test]
    #[ignore = "requires a volume supporting NSURLGenerationIdentifierKey"]
    fn mac_volume_identifies_large_file_content() {
        let dir = tempfile::tempdir().unwrap();
        let (doc, _) = sample(&dir.path().join("generation.md"));
        assert!(doc.generation.is_some());
    }

    fn metadata(file: &File, value: &[u8]) {
        std::thread::sleep(std::time::Duration::from_millis(3));
        fsetxattr(file, "org.rillmark.note", value, XattrFlags::empty()).unwrap();
    }
    fn edit(doc: &Document) -> Patch {
        let original = doc.read_page(0).unwrap().1.into_owned();
        let text = format!("河边\r\n{original}");
        Patch {
            page: 0,
            original,
            text,
        }
    }

    #[test]
    fn mac_large_document_can_scroll_and_save_immediately_after_metadata_only_change() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("河边.md");
        let (doc, file) = sample(&path);
        let expected = fs::read(&path).unwrap();
        let original = doc.read_page(0).unwrap().1.into_owned();
        metadata(&file, b"first");
        assert!(doc.verify_exact(&file).is_err());
        if doc.generation.is_none() {
            assert!(doc.source().is_err());
            return;
        }
        assert!(doc.read_page(44 * PAGE).unwrap().1.ends_with("last word"));
        let (state, count, new) = doc.monitor_disk(Some(vec![(0, original.clone())]))();
        assert_eq!((state, count), (DiskState::Current, Some(1)));
        assert_eq!(new.unwrap().check_disk()(), DiskState::Current);
        let wrong = original.replacen('\0', "x", 1);
        let (state, _, new) = doc.monitor_disk(Some(vec![(0, wrong)]))();
        assert!(matches!(
            state,
            DiskState::Modified {
                mismatch_page: Some(0),
                ..
            }
        ));
        assert!(new.is_none());
        let saved = doc
            .stage_live(0, vec![edit(&doc)])
            .unwrap()
            .prepare(0, vec![])
            .unwrap()
            .commit()
            .unwrap()
            .0;
        let fresh = File::options().write(true).open(&path).unwrap();
        metadata(&fresh, b"second");
        assert!(saved.source().is_ok());
        assert_eq!(
            fs::read(&path).unwrap(),
            ["河边\r\n".as_bytes(), &expected].concat()
        );
    }

    #[test]
    fn mac_hidden_same_length_write_with_restored_mtime_rejects_pages_and_live_save() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("末页.md");
        let (doc, file) = sample(&path);
        let original = doc.read_page(0).unwrap().1.into_owned();
        let patch = edit(&doc);
        let staged = doc
            .stage_live(0, vec![patch.clone()])
            .unwrap()
            .prepare(0, vec![])
            .unwrap();
        let mtime = file.metadata().unwrap().modified().unwrap();
        metadata(&file, b"changed");
        file.write_all_at(b"new word!", 45 * PAGE - 9).unwrap();
        file.set_modified(mtime).unwrap();
        assert_eq!(file.metadata().unwrap().modified().unwrap(), mtime);
        let (state, _, refresh) = doc.monitor_disk(Some(vec![(0, original)]))();
        assert!(matches!(state, DiskState::Modified { .. }));
        assert!(refresh.is_none());
        assert!(doc.read_page(0).is_err());
        assert!(staged.commit().is_err());
        assert!(doc.save_pages(None, 0, vec![patch]).is_err());
        assert!(fs::read(&path).unwrap().ends_with(b"new word!"));
    }

    #[test]
    fn mac_draft_recovers_after_attributes_but_not_a_rewrite_during_rename() {
        use crate::document::recovery::Origin;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("恢复.md");
        let (doc, file) = sample(&path);
        let time = file.metadata().unwrap().modified().unwrap();
        let data = serde_json::to_value(Origin::capture(&doc).unwrap()).unwrap();
        let original = || serde_json::from_value::<Origin>(data.clone()).unwrap();
        let mut legacy = data.clone();
        legacy.as_object_mut().unwrap().remove("generation");
        let legacy = || serde_json::from_value::<Origin>(legacy.clone()).unwrap();
        assert!(legacy().reopen().is_ok());
        let patch = edit(&doc);
        metadata(&file, b"first");
        assert!(legacy().reopen().is_err());
        if doc.generation.is_none() {
            assert!(original().reopen().is_err());
            return;
        }
        let recovered = original().reopen().unwrap();
        let view = recovered.recovered(0, [&patch].into_iter()).unwrap();
        assert_eq!(view["patches"][0]["text"], patch.text);
        assert_eq!(view["recovered"], true);
        assert!(original().reopen_transition().is_ok());
        file.write_all_at(b"new word!", 45 * PAGE - 9).unwrap();
        file.set_modified(time).unwrap();
        assert!(original().reopen().is_err());
        assert!(original().reopen_transition().is_err());
        assert!(fs::read(&path).unwrap().ends_with(b"new word!"));
    }

    #[test]
    fn mac_replaced_path_invalidates_old_handle_and_original_generation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("重名.md");
        let (doc, old) = sample(&path);
        let modified = old.metadata().unwrap().modified().unwrap();
        fs::rename(&path, dir.path().join("原件.md")).unwrap();
        let (_, new) = sample(&path);
        new.set_modified(modified).unwrap();
        assert!(doc.verify(&new).is_err());
        assert!(doc.verify(&old).is_err());
        assert!(doc.monitor_disk(None)().2.is_none());
    }
}
