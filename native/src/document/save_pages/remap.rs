//! Rebase edits made during a save onto the byte layout of the staged file.
//! Only edited pages and newly separated CR/LF seams change the translation
//! of old page boundaries. Never index every page in a multi-GiB document.
use super::{File, PAGE, Patch, Read, Seek, SeekFrom, boundary, io, page_range};
use std::{
    collections::{BTreeMap, BTreeSet},
    ops::Range,
};

const MAX_PAGES: usize = 32;
const MAX_BYTES: usize = 2 * 1024 * 1024;
fn excessive() -> io::Error {
    io::Error::other("保存期间修改较多，未替换原件，请重新保存")
}
fn stale() -> io::Error {
    io::Error::other("保存快照与当前编辑范围不一致，原件未替换")
}

#[derive(Debug, Default)]
pub(super) struct Layout {
    shifts: Vec<(u64, i128)>,
    separated: BTreeSet<u64>,
}

#[derive(Debug, serde::Serialize)]
pub struct EditedPage {
    #[serde(flatten)]
    pub patch: Patch,
    pub offset: u64,
    pub next: u64,
}

#[derive(Debug, serde::Serialize)]
pub struct Position {
    pub from: u64,
    pub page: u64,
    pub offset: usize,
}

#[derive(Debug, Default, serde::Serialize)]
pub struct Projection {
    pub patches: Vec<EditedPage>,
    pub positions: Vec<Position>,
}

struct Slice {
    span: Range<u64>,
    page: Option<u64>,
    before: String,
    after: String,
}

struct Output {
    page: EditedPage,
    copied: usize,
}

fn append(text: &mut String, part: &str) {
    if text.ends_with('\r') && part.starts_with('\n') {
        text.push('\r')
    }
    text.push_str(part);
}
pub(super) fn units(text: &str, first: bool) -> usize {
    let raw = if first {
        text.strip_prefix('\u{feff}').unwrap_or(text)
    } else {
        text
    };
    raw.encode_utf16().count() - raw.matches("\r\n").count()
}
fn containing(file: &mut File, size: u64, at: u64) -> io::Result<u64> {
    if size == 0 || at > size {
        return Err(stale());
    }
    let page = at.min(size - 1) / PAGE;
    let next = (page + 1).saturating_mul(PAGE);
    Ok(if next < size && boundary(file, next, size)? <= at {
        page + 1
    } else {
        page
    })
}
impl Output {
    fn load(file: &mut File, size: u64, page: u64) -> io::Result<Self> {
        let range = page_range(file, page, size)?;
        file.seek(SeekFrom::Start(range.start))?;
        let mut bytes = vec![0; (range.end - range.start) as usize];
        file.read_exact(&mut bytes)?;
        let original = String::from_utf8(bytes).map_err(|_| stale())?;
        Ok(Self {
            page: EditedPage {
                patch: Patch {
                    page,
                    original,
                    text: String::new(),
                },
                offset: range.start,
                next: range.end,
            },
            copied: 0,
        })
    }
    fn consume(
        &mut self,
        edit: &Slice,
        first: bool,
        position: &mut Vec<Position>,
    ) -> io::Result<()> {
        let EditedPage {
            patch,
            offset,
            next,
        } = &mut self.page;
        let start = edit.span.start.max(*offset);
        let end = edit.span.end.min(*next);
        let a = (start - *offset) as usize;
        let b = (end - *offset) as usize;
        let from = (start - edit.span.start) as usize;
        let to = (end - edit.span.start) as usize;
        let actual = patch.original.get(a..b).ok_or_else(stale)?;
        if Some(actual) != edit.before.get(from..to) {
            return Err(stale());
        }
        append(
            &mut patch.text,
            patch.original.get(self.copied..a).ok_or_else(stale)?,
        );
        if first {
            if let Some(old) = edit.page {
                position.push(Position {
                    from: old,
                    page: patch.page,
                    offset: units(&patch.text, patch.page == 0),
                });
            }
            append(&mut patch.text, &edit.after);
        }
        self.copied = b;
        Ok(())
    }
    fn finish(mut self) -> Option<EditedPage> {
        let patch = &mut self.page.patch;
        append(&mut patch.text, &patch.original[self.copied..]);
        (patch.text != patch.original).then_some(self.page)
    }
}

