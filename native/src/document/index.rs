//! Lazy line and Markdown context for byte-addressed windows. Checkpoints
//! belong to a single disk snapshot and an exact set of unsaved pages.
use super::{
    Document, MathBatch, PAGE, Patch, ScanWindow,
    context::{Cursor, PageContext},
    math_batch::MathPrefix,
};
use std::{
    collections::BTreeMap,
    io,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

const MAX_CHECKPOINTS: u64 = 8192;
#[derive(serde::Serialize)]
pub struct IndexedPages {
    pub rows: Vec<PageContext>,
    pub math: Option<MathBatch>,
}

struct EditedIndex {
    patches: Vec<Patch>,
    checkpoints: Mutex<BTreeMap<u64, Cursor>>,
}

/// Cache only page-level continuation states. Scans never hold the map lock
/// during I/O, so an earlier target can overtake a distant in-flight query.
pub struct PageIndex {
    doc: Document,
    checkpoints: Mutex<BTreeMap<u64, Cursor>>,
    edited: Mutex<Option<Arc<EditedIndex>>>,
    cancelled: AtomicBool,
}

impl PageIndex {
    pub fn new(doc: &Document) -> io::Result<Self> {
        doc.window_range(0, 1)?;
        Ok(Self {
            doc: doc.clone(),
            checkpoints: Mutex::default(),
            edited: Mutex::default(),
            cancelled: AtomicBool::new(false),
        })
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
    }

    pub fn read(&self, first: u64, count: u64) -> io::Result<Vec<PageContext>> {
        self.read_edited(first, count, Vec::new())
    }

    /// Index the same logical text used for writing, while keeping the
    /// immutable byte offsets required by the page store. No edits here
    /// are attached to the document or written to disk.
    pub fn read_edited(
        &self,
        first: u64,
        count: u64,
        patches: Vec<Patch>,
    ) -> io::Result<Vec<PageContext>> {
        Ok(self.lookup(first, count, patches, false)?.rows)
    }

    pub fn lookup(
        &self,
        first: u64,
        count: u64,
        mut patches: Vec<Patch>,
        with_math: bool,
    ) -> io::Result<IndexedPages> {
        let pages = self.doc.window_range(first, count)?;
        if patches.is_empty() {
            return self.scan(pages, &[], &self.checkpoints, with_math);
        }
        if patches.len() > 16
            || patches.iter().any(|p| p.page >= pages.end)
            || patches
                .iter()
                .map(|p| p.original.len() + p.text.len())
                .sum::<usize>()
                > 4 * 1024 * 1024
        {
            return Err(io::Error::other("索引修改范围无效"));
        }
        patches.sort_unstable_by_key(|p| p.page);
        if patches.windows(2).any(|w| w[0].page == w[1].page) {
            return Err(io::Error::other("索引修改页重复"));
        }
        let snapshot = {
            let mut slot = self
                .edited
                .lock()
                .map_err(|_| io::Error::other("索引不可用"))?;
            if let Some(cached) = slot.as_ref().filter(|s| s.patches == patches) {
                Arc::clone(cached)
            } else {
                // Only the prefix preceding the first differing patch
                // can inherit a cursor. Late workers retain their own
                // snapshot and cannot rewrite this cache or the clean one.
                let (prior, common) = if let Some(old) = slot.as_ref() {
                    let same = old
                        .patches
                        .iter()
                        .zip(&patches)
                        .take_while(|(a, b)| a == b)
                        .count();
                    let boundary = [old.patches.get(same), patches.get(same)]
                        .into_iter()
                        .flatten()
                        .map(|p| p.page)
                        .min()
                        .unwrap_or(0);
                    (&old.checkpoints, boundary)
                } else {
                    (&self.checkpoints, patches[0].page)
                };
                let mut seed = BTreeMap::new();
                if let Some((&page, cursor)) = prior
                    .lock()
                    .map_err(|_| io::Error::other("索引不可用"))?
                    .range(..=common.min(first))
                    .next_back()
                {
                    seed.insert(page, cursor.clone());
                }
                let next = Arc::new(EditedIndex {
                    patches,
                    checkpoints: Mutex::new(seed),
                });
                *slot = Some(Arc::clone(&next));
                next
            }
        };
        self.scan(pages, &snapshot.patches, &snapshot.checkpoints, with_math)
    }

    fn scan(
        &self,
        pages: std::ops::Range<u64>,
        patches: &[Patch],
        checkpoints: &Mutex<BTreeMap<u64, Cursor>>,
        with_math: bool,
    ) -> io::Result<IndexedPages> {
        let first = pages.start;
        let mut scan = ScanWindow::new(&self.doc)?;
        let checkpoint = || {
            checkpoints
                .lock()
                .map_err(|_| io::Error::other("索引不可用"))
        };
        let (begin, mut state) = checkpoint()?
            .range(..=first)
            .next_back()
            .map(|(&page, cursor)| (page, cursor.clone()))
            .unwrap_or_default();
        let stride = self.doc.size().div_ceil(PAGE).div_ceil(MAX_CHECKPOINTS);
        let mut prefix = (with_math && begin == 0 && first >= 128).then(MathPrefix::default);
        let mut math = None;
        let mut output = Vec::new();
        // A cursor's line and column follow edits, but its logical
        // offset must be translated back to the original file anchors.
        let from = patches.partition_point(|p| p.page < begin);
        let mut shift: i64 = patches[..from]
            .iter()
            .map(|p| p.original.len() as i64 - p.text.len() as i64)
            .sum();
        let mut remaining = patches[from..].iter().peekable();
        for page in begin..pages.end {
            if self.cancelled.load(Ordering::Relaxed) {
                return Err(io::Error::other("索引已取消"));
            }
            let raw = scan.page(page)?;
            let bytes = if let Some(patch) = remaining.next_if(|p| p.page == page) {
                if patch.original.as_bytes() != raw {
                    return Err(io::Error::other("索引原文已更改"));
                }
                patch.text.as_bytes()
            } else {
                raw
            };
            if prefix.as_mut().is_some_and(|p| !p.observe(bytes)) {
                prefix = None;
            }
            if page >= first {
                if let Some(done) = prefix.take() {
                    math = Some(done.finish(page, &state));
                }
                let mut row = state.consume(page, bytes);
                row.offset = row
                    .offset
                    .checked_add_signed(shift)
                    .ok_or_else(|| io::Error::other("索引偏移无效"))?;
                row.next = row.offset + raw.len() as u64;
                output.push(row);
            } else if let Some(prefix) = &mut prefix {
                prefix.hold(state.consume(page, bytes), bytes);
            } else {
                state.feed(page, bytes);
            }
            shift += raw.len() as i64 - bytes.len() as i64;
            if (page + 1).is_multiple_of(stride) {
                checkpoint()?
                    .entry(page + 1)
                    .or_insert_with(|| state.clone());
            }
        }
        scan.verify()?;
        Ok(IndexedPages { rows: output, math })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::LIMIT;

    fn fixture(bytes: &[u8]) -> (tempfile::NamedTempFile, PageIndex) {
        let file = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(file.path(), bytes).unwrap();
        file.as_file().set_len(LIMIT + 1).unwrap();
        let doc = Document::open(file.path()).unwrap();
        (file, PageIndex::new(&doc).unwrap())
    }

    #[test]
    fn cold_seek_includes_complete_math_candidates_with_edited_lookahead() {
        let file = tempfile::NamedTempFile::new().unwrap();
        let page = PAGE as usize;
        let mut bytes = vec![b' '; page * 131];
        bytes[page - 1] = b'$';
        bytes[page] = b'$';
        bytes[page * 128 + 20] = b'\\';
        std::fs::write(file.path(), &bytes).unwrap();
        let doc = Document::open(file.path()).unwrap();
        let index = PageIndex::new(&doc).unwrap();
        let clean = index.lookup(128, 2, vec![], true).unwrap();
        assert_eq!(clean.rows, index.read(128, 2).unwrap());
        let math = clean.math.unwrap();
        assert_eq!(
            math.candidates.iter().map(|r| r.page).collect::<Vec<_>>(),
            vec![0, 1, 127]
        );
        let follow = doc.math_pages(128, 3, Some(math.cursor), vec![]).unwrap();
        assert_eq!(follow.candidates, vec![clean.rows[0].clone()]);
        // Neither the cursor of a warm seek nor a disabled request certifies a prefix.
        assert!(index.lookup(130, 1, vec![], true).unwrap().math.is_none());
        let other = PageIndex::new(&doc).unwrap();
        assert!(other.lookup(128, 1, vec![], false).unwrap().math.is_none());
        let patch = |i: usize, text: &str| Patch {
            page: i as u64,
            original: String::from_utf8(bytes[page * i..page * (i + 1)].to_vec()).unwrap(),
            text: text.into(),
        };
        let patches = vec![
            patch(0, "普通段落🌙\n"),
            patch(1, ""),
            patch(128, "no marker"),
        ];
        let edited = index.lookup(128, 2, patches.clone(), true).unwrap();
        assert_eq!(edited.rows, index.read_edited(128, 2, patches).unwrap());
        assert_eq!(edited.rows[0].offset, PAGE * 128);
        assert!(edited.math.unwrap().candidates.is_empty());
        assert_eq!(index.read(128, 2).unwrap(), clean.rows);
    }

    #[test]
    fn dense_or_partial_prefix_is_never_reported_as_complete() {
        let file = tempfile::NamedTempFile::new().unwrap();
        file.as_file().set_len(130 * PAGE).unwrap();
        let doc = Document::open(file.path()).unwrap();
        let index = PageIndex::new(&doc).unwrap();
        let edits = (0..9)
            .map(|i| Patch {
                page: i,
                original: "\0".repeat(PAGE as usize),
                text: "$$x$$\n".into(),
            })
            .collect();
        let dense = index.lookup(128, 1, edits, true).unwrap();
        assert!(dense.math.is_none());
        assert_eq!(dense.rows[0].line, 10);
        assert!(index.lookup(1, 1, vec![], true).unwrap().math.is_none());
        assert!(index.lookup(128, 1, vec![], true).unwrap().math.is_none());
        index.cancel();
        assert!(index.lookup(128, 1, vec![], true).is_err());
    }

    #[test]
    fn unsaved_index_tracks_the_edited_context_but_keeps_disk_byte_anchors() {
        let page = PAGE as usize;
        let mut raw = b"\xef\xbb\xbf".to_vec();
        raw.resize(page - 1, b'a');
        raw.extend_from_slice(b"\r\nfirst\n");
        raw.resize(page * 7, b'b');
        let (_file, index) = fixture(&raw);
        let original = index.read(0, 7).unwrap();
        let patch = |i: usize, body: &str| {
            let row = &original[i];
            Patch {
                page: row.page,
                original: String::from_utf8(raw[row.offset as usize..row.next as usize].to_vec())
                    .unwrap(),
                text: body.into(),
            }
        };
        let first = patch(0, "\u{feff}说明🌙\r\n\r\n```rust\n");
        let second = patch(3, "\n```\n\n> 尾\n");
        let run = |edits: Vec<Patch>| {
            let mut cursor = Cursor::default();
            let mut expected = Vec::new();
            for row in &original {
                let bytes = edits
                    .iter()
                    .find(|p| p.page == row.page)
                    .map(|p| p.text.as_bytes())
                    .unwrap_or(&raw[row.offset as usize..row.next as usize]);
                let mut actual = cursor.consume(row.page, bytes);
                actual.offset = row.offset;
                actual.next = row.next;
                expected.push(actual);
            }
            for (start, count) in [(5, 2), (3, 2), (6, 1), (0, 7)] {
                let actual = index.read_edited(start, count, edits.clone()).unwrap();
                assert_eq!(actual, expected[start as usize..(start + count) as usize]);
            }
            assert_eq!(index.read(0, 7).unwrap(), original);
        };
        run(vec![first.clone()]);
        run(vec![second.clone(), first.clone()]);
        run(vec![first.clone(), patch(3, "")]);
        run(vec![first.clone()]);
        run(vec![patch(0, "| A | B |\n| --- | --- |\n| c | d |\n")]);
        run(vec![patch(0, &"🌱".repeat(22000)), second]);
        run(vec![]);
    }

    #[test]
    fn bad_or_stale_index_edits_never_change_clean_cursors() {
        let (_file, index) = fixture(b"");
        let stale = Patch {
            page: 0,
            original: "stale".into(),
            text: "\n".into(),
        };
        let original = index.read(2, 1).unwrap();
        assert!(index.read_edited(2, 1, vec![stale.clone()]).is_err());
        assert!(
            index
                .read_edited(2, 1, vec![stale.clone(), stale.clone()])
                .is_err()
        );
        assert!(
            index
                .read_edited(
                    2,
                    1,
                    vec![Patch {
                        page: 7,
                        ..stale.clone()
                    }]
                )
                .is_err()
        );
        assert!(
            index
                .read_edited(
                    2,
                    1,
                    vec![Patch {
                        text: "t".repeat(4 * 1024 * 1024),
                        ..stale
                    }]
                )
                .is_err()
        );
        assert_eq!(index.read(2, 1).unwrap(), original);
    }

    #[test]
    fn index_counts_mixed_line_endings_and_utf8_columns_across_anchors() {
        let mut bytes = b"\xef\xbb\xbf".to_vec();
        bytes.resize(PAGE as usize - 1, b'x');
        bytes.extend_from_slice(b"\r\none\rtwo\n\n- note\n");
        bytes.resize(2 * PAGE as usize - 2, b'a');
        bytes.extend_from_slice("🌿\r\n".as_bytes());
        let (_file, index) = fixture(&bytes);
        let rows = index.read(0, 3).unwrap();
        assert_eq!((rows[0].line, rows[0].column, rows[0].breaks), (1, 0, 0));
        assert_eq!(
            (rows[1].line, rows[1].column, rows[1].breaks),
            (1, PAGE - 4, 5)
        );
        assert_eq!(rows[1].offset, PAGE - 1);
        assert_eq!(rows[1].next, 2 * PAGE - 2);
        assert_eq!(rows[2].offset, rows[1].next);
        assert_eq!((rows[2].line, rows[2].line_page, rows[2].breaks), (6, 1, 1));
        assert_eq!(rows[2].block_kind, "list");
        assert_eq!((rows[2].block_line, rows[2].block_page), (5, 1));
        assert_eq!(
            rows[2].column,
            2 * PAGE - 2 - (PAGE - 1 + b"\r\none\rtwo\n\n- note\n".len() as u64)
        );
        assert!(rows[2].continued);
        assert_eq!(index.read(2, 1).unwrap(), rows[2..]);
    }

    #[test]
    fn long_line_does_not_expand_cache_and_changed_file_never_returns_cached_context() {
        let (file, index) = fixture(b"~~~ts\n~~~");
        assert!(index.checkpoints.lock().unwrap().is_empty());
        let tail = index.read(32, 16).unwrap();
        assert_eq!(tail.len(), 1);
        assert_eq!((tail[0].line, tail[0].column), (2, LIMIT - 6));
        assert_eq!(tail[0].fence, "~~~");
        assert!(
            index
                .checkpoints
                .lock()
                .unwrap()
                .values()
                .all(|v| v.bounded())
        );
        assert!(index.read(0, 17).is_err());
        file.as_file().set_len(0).unwrap();
        assert!(index.read(32, 1).is_err());
    }

    #[test]
    fn index_retirement_prevents_further_scans() {
        let (_file, index) = fixture(b"head");
        index.cancel();
        assert!(index.read(32, 1).is_err());
        assert!(index.checkpoints.lock().unwrap().is_empty());
    }
}
