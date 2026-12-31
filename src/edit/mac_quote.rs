//! A Return inside a quote starts a new quoted paragraph. Shift-Return
//! adds only a line break. The second Return exits an empty quote.
pub(crate) mod list;
use super::{Edit, apply, byte, units};

// Only a whole marker line is a paragraph separator. The final '>' in
// an autolink or a comparison is part of the preceding paragraph.
fn without_gap<'a>(before: &'a str, prefix: &str) -> &'a str {
    before
        .strip_suffix('\n')
        .and_then(|s| {
            s.strip_suffix(' ')
                .unwrap_or(s)
                .strip_suffix(prefix.trim_end())
        })
        .filter(|s| s.is_empty() || s.ends_with('\n'))
        .unwrap_or(before)
}

// An ATX marker is meaningful only at the beginning of the quoted row.
// Retain the exact spelling and spacing when splitting an existing title.
fn heading(line: &str) -> Option<(&str, &str)> {
    let inner = line.trim_start_matches("> ");
    let rest = inner.trim_start_matches('#');
    let body = rest.trim_start_matches([' ', '\t']);
    if inner == line || !(1..=6).contains(&(inner.len() - rest.len())) || rest == body {
        return None;
    }
    Some((
        &line[..line.len() - inner.len()],
        &inner[..inner.len() - body.len()],
    ))
}

fn split_heading(s: &str, a: usize, b: usize, begin: usize) -> Option<Edit> {
    let end = s[a..].find('\n').map_or(s.len(), |i| a + i);
    let (prefix, marker) = heading(&s[begin..end])?;
    let body = begin + prefix.len() + marker.len();
    if a < body || b < a || b > end {
        return None;
    }
    let gap = format!("\n{}\n{prefix}", prefix.trim_end());
    if a == body && b < end {
        let left = &s[..begin + prefix.len()];
        return Some(super::caret(
            format!("{left}{gap}{marker}{}", &s[b..]),
            units(left) + gap.len() + marker.len(),
        ));
    }
    let next = if b == end { "" } else { marker };
    apply(
        s,
        units(&s[..a]),
        units(&s[..b]),
        "insert",
        &format!("{gap}{next}"),
    )
    .ok()
}

/// Only return the insertion. Keeping both sides of the selection outside
/// the edit also keeps every pre-existing physical line ending in place.
pub(crate) fn paste(s: &str, start: usize, end: usize, text: &str) -> Option<String> {
    let (a, b) = (byte(s, start)?, byte(s, end)?);
    let begin = s[..a].rfind('\n').map_or(0, |i| i + 1);
    let stop = s[a..].find('\n').map_or(s.len(), |i| a + i);
    if b < a || b > stop || !text.contains('\n') || text.contains('\r') {
        return None;
    }
    let line = &s[begin..stop];
    let rest = line.trim_start_matches("> ");
    let bare = rest == ">" && a == stop;
    let depth = (line.len() - rest.len()) / 2 + usize::from(bare);
    if !(1..=6).contains(&depth) || a < begin + line.len() - rest.len() {
        return None;
    }
    let body = text.trim_matches('\n');
    if body.is_empty() {
        return None;
    }
    let prefix = "> ".repeat(depth);
    let mut out = String::with_capacity(body.len());
    if bare {
        out.push(' ');
    }
    for (i, row) in body.split('\n').enumerate() {
        if i > 0 {
            out.push('\n');
            out.push_str(if row.is_empty() {
                prefix.trim_end()
            } else {
                &prefix
            });
        }
        out.push_str(row);
    }
    Some(out)
}