impl Layout {
    fn adjust(&mut self, end: u64, delta: i128) {
        if delta != 0 {
            let previous = self.shifts.last().map_or(0, |pair| pair.1);
            self.shifts.push((end, previous + delta));
        }
    }
    pub(super) fn replace(&mut self, at: u64, old: u64, new: usize) {
        self.adjust(at + old, new as i128 - old as i128);
    }
    pub(super) fn separate(&mut self, at: u64) {
        // The extra CR belongs to the following leading LF. The boundary
        // at that page start is just before the extra byte.
        self.separated.insert(at);
        self.adjust(at + 1, 1);
    }
    fn offset(&self, old: u64) -> io::Result<u64> {
        let i = self.shifts.partition_point(|pair| pair.0 <= old);
        let shift = if i > 0 { self.shifts[i - 1].1 } else { 0 };
        (old as i128 + shift).try_into().map_err(|_| stale())
    }
    fn slices(
        &self,
        input: &mut File,
        size: u64,
        edits: Vec<Patch>,
    ) -> io::Result<BTreeMap<u64, Slice>> {
        if edits.len() > MAX_PAGES {
            return Err(excessive());
        }
        let mut cost = 0usize;
        let mut slices = BTreeMap::new();
        let mut edges = BTreeSet::new();
        for Patch {
            page,
            mut original,
            text,
        } in edits
        {
            cost = cost
                .saturating_add(original.len())
                .saturating_add(text.len());
            if cost > MAX_BYTES {
                return Err(excessive());
            }
            let old = page_range(input, page, size)?;
            let span = self.offset(old.start)?..self.offset(old.end)?;
            if self.separated.contains(&old.start) {
                original.insert(0, '\r')
            }
            if span.end.checked_sub(span.start) != Some(original.len() as u64) {
                return Err(stale());
            }
            if let Some(&edge) = self.separated.range(old.end..).next()
                && self.offset(edge)? == span.end
            {
                edges.insert(edge);
            }
            let slice = Slice {
                span,
                page: Some(page),
                before: original,
                after: text,
            };
            if slices.insert(old.start, slice).is_some() {
                return Err(stale());
            }
        }
        // If the old left neighbour no longer ends in CR, the LF on the
        // right must regain its exact spelling. Joining will add a CR back
        // if it is still required, including across zero-length old pages.
        for edge in edges {
            let at = self.offset(edge)?;
            slices.entry(edge).or_insert_with(|| Slice {
                span: at..at + 2,
                page: None,
                before: "\r\n".into(),
                after: "\n".into(),
            });
        }
        Ok(slices)
    }
    pub(super) fn project(
        &self,
        input: &mut File,
        size: u64,
        staged: &mut File,
        next_size: u64,
        edits: Vec<Patch>,
        focus: Option<u64>,
    ) -> io::Result<Projection> {
        let mut pages = BTreeMap::new();
        let mut positions = Vec::new();
        let mut slices = self.slices(input, size, edits)?;
        // A user can navigate or select text while the snapshot is copied.
        // Track that page even if the user didn't type there. Projecting a
        // zero-width marker in source order accounts for any earlier delta
        // sharing its new page without turning the selection into an edit.
        if let Some(page) = focus {
            let old = page_range(input, page, size)?.start;
            let start = self.offset(old)?;
            let slice = slices.entry(old).or_insert_with(|| Slice {
                span: start..start,
                page: None,
                before: String::new(),
                after: String::new(),
            });
            slice.page = Some(page);
        }
        for edit in slices.into_values() {
            let first = containing(staged, next_size, edit.span.start)?;
            let last = containing(
                staged,
                next_size,
                edit.span.start.max(edit.span.end.saturating_sub(1)),
            )?;
            for id in first..=last {
                if pages.len() >= MAX_PAGES + usize::from(focus.is_some())
                    && !pages.contains_key(&id)
                {
                    return Err(excessive());
                }
                let out = match pages.entry(id) {
                    std::collections::btree_map::Entry::Occupied(e) => e.into_mut(),
                    std::collections::btree_map::Entry::Vacant(e) => {
                        e.insert(Output::load(staged, next_size, id)?)
                    }
                };
                out.consume(&edit, id == first, &mut positions)?;
            }
        }
        let patches: Vec<_> = pages.into_values().filter_map(Output::finish).collect();
        if patches.len() > MAX_PAGES {
            return Err(excessive());
        }
        Ok(Projection { patches, positions })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    fn file(text: &str) -> File {
        let mut file = tempfile::tempfile().unwrap();
        file.write_all(text.as_bytes()).unwrap();
        file
    }
    fn patch(page: u64, before: &str, after: &str) -> Patch {
        Patch {
            page,
            original: before.into(),
            text: after.into(),
        }
    }
    fn output(staged: &str, projection: &Projection) -> String {
        let mut result = String::new();
        let mut cursor = 0usize;
        for p in &projection.patches {
            append(&mut result, &staged[cursor..p.offset as usize]);
            assert_eq!(
                &staged[p.offset as usize..p.next as usize],
                p.patch.original
            );
            append(&mut result, &p.patch.text);
            cursor = p.next as usize;
        }
        append(&mut result, &staged[cursor..]);
        result
    }
    #[test]
    fn shrink_and_merge_old_pages_into_one_new_page() {
        let source = "x".repeat(PAGE as usize * 2 + 1);
        let mut map = Layout::default();
        let first = "\u{feff}🪐\r\n";
        map.replace(0, PAGE, first.len());
        map.replace(PAGE, PAGE, 1);
        let saved = format!("{first}bx");
        let result = map
            .project(
                &mut file(&source),
                source.len() as u64,
                &mut file(&saved),
                saved.len() as u64,
                vec![patch(1, "b", "新"), patch(0, first, "\u{feff}🪐🪐\r\n")],
                None,
            )
            .unwrap();
        assert_eq!(output(&saved, &result), "\u{feff}🪐🪐\r\n新x");
        assert_eq!(result.patches.len(), 1);
        assert_eq!(result.positions[1].offset, 5);
    }
    #[test]
    fn shifted_unicode_and_crlf_can_span_multiple_canonical_pages() {
        let source = "a".repeat(2 * PAGE as usize + 1);
        let mut layout = Layout::default();
        let first = "a".repeat(PAGE as usize - 2);
        let second = format!("🪐{}\r\nb", "x".repeat(PAGE as usize - 3));
        layout.replace(0, PAGE, first.len());
        layout.replace(PAGE, PAGE, second.len());
        let saved = format!("{first}{second}a");
        let result = layout
            .project(
                &mut file(&source),
                source.len() as u64,
                &mut file(&saved),
                saved.len() as u64,
                vec![patch(1, &second, "🪐\r\n追加")],
                None,
            )
            .unwrap();
        assert_eq!(output(&saved, &result), format!("{first}🪐\r\n追加a"));
        assert_eq!(result.positions[0].page, 1);
        assert_eq!(result.positions[0].offset, 0);
    }
    #[test]
    fn synthetic_cr_belongs_to_following_text_even_through_an_empty_page() {
        let source = "x".repeat(PAGE as usize * 2 + 1);
        let mut layout = Layout::default();
        layout.replace(0, PAGE, 2);
        layout.replace(PAGE, PAGE, 0);
        layout.separate(2 * PAGE);
        let saved = "a\r\r\n";
        for (edits, expected) in [
            (vec![patch(0, "a\r", "q")], "q\n"),
            (vec![patch(1, "", "b")], "a\rb\n"),
            (vec![patch(2, "\n", "\n字")], "a\r\r\n字"),
        ] {
            let result = layout
                .project(
                    &mut file(&source),
                    source.len() as u64,
                    &mut file(saved),
                    saved.len() as u64,
                    edits,
                    Some(2),
                )
                .unwrap();
            assert_eq!(output(saved, &result), expected);
        }
    }
    #[test]
    fn bad_baselines_duplicates_and_limits_fail_closed() {
        let layout = Layout::default();
        for edits in [
            vec![patch(0, "z", "b")],
            vec![patch(0, "a", "b"); 2],
            vec![patch(0, "a", &"b".repeat(MAX_BYTES))],
        ] {
            assert!(
                layout
                    .project(&mut file("a"), 1, &mut file("a"), 1, edits, None)
                    .is_err()
            );
        }
    }
}
