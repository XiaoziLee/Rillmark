//! On manual checks and return to a dirty document, compare saved bytes
//! in a worker. A Mac metadata change can require a complete comparison
//! of an ordinary document. Never scan all pages of a paged file.
use super::{DiskState, Document, PAGE};
use crate::document::pages::page_range;
use std::io::{self, Read, Seek, SeekFrom};

type Bases = Vec<(u64, String)>;

impl Document {
    /// An empty list requests a full check of an ordinary document. Paged
    /// requests name up to 16 retained disk sections, never the user's edits.
    /// The count is present only when we reached the byte comparison.
    pub fn inspect_disk(
        &self,
        bases: Option<Bases>,
    ) -> impl FnOnce() -> (DiskState, Option<usize>) + Send + 'static {
        let monitor = self.monitor_disk(bases);
        move || {
            let (state, count, _) = monitor();
            (state, count)
        }
    }

    /// A refresh is only for the session that still owns this exact probe.
    /// Return it separately so a delayed worker cannot mutate the live file.
    pub fn monitor_disk(
        &self,
        bases: Option<Bases>,
    ) -> impl FnOnce() -> (DiskState, Option<usize>, Option<Box<Self>>) + Send + 'static {
        let inspect = self.check_disk();
        let doc = self.clone();
        move || {
            let status = inspect();
            #[cfg(target_os = "macos")]
            let refresh = if matches!(&status, DiskState::Modified { .. }) {
                doc.confirm_metadata_change().map(Box::new)
            } else {
                None
            };
            #[cfg(not(target_os = "macos"))]
            let refresh: Option<Box<Self>> = None;
            if status != DiskState::Current && refresh.is_none() {
                return (status, None, None);
            }
            let Some(items) = bases else {
                return (DiskState::Current, None, refresh);
            };
            // The ordinary refresh already compared every byte. Paged
            // monitors must still verify all requested raw samples.
            if refresh.is_some() && !doc.is_paged() && items.is_empty() {
                return (DiskState::Current, Some(0), refresh);
            }
            match refresh.as_deref().unwrap_or(&doc).first_difference(&items) {
                Ok(None) => (DiskState::Current, Some(items.len()), refresh),
                Ok(Some(page)) => (
                    DiskState::Modified {
                        size: doc.size,
                        mismatch_page: doc.is_paged().then_some(page),
                    },
                    Some(items.len()),
                    None,
                ),
                Err(_) => (DiskState::Unavailable, None, None),
            }
        }
    }

    // A Mac open/save panel may attach file metadata after the initial read.
    // For ordinary files compare every saved byte. For a paged file require
    // a data-fork generation captured at open, never a match on sample text.
    #[cfg(target_os = "macos")]
    fn confirm_metadata_change(&self) -> Option<Self> {
        let stamp = super::DiskVersion::current(&self.path).ok()?;
        if !self.stamp.as_ref()?.only_status_time_differs(&stamp) {
            return None;
        }
        let input = std::fs::File::open(&self.path).ok()?;
        if super::Stamp::of_file(&input).ok()? != stamp {
            return None;
        }
        if self.is_paged() {
            if self.verified_generation_stamp(&input)? != stamp {
                return None;
            }
        } else {
            self.check_original(&input, &stamp).ok()?;
        }
        let mut refreshed = self.clone();
        refreshed.stamp = Some(stamp);
        Some(refreshed)
    }

    fn first_difference(&self, items: &[(u64, String)]) -> io::Result<Option<u64>> {
        if items.len() > 16 || items.is_empty() == self.is_paged() {
            return Err(io::Error::other("请重新选择对照范围"));
        }
        let mut file = self.source()?;
        let mut buf = vec![0; PAGE as usize + 3];
        let mut mismatch = None;
        if let Some(text) = self.saved_text() {
            for block in text.as_bytes().chunks(PAGE as usize) {
                file.read_exact(&mut buf[..block.len()])?;
                if block != &buf[..block.len()] {
                    mismatch = Some(0);
                    break;
                }
            }
        } else {
            for (i, (page, expected)) in items.iter().enumerate() {
                if expected.is_empty()
                    || expected.len() > buf.len()
                    || items[..i].iter().any(|(n, _)| n == page)
                {
                    return Err(io::Error::other("对照区段无效"));
                }
                let range = page_range(&mut file, *page, self.size)?;
                if range.end - range.start != expected.len() as u64 {
                    mismatch.get_or_insert(*page);
                    continue;
                }
                file.seek(SeekFrom::Start(range.start))?;
                file.read_exact(&mut buf[..expected.len()])?;
                if expected.as_bytes() != &buf[..expected.len()] {
                    mismatch.get_or_insert(*page);
                }
            }
        }
        self.verify(&file)?;
        Ok(mismatch)
    }
}

