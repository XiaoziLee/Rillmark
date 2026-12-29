//! Format complete logical lines while retaining original page ownership,
//! the BOM and every individual line ending. Never join the edited body
//! into a single page or guess where a partial line began.
use super::{Context, Page, append, logical, ranges};
use serde::Serialize;

const MIB: usize = 1024 * 1024;
const LARGE: &str = "选区或边缘行过长，请缩小范围后再设置标题";
const INVALID: &str = "选区或原文已变化，请重新选择";

#[derive(Debug, Serialize)]
pub struct Heading {
    pub pages: Vec<Page>,
    pub start: usize,
    pub end: usize,
}

// Only a heading marker and its optional separating whitespace can change.
// Preserve every unchanged suffix on its original page, even when the old
// marker is split across pages. Refuse any other class of edit.
fn prefix<'a>(before: &str, after: &'a str) -> Result<(usize, &'a str), String> {
    if before == after {
        return Ok((0, ""));
    }
    let suffix = before
        .bytes()
        .rev()
        .zip(after.bytes().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let old = before.len() - suffix;
    let new = after.len() - suffix;
    for part in [&before.as_bytes()[..old], &after.as_bytes()[..new]] {
        if part.len() > 10 || !part.iter().all(|b| matches!(b, b'#' | b' ' | b'\t')) {
            return Err(INVALID.into());
        }
    }
    Ok((old, &after[..new]))
}

pub fn heading(
    pages: &[Page],
    start: usize,
    end: usize,
    value: &str,
    raw: bool,
    last: bool,
    meta: Option<&Context>,
) -> Result<Heading, String> {
    if pages.is_empty()
        || start >= end
        || pages
            .windows(2)
            .any(|w| w[0].page.checked_add(1) != Some(w[1].page))
    {
        return Err(INVALID.into());
    }
    if pages.len() > 82 || pages.iter().map(|p| p.text.len()).sum::<usize>() > 4 * MIB {
        return Err(LARGE.into());
    }
    let mut source = String::new();
    let mut units = 0;
    let mut a = None;
    let mut b = None;
    for p in pages {
        for (i, ch) in logical(&p.text) {
            if p.page == 0 && i == 0 && ch == '\u{feff}' {
                continue;
            }
            if units == start {
                a = Some(source.len());
            }
            source.push(ch);
            units += ch.len_utf16();
            if units == end {
                b = Some(source.len());
            }
        }
    }
    let (a, b) = (a.ok_or(INVALID)?, b.ok_or(INVALID)?);
    let first = pages[0].page == 0;
    if !first && !source[..a].contains('\n')
        || !last && !source[..b].ends_with('\n') && !source[b..].contains('\n')
    {
        return Err("无法确认完整的行，请缩小范围".into());
    }
    if b - a > 2 * MIB || source.bytes().filter(|&c| c == b'\n').count() > 65536 {
        return Err(LARGE.into());
    }
    if !raw {
        if !first && meta.is_none() {
            return Err("请等待段落索引完成".into());
        }
        ranges::check_headings(&source, a, b, last, meta)?;
    }
    let edited = crate::edit::apply(&source, start, end, "heading", value)?;
    let mut lines = source.split('\n').zip(edited.text.split('\n'));
    let mut at_start = true;
    let mut remove = 0;
    let mut changes = Vec::new();
    let mut budget = 8 * MIB;
    for p in pages {
        let mut text = String::with_capacity(p.text.len());
        for (i, ch) in logical(&p.text) {
            if p.page == 0 && i == 0 && ch == '\u{feff}' {
                text.push(ch);
                continue;
            }
            if at_start {
                let (before, after) = lines.next().ok_or(INVALID)?;
                let (skip, insert) = prefix(before, after)?;
                text.push_str(insert);
                remove = skip;
                at_start = false;
            }
            if remove > 0 {
                remove -= 1;
                continue;
            }
            if ch == '\n' {
                let ending = if p.text[i..].starts_with("\r\n") {
                    "\r\n"
                } else {
                    &p.text[i..i + 1]
                };
                append(&mut text, ending);
                at_start = true;
            } else {
                text.push(ch);
            }
        }
        if text != p.text {
            if p.page == 0 && p.text.starts_with('\u{feff}') != text.starts_with('\u{feff}') {
                return Err("文首字符会变成字节顺序标记，请先调整首行".into());
            }
            if text.len() > MIB {
                return Err(LARGE.into());
            }
            budget = budget.checked_sub(p.text.len() + text.len()).ok_or(LARGE)?;
            changes.push(Page { page: p.page, text });
        }
    }
    if remove != 0 {
        return Err(INVALID.into());
    }
    Ok(Heading {
        pages: changes,
        start: edited.start,
        end: edited.end,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(first: u64, parts: &[&str]) -> Vec<Page> {
        parts
            .iter()
            .enumerate()
            .map(|(i, text)| Page {
                page: first + i as u64,
                text: text.to_string(),
            })
            .collect()
    }
    fn output(source: &[Page], edit: &Heading) -> Vec<String> {
        source
            .iter()
            .map(|p| {
                edit.pages
                    .iter()
                    .find(|r| p.page == r.page)
                    .unwrap_or(p)
                    .text
                    .clone()
            })
            .collect()
    }

    #[test]
    fn mixed_endings_marker_split_and_last_line_exclusion() {
        let source = input(0, &["\u{feff}前😀甲\r\n  #", "#\t乙\r\r", "丙\n尾"]);
        let edit = heading(&source, 3, 15, "1", true, true, None).unwrap();
        assert_eq!(
            output(&source, &edit),
            ["\u{feff}# 前😀甲\r\n  # ", "乙\r\r", "# 丙\n尾"]
        );
        assert_eq!((edit.start, edit.end), (5, 18));
    }
    #[test]
    fn heading_marker_at_every_seam_matches_ordinary_markdown() {
        let s = "  ###\t标题😀\n正文\n\n# 尾";
        for (i, _) in s.char_indices() {
            let source = input(0, &[&s[..i], "", &s[i..]]);
            for value in ["0", "2", "6", "promote", "demote"] {
                let end = s.encode_utf16().count();
                let changed = heading(&source, 2, end, value, false, true, None).unwrap();
                let regular = crate::edit::apply(s, 2, end, "heading", value).unwrap();
                assert_eq!(output(&source, &changed).concat(), regular.text);
                assert_eq!((changed.start, changed.end), (regular.start, regular.end));
            }
        }
    }
    #[test]
    fn protect_visual_fences_math_tables_and_prior_context() {
        for s in [
            "# 普通\n\n```rs\nx\n```",
            "$$\nY\n$$",
            "| 名字 |\n| --- |\n| 值 |",
            "一级标题\n===",
        ] {
            let source = input(0, &[s]);
            assert!(
                heading(&source, 0, s.encode_utf16().count(), "1", false, true, None).is_err(),
                "{s}"
            );
        }
        let meta = Context {
            fence: "```".to_owned(),
            ..Context::default()
        };
        let source = input(1, &["字\n后续\n"]);
        assert!(heading(&source, 2, 3, "3", false, true, Some(&meta)).is_err());
        assert!(heading(&source, 2, 3, "3", true, true, None).is_ok());
    }
    #[test]
    fn setext_title_starting_with_hashes_is_not_an_atx_marker() {
        for s in ["#tag\n===", "  ##标题\n---", "####### title\n==="] {
            let source = input(0, &[s]);
            let end = s.encode_utf16().count();
            assert!(heading(&source, 0, end, "3", false, true, None).is_err());
            assert!(heading(&source, 0, end, "3", true, true, None).is_ok());
        }
        for s in ["#\n", "   ##\t标题", "###### title"] {
            let source = input(0, &[s]);
            let result = heading(&source, 0, 1, "3", false, true, None).unwrap();
            assert!(output(&source, &result)[0].trim_start().starts_with("### "));
        }
    }
    #[test]
    fn no_partial_edges_surrogate_splits_or_extra_bom() {
        let source = input(1, &["😀甲\n末尾"]);
        assert!(heading(&source, 2, 3, "2", true, true, None).is_err());
        assert!(heading(&source, 4, 5, "2", true, false, None).is_err());
        assert!(heading(&input(0, &["😀甲"]), 1, 2, "1", true, true, None).is_err());
        assert!(heading(&input(0, &["# \u{feff}字"]), 0, 4, "0", true, true, None).is_err());
        assert!(heading(&input(0, &["\n# 字"]), 0, 4, "7", true, true, None).is_err());
        let source = input(0, &["甲\r# \n乙"]);
        let edit = heading(&source, 2, 4, "0", true, true, None).unwrap();
        assert_eq!(output(&source, &edit), ["甲\r\r\n乙"]);
    }
    #[test]
    fn oversized_page_or_too_many_line_markers_return_no_plan() {
        let page = "x".repeat(MIB);
        assert!(heading(&input(0, &[&page]), 0, 1, "1", true, true, None).is_err());
        let source = "a\n".repeat(65537);
        assert!(heading(&input(0, &[&source]), 0, 10, "1", true, true, None).is_err());
    }
}
