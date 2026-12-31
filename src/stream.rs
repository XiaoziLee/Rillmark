//! A window borrows consecutive original pages. An edit replaces only the
//! affected raw pages, never reassigning later bytes to new page numbers.
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
#[cfg(any(test, target_arch = "wasm32"))]
pub(crate) mod frame;
mod heading;
pub use heading::heading;
mod notes;
mod ranges;
mod references;
pub use references::scan_references;
mod scan;
pub use notes::scan_notes;
pub use ranges::{Context, Group, Ranges, ranges, window_ranges};
pub(crate) use ranges::{View, format_selection, planned_ranges, source_blocks};
pub use scan::{Checkpoint, InputPage, Scan, scan_context};

#[derive(Debug, Deserialize, Serialize, PartialEq)]
pub struct Page {
    pub page: u64,
    pub text: String,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Edit {
    pub pages: Vec<Page>,
    pub caret: usize,
}

#[derive(Clone, Copy)]
struct Cursor {
    index: usize,
    byte: usize,
}

// A CRLF within one raw page is a single logical character. A CR and LF
// meeting across an edited page boundary are two separate line breaks.
fn logical(raw: &str) -> impl Iterator<Item = (usize, char)> + '_ {
    let mut chars = raw.char_indices().peekable();
    std::iter::from_fn(move || {
        let (i, ch) = chars.next()?;
        if ch == '\r' {
            chars.next_if(|&(_, c)| c == '\n');
            Some((i, '\n'))
        } else {
            Some((i, ch))
        }
    })
}

fn locate(pages: &[Page], start: usize, end: usize) -> Result<(Cursor, Cursor), String> {
    let mut units = 0;
    let mut first = None;
    // Right affinity at a seam. If the window ends in empty pages, appends
    // belong to the last page. Only the original document BOM is invisible.
    for (index, page) in pages.iter().enumerate() {
        for (byte, ch) in logical(&page.text) {
            if page.page == 0 && byte == 0 && ch == '\u{feff}' {
                continue;
            }
            let here = Cursor { index, byte };
            if units == start {
                first = Some(here);
            }
            if units == end {
                return Ok((first.ok_or("起点位于字符中间")?, here));
            }
            units += ch.len_utf16();
            if units > end {
                return Err("终点位于字符中间".into());
            }
        }
    }
    if units != end {
        return Err("选区超出当前窗口".into());
    }
    let tail = Cursor {
        index: pages.len() - 1,
        byte: pages.last().unwrap().text.len(),
    };
    if start == end {
        first = Some(tail);
    }
    Ok((first.ok_or("起点位于字符中间")?, tail))
}

fn selected(pages: &[Page], a: Cursor, b: Cursor) -> impl Iterator<Item = &str> {
    (a.index..=b.index).map(move |i| {
        let text = &pages[i].text;
        let from = if i == a.index { a.byte } else { 0 };
        let to = if i == b.index { b.byte } else { text.len() };
        &text[from..to]
    })
}

fn nearby_ending(pages: &[Page], a: Cursor) -> &'static str {
    let raw = &pages[a.index].text;
    for before in std::iter::once(&raw[..a.byte])
        .chain(pages[..a.index].iter().rev().map(|page| page.text.as_str()))
    {
        if let Some(i) = before.rfind(['\n', '\r']) {
            return if before.as_bytes()[i] == b'\r' {
                "\r"
            } else if before[..i].ends_with('\r') {
                "\r\n"
            } else {
                "\n"
            };
        }
    }
    std::iter::once(&raw[a.byte..])
        .chain(pages[a.index + 1..].iter().map(|page| page.text.as_str()))
        .find_map(|s| endings(s).next())
        .unwrap_or("\n")
}

fn endings(raw: &str) -> impl Iterator<Item = &'static str> + '_ {
    logical(raw).filter_map(|(i, ch)| {
        if ch != '\n' {
            None
        } else if raw[i..].starts_with("\r\n") {
            Some("\r\n")
        } else if raw.as_bytes()[i] == b'\r' {
            Some("\r")
        } else {
            Some("\n")
        }
    })
}

// Within a rewritten page, protect two separate line breaks from coalescing.
// Between pages this is done once by PageWriter / patchedWebDocument on save,
// including seams that fall outside this window or span several empty pages.
fn append(output: &mut String, part: &str) {
    if output.ends_with('\r') && part.starts_with('\n') {
        output.push('\r');
    }
    output.push_str(part);
}

#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Breaks {
    FromStart,
    FromEnd,
    Insert(usize),
}