#[cfg(test)]
mod tests {
    use super::DiskState::*;
    use super::*;
    use crate::document::{LIMIT, Stamp};
    use std::fs;

    #[cfg(target_os = "macos")]
    #[test]
    fn mac_attribute_change_rechecks_the_entire_saved_body_including_empty_documents() {
        use rustix::fs::{XattrFlags, fsetxattr};
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("临时试写.md");
        for before in [
            String::new(),
            format!("\u{feff}{}\r\n晨光", "字".repeat(60_000)),
        ] {
            fs::write(&path, &before).unwrap();
            let doc = Document::open(&path).unwrap();
            let file = fs::File::options().write(true).open(&path).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(3));
            fsetxattr(&file, "org.rillmark.test", b"metadata", XattrFlags::empty()).unwrap();
            assert!(matches!(doc.check_disk()(), Modified { .. }));
            for bases in [None, Some(vec![])] {
                let expected = bases.as_ref().map(|_| 0);
                let (state, checked, refresh) = doc.monitor_disk(bases)();
                assert_eq!((state, checked), (Current, expected));
                let updated = refresh.unwrap();
                assert_eq!(updated.saved_text(), Some(before.as_str()));
                assert_eq!(updated.check_disk()(), Current);
                assert!(updated.monitor_disk(None)().2.is_none());
            }
            let mut next = doc.monitor_disk(None)().2.unwrap();
            next.save("再写一句".into()).unwrap();
            assert_eq!(fs::read_to_string(&path).unwrap(), "再写一句");
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn mac_status_change_does_not_hide_replacement_same_mtime_rewrite_or_unread_pages() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("临时试写.md");
        let text = format!("{}\r\n甲", "a".repeat(PAGE as usize + 5));
        fs::write(&path, &text).unwrap();
        let doc = Document::open(&path).unwrap();
        let modified = fs::metadata(&path).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(3));
        fs::write(&path, text.replace('甲', "乙")).unwrap();
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        let rejected = |doc: &Document| {
            let (state, _, stamp) = doc.monitor_disk(None)();
            assert!(matches!(state, Modified { .. }));
            assert!(stamp.is_none());
        };
        rejected(&doc);
        assert!(doc.clone().save("不得覆盖".into()).is_err());
        fs::rename(&path, dir.path().join("旧.md")).unwrap();
        fs::write(&path, &text).unwrap();
        let file = fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(modified).unwrap();
        rejected(&doc);
        file.set_len(LIMIT + 1).unwrap();
        let mut large = Document::open(&path).unwrap();
        large.generation = None; // Volume without a usable generation resource.
        std::thread::sleep(std::time::Duration::from_millis(3));
        rustix::fs::fsetxattr(
            &file,
            "org.rillmark.test",
            b"metadata",
            rustix::fs::XattrFlags::empty(),
        )
        .unwrap();
        rejected(&large);
    }

    #[test]
    fn report_only_the_first_confirmed_page_in_request_order() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("多处.md");
        let mut bytes = vec![b'a'; 42 * PAGE as usize];
        fs::write(&path, &bytes).unwrap();
        let mut doc = Document::open(&path).unwrap();
        let original = "a".repeat(PAGE as usize);
        bytes[PAGE as usize] = b'b';
        bytes[40 * PAGE as usize] = b'c';
        fs::write(&path, &bytes).unwrap();
        doc.stamp = Some(Stamp::at_path(&path).unwrap());
        for first in [40, 1] {
            let bases = vec![
                (0, original.clone()),
                (first, original.clone()),
                (41 - first, original.clone()),
            ];
            let (state, count) = doc.inspect_disk(Some(bases))();
            assert_eq!(count, Some(3));
            assert_eq!(
                serde_json::json!(state),
                serde_json::json!({"status":"modified","size":doc.size(),"mismatchPage":first})
            );
        }
        // A short expected range differs too. Reject a malformed trailing
        // entry even if an earlier range already differed.
        let short = vec![(0, "a".to_string())];
        let (state, _) = doc.inspect_disk(Some(short.clone()))();
        assert_eq!(serde_json::json!(state)["mismatchPage"], 0);
        assert_eq!(
            doc.inspect_disk(Some([short.clone(), short].concat()))(),
            (Unavailable, None)
        );
        fs::write(&path, "shorter").unwrap();
        let (state, count) = doc.inspect_disk(Some(vec![(40, original)]))();
        assert_eq!(count, None);
        assert_eq!(
            serde_json::json!(state),
            serde_json::json!({"status":"modified","size":7})
        );
    }

    #[test]
    fn manual_check_reads_the_ordinary_snapshot_only_on_demand() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("正文.md");
        let before = format!("\u{feff}{}\r\n甲", "字".repeat(60000));
        fs::write(&path, &before).unwrap();
        let mut doc = Document::open(&path).unwrap();
        assert_eq!(doc.inspect_disk(Some(vec![]))(), (Current, Some(0)));
        fs::write(&path, before.replace('甲', "乙")).unwrap();
        // Simulate a sync client writing in place within one timestamp tick.
        doc.stamp = Some(Stamp::at_path(&path).unwrap());
        assert_eq!(doc.inspect_disk(None)(), (Current, None));
        assert_eq!(
            doc.inspect_disk(Some(vec![]))(),
            (
                Modified {
                    size: doc.size(),
                    mismatch_page: None
                },
                Some(0)
            )
        );
        assert_eq!(doc.saved_text(), Some(before.as_str()));
        fs::remove_file(path).unwrap();
        assert_eq!(doc.inspect_disk(Some(vec![]))(), (Missing, None));
    }

    #[test]
    fn sampled_pages_use_original_utf8_and_crlf_edges_and_never_scan_the_gap() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("跨区段.md");
        let mut bytes = vec![b'x'; LIMIT as usize + 19];
        let first = PAGE as usize - 1;
        bytes[first..first + 2].copy_from_slice(b"\r\n");
        let last = LIMIT as usize - 2;
        bytes[last..last + 4].copy_from_slice("🌿".as_bytes());
        bytes[9 * PAGE as usize] = 0xff;
        fs::write(&path, &bytes).unwrap();
        let mut doc = Document::open(&path).unwrap();
        let bases = [1, 32]
            .map(|page| (page, doc.read_page(page * PAGE).unwrap().1.into_owned()))
            .to_vec();
        assert!(bases[0].1.starts_with("\r\n") && bases[1].1.starts_with('🌿'));
        assert_eq!(doc.inspect_disk(Some(bases.clone()))(), (Current, Some(2)));
        *bytes.last_mut().unwrap() = b'y';
        fs::write(&path, &bytes).unwrap();
        doc.stamp = Some(Stamp::at_path(&path).unwrap());
        assert_eq!(doc.inspect_disk(None)(), (Current, None));
        assert_eq!(
            doc.inspect_disk(Some(bases[..1].to_vec()))(),
            (Current, Some(1))
        );
        assert_eq!(
            doc.inspect_disk(Some(bases.clone()))(),
            (
                Modified {
                    size: doc.size(),
                    mismatch_page: Some(32)
                },
                Some(2)
            )
        );
        for invalid in [
            vec![],
            vec![bases[0].clone(); 2],
            vec![bases[1].clone(); 17],
            vec![(u64::MAX, "x".into())],
            vec![(1, "x".repeat(PAGE as usize + 4))],
        ] {
            assert_eq!(doc.inspect_disk(Some(invalid))(), (Unavailable, None));
        }
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }
}