pub(crate) fn enter(s: &str, start: usize, end: usize, soft: bool) -> Result<Edit, String> {
    let a = byte(s, start).ok_or("光标不在字符边界")?;
    let b = byte(s, end).ok_or("光标不在字符边界")?;
    let line = s[..a].rfind('\n').map_or(0, |i| i + 1);
    if let Some(edit) = split_heading(s, a, b, line) {
        return Ok(edit);
    }
    let before = &s[line..a];
    if a != b || !before.starts_with('>') {
        return super::enter(s, start, end);
    }
    // Let the general list command handle quoted lists and checkboxes.
    if let Some(rest) = before.strip_prefix("> ")
        && super::list_prefix(rest).is_some()
    {
        return super::enter(s, start, end);
    }
    let rest = before.trim_start_matches("> ");
    let at_end = b == s.len() || s[b..].starts_with('\n');
    let bare_marker = rest == ">" && at_end;
    let spaced;
    let prefix = if bare_marker {
        spaced = format!("{before} ");
        &spaced
    } else if before.len() == rest.len() {
        "> "
    } else {
        &before[..before.len() - rest.len()]
    };
    let empty = bare_marker || rest.trim().is_empty() && at_end;
    if empty && !soft {
        let previous = without_gap(&s[..line], prefix);
        let from = units(previous);
        let body = if prefix.len() > 2 {
            // Keep an empty parent quotation line between a
            // nested paragraph and the text that follows it.
            let parent = &prefix[..prefix.len() - 2];
            if !previous.is_empty() && without_gap(previous, parent) == previous {
                let insertion = format!("{}\n{parent}", parent.trim_end());
                return apply(s, from, end, "insert", &insertion);
            }
            parent
        } else if line > 0 {
            "\n"
        } else {
            ""
        };
        return apply(s, from, end, "insert", body);
    }
    let separator = if soft {
        format!("\n{prefix}")
    } else {
        format!("\n{}\n{prefix}", prefix.trim_end())
    };
    apply(s, start, end, "insert", &separator)
}

/// A forward join from prose takes the first quoted paragraph, including
/// its soft breaks. Only a complete marker line ends that paragraph.
pub(crate) fn take_first(s: &str) -> Option<String> {
    if s.ends_with('\n') || super::alert::header(s.lines().next()?) {
        return None;
    }
    let mut body = String::new();
    let mut rest = s;
    loop {
        let (line, tail) = rest.split_once('\n').unwrap_or((rest, ""));
        if matches!(line, ">" | "> ") {
            if body.is_empty() || !tail.starts_with("> ") {
                return None;
            }
            return Some(format!("{body}\n\n{tail}"));
        }
        let inner = line.strip_prefix("> ")?;
        // Do not flatten a list (or its continuation) into preceding prose.
        if inner.starts_with("> ")
            || inner == ">"
            || inner.trim().is_empty()
            || super::list_prefix(inner).is_some()
        {
            return None;
        }
        if !body.is_empty() {
            body.push('\n');
        }
        body.push_str(inner);
        if tail.is_empty() {
            return Some(body);
        }
        rest = tail;
    }
}

