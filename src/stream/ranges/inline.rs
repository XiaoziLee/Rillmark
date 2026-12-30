//! Inline marks on complete paragraphs of a remote selection. Never move
//! source bytes between pages. The markers themselves can straddle pages.
use super::{Context, blocks, continuation};
use crate::stream::{Page, heading::Heading, logical};
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use std::ops::Range;
use unicode_segmentation::GraphemeCursor;

const MIB: usize = 1024 * 1024;
const STALE: &str = "无法确认完整的选区和段落，请缩小范围后重试";
const UNSAFE: &str = "选区含其他语法或部分格式，请只选普通段落中的完整文字";
const LIMIT: &str = "选区或段落过长，请缩小范围后重试";

type Mark = (&'static str, &'static str);

// Verify the actual Markdown events. Literal, unmatched stars and nested
// markup could change the meaning of text *outside* the selected part.
fn marks(text: &str, (marker, close): Mark) -> Result<Vec<Range<usize>>, String> {
    let html = marker.starts_with('<');
    if text.contains(['[', ']', '\\', '^', '$'])
        || !html && text.contains('<')
        || marker != "~~" && text.contains('~')
        || marker != "`" && (text.contains('`') || text.contains("=="))
        || text.matches("==").take(2).count() == 2
        || text.contains("://")
    {
        return Err(UNSAFE.into());
    }
    let mut spans = Vec::new();
    let mut opened = false;
    let mut tag_start = None;
    let mut paragraphs = 0;
    let options = Options::ENABLE_STRIKETHROUGH | Options::ENABLE_SUBSCRIPT;
    for (event, range) in Parser::new_ext(text, options).into_offset_iter() {
        let raw = &text[range.clone()];
        match event {
            Event::Start(Tag::Paragraph) => paragraphs += 1,
            Event::End(TagEnd::Paragraph) | Event::SoftBreak | Event::HardBreak => {}
            Event::Text(value) if value.as_ref() == raw && !raw.contains(['*', '`', '~', '<']) => {}
            // Only the exact balanced tags produced by the editor. Keep
            // attributes, other HTML and crossed or partial pairs untouched.
            Event::InlineHtml(_) if html && raw == marker && tag_start.is_none() => {
                tag_start = Some(range.start);
            }
            Event::InlineHtml(_) if html && raw == close => {
                let start = tag_start.take().ok_or(UNSAFE)?;
                if start + marker.len() >= range.start {
                    return Err(UNSAFE.into());
                }
                spans.push(start..range.end);
            }
            // A code span normalizes line breaks and sometimes spaces.
            // Require exactly one backtick and a byte-identical body.
            Event::Code(value)
                if marker == "`"
                    && !opened
                    && raw.starts_with('`')
                    && raw.ends_with('`')
                    && raw.len() >= 3
                    && raw.get(1..raw.len() - 1) == Some(value.as_ref()) =>
            {
                spans.push(range);
            }
            Event::Start(tag)
                if !opened
                    && matches!(
                        (marker, &tag),
                        ("**", Tag::Strong) | ("*", Tag::Emphasis) | ("~~", Tag::Strikethrough)
                    )
                    && raw.starts_with(marker)
                    && raw.ends_with(marker) =>
            {
                spans.push(range);
                opened = true;
            }
            Event::End(tag)
                if opened
                    && matches!(
                        (marker, tag),
                        ("**", TagEnd::Strong)
                            | ("*", TagEnd::Emphasis)
                            | ("~~", TagEnd::Strikethrough)
                    ) =>
            {
                opened = false
            }
            _ => return Err(UNSAFE.into()),
        }
        if spans.len() > 2048 {
            return Err(LIMIT.into());
        }
    }
    if paragraphs != 1 || opened || tag_start.is_some() {
        return Err(UNSAFE.into());
    }
    Ok(spans)
}

struct Target {
    body: Range<usize>,
    marked: bool,
}

