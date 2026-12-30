//! Skip ordinary prose without copying it through WebKit. Only the Markdown
//! parser can decide if a marker is a definition, a literal or an example.
use super::{Document, PageContext, Patch, ScanCursor};
use serde::Serialize;
use std::io;

#[derive(Serialize)]
pub struct ReferenceBatch {
    pub cursor: ScanCursor,
    pub candidates: Vec<ReferenceCandidate>,
    // The next batch may begin with a candidate. Its parsing window starts
    // one page earlier, so preserve that page's inherited fence state.
    pub tail: Option<PageContext>,
}

#[derive(Serialize)]
pub struct ReferenceCandidate {
    pub page: u64,
    pub prior: Option<PageContext>,
}

enum Marker {
    None,
    Within,
    Open(bool),
}

fn delimiter(bytes: &[u8]) -> bool {
    memchr::memmem::find(bytes, b"]:").is_some()
}

fn probe(row: PageContext, bytes: &[u8]) -> (PageContext, Marker) {
    let marker = if !bytes.contains(&b'[') {
        Marker::None
    } else if delimiter(bytes) {
        Marker::Within
    } else {
        Marker::Open(bytes.ends_with(b"]"))
    };
    (row, marker)
}

impl Document {
    pub fn reference_pages(
        &self,
        first: u64,
        count: u64,
        seed: Option<ScanCursor>,
        patches: Vec<Patch>,
    ) -> io::Result<ReferenceBatch> {
        let mut candidates = Vec::new();
        let mut tail = None;
        let cursor =
            self.scan_candidates(first, count, seed, patches, probe, |(row, marker), next| {
                let possible = match marker {
                    Marker::None => false,
                    Marker::Within => true,
                    // A label, or the delimiter itself, can cross the seam.
                    // 64 KiB covers the renderer's 16,384 UTF-16 units.
                    Marker::Open(closed) => {
                        closed && next.starts_with(b":")
                            || delimiter(&next[..next.len().min(65536)])
                    }
                };
                if possible {
                    candidates.push(ReferenceCandidate {
                        page: row.page,
                        prior: tail.take(),
                    });
                }
                tail = Some(row);
                candidates.len() < 4
            })?;
        Ok(ReferenceBatch {
            cursor,
            candidates,
            tail,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{LIMIT, PAGE};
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

    fn pages(batch: &ReferenceBatch) -> Vec<u64> {
        batch.candidates.iter().map(|row| row.page).collect()
    }

    #[test]
    fn owns_the_opening_page_across_unicode_and_delimiter_seams() {
        let (_file, doc) = fixture(&[
            (0, b"[use][id]\n\n"),
            (2 * PAGE, b"\n~~~md\n"),
            (5 * PAGE - 4, "[海🌊]: #Sea".as_bytes()),
            (7 * PAGE - 4, b"[id]: #Bay"),
            (9 * PAGE, b"\n~~~\n"),
            (LIMIT, b"[tail]: #Last\n"),
        ]);
        let first = doc.reference_pages(0, 6, None, vec![]).unwrap();
        assert_eq!(pages(&first), [4]);
        let prior = first.candidates[0].prior.as_ref().unwrap();
        assert_eq!((prior.page, prior.fence.as_str()), (3, "~~~"));
        assert_eq!(first.tail.unwrap().page, 4);
        assert_eq!(first.cursor.next_page, 5);
        let end = doc
            .reference_pages(5, 128, Some(first.cursor), vec![])
            .unwrap();
        assert_eq!(pages(&end), [6, 32]);
        assert_eq!(end.tail.unwrap().page, 32);
        assert_eq!(end.cursor.next_page, 33);
        assert!(end.candidates[1].prior.as_ref().unwrap().fence.is_empty());
    }

    #[test]
    fn dense_sections_resume_exactly_after_four_owners_without_serializing_prose() {
        let edits: Vec<_> = (1..10)
            .map(|n| (PAGE * n, b"\n[id]: #Mountain\n".as_slice()))
            .collect();
        let (_file, doc) = fixture(&edits);
        let a = doc.reference_pages(0, 128, None, vec![]).unwrap();
        assert_eq!(pages(&a), [1, 2, 3, 4]);
        assert_eq!(a.cursor.next_page, 5);
        assert_eq!(a.tail.unwrap().page, 4);
        let b = doc.reference_pages(5, 128, Some(a.cursor), vec![]).unwrap();
        assert_eq!(pages(&b), [5, 6, 7, 8]);
        assert!(!serde_json::to_string(&b).unwrap().contains("Mountain"));
        assert!(b.candidates[0].prior.is_none());
        assert_eq!(b.candidates[1].prior.as_ref().unwrap().page, 5);
        let c = doc.reference_pages(9, 128, Some(b.cursor), vec![]).unwrap();
        assert_eq!(pages(&c), [9]);
        assert_eq!(c.cursor.next_page, 33);
    }

    #[test]
    fn considers_unsaved_lookahead_and_rejects_stale_originals() {
        let (_file, doc) = fixture(&[(4 * PAGE - 3, b"[ba")]);
        let patch = Patch {
            page: 4,
            original: "\0".repeat(PAGE as usize),
            text: "y]: #Port\n".into(),
        };
        let a = doc
            .reference_pages(0, 5, None, vec![patch.clone()])
            .unwrap();
        assert_eq!(pages(&a), [3]);
        assert_eq!(a.cursor.next_page, 4);
        let b = doc
            .reference_pages(4, 128, Some(a.cursor), vec![patch.clone()])
            .unwrap();
        assert!(pages(&b).is_empty());
        assert!(
            doc.reference_pages(0, 128, None, vec![])
                .unwrap()
                .candidates
                .is_empty()
        );
        let stale = Patch {
            original: "old text".into(),
            ..patch
        };
        assert!(doc.reference_pages(0, 5, None, vec![stale]).is_err());
        assert!(doc.reference_pages(1, 5, None, vec![]).is_err());
    }
}