fn splice(
    pages: &[Page],
    a: Cursor,
    b: Cursor,
    value: &str,
    from_end: bool,
    inserted: std::ops::Range<usize>,
) -> Vec<Page> {
    let mut result = Vec::new();
    for i in a.index..=b.index {
        let original = &pages[i];
        let mut text = String::new();
        if i == a.index {
            text.push_str(&original.text[..a.byte]);
            // Reuse each removed separator in order. New lines inherit the
            // local style rather than normalizing an entire mixed document.
            // A paragraph join discards a leading gap but may also
            // rewrite prefixes on the following lines. Those lines
            // still own their original physical separators.
            let skip = if from_end {
                selected(pages, a, b)
                    .flat_map(endings)
                    .count()
                    .saturating_sub(value.matches('\n').count())
            } else {
                0
            };
            let mut removed = selected(pages, a, b).flat_map(endings).skip(skip);
            let mut last = None;
            let mut parts = value.split('\n');
            text.push_str(parts.next().unwrap());
            for (index, part) in parts.enumerate() {
                let eol = if inserted.contains(&index) {
                    last.unwrap_or_else(|| nearby_ending(pages, a))
                } else {
                    removed
                        .next()
                        .or(last)
                        .unwrap_or_else(|| nearby_ending(pages, a))
                };
                last = Some(eol);
                append(&mut text, eol);
                text.push_str(part);
            }
        }
        if i == b.index {
            append(&mut text, &original.text[b.byte..]);
        }
        if text != original.text {
            result.push(Page {
                page: original.page,
                text,
            });
        }
    }
    result
}

/// Replace an LF-normalized UTF-16 range, including a whole textarea value
/// sent after IME composition. Preserve matching edges on their original pages.
pub fn edit(pages: &[Page], start: usize, end: usize, value: &str) -> Result<Edit, String> {
    edit_with_endings(pages, start, end, value, Breaks::FromStart)
}

