//! Lazy line and Markdown context for byte-addressed windows. Checkpoints
//! belong to one immutable disk snapshot. Edits remain in the renderer.
use super::{
    Document, PAGE, ScanWindow,
    context::{Cursor, PageContext},
};
use std::{
    collections::BTreeMap,
    io,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

const MAX_CHECKPOINTS: u64 = 8192;
/// Cache only page-level continuation states. Scans never hold the map lock
/// during I/O, so an earlier target can overtake a distant in-flight query.
pub struct PageIndex {
    doc: Document,
    checkpoints: Mutex<BTreeMap<u64, Cursor>>,
    cancelled: AtomicBool,
}

impl PageIndex {
    pub fn new(doc: &Document) -> io::Result<Self> {
        doc.window_range(0, 1)?;
        Ok(Self {
            doc: doc.clone(),
            checkpoints: Mutex::default(),
            cancelled: AtomicBool::new(false),
        })
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
    }

    pub fn read(&self, first: u64, count: u64) -> io::Result<Vec<PageContext>> {
        let pages = self.doc.window_range(first, count)?;
        let mut scan = ScanWindow::new(&self.doc)?;
        let checkpoint = || {
            self.checkpoints
                .lock()
                .map_err(|_| io::Error::other("索引不可用"))
        };
        let (begin, mut state) = checkpoint()?
            .range(..=first)
            .next_back()
            .map(|(&page, cursor)| (page, cursor.clone()))
            .unwrap_or_default();
        let stride = self.doc.size().div_ceil(PAGE).div_ceil(MAX_CHECKPOINTS);
        let mut output = Vec::new();
        for page in begin..pages.end {
            if self.cancelled.load(Ordering::Relaxed) {
                return Err(io::Error::other("索引已取消"));
            }
            let bytes = scan.page(page)?;
            if page >= first {
                output.push(state.consume(page, bytes));
            } else {
                state.feed(page, bytes);
            }
            if (page + 1).is_multiple_of(stride) {
                checkpoint()?
                    .entry(page + 1)
                    .or_insert_with(|| state.clone());
            }
        }
        scan.verify()?;
        Ok(output)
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