/// At the start of a subsequent paragraph, join the text and retain the
/// quote. At the first paragraph remove just one level of quotation.
pub(crate) fn backspace(s: &str, at: usize) -> Option<Edit> {
    let b = byte(s, at)?;
    let start = s[..b].rfind('\n').map_or(0, |i| i + 1);
    let row = s[start..].split('\n').next()?;
    if let Some((quote, marker)) = heading(row)
        && b == start + quote.len() + marker.len()
    {
        if start == 0 {
            return Some(super::caret(s[2..].to_owned(), at - 2));
        }
        return apply(s, at - marker.len(), at, "insert", "").ok();
    }
    let prefix = &s[start..b];
    let rest = prefix.trim_start_matches("> ");
    if prefix.is_empty() || !matches!(rest, "" | ">") {
        return None;
    }
    // The marker on a soft continuation belongs to this paragraph.
    // Leave the next quoted paragraph and its contents intact.
    if start == 0
        && prefix == "> "
        && heading(row).is_none()
        && let Some(plain) = take_first(s)
    {
        return Some(super::caret(plain, 0));
    }
    let previous = without_gap(&s[..start], prefix);
    if let Some(prev) = previous.strip_suffix('\n')
        && prev.rsplit('\n').next()?.starts_with(prefix)
    {
        return apply(s, units(prev), at, "insert", "").ok();
    }
    let width = if rest == ">" { 1 } else { 2 };
    apply(s, at - width, at, "insert", "").ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pasted_lines_inherit_only_the_quote_depth_of_the_caret() {
        let s = "> Start\n> > 🌱AB\n> End";
        let a = units("> Start\n> > 🌱");
        assert_eq!(
            paste(s, a, a + 1, "\n甲\n\n乙\n").as_deref(),
            Some("甲\n> >\n> > 乙")
        );
        assert_eq!(paste(">", 1, 1, "a\nb").as_deref(), Some(" a\n> b"));
        assert_eq!(paste("> ", 2, 2, "> A\n> B").as_deref(), Some("> A\n> > B"));
        for (start, end) in [(a - 1, a), (a, a - 2), (a, a + 3), (1, 2)] {
            assert!(paste(s, start, end, "a\nb").is_none());
        }
        for text in ["", "\n\n", "a", "a\r\nb"] {
            assert!(paste(s, a, a, text).is_none());
        }
    }

    #[test]
    fn quoted_headings_copy_the_level_only_for_a_split() {
        for soft in [false, true] {
            let s = "> > ### 晨🌕晚";
            let edit = enter(s, 11, 11, soft).unwrap();
            assert_eq!(edit.text, "> > ### 晨🌕\n> >\n> > ### 晚");
            assert_eq!(edit.start, units(&edit.text) - 1);
            assert_eq!(key(s, soft), format!("{s}\n> >\n> > "));
            assert_eq!(
                enter("> # 甲乙丙", 5, 6, soft).unwrap().text,
                "> # 甲\n>\n> # 丙"
            );
            assert_eq!(enter("> # 甲", 4, 4, soft).unwrap().text, "> \n>\n> # 甲");
            assert!(enter(s, 10, 10, soft).is_err());
        }
        for literal in ["> #无空格", "> ####### 文", "> 文字 ### 题"] {
            assert_eq!(key(literal, true), format!("{literal}\n> "));
        }
    }

    #[test]
    fn quoted_heading_backspace_uses_the_outer_boundary_first() {
        assert_eq!(
            backspace("> ### 第一日", 6),
            Some(super::super::caret("### 第一日".into(), 4))
        );
        assert_eq!(
            backspace("> 甲\n>\n> ### 乙", 12),
            Some(super::super::caret("> 甲\n>\n> 乙".into(), 8))
        );
        assert!(backspace("> ### 乙", 4).is_none());
    }
    fn key(text: &str, soft: bool) -> String {
        let e = enter(text, units(text), units(text), soft).unwrap();
        assert_eq!((e.start, e.end), (units(&e.text), units(&e.text)));
        e.text
    }
    #[test]
    fn typed_alerts_retain_their_spelling_through_breaks_and_joins() {
        for header in [
            "> [!NOTE]",
            "> [!tip]",
            "> [!IMPORTANT]",
            "> [!Warning]",
            "> [!CAUTION]",
        ] {
            let body = key(header, false);
            assert_eq!(body, format!("{header}\n>\n> "));
            assert_eq!(key(&body, false), format!("{header}\n\n"));
            let text = format!("{body}🌱原文");
            let merged = backspace(&text, units(&body)).unwrap();
            assert_eq!(merged.text, format!("{header}🌱原文"));
            assert_eq!((merged.start, merged.end), (units(header), units(header)));
            assert!(take_first(header).is_none());
            assert!(take_first(&text).is_none());
        }
        assert_eq!(take_first("> [!example]").unwrap(), "[!example]");
    }

    #[test]
    fn only_the_first_quoted_paragraph_moves_into_preceding_prose() {
        assert_eq!(
            take_first("> 🌜 2 >\n> 说明\n>\n> 后段").unwrap(),
            "🌜 2 >\n说明\n\n> 后段"
        );
        assert_eq!(
            take_first("> <https://example.org>").unwrap(),
            "<https://example.org>"
        );
        assert_eq!(
            take_first("> 晨\n> \n> 午\n>\n> 夜").unwrap(),
            "晨\n\n> 午\n>\n> 夜"
        );
        for input in [
            "> > 子",
            "> - 甲\n> - 乙",
            "> 甲\n> 3. 乙",
            "> 甲\n> > 子",
            ">",
            "> 甲\n>",
            "> 甲\n正文",
            "> 甲\n",
            "正文",
        ] {
            assert!(take_first(input).is_none());
        }
    }

    #[test]
    fn first_backspace_unquotes_soft_lines_through_one_paragraph() {
        for (src, expected) in [
            (
                "> North **bank**\n> moss\n>\n> South bank",
                "North **bank**\nmoss\n\n> South bank",
            ),
            ("> 🌙\n> 中文\n> 晨光", "🌙\n中文\n晨光"),
            ("> 🌙\n> \n> $x$\n> 第二行", "🌙\n\n> $x$\n> 第二行"),
            (
                "> <https://example.org>\n> 2 >\n>\n> 夜",
                "<https://example.org>\n2 >\n\n> 夜",
            ),
        ] {
            let edit = backspace(src, 2).unwrap();
            assert_eq!(edit, super::super::caret(expected.into(), 0), "{src}");
        }
        assert_eq!(
            backspace("> > 🌙\n> > 中文", 4).unwrap().text,
            "> 🌙\n> > 中文"
        );
        assert_eq!(backspace("> \n> 晨", 2).unwrap().text, "\n> 晨");
    }

    #[test]
    fn backspace_only_consumes_the_boundary() {
        for boundary in ["\n>\n> ", "\n> \n> ", "\n> "] {
            let left = format!("> 🌜原文{boundary}");
            let edit = backspace(&format!("{left}**后续**\n> 收尾"), units(&left)).unwrap();
            assert_eq!(edit.text, "> 🌜原文**后续**\n> 收尾");
            assert_eq!((edit.start, edit.end), (6, 6));
        }
        assert_eq!(backspace("> > 深", 4).unwrap().text, "> 深");
        assert_eq!(backspace("> 甲", 2).unwrap().text, "甲");
        assert!(backspace("> 🌜", 3).is_none());
        assert!(backspace("> 甲", 3).is_none());
        let nested = "> > 月\n> > \n> > ";
        let edit = backspace(&format!("{nested}光"), units(nested)).unwrap();
        assert_eq!(edit.text, "> > 月光");
        let literal = "> 月 > \n> ";
        let edit = backspace(&format!("{literal}光"), units(literal)).unwrap();
        assert_eq!(edit.text, "> 月 > 光");
    }
    #[test]
    fn trailing_angle_brackets_are_not_paragraph_separators() {
        for body in ["> 🌜 2 >", "> <https://example.org>", "> **字** >"] {
            let next = key(body, true);
            assert_eq!(key(&next, false), format!("{body}\n\n"));
            let joined = backspace(&format!("{next}乙"), units(&next)).unwrap();
            assert_eq!(joined.text, format!("{body}乙"));
            assert_eq!(joined.start, units(body));
        }
        assert_eq!(key("> > 结束 > >\n> > ", false), "> > 结束 > >\n>\n> ");
    }
    #[test]
    fn step_out_of_nested_quotes_one_paragraph_at_a_time() {
        let parent = "> abc\n>\n";
        let first = format!("{parent}> > 深🌜");
        let inside = key(&first, false);
        assert_eq!(inside, format!("{first}\n> >\n> > "));
        let outside = key(&inside, false);
        assert_eq!(outside, format!("{first}\n>\n> "));
        assert_eq!(key(&outside, false), format!("{first}\n\n"));
        assert_eq!(key("> > > 层\n> > >\n> > > ", false), "> > > 层\n> >\n> > ");
        assert_eq!(key("> > ", false), "> ");
        assert_eq!(key("> >", false), "> ");
        assert_eq!(backspace("> >", 3).unwrap().text, "> ");
        assert_eq!(key("> abc\n>\n> > ", false), "> abc\n>\n> ");
    }
    #[test]
    fn quoted_paragraph_and_empty_exit() {
        let next = key("> 光🪐与影", false);
        assert_eq!(next, "> 光🪐与影\n>\n> ");
        assert_eq!(key(&next, false), "> 光🪐与影\n\n");
        assert_eq!(key("> ", false), "");
        assert_eq!(key("> > 甲\n> >\n> > ", false), "> > 甲\n>\n> ");
        assert_eq!(key("> 1. 项", false), "> 1. 项\n> 2. ");
    }
    #[test]
    fn soft_return_and_mid_sentence_preserve_suffix() {
        assert_eq!(key("> 光", true), "> 光\n> ");
        let e = enter("> 🪐甲乙", 5, 5, false).unwrap();
        assert_eq!(e.text, "> 🪐甲\n>\n> 乙");
        assert_eq!(e.start, 10);
        assert!(enter("> 🪐甲", 3, 3, false).is_err());
    }
}