pub(crate) fn edit_with_endings(
    pages: &[Page],
    start: usize,
    end: usize,
    value: &str,
    policy: Breaks,
) -> Result<Edit, String> {
    if pages.is_empty()
        || pages
            .windows(2)
            .any(|pair| pair[0].page.checked_add(1) != Some(pair[1].page))
    {
        return Err("窗口页码必须连续且递增".into());
    }
    if start > end {
        return Err("选区方向错误".into());
    }
    let (mut a, mut b) = locate(pages, start, end)?;
    let value: Cow<'_, str> = if value.contains('\r') {
        Cow::Owned(logical(value).map(|(_, c)| c).collect())
    } else {
        Cow::Borrowed(value)
    };
    let caret = start
        .checked_add(value.encode_utf16().count())
        .ok_or("光标超出范围")?;
    let mut replacement = value.as_ref();
    let mut inserted = 0..0;
    if start < end && !value.is_empty() {
        let old: String = selected(pages, a, b)
            .flat_map(logical)
            .map(|(_, c)| c)
            .collect();
        if old == value {
            return Ok(Edit {
                pages: Vec::new(),
                caret,
            });
        }
        let mut prefix: usize = old
            .chars()
            .zip(value.chars())
            .take_while(|(x, y)| x == y)
            .map(|(ch, _)| ch.len_utf8())
            .sum();
        // A split can share the next line's entire prefix ("2. ").
        // Never let common-edge trimming assign the existing separator
        // to the new item, even when several following numbers change.
        let mut limit = value.len();
        if let Breaks::Insert(row) = policy {
            // A multiline paste can renumber existing rows in the same
            // replacement. Protect every new separator from both trims.
            let old_count = old.matches('\n').count();
            let extra = value.matches('\n').count().saturating_sub(old_count);
            if extra > 0 && row <= old_count {
                let mut breaks = value.match_indices('\n').skip(row).take(extra);
                let (first, _) = breaks.next().unwrap();
                let (last, _) = breaks.last().unwrap_or((first, ""));
                prefix = prefix.min(first);
                limit = value.len() - last - 1;
                let start = row - value[..prefix].matches('\n').count();
                inserted = start..start + extra;
            }
        }
        let suffix: usize = old[prefix..]
            .chars()
            .rev()
            .zip(value[prefix..].chars().rev())
            .take_while(|(x, y)| x == y)
            .map(|(ch, _)| ch.len_utf8())
            .sum();
        let suffix = suffix.min(limit);
        if prefix + suffix > 0 {
            let head = value[..prefix].encode_utf16().count();
            let tail = value[value.len() - suffix..].encode_utf16().count();
            (a, b) = locate(pages, start + head, end - tail)?;
            replacement = &value[prefix..value.len() - suffix];
        }
    }
    Ok(Edit {
        pages: splice(
            pages,
            a,
            b,
            replacement,
            policy == Breaks::FromEnd,
            inserted,
        ),
        caret,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn page(page: u64, text: &str) -> Page {
        Page {
            page,
            text: text.into(),
        }
    }

    fn visible(pages: &[Page]) -> String {
        pages
            .iter()
            .map(|p| {
                let s = if p.page == 0 {
                    p.text.strip_prefix('\u{feff}').unwrap_or(&p.text)
                } else {
                    &p.text
                };
                s.replace("\r\n", "\n").replace('\r', "\n")
            })
            .collect()
    }

    #[test]
    fn cross_page_selection_keeps_each_original_suffix_and_number() {
        let pages = [
            page(5, "甲🌕一\r\n"),
            page(6, "二\r"),
            page(7, "三\n后🌍文"),
        ];
        let result = edit(&pages, 3, 9, "🌈\n替").unwrap();
        assert_eq!(
            result.pages,
            [page(5, "甲🌕🌈\r\n替"), page(6, ""), page(7, "后🌍文")]
        );
        assert_eq!(result.caret, 7);
        // A matching final newline remains attached to its original page.
        assert_eq!(
            edit(&pages, 3, 9, "🌈\n").unwrap().pages,
            [page(5, "甲🌕🌈"), page(6, ""), page(7, "\n后🌍文")]
        );
    }

    #[test]
    fn utf16_body_omits_only_the_document_bom() {
        let pages = [page(0, "\u{feff}🌔\r\n"), page(1, "\u{feff}乙")];
        assert_eq!(edit(&pages, 3, 4, "").unwrap().pages, [page(1, "乙")]);
        assert_eq!(
            edit(&pages, 0, 5, "").unwrap().pages,
            [page(0, "\u{feff}"), page(1, "")]
        );
        assert_eq!(
            edit(&pages, 0, 0, "头").unwrap().pages,
            [page(0, "\u{feff}头🌔\r\n")]
        );
        assert_eq!(
            edit(&pages, 3, 3, "甲").unwrap().pages,
            [page(1, "甲\u{feff}乙")]
        );
    }

    #[test]
    fn empty_pages_and_window_end_have_unambiguous_affinity() {
        let pages = [page(8, "甲"), page(9, ""), page(10, "乙"), page(11, "")];
        assert_eq!(edit(&pages, 1, 1, "x").unwrap().pages, [page(10, "x乙")]);
        assert_eq!(edit(&pages, 2, 2, "x").unwrap().pages, [page(11, "x")]);
        assert_eq!(edit(&pages, 0, 1, "").unwrap().pages, [page(8, "")]);
        assert_eq!(
            edit(&[page(0, "\u{feff}")], 0, 0, "x").unwrap().pages,
            [page(0, "\u{feff}x")]
        );
        assert!(edit(&pages, 0, 0, "").unwrap().pages.is_empty());
    }

    #[test]
    fn joining_across_pages_keeps_mixed_separators_on_surviving_quote_lines() {
        let pages = [
            page(7, "Head\r\n\r\n> North🌊"),
            page(8, "\n> moss\r\n> dawn\n>\r\n> End"),
        ];
        let end = "Head\n\n> North🌊\n> moss\n> dawn\n>\n> End"
            .encode_utf16()
            .count();
        let target = "HeadNorth🌊\nmoss\ndawn\n\n> End";
        let result = edit_with_endings(&pages, 0, end, target, Breaks::FromEnd).unwrap();
        assert_eq!(
            result.pages,
            [page(7, "HeadNorth🌊\nmoss\r\ndawn\n"), page(8, "\r\n> End"),]
        );
        assert_eq!(result.caret, target.encode_utf16().count());
        let request = json!({"op":"streamEdit","action":"join","pages":pages,
            "start":0,"end":end,"value":target});
        let response: Value =
            serde_json::from_slice(&crate::exchange(request.to_string().as_bytes())).unwrap();
        assert_eq!(response, json!({"ok":result}));
    }

    #[test]
    fn inserted_list_rows_do_not_borrow_the_next_siblings_line_ending() {
        let pages = [page(4, "1. A\r\n2. "), page(5, "B\n3. C\r\n4. D")];
        let old = visible(&pages);
        for (row, target, expected) in [
            (
                1,
                "1. A\n2. B甲\n\n   乙\n3. B\n4. C\n5. D",
                "1. A\r\n2. B甲\r\n\r\n   乙\r\n3. B\n4. C\r\n5. D",
            ),
            (
                0,
                "1. A\n2. \n3. B\n4. C\n5. D",
                "1. A\r\n2. \r\n3. B\n4. C\r\n5. D",
            ),
            (
                1,
                "1. A\n2. B\n3. \n4. C\n5. D",
                "1. A\r\n2. B\r\n3. \n4. C\r\n5. D",
            ),
            (
                1,
                "8. A\n9. B\n10. \n11. C\n12. D",
                "8. A\r\n9. B\r\n10. \n11. C\r\n12. D",
            ),
        ] {
            let req = json!({"op":"streamEdit","action":"insertBreak","row":row,
                "pages":pages,"start":0,"end":old.len(),"value":target});
            let reply: Value =
                serde_json::from_slice(&crate::exchange(req.to_string().as_bytes())).unwrap();
            let mut all = pages.each_ref().map(|p| p.text.as_str());
            for item in reply["ok"]["pages"].as_array().unwrap() {
                let at = item["page"].as_u64().unwrap() as usize - 4;
                all[at] = item["text"].as_str().unwrap();
            }
            assert_eq!(all.concat(), expected);
        }
    }

    #[test]
    fn textarea_replacement_leaves_unchanged_pages_and_mixed_breaks_intact() {
        let pages = [
            page(0, "\u{feff}甲\r\n🌊"),
            page(1, "a\rb\nc\r\n"),
            page(2, "结尾\n"),
        ];
        let old = visible(&pages);
        let end = old.encode_utf16().count();
        let new = old.replace("a\nb\nc", "A\nB\nC");
        assert_eq!(
            edit(&pages, 0, end, &new).unwrap().pages,
            [page(1, "A\rB\nC\r\n")]
        );
        assert!(edit(&pages, 0, end, &old).unwrap().pages.is_empty());
        assert_eq!(
            edit(&pages, 4, 4, "插入\n").unwrap().pages,
            [page(1, "插入\r\na\rb\nc\r\n")]
        );
    }

    #[test]
    fn raw_seams_keep_two_breaks_even_after_a_full_page_disappears() {
        let pages = [page(0, "甲\rX\n乙")];
        assert_eq!(
            edit(&pages, 2, 3, "").unwrap().pages,
            [page(0, "甲\r\r\n乙")]
        );
        let pages = [page(0, "甲\r"), page(1, "X"), page(2, "\n乙")];
        assert_eq!(edit(&pages, 2, 3, "").unwrap().pages, [page(1, "")]);
        assert_eq!(edit(&pages, 2, 3, "\r\n🌱").unwrap().caret, 5);
    }

    #[test]
    fn invalid_coordinates_and_page_orders_never_round_or_panic() {
        for (start, end) in [(1, 1), (0, 1), (1, 2), (2, 1), (2, usize::MAX)] {
            assert!(edit(&[page(0, "🌈")], start, end, "x").is_err());
        }
        for (a, b) in [(0, 2), (2, 2), (2, 1), (u64::MAX, 0)] {
            assert!(edit(&[page(a, "a"), page(b, "b")], 0, 0, "").is_err());
        }
        assert!(edit(&[], 0, 0, "").is_err());
    }

    #[test]
    fn every_edit_matches_an_lf_textarea_and_the_saved_document() {
        let pages = [
            page(0, "\u{feff}🌈a\r"),
            page(1, ""),
            page(2, "\n水\r\n"),
            page(3, "\u{feff}b\rc"),
        ];
        let text = visible(&pages);
        let edges: Vec<_> = text
            .char_indices()
            .map(|(i, _)| i)
            .chain([text.len()])
            .collect();
        for (i, &a) in edges.iter().enumerate() {
            for &b in &edges[i..] {
                for replacement in ["", "🌔", "甲\n", "\n\n", "\n🌈\n水\r\n"] {
                    let start = text[..a].encode_utf16().count();
                    let end = text[..b].encode_utf16().count();
                    let edited = edit(&pages, start, end, replacement).unwrap();
                    let normalized = replacement.replace("\r\n", "\n");
                    let expected = format!("{}{}{}", &text[..a], normalized, &text[b..]);
                    assert_eq!(edited.caret, start + normalized.encode_utf16().count());
                    let mut joined = String::new();
                    for p in &pages {
                        let active = edited
                            .pages
                            .iter()
                            .find(|part| part.page == p.page)
                            .unwrap_or(p);
                        if joined.ends_with('\r') && active.text.starts_with('\n') {
                            joined.push('\r');
                        }
                        joined.push_str(&active.text);
                    }
                    assert_eq!(
                        visible(&[page(0, &joined)]),
                        expected,
                        "{a}..{b} {replacement:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn protocol_returns_only_changed_page_records() {
        let request = json!({"op":"streamEdit","pages":[page(0,"甲\r\n"),page(1,"乙🌔")],
            "start":2,"end":3,"value":"丙"});
        let response: Value =
            serde_json::from_slice(&crate::exchange(&request.to_string().into_bytes())).unwrap();
        assert_eq!(
            response,
            json!({"ok":{"pages":[{"page":1,"text":"丙🌔"}],"caret":3}})
        );
    }
}
