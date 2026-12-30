//! Skip ordinary prose while collecting math context. Only page addresses
//! and Markdown state leave this worker. The existing viewport parser still
//! decides which expressions, macros and labels actually count.
use super::{Document, MathCursor, PageContext, Patch, context::Cursor};
use serde::Serialize;
use std::io;

#[derive(Serialize)]
pub struct MathBatch {
    pub cursor: MathCursor,
    pub candidates: Vec<PageContext>,
}

const MAX_ROWS: usize = 4;
fn possible(bytes: &[u8]) -> bool {
    // Superset of the openers accepted by mathCandidate, including a
    // math fence interrupted by a page boundary.
    const MARKERS: &[u8; 4] = b"$\\~\x60";
    // In unoptimized editor builds memchr inlines an unoptimized SIMD
    // loop into the caller. Use the standard library's precompiled byte
    // search there. Optimized builds need just two passes over prose.
    if cfg!(debug_assertions) {
        return MARKERS.iter().any(|b| bytes.contains(b));
    }
    let [a, b, c, d] = *MARKERS;
    memchr::memchr2(a, b, bytes).is_some() || memchr::memchr2(c, d, bytes).is_some()
}

// A complete page inside a carried code fence cannot own a formula
// unless it contains a possible closing marker. Leave split physical
// lines to the renderer: an earlier page may contain the entire closer.
fn candidate_row(row: PageContext, bytes: &[u8]) -> Option<(PageContext, bool)> {
    if !row.continued
        && let Some(marker @ (b'~' | b'\x60')) = row.fence.as_bytes().first().copied()
        && !bytes.contains(&marker)
    {
        return None;
    }
    Some((row, possible(bytes)))
}

// During a cold seek the Markdown cursor already visits the prefix.
// Keep at most eight candidate pairs so a dense file costs bounded work.
// Only a complete, contiguous walk from page zero can supply a hint.
#[derive(Default)]
pub(super) struct MathPrefix {
    rows: Vec<PageContext>,
    pending: Option<(PageContext, bool)>,
}

fn needs_page(marker: bool, next: &[u8]) -> bool {
    // 64 UTF-8 bytes conservatively cover 16 UTF-16 units of lookahead.
    marker || possible(&next[..next.len().min(64)])
}

impl MathPrefix {
    pub(super) fn observe(&mut self, following: &[u8]) -> bool {
        if let Some((row, marker)) = self.pending.take()
            && needs_page(marker, following)
        {
            if self.rows.len() >= 8 {
                return false;
            }
            self.rows.push(row);
        }
        true
    }

    pub(super) fn hold(&mut self, row: PageContext, bytes: &[u8]) {
        self.pending = candidate_row(row, bytes);
    }

    pub(super) fn finish(self, next_page: u64, state: &Cursor) -> MathBatch {
        debug_assert!(self.pending.is_none());
        MathBatch {
            cursor: MathCursor {
                next_page,
                state: state.clone(),
            },
            candidates: self.rows,
        }
    }
}