fn paragraph(
    text: &str,
    selected: Range<usize>,
    delimiters: Mark,
) -> Result<Option<Target>, String> {
    let (marker, close) = delimiters;
    let part = &text[selected.clone()];
    let mut a = selected.start + part.len() - part.trim_start().len();
    let mut b = selected.start + part.trim_end().len();
    if a >= b {
        return Ok(None);
    }
    if marker == "`" && text[a..b].contains('\n') {
        return Err("行内代码会改变段内换行，请分行选择或使用代码块".into());
    }
    let old = marks(text, delimiters)?;
    let width = marker.len() + close.len();
    let mut marked = false;
    for span in &old {
        if span.start >= b || span.end <= a {
            continue;
        }
        if marked
            || a != span.start && a != span.start + marker.len()
            || b != span.end && b + close.len() != span.end
        {
            return Err(UNSAFE.into());
        }
        a = span.start + marker.len();
        b = span.end - close.len();
        marked = true;
    }
    // Re-parse the result. Delimiter flanking (including punctuation on a
    // CJK boundary) must produce precisely the intended span.
    let mut result = text.to_owned();
    let mut expected = Vec::new();
    for span in old {
        if span.end <= a {
            expected.push(span);
        } else if span.start >= b {
            let shift = |n| if marked { n - width } else { n + width };
            expected.push(shift(span.start)..shift(span.end));
        }
    }
    if marked {
        result.replace_range(b..b + close.len(), "");
        result.replace_range(a - marker.len()..a, "");
    } else {
        result.insert_str(b, close);
        result.insert_str(a, marker);
        expected.push(a..b + width);
        expected.sort_unstable_by_key(|s| s.start);
    }
    if marks(&result, delimiters)? != expected {
        return Err(UNSAFE.into());
    }
    Ok(Some(Target { body: a..b, marked }))
}

fn complete_boundary(text: &str) -> bool {
    text.split_inclusive('\n')
        .skip(1)
        .any(|s| s.ends_with('\n') && s.trim_matches([' ', '\t', '\n']).is_empty())
}

