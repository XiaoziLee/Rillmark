//! Shared checkpoint and bounded lookahead for sparse Markdown scans.
use super::{Document, PAGE, PageContext, Patch, context::Cursor};
use serde::{Deserialize, Serialize};
use std::io;

// Same wire format as src/stream/scan.rs. Either worker can resume at
// a WebKit checkpoint, or yield a dense section to the local parser.
#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanCursor {
    pub(super) next_page: u64,
    pub(super) state: Cursor,
}

impl std::fmt::Debug for ScanCursor {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ScanCursor")
            .field("next_page", &self.next_page)
            .finish_non_exhaustive()
    }
}

impl Document {
    // Do not commit the following page to the cursor until the consumer
    // accepts the previous page. A non-final batch always has lookahead.
    pub(super) fn scan_candidates<T>(
        &self,
        first: u64,
        count: u64,
        seed: Option<ScanCursor>,
        patches: Vec<Patch>,
        probe: impl Fn(PageContext, &[u8]) -> T,
        mut finish: impl FnMut(T, &[u8]) -> bool,
    ) -> io::Result<ScanCursor> {
        let mut cursor = seed.unwrap_or_default();
        let total = self.size().div_ceil(PAGE);
        if first >= total
            || !(1..=128).contains(&count)
            || count == 1 && first + 1 < total
            || first != cursor.next_page
            || !cursor.state.bounded()
            || patches.len() > 16
            || patches
                .iter()
                .map(|p| p.original.len() + p.text.len())
                .sum::<usize>()
                > 4 * 1024 * 1024
        {
            return Err(io::Error::other("扫描范围或检查点无效"));
        }
        let end = (first + count).min(total);
        let mut pending = None;
        self.each_piece(first, count, patches, |page, text, last| {
            let bytes = text.as_bytes();
            if let Some(item) = pending.take()
                && !finish(item, bytes)
            {
                return false;
            }
            if !last && page + 1 == end {
                return false;
            }
            let row = cursor.state.consume(page, bytes);
            cursor.next_page = page + 1;
            let item = probe(row, bytes);
            if last {
                finish(item, &[]);
            } else {
                pending = Some(item);
            }
            true
        })?;
        Ok(cursor)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::LIMIT;

    #[test]
    fn oversized_batches_are_rejected_before_reading_or_invoking_the_parser() {
        let file = tempfile::NamedTempFile::new().unwrap();
        file.as_file().set_len(LIMIT + PAGE).unwrap();
        let doc = Document::open(file.path()).unwrap();
        let patch = |page, size| Patch {
            page,
            original: "\0".repeat(PAGE as usize),
            text: "x".repeat(size),
        };
        for patches in [
            (0..17).map(|i| patch(i, 1)).collect(),
            vec![patch(0, 4 * 1024 * 1024)],
        ] {
            let result =
                doc.scan_candidates(0, 33, None, patches, |_, _| panic!(), |_: (), _| true);
            assert!(result.is_err());
        }
    }
}