impl Document {
    /// The final page of a non-final batch is lookahead only. The next
    /// checkpoint precedes it, even if the row limit stopped us early.
    pub fn math_pages(
        &self,
        first: u64,
        count: u64,
        seed: Option<MathCursor>,
        patches: Vec<Patch>,
    ) -> io::Result<MathBatch> {
        let mut candidates = Vec::new();
        let cursor =
            self.scan_candidates(first, count, seed, patches, candidate_row, |item, next| {
                if let Some((row, marker)) = item
                    && needs_page(marker, next)
                {
                    candidates.push(row);
                }
                candidates.len() < MAX_ROWS
            })?;
        Ok(MathBatch { cursor, candidates })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{LIMIT, PAGE};
    use serde_json::json;
    use std::io::{Seek, SeekFrom, Write};

    fn fixture(edits: &[(u64, &[u8])]) -> (tempfile::NamedTempFile, Document) {
        let mut file = tempfile::NamedTempFile::new().unwrap();
        file.as_file().set_len(LIMIT + PAGE).unwrap();
        for (at, bytes) in edits {
            file.seek(SeekFrom::Start(*at)).unwrap();
            file.write_all(bytes).unwrap();
        }
        let doc = Document::open(file.path()).unwrap();
        (file, doc)
    }

    fn pages(batch: &MathBatch) -> Vec<u64> {
        batch.candidates.iter().map(|row| row.page).collect()
    }

    #[test]
    fn marker_filter_agrees_at_every_alignment_and_on_empty_edits() {
        assert!(!possible(b""));
        let mut bytes = vec![b'w'; PAGE as usize];
        assert!(!possible(&bytes));
        for byte in 0u8..=255 {
            for at in [0, 1, 15, 16, 63, 64, 127, 128, bytes.len() - 1] {
                bytes[at] = byte;
                assert_eq!(
                    possible(&bytes),
                    matches!(byte, b'$' | b'\\' | b'~' | b'\x60')
                );
                bytes[at] = b'w';
            }
        }
    }

    #[test]
    fn prose_crosses_checkpoints_without_returning_source() {
        let (_file, doc) = fixture(&[]);
        let a = doc.math_pages(0, 16, None, vec![]).unwrap();
        assert!(a.candidates.is_empty());
        assert_eq!(a.cursor.next_page, 15);
        let seed = serde_json::from_value(json!(a.cursor)).unwrap();
        let b = doc.math_pages(15, 128, Some(seed), vec![]).unwrap();
        assert_eq!(b.cursor.next_page, 33);
        assert!(b.candidates.is_empty());
        assert_eq!(json!(b.cursor)["state"]["offset"], LIMIT + PAGE);
    }

    #[test]
    fn candidates_include_the_opening_page_its_seam_and_fence_state() {
        let (_file, doc) = fixture(&[
            (0, b"~~~rust\r\n"),
            (5 * PAGE + 100, b"$$comment$$\r\n~~~\r\n"),
            (9 * PAGE - 1, b"$$x$$"),
            (12 * PAGE, "🌱\\[x\\]".as_bytes()),
            (16 * PAGE + 80, b"\n\x60\x60\x60math\n"),
            (32 * PAGE + 96, b"\\(x\\)"),
        ]);
        let mut batch = doc.math_pages(0, 128, None, vec![]).unwrap();
        assert_eq!(pages(&batch), [0, 5, 8, 9]);
        assert_eq!(batch.candidates[1].block_kind, "code");
        assert_eq!(batch.candidates[1].language, "rust");
        assert_eq!(batch.cursor.next_page, 10);
        let first = batch.cursor.next_page;
        batch = doc
            .math_pages(first, 128, Some(batch.cursor), vec![])
            .unwrap();
        assert_eq!(pages(&batch), [11, 12, 16, 32]);
        assert_eq!(batch.cursor.next_page, 33);
    }

    #[test]
    fn code_examples_never_hide_the_first_equation_after_the_fence() {
        for marker in ["~~~", "\x60\x60\x60"] {
            let file = tempfile::NamedTempFile::new().unwrap();
            let mut data = Vec::new();
            for i in 0..33 {
                let text = match i {
                    0 => format!("{marker}rust\n"),
                    27 => format!("let a = 1;\n{marker}\n\n$$a$$\n"),
                    _ => "let s = \"$x$ or \\[a\\]\";\n".into(),
                };
                data.extend_from_slice(text.as_bytes());
                data.resize((i + 1) * PAGE as usize - 1, b' ');
                data.push(b'\n');
            }
            std::fs::write(file.path(), data).unwrap();
            let doc = Document::open(file.path()).unwrap();
            let batch = doc.math_pages(0, 27, None, vec![]).unwrap();
            assert_eq!(pages(&batch), [0]);
            let rest = doc.math_pages(26, 3, Some(batch.cursor), vec![]).unwrap();
            assert_eq!(pages(&rest), [27]);
            assert_eq!(rest.candidates[0].fence, marker);
        }
    }

    #[test]
    fn a_closing_line_split_before_its_newline_is_handled_conservatively() {
        let (_file, doc) = fixture(&[
            (0, b"\x60\x60\x60ts\n"),
            (PAGE - 3, b"\x60\x60\x60\n$$x$$\n"),
        ]);
        let batch = doc.math_pages(0, 4, None, vec![]).unwrap();
        assert_eq!(pages(&batch), [0, 1]);
        assert!(batch.candidates[1].continued);
    }

    #[test]
    fn edited_lookahead_belongs_to_the_next_batch_and_counts_once() {
        let (_file, doc) = fixture(&[]);
        let edit = Patch {
            page: 4,
            original: "\0".repeat(PAGE as usize),
            text: "$$\n数值\n$$\r\n".into(),
        };
        let a = doc.math_pages(0, 5, None, vec![edit.clone()]).unwrap();
        assert_eq!(pages(&a), [3]);
        assert_eq!(a.cursor.next_page, 4);
        assert_eq!(json!(a.cursor)["state"]["offset"], 4 * PAGE);
        let b = doc
            .math_pages(4, 128, Some(a.cursor), vec![edit.clone()])
            .unwrap();
        assert_eq!(pages(&b), [4]);
        assert_eq!(b.candidates[0].breaks, 3);
        assert_eq!(
            json!(b.cursor)["state"]["offset"],
            LIMIT + edit.text.len() as u64
        );
        assert!(
            doc.math_pages(0, 128, None, vec![])
                .unwrap()
                .candidates
                .is_empty()
        );
    }

    #[test]
    fn refuses_discontinuous_checkpoints_duplicate_edits_and_stale_bytes() {
        let (_file, doc) = fixture(&[]);
        let patch = Patch {
            page: 1,
            original: "\0".repeat(PAGE as usize),
            text: "$x$".into(),
        };
        let stale = Patch {
            original: "previous".into(),
            ..patch.clone()
        };
        for edits in [vec![patch.clone(), patch], vec![stale]] {
            assert!(doc.math_pages(0, 2, None, edits).is_err());
        }
        for (start, count) in [(0, 0), (0, 1), (0, 129), (5, 2), (u64::MAX, 2)] {
            assert!(doc.math_pages(start, count, None, vec![]).is_err());
        }
        let mut invalid = json!(MathCursor::default());
        invalid["state"]["column"] = 3.into();
        assert!(
            doc.math_pages(0, 2, Some(serde_json::from_value(invalid).unwrap()), vec![])
                .is_err()
        );
    }
}