pub(crate) fn format(
    pages: &[Page],
    start: usize,
    end: usize,
    action: &str,
    last: bool,
    meta: Option<&Context>,
) -> Result<Heading, String> {
    let delimiters = match action {
        "bold" => ("**", "**"),
        "italic" => ("*", "*"),
        "strike" => ("~~", "~~"),
        "code" => ("`", "`"),
        "underline" => ("<u>", "</u>"),
        "mark" => ("<mark>", "</mark>"),
        "sup" => ("<sup>", "</sup>"),
        "sub" => ("<sub>", "</sub>"),
        "kbd" => ("<kbd>", "</kbd>"),
        _ => return Err(STALE.into()),
    };
    let (open, close) = delimiters;
    if pages.is_empty()
        || start >= end
        || pages
            .windows(2)
            .any(|w| w[0].page.checked_add(1) != Some(w[1].page))
    {
        return Err(STALE.into());
    }
    if pages.len() > 82 || pages.iter().map(|p| p.text.len()).sum::<usize>() > 4 * MIB {
        return Err(LIMIT.into());
    }
    // A literal U+FEFF from a later page can become a file BOM if every
    // earlier page was deleted. Do not let the parser hide that character.
    if pages[0].page == 0
        && pages[0].text.is_empty()
        && pages
            .iter()
            .find(|p| !p.text.is_empty())
            .is_some_and(|p| p.text.starts_with('\u{feff}'))
    {
        return Err(STALE.into());
    }
    let mut source = String::new();
    let mut units = 0;
    let (mut a, mut b) = (None, None);
    for page in pages {
        for (i, ch) in logical(&page.text) {
            if page.page == 0 && i == 0 && ch == '\u{feff}' {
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
    let (a, b) = (a.ok_or(STALE)?, b.ok_or(STALE)?);
    if b - a > 2 * MIB || source.bytes().filter(|&c| c == b'\n').count() > 65536 {
        return Err(LIMIT.into());
    }
    let selected = &source[a..b];
    let left = b - selected.trim_start().len();
    let right = a + selected.trim_end().len();
    if left >= right {
        return Err("请选择非空白文字".into());
    }
    if pages[0].page != 0 && (meta.is_none() || !complete_boundary(&source[..left]))
        || !last && !complete_boundary(&source[right..])
    {
        return Err(STALE.into());
    }
    for at in [a, b] {
        if GraphemeCursor::new(at, source.len(), true).is_boundary(&source, 0) != Ok(true) {
            return Err("请勿截断组合字符或表情符号".into());
        }
    }
    let prior = meta.and_then(|m| continuation(&source, m));
    let offset = prior.as_ref().map_or(0, |p| p.text.len());
    let mut targets = Vec::new();
    let mut at = 0;
    for block in prior.into_iter().chain(blocks(&source[offset..], last)) {
        let from = at;
        at += block.text.len();
        if from >= right {
            break;
        }
        if at <= left || block.kind == "blank" {
            continue;
        }
        if block.kind != "paragraph" {
            return Err(UNSAFE.into());
        }
        if let Some(mut target) = paragraph(
            block.text,
            a.saturating_sub(from)..b.min(at) - from,
            delimiters,
        )? {
            target.body = target.body.start + from..target.body.end + from;
            targets.push(target);
            if targets.len() > 2048 {
                return Err(LIMIT.into());
            }
        }
    }
    if targets.is_empty() {
        return Err("请选择非空白文字".into());
    }
    let remove = targets.iter().all(|t| t.marked);
    let mut marks = Vec::new();
    for Target { body, marked } in targets {
        if marked == remove {
            let start = if remove {
                body.start - open.len()
            } else {
                body.start
            };
            marks.push((start, open));
            marks.push((body.end, close));
        }
    }
    let mut selection = [a, b];
    for &(at, marker) in marks.iter().rev() {
        let width = marker.len();
        for (side, pos) in selection.iter_mut().enumerate() {
            if remove && *pos > at {
                *pos = pos.saturating_sub(width).max(at);
            } else if !remove && (*pos > at || *pos == at && side == 0) {
                *pos += width;
            }
        }
    }
    let mut changes = Vec::new();
    let mut budget = 8 * MIB;
    let (mut cursor, mut skip, mut pos) = (0, "", 0);
    for page in pages {
        let mut text = String::with_capacity(page.text.len());
        for (i, ch) in logical(&page.text) {
            if page.page == 0 && i == 0 && ch == '\u{feff}' {
                text.push(ch);
                continue;
            }
            if let Some(&(at, marker)) = marks.get(cursor)
                && at == pos
            {
                cursor += 1;
                if remove {
                    skip = marker;
                } else {
                    text.push_str(marker);
                }
            }
            pos += ch.len_utf8();
            if !skip.is_empty() {
                skip = skip.strip_prefix(ch).ok_or(STALE)?;
            } else if ch == '\n' {
                text.push_str(if page.text[i..].starts_with("\r\n") {
                    "\r\n"
                } else {
                    &page.text[i..i + 1]
                });
            } else {
                text.push(ch);
            }
            if !remove && cursor % 2 == 1 && marks.get(cursor) == Some(&(pos, close)) {
                text.push_str(close);
                cursor += 1;
            }
        }
        if text != page.text {
            if text.len() > MIB
                || page.page == 0
                    && text.starts_with('\u{feff}') != page.text.starts_with('\u{feff}')
            {
                return Err(LIMIT.into());
            }
            budget = budget
                .checked_sub(page.text.len() + text.len())
                .ok_or(LIMIT)?;
            changes.push(Page {
                page: page.page,
                text,
            });
        }
    }
    if !skip.is_empty() || cursor != marks.len() {
        return Err(STALE.into());
    }
    // Removed and inserted markers are ASCII, so the byte displacement
    // of each endpoint is exactly its UTF-16 displacement.
    Ok(Heading {
        pages: changes,
        start: start + selection[0] - a,
        end: end + selection[1] - b,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(source: &[&str]) -> Vec<Page> {
        source
            .iter()
            .enumerate()
            .map(|(n, s)| Page {
                page: n as u64,
                text: s.to_string(),
            })
            .collect()
    }
    fn units(s: &str) -> usize {
        s.encode_utf16().count()
    }
    fn apply(source: &mut [Page], start: usize, end: usize) -> (usize, usize) {
        let edit = format(source, start, end, "bold", true, None).unwrap();
        for p in edit.pages {
            source[p.page as usize].text = p.text;
        }
        (edit.start, edit.end)
    }
    fn join(source: &[Page]) -> String {
        source.iter().map(|p| p.text.as_str()).collect()
    }
    #[test]
    fn balanced_per_paragraph_at_every_raw_seam() {
        let original = "\u{feff}甲首😀\r\n\r\n乙\r\r丙末\n尾";
        let expected = "\u{feff}甲**首😀**\r\n\r\n**乙**\r\r**丙**末\n尾";
        let end = units("甲首😀\n\n乙\n\n丙");
        // The document BOM belongs to page zero.
        for (i, _) in original.char_indices().skip(1) {
            if original[..i].ends_with('\r') && original[i..].starts_with('\n') {
                continue;
            }
            let mut p = input(&[&original[..i], "", &original[i..]]);
            let range = apply(&mut p, 1, end);
            assert_eq!(join(&p), expected);
            assert_eq!(range, (3, end + 10));
            assert_eq!(apply(&mut p, range.0, range.1), (1, end));
            assert_eq!(join(&p), original);
        }
    }
    #[test]
    fn existing_marks_can_cross_empty_pages_and_soft_breaks() {
        let mut p = input(&["前*", "", "*选\r\n文*", "*后"]);
        assert_eq!(apply(&mut p, 3, 6), (1, 4));
        assert_eq!(join(&p), "前选\r\n文后");
        let mut p = input(&["**首**\n\n", "  末\n"]);
        let n = units("**首**\n\n  末\n");
        apply(&mut p, 0, n);
        assert_eq!(join(&p), "**首**\n\n  **末**\n");
    }
    #[test]
    fn refuse_unresolved_structures_partial_marks_and_clusters() {
        for s in [
            " \\*x",
            "甲\n\n```js\nx\n```",
            "甲\n\n| 甲 |\n| --- |",
            "$公式$",
            "[文字](链接)",
            "    code",
            "1. 列表",
            "标题\n===",
            "<b>标签</b>",
            "  \t",
            "> 引用",
            "\u{feff}# 标题",
        ] {
            let n = units(s.trim_start_matches('\u{feff}'));
            assert!(
                format(&input(&[s]), 0, n, "bold", true, None).is_err(),
                "{s}"
            );
        }
        for (s, a, b) in [
            ("**甲乙**", 2, 3),
            ("a\u{301}b", 1, 3),
            ("😀", 1, 2),
            ("👨‍👧", 0, 2),
            ("正文", 1, 1),
            ("x", 0, 2),
        ] {
            assert!(
                format(&input(&[s]), a, b, "bold", true, None).is_err(),
                "{s}"
            );
        }
    }
    #[test]
    fn verify_complete_blocks_and_inherited_fences() {
        let mut p = input(&["\n\n甲乙\n\n"]);
        p[0].page = 1;
        let meta = Context {
            fence: "```".into(),
            ..Context::default()
        };
        assert!(format(&p, 2, 4, "bold", false, None).is_err());
        assert!(format(&p, 2, 4, "bold", false, Some(&meta)).is_err());
        assert!(format(&p, 2, 4, "bold", false, Some(&Context::default())).is_ok());
        assert!(format(&p, 0, 6, "bold", false, Some(&Context::default())).is_ok());
        p[0].text = "\n\n甲乙\n".into();
        assert!(format(&p, 2, 4, "bold", false, Some(&Context::default())).is_err());
    }
    #[test]
    fn long_unbroken_selection_only_changes_its_outer_pages() {
        let body = "字".repeat(80000);
        let mut p = input(&["甲乙", &body, "丙丁"]);
        let end = units(&body) + 3;
        let edits = format(&p, 1, end, "bold", true, None).unwrap();
        assert_eq!(edits.pages.len(), 2);
        let span = apply(&mut p, 1, end);
        assert_eq!(span, (3, end + 2));
        assert_eq!(p[0].text, "甲**乙");
        assert_eq!(p[1].text, body);
        assert_eq!(p[2].text, "丙**丁");
    }
    fn tag_at_every_seam(action: &str, tag: &str) {
        let plain = "\u{feff}甲潮😀\r\n\r\n乙\r\r丙末";
        let marked = format!(
            "\u{feff}甲<{tag}>潮😀</{tag}>\r\n\r\n<{tag}>乙</{tag}>\r\r<{tag}>丙</{tag}>末"
        );
        let end = units("甲潮😀\n\n乙\n\n丙");
        let selected = format!("甲<{tag}>潮😀</{tag}>\n\n<{tag}>乙</{tag}>\n\n<{tag}>丙");
        let marked_range = (units(&format!("甲<{tag}>")), units(&selected));
        for (source, expected, from, to) in [
            (plain, marked.as_str(), (1, end), marked_range),
            (marked.as_str(), plain, marked_range, (1, end)),
        ] {
            for (i, _) in source.char_indices().skip(1) {
                if source[..i].ends_with('\r') && source[i..].starts_with('\n') {
                    continue;
                }
                let mut pages = input(&[&source[..i], "", &source[i..]]);
                let plan = format(&pages, from.0, from.1, action, true, None).unwrap();
                assert_eq!((plan.start, plan.end), to);
                for page in plan.pages {
                    pages[page.page as usize].text = page.text;
                }
                assert_eq!(join(&pages), expected);
            }
        }
    }
    #[test]
    fn underline_with_different_marker_lengths_across_every_page_seam() {
        tag_at_every_seam("underline", "u");
    }
    #[test]
    fn highlight_preserves_long_tags_even_when_a_page_splits_the_closer() {
        tag_at_every_seam("mark", "mark");
        let mixed = "<mark>甲</mark>\n\n乙";
        let plan = format(&input(&[mixed]), 0, units(mixed), "mark", true, None).unwrap();
        assert_eq!(plan.pages[0].text, "<mark>甲</mark>\n\n<mark>乙</mark>");
        assert!(format(&input(&["==甲=="]), 2, 3, "mark", true, None).is_err());
    }
    #[test]
    fn superscript_across_pages_checks_both_ends_and_preserves_other_syntax() {
        tag_at_every_seam("sup", "sup");
        let pages = input(&["m<su", "p>2</s", "up> 继续"]);
        let plan = format(&pages, 6, 7, "sup", true, None).unwrap();
        assert_eq!((plan.start, plan.end), (1, 2));
        let mut updated = pages;
        for page in plan.pages {
            updated[page.page as usize].text = page.text;
        }
        assert_eq!(join(&updated), "m2 继续");
        assert!(format(&input(&["a^2^"]), 0, units("a^2^"), "sup", true, None).is_err());
    }
    #[test]
    fn subscript_across_pages_checks_both_ends_and_preserves_other_syntax() {
        tag_at_every_seam("sub", "sub");
        let pages = input(&["H<", "sub>2</", "sub>O"]);
        let plan = format(&pages, 6, 7, "sub", true, None).unwrap();
        assert_eq!((plan.start, plan.end), (1, 2));
        let mut updated = pages;
        for page in plan.pages {
            updated[page.page as usize].text = page.text;
        }
        assert_eq!(join(&updated), "H2O");
        assert!(format(&input(&["H~2~O"]), 0, units("H~2~O"), "sub", true, None).is_err());
    }
    #[test]
    fn keycaps_across_pages_checks_both_ends_and_preserves_other_syntax() {
        tag_at_every_seam("kbd", "kbd");
        let pages = input(&["点<k", "bd>⌘ K</k", "bd>。"]);
        let plan = format(&pages, 6, 9, "kbd", true, None).unwrap();
        assert_eq!((plan.start, plan.end), (1, 4));
        let mut updated = pages;
        for page in plan.pages {
            updated[page.page as usize].text = page.text;
        }
        assert_eq!(join(&updated), "点⌘ K。");
        assert!(
            format(
                &input(&["a <kbd class='x'>K</kbd>"]),
                0,
                units("a <kbd class='x'>K</kbd>"),
                "kbd",
                true,
                None
            )
            .is_err()
        );
    }
    #[test]
    fn underline_preserves_siblings_and_rejects_unconfirmed_html() {
        let src = "甲潮<u>末</u>";
        let plan = format(&input(&[src]), 0, 2, "underline", true, None).unwrap();
        assert_eq!(plan.pages[0].text, "<u>甲潮</u><u>末</u>");
        assert_eq!((plan.start, plan.end), (3, 5));
        let plan = format(&plan.pages, 3, 5, "underline", true, None).unwrap();
        assert_eq!(plan.pages[0].text, src);
        for s in [
            "<u>甲",
            "乙</u>",
            "<u>甲<u>乙</u></u>",
            "a <u title='t'>x</u>",
            "<u>甲</kbd>",
            "<u></u>",
            "<u>甲\n\n乙</u>",
            "**甲**",
            "a < b",
        ] {
            assert!(
                format(&input(&[s]), 0, units(s), "underline", true, None).is_err(),
                "{s}"
            );
        }
        assert!(format(&input(&["<u>甲乙</u>"]), 3, 4, "underline", true, None).is_err());
    }
    #[test]
    fn strike_roundtrip_at_page_seams_excludes_subscripts_and_partial_spans() {
        let mut pages = input(&["\u{feff}甲🌱\r\n", "\r乙"]);
        let plan = format(&pages, 0, 6, "strike", true, None).unwrap();
        assert_eq!((plan.start, plan.end), (2, 12));
        for p in plan.pages {
            pages[p.page as usize].text = p.text;
        }
        assert_eq!(join(&pages), "\u{feff}~~甲🌱~~\r\n\r~~乙~~");
        let plan = format(&pages, 2, 12, "strike", true, None).unwrap();
        for p in plan.pages {
            pages[p.page as usize].text = p.text;
        }
        assert_eq!(join(&pages), "\u{feff}甲🌱\r\n\r乙");
        let p = input(&["~", "~茶~", "~"]);
        let plan = format(&p, 2, 3, "strike", true, None).unwrap();
        assert_eq!(join(&plan.pages), "茶");
        for s in ["H~2~O", "~茶~", "~~~\nx\n~~~", "a~", "**茶**", "`a`"] {
            assert!(format(&input(&[s]), 0, units(s), "strike", true, None).is_err());
        }
        assert!(format(&input(&["~~甲乙~~"]), 2, 3, "strike", true, None).is_err());
    }
    #[test]
    fn italic_uses_single_markers_and_refuses_other_syntax() {
        let mut pages = input(&["前甲\r\n", "\r\n乙后"]);
        let plan = format(&pages, 1, 5, "italic", true, None).unwrap();
        assert_eq!((plan.start, plan.end), (2, 8));
        for p in plan.pages {
            pages[p.page as usize].text = p.text;
        }
        assert_eq!(join(&pages), "前*甲*\r\n\r\n*乙*后");
        let plan = format(&pages, 2, 8, "italic", true, None).unwrap();
        assert_eq!((plan.start, plan.end), (1, 5));
        for p in plan.pages {
            pages[p.page as usize].text = p.text;
        }
        assert_eq!(join(&pages), "前甲\r\n\r\n乙后");
        assert!(format(&input(&["**abc**"]), 2, 5, "italic", true, None).is_err());
        assert!(format(&input(&["*abc*"]), 1, 4, "bold", true, None).is_err());
        assert!(format(&input(&["foo*bar"]), 0, 3, "italic", true, None).is_err());
    }
    #[test]
    fn preserve_inline_code_spelling_and_reject_normalizing_spans() {
        let mut pages = input(&["前a =", "= b\r\n\r\n", "name_2后"]);
        let end = units("前a == b\n\nname_2");
        let plan = format(&pages, 1, end, "code", true, None).unwrap();
        assert_eq!((plan.start, plan.end), (2, end + 3));
        for p in plan.pages {
            pages[p.page as usize].text = p.text;
        }
        assert_eq!(join(&pages), "前`a == b`\r\n\r\n`name_2`后");
        let plan = format(&pages, 2, end + 3, "code", true, None).unwrap();
        assert_eq!((plan.start, plan.end), (1, end));
        for p in plan.pages {
            pages[p.page as usize].text = p.text;
        }
        assert_eq!(join(&pages), "前a == b\r\n\r\nname_2后");
        for s in [
            "foo`bar",
            "foo\nbar",
            "``abc``",
            "`  abc  `",
            "`abc\nxyz`",
            "`# 标题`",
            "**abc**",
        ] {
            assert!(
                format(&input(&[s]), 0, units(s), "code", true, None).is_err(),
                "{s}"
            );
        }
    }
    #[test]
    fn malformed_window_or_out_of_budget_publishes_nothing() {
        let mut p = input(&["甲", "乙"]);
        p[1].page = 2;
        assert!(format(&p, 0, 2, "bold", true, None).is_err());
        assert!(format(&input(&["", "\u{feff}正文"]), 0, 2, "bold", true, None).is_err());
        assert!(format(&input(&["测试"]), 0, 2, "unknown", true, None).is_err());
        let many = "x\n\n".repeat(2049);
        assert!(format(&input(&[&many]), 0, many.len(), "bold", true, None).is_err());
        let full = "x".repeat(MIB);
        assert!(format(&input(&[&full]), 0, 1, "bold", true, None).is_err());
    }
}
