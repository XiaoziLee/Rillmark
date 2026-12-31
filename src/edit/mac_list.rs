//! Backspace in a list passes through an indented paragraph before joining.
//! Offsets are supplied in UTF-16 and validated against the actual source.
mod paste;
use super::{Edit, apply, byte, lines, list_prefix, units};
pub(crate) use paste::paste;

// An empty unordered parent can share its physical line with the
// first child. Following siblings use spaces in place of the parent.
fn compact_child(line: &str) -> Option<(usize, String)> {
    if !matches!(
        line.as_bytes(),
        [b'-' | b'+' | b'*', b' ', b'-' | b'+' | b'*', b' ', ..]
    ) {
        return None;
    }
    let (size, next) = list_prefix(&line[2..])?;
    Some((2 + size, format!("  {next}")))
}

fn marker_column(line: &str) -> usize {
    if compact_child(line).is_some() {
        2
    } else {
        line.len() - line.trim_start_matches(' ').len()
    }
}

fn indent(line: &str) -> Option<usize> {
    if compact_child(line).is_some() {
        return Some(4);
    }
    let n = list_prefix(line)?.0;
    let prefix = &line[..n];
    Some(if prefix.ends_with("] ") { n - 4 } else { n })
}

// Closing a nested list can leave a paragraph at an earlier indentation.
// Walk only its own subtree. An indented orphan, a tab, a second blank
// line or an intervening paragraph at the margin cannot supply a parent.
fn after_children(mut previous: &str, width: usize) -> Option<(usize, &str)> {
    if width < 2 {
        return None;
    }
    let mut child = false;
    loop {
        let start = previous.rfind('\n').map_or(0, |i| i + 1);
        let line = &previous[start..];
        let body = line.trim_start_matches(' ');
        let pad = line.len() - body.len();
        if body.starts_with('\t') {
            return None;
        }
        if pad < width {
            if width == 2 && compact_child(line).is_some() {
                return Some((start, &line[..2]));
            }
            return (child && indent(line)? == width).then_some((start, line));
        }
        if pad == width && list_prefix(line).is_some() {
            child = true;
        }
        previous = &previous[..start.checked_sub(1)?];
        previous = previous.strip_suffix('\n').unwrap_or(previous);
    }
}

// Resolve a soft line or a second paragraph to its actual marker. Do not
// count a task checkbox as indentation or guess across unrelated prose.
fn parent(previous: &str) -> Option<&str> {
    parent_at(previous)
        .or_else(|| {
            let (_, line) = previous.rsplit_once('\n')?;
            let width = line.len() - line.trim_start_matches(' ').len();
            after_children(previous, width)
        })
        .map(|(_, item)| item)
}

fn parent_at(mut previous: &str) -> Option<(usize, &str)> {
    let mut padding = None;
    loop {
        let start = previous.rfind('\n').map_or(0, |n| n + 1);
        let line = &previous[start..];
        if let Some(width) = indent(line) {
            return padding.is_none_or(|n| n == width).then_some((start, line));
        }
        let n = line.len() - line.trim_start_matches(' ').len();
        if n == 0 || padding.is_some_and(|p| p != n) {
            return None;
        }
        padding = Some(n);
        previous = &previous[..start.checked_sub(1)?];
        previous = previous.strip_suffix('\n').unwrap_or(previous);
    }
}

// An indented "2026. Report" can be ordinary text under the previous
// item. Only a real item marker may be discarded on a forward join.
// Consult the same block parser as the reader for this ambiguous case.
fn literal_number_owner(s: &str, start: usize) -> Option<(usize, &str)> {
    use pulldown_cmark::{Event, Parser, Tag};
    if start == 0 || s.len() > 32 * 1024 || !s[start..].starts_with(' ') {
        return None;
    }
    let line = s[start..].split('\n').next()?;
    let body = line.trim_start_matches(' ');
    let pad = line.len() - body.len();
    let n = body.bytes().take_while(u8::is_ascii_digit).count();
    if !(1..=9).contains(&n)
        || body[..n].parse::<u32>().ok()? == 1
        || !matches!(body[n..].get(..2), Some(". " | ") "))
    {
        return None;
    }
    let marker = start + pad;
    let mut parent = None;
    for (event, range) in Parser::new(s).into_offset_iter() {
        if !range.contains(&marker) {
            continue;
        }
        match event {
            Event::Start(Tag::Item) => {
                if range.start >= start {
                    return None;
                }
                parent = Some(s[..range.start].rfind('\n').map_or(0, |i| i + 1));
            }
            Event::Text(_) => {
                let index = parent?;
                let item = s[index..].split('\n').next()?;
                return (indent(item)? == pad).then_some((index, item));
            }
            _ => {}
        }
    }
    None
}

// A continuation created with Shift-Return shares its checkbox and list
// depth with its marker line. Both source positions here are byte offsets.
pub(super) fn item_start(s: &str, at: usize) -> Option<usize> {
    let first = s[..at].rfind('\n').map_or(0, |n| n + 1);
    let line = s[first..].split('\n').next()?;
    if let Some((owner, _)) = literal_number_owner(s, first) {
        return Some(owner);
    }
    if list_prefix(line).is_some() {
        return Some(first);
    }
    let padding = line.len() - line.trim_start_matches(' ').len();
    let previous = s[..first].trim_end_matches('\n');
    if padding == 0 || first - previous.len() > 2 {
        return None;
    }
    if let Some((start, _)) = after_children(previous, padding) {
        return Some(start);
    }
    let (start, item) = parent_at(previous)?;
    (indent(item)? == padding).then_some(start)
}

// A compact first child shares its marker line with an empty parent.
// Its checkbox belongs to its own continuation, never to the parent's.
pub(super) fn task_owner(s: &str, at: usize) -> Option<usize> {
    let owner = item_start(s, at)?;
    let line = s[owner..].split('\n').next()?;
    if compact_child(line).is_some() {
        let first = s[..at].rfind('\n').map_or(0, |n| n + 1);
        if first > owner && !s[first..].starts_with("    ") {
            return None;
        }
    }
    Some(owner)
}

fn owner(previous: &str) -> Option<usize> {
    indent(parent(previous)?)
}

fn ordinal(line: &str) -> Option<(usize, u32, char)> {
    let body = line.trim_start_matches(' ');
    let n = body.bytes().take_while(u8::is_ascii_digit).count();
    if !(1..=9).contains(&n) || n > 1 && body.starts_with('0') {
        return None;
    }
    let sep = body[n..].chars().next()?;
    if !matches!(sep, '.' | ')') || !body[n + 1..].starts_with(' ') {
        return None;
    }
    Some((line.len() - body.len(), body[..n].parse().ok()?, sep))
}

// Only shift an existing consecutive sequence at the same indentation.
// A child list has its own numbering. An explicit restart, changed delimiter
// or repeated "1." ends the sequence and leaves the rest byte-for-byte intact.
fn shift_siblings(tail: &str, item: &str, delta: i32) -> String {
    let Some((pad, mut last, sep)) = ordinal(item) else {
        return tail.to_owned();
    };
    let mut out = String::with_capacity(tail.len());
    let mut keep = 0;
    // Shift the content column of the whole item. When 9 becomes 10,
    // a child marker left in its old column can become a sibling.
    // Change only the owner's padding, retaining all deeper indentation.
    let mut align = last.checked_add_signed(delta).and_then(|new| {
        let old_width = pad + last.to_string().len() + 2;
        let new_width = pad + new.to_string().len() + 2;
        (old_width != new_width).then_some((old_width, new_width))
    });
    for (at, _) in tail.match_indices('\n') {
        let row = tail[at + 1..].split('\n').next().unwrap_or_default();
        let spaces = row.len() - row.trim_start_matches(' ').len();
        if row.is_empty() || spaces > pad {
            if let Some((before, after)) = align
                && spaces >= before
                && !row[spaces..].trim().is_empty()
            {
                out.push_str(&tail[keep..at + 1]);
                out.push_str(&" ".repeat(after));
                keep = at + 1 + before;
            }
            continue;
        }
        let Some((spaces, number, mark)) = ordinal(row) else {
            break;
        };
        if (spaces, number, mark) != (pad, last + 1, sep) {
            break;
        }
        let Some(new) = number
            .checked_add_signed(delta)
            .filter(|n| *n <= 999_999_999)
        else {
            break;
        };
        let begin = at + 1 + pad;
        out.push_str(&tail[keep..begin]);
        out.push_str(&new.to_string());
        let digits = number.to_string().len();
        let shifted = new.to_string().len();
        align = (digits != shifted).then_some((pad + digits + 2, pad + shifted + 2));
        keep = begin + digits;
        last = number;
    }
    out.push_str(&tail[keep..]);
    out
}

pub(crate) fn line_break(s: &str, start: usize, end: usize, soft: bool) -> Option<Edit> {
    let (a, b) = (byte(s, start)?, byte(s, end)?);
    let begin = s[..a].rfind('\n').map_or(0, |i| i + 1);
    let stop = s[a..].find('\n').map_or(s.len(), |i| i + a);
    if a > b || b > stop {
        return None;
    }
    let line = &s[begin..stop];
    if line.starts_with("  ") && begin > 0 {
        let pad = line.len() - line.trim_start_matches(' ').len();
        let previous = s[..begin].trim_end_matches('\n');
        let gap = begin - previous.len();
        let blank_item =
            !soft && a == stop && list_prefix(line).is_some_and(|(n, _)| n == line.len());
        let note = gap == 2 && a >= begin + pad && list_prefix(line).is_none();
        if gap <= 2
            && (blank_item || note)
            && let Some((_, parent)) = after_children(previous, pad)
        {
            if blank_item {
                return apply(
                    s,
                    units(previous),
                    end,
                    "insert",
                    &format!("\n\n{}", &line[..pad]),
                )
                .ok();
            }
            if !soft && line.len() == pad {
                let next = list_prefix(parent)?.1;
                let tail = shift_siblings(&s[stop..], parent, 1);
                return Some(super::caret(
                    format!("{previous}\n{next}{tail}"),
                    units(previous) + 1 + units(&next),
                ));
            }
            let gap = if soft { "\n" } else { "\n\n" };
            return apply(s, start, end, "insert", &format!("{gap}{}", &line[..pad])).ok();
        }
    }
    if let Some((n, next)) = compact_child(line) {
        if a < begin + n {
            return None;
        }
        if !soft && line.len() == n {
            return apply(s, start - n + 2, end, "insert", "").ok();
        }
        // A lone bullet inside the child is text on Return. Escape just
        // that literal to prevent a rule or a third level after reopening.
        let escaped = a == stop && matches!(&line[n..], "*" | "-" | "+");
        let mut value = if escaped {
            format!("\\{}", &line[n..])
        } else {
            String::new()
        };
        value.push('\n');
        value.push_str(if soft { "    " } else { &next });
        return apply(s, start - usize::from(escaped), end, "insert", &value).ok();
    }
    let (width, next, item) = if let Some((_, item)) = literal_number_owner(s, begin) {
        let width = indent(item)?;
        if a < begin + width {
            return None;
        }
        (width, list_prefix(item)?.1, item)
    } else if let Some((n, next)) = list_prefix(line) {
        if a < begin + n || !soft && (ordinal(line).is_none() || line[n..].trim().is_empty()) {
            return None;
        }
        (indent(line)?, next, line)
    } else {
        let previous = s[..begin].trim_end_matches('\n');
        let item = parent(previous)?;
        let width = indent(item)?;
        if begin - previous.len() > 2 || a < begin + width || !line.starts_with(&" ".repeat(width))
        {
            return None;
        }
        (
            width,
            compact_child(item).or_else(|| list_prefix(item))?.1,
            item,
        )
    };
    if soft {
        return apply(s, start, end, "insert", &format!("\n{}", " ".repeat(width))).ok();
    }
    let tail = shift_siblings(&s[stop..], item, 1);
    Some(super::caret(
        format!("{}\n{next}{}{tail}", &s[..a], &s[b..stop]),
        start + 1 + units(&next),
    ))
}

/// Return commits a list's displayed origin after its first item was
/// absorbed by the preceding block. Ordinary typing keeps the literal
/// digits. Move continuation columns along with their owning marker.
pub(crate) fn break_at_origin(s: &str, start: usize, end: usize, origin: usize) -> Option<Edit> {
    let (a, b) = (byte(s, start)?, byte(s, end)?);
    let (0, _, delimiter) = ordinal(s)? else {
        return None;
    };
    if a > b || origin > 999_999_999 {
        return None;
    }
    let mut text = String::with_capacity(s.len());
    let (mut at, mut number, mut widths, mut caret) = (0, origin, None, None);
    for line in s.split('\n') {
        if at > 0 {
            text.push('\n');
        }
        if line.is_empty() {
            // Keep a loose separator exactly as it was.
        } else if line.starts_with(' ') {
            let (old, new) = widths?;
            let rest = line.strip_prefix(&" ".repeat(old))?;
            text.push_str(&" ".repeat(new));
            text.push_str(rest);
        } else {
            let (0, old, mark) = ordinal(line)? else {
                return None;
            };
            // Leave one number available for the new sibling.
            if mark != delimiter || number >= 999_999_999 {
                return None;
            }
            let digits = number.to_string();
            let n = old.to_string().len();
            if at <= a && b <= at + line.len() {
                if a < at + list_prefix(line)?.0 {
                    return None;
                }
                caret = Some(units(&text) + digits.len() + units(&line[n..a - at]));
            }
            widths = Some((n + 2, digits.len() + 2));
            text.push_str(&digits);
            text.push_str(&line[n..]);
            number += 1;
        }
        at += line.len() + 1;
    }
    let pos = caret?;
    line_break(&text, pos, pos + (end - start), false)
}

// A subtree or continuation needs a separate decision about its owner.
fn flat_first(s: &str) -> Option<(&str, &str, &str)> {
    let first = s.split('\n').next()?;
    let (n, _) = list_prefix(first)?;
    if first.starts_with([' ', '\t']) || n == first.len() {
        return None;
    }
    let body = &first[n..];
    let tail = &s[first.len()..];
    if tail.is_empty() {
        return Some((first, body, tail));
    }
    let next = tail
        .strip_prefix("\n\n")
        .or_else(|| tail.strip_prefix('\n'))?;
    if next.starts_with([' ', '\t', '\n']) || list_prefix(next.lines().next()?).is_none() {
        return None;
    }
    Some((first, body, tail))
}

/// Replace only through the first item's text. Keep the original source
/// numbers and line endings of all siblings, including those off screen.
pub(crate) fn take_first(s: &str) -> Option<String> {
    let (first, body, tail) = flat_first(s)?;
    if compact_child(first).is_some() || body.trim().is_empty() {
        return None;
    }
    let tight = !tail.is_empty() && !tail.starts_with("\n\n");
    Some(if tight {
        format!("{body}\n")
    } else {
        body.to_owned()
    })
}

// Forward Delete is asymmetric with Backspace. It joins the next visible
// line immediately and leaves the caret where the two texts meet.
pub(crate) fn delete_next(s: &str, at: usize) -> Option<Edit> {
    let a = byte(s, at)?;
    let left = &s[..a];
    let begin = left.rfind('\n').map_or(0, |i| i + 1);
    if a == begin + 2 && compact_child(s[begin..].split('\n').next()?).is_some() {
        return apply(s, at, at + 2, "insert", "").ok();
    }
    let owner = parent(left)?;
    let after = s[a..].strip_prefix('\n')?;
    let rest = after.strip_prefix('\n').unwrap_or(after);
    let next = rest.split('\n').next()?;
    let tail = &rest[next.len()..];
    let (n, suffix) = if let Some((_, item)) = literal_number_owner(s, s.len() - rest.len()) {
        (indent(item)?, tail.to_owned())
    } else if let Some((n, _)) = list_prefix(next) {
        // Across levels the remaining sequence retains its own starting
        // number. Only same-depth neighbours close the numbering gap.
        let chain = matches!((ordinal(owner), ordinal(next)),
            (Some((left_pad, first, a)), Some((right_pad, second, b)))
                if left_pad == right_pad && a == b && first + 1 == second);
        let tail = if chain {
            shift_siblings(tail, next, -1)
        } else if let Some((pad, number, _)) = tail.strip_prefix('\n').and_then(ordinal)
            && number != 1
            && pad == marker_column(next)
            && indent(owner) == Some(pad)
        {
            // The first child was pulled into its parent. Its successor
            // now needs a paragraph break to remain an ordered child.
            format!("\n{tail}")
        } else {
            tail.to_owned()
        };
        (n, tail)
    } else {
        // A loose paragraph may return from a child to its parent.
        // Join precisely the indentation that Backspace would remove.
        let pad = next.len() - next.trim_start_matches(' ').len();
        let n = if after.starts_with('\n') && after_children(left, pad).is_some() {
            pad
        } else {
            let width = indent(owner)?;
            if pad < width {
                return None;
            }
            width
        };
        (n, tail.to_owned())
    };
    Some(super::caret(format!("{left}{}{suffix}", &next[n..]), at))
}

pub(crate) fn backspace(s: &str, at: usize) -> Option<Edit> {
    let b = byte(s, at)?;
    let start = s[..b].rfind('\n').map_or(0, |i| i + 1);
    let end = s[b..].find('\n').map_or(s.len(), |i| b + i);
    let prefix = &s[start..b];
    let prev = s[..start].trim_end_matches('\n');
    if !prefix.is_empty() && prefix.bytes().all(|c| c == b' ') {
        // A second Backspace joins a continuation to its preceding line.
        let gap = start - prev.len();
        if !(1..=2).contains(&gap)
            || owner(prev) != Some(prefix.len())
                && !(gap == 2 && after_children(prev, prefix.len()).is_some())
                && literal_number_owner(s, start).is_none()
        {
            return None;
        }
        return apply(s, units(prev), at, "insert", "").ok();
    }
    if compact_child(&s[start..end]).is_some_and(|(n, _)| n == prefix.len()) {
        let parent = at - prefix.len() + 2;
        return apply(s, parent, parent + 2, "insert", "").ok();
    }
    if list_prefix(&s[start..end])?.0 != prefix.len() {
        return None;
    }
    if prefix.starts_with(' ') {
        // On a fresh sibling, Backspace removes only its marker. Stay
        // with the preceding child, one paragraph deeper than Return.
        let pad = prefix.len() - prefix.trim_start_matches(' ').len();
        if b == end
            && start - prev.len() <= 2
            && let Some(item) = parent(prev)
            && marker_column(item) == pad
            && after_children(prev, pad).is_some()
        {
            let width = indent(item)?;
            let rest = shift_siblings(&s[end..], prefix, -1);
            return Some(super::caret(
                format!("{prev}\n\n{}{rest}", " ".repeat(width)),
                units(prev) + 2 + width,
            ));
        }
        return lines::nest(s, b, b, true).ok();
    }
    let mut replacement = String::new();
    if !prev.is_empty() {
        if start - prev.len() == 1 {
            replacement.push('\n');
        }
        if end > b {
            replacement.push_str(&" ".repeat(owner(prev)?));
        }
    }
    let mut text = String::from(&s[..start]);
    text.push_str(&replacement);
    let pos = units(&text);
    text.push_str(&s[b..end]);
    if end > b && end < s.len() && !s[end..].starts_with("\n\n") {
        text.push('\n');
    }
    text.push_str(&s[end..]);
    Some(Edit {
        text,
        start: pos,
        end: pos,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_children_keep_their_marker_and_utf16_positions() {
        for (input, next) in [
            ("* * 甲🌙", "  * "),
            ("- * 甲🌙", "  * "),
            ("+ - 甲🌙", "  - "),
            ("- - [x] 甲🌙", "  - [ ] "),
        ] {
            let before = format!("- 上游🌿\n{input}");
            let at = units(&before);
            let edit = line_break(&before, at, at, false).unwrap();
            assert_eq!(edit.text, format!("{before}\n{next}"));
            assert_eq!(edit.start, units(&edit.text));
            assert_eq!(edit.start, edit.end);
            assert!(line_break(&before, at - 1, at, false).is_none());
            let soft = line_break(&before, at, at, true).unwrap();
            assert_eq!(soft.text, format!("{before}\n    "));
            assert_eq!(backspace(&soft.text, soft.start).unwrap().text, before);
            let continued = format!("{}说明", soft.text);
            let end = units(&continued);
            let edit = line_break(&continued, end, end, false).unwrap();
            assert_eq!(edit.text, format!("{continued}\n{next}"));
        }
        let edit = line_break("- * 甲乙丙", 5, 6, false).unwrap();
        assert_eq!(edit, super::super::caret("- * 甲\n  * 丙".into(), 10));
        assert_eq!(line_break("* * ", 4, 4, false).unwrap().text, "* ");
        assert_eq!(backspace("- * ", 4).unwrap().text, "- ");
        assert_eq!(
            backspace("- * 文字", 4).unwrap(),
            delete_next("- * 文字", 2).unwrap()
        );
        assert_eq!(backspace("- * 文字", 4).unwrap().text, "- 文字");
        assert!(line_break("- * 文字", 3, 3, false).is_none());
    }

    #[test]
    fn returning_from_a_child_visits_parent_prose_before_a_sibling() {
        for (first, blank, prefix, next) in [
            ("- 父🌙\n  - 子", "  - ", "  ", "- "),
            ("* * 子", "  * ", "  ", "* "),
            ("- * 甲\n  * 乙", "  * ", "  ", "- "),
            ("9. 父\n   2. 子", "   3. ", "   ", "10. "),
            ("10) 父\n    1) 子", "    2) ", "    ", "11) "),
            ("- [x] 父\n\n  - [x] 子", "  - [ ] ", "  ", "- [ ] "),
            ("- 甲\n  - 乙\n    - 丙", "    - ", "    ", "  - "),
        ] {
            let source = format!("{first}\n{blank}");
            let at = units(&source);
            let note = line_break(&source, at, at, false).unwrap();
            assert_eq!(note.text, format!("{first}\n\n{prefix}"));
            assert_eq!(
                (note.start, note.end),
                (units(&note.text), units(&note.text))
            );
            let sibling = line_break(&note.text, note.start, note.end, false).unwrap();
            assert_eq!(sibling.text, format!("{first}\n{next}"));
            assert_eq!(sibling.start, units(&sibling.text));
            assert_eq!(
                backspace(&note.text, note.end).unwrap(),
                super::super::caret(first.into(), units(first))
            );
            let full = format!("{}说明🌱", note.text);
            let end = units(&full);
            assert_eq!(
                line_break(&full, end, end, false).unwrap().text,
                format!("{full}\n\n{prefix}")
            );
            assert_eq!(
                line_break(&full, end, end, true).unwrap().text,
                format!("{full}\n{prefix}")
            );
            assert!(line_break(&full, end - 1, end, false).is_none());
        }
    }

    #[test]
    fn backspace_on_a_new_child_opens_a_paragraph_of_the_previous_child() {
        for (text, marker, n) in [
            ("- 父\n  - 子🌙", "  - ", 4),
            ("- + 子", "  + ", 4),
            ("- [ ] 父\n  - [x] 子", "  - [ ] ", 4),
            ("10. 父\n    9. 子", "    10. ", 7),
            ("- 父\n  - 子\n    - 孙", "    - ", 6),
            ("- 父\n  - 子\n    续行", "  - ", 4),
        ] {
            let source = format!("{text}\n{marker}");
            let e = backspace(&source, units(&source)).unwrap();
            assert_eq!(e.text, format!("{text}\n\n{}", " ".repeat(n)));
            assert_eq!(e.start, units(&e.text));
            assert_eq!(backspace(&e.text, e.end).unwrap().text, text);
        }
        let part = "1. 父\n   1. 子\n   2. ";
        let input = format!("{part}\n   3. 甲\n   4. 乙\n2. 丙");
        assert_eq!(
            backspace(&input, units(part)).unwrap().text,
            "1. 父\n   1. 子\n\n      \n   2. 甲\n   3. 乙\n2. 丙"
        );
        let item = "- 父\n  - 子\n  - ";
        assert_eq!(
            backspace(&format!("{item}后"), units(item)).unwrap().text,
            "- 父\n  - 子\n- 后"
        );
    }

    #[test]
    fn parent_note_respects_restart_and_item_boundaries() {
        let before = "9. 父🌙\n   1. 子\n\n   ";
        let text = format!("{before}\n10. 续\n11. 后\n17. 另起");
        let pos = units(before);
        let e = line_break(&text, pos, pos, false).unwrap();
        assert_eq!(e.text, "9. 父🌙\n   1. 子\n10. \n11. 续\n12. 后\n17. 另起");
        assert_eq!(e.start, units("9. 父🌙\n   1. 子\n10. "));
        for input in [
            "正文\n  - 子\n  - ",
            "- 父\n  - 子\n\n\n  - ",
            "- 父\n  - 子\n备注\n  - ",
            "- 父\n   - 子\n   - ",
            "- 父\n  - ",
            "- 父\n  - 子\n  - 文本",
        ] {
            let end = units(input);
            assert!(line_break(input, end, end, false).is_none(), "{input}");
        }
    }

    #[test]
    fn tasks_in_parent_notes_skip_intervening_children() {
        for gap in ["\n\n  说明", "\n\n  说明\n  续行🌙", "\n\n  甲\n\n  乙"] {
            let prefix = format!("- [ ] 父\n  - [x] 子\n  - [ ] 子{gap}");
            let text = format!("{prefix}\n- [ ] 后");
            let at = units(&prefix);
            let e = apply(&text, at, at, "toggleTasks", "mac").unwrap();
            assert_eq!(e.text, text.replace("[ ] 父", "[x] 父"));
            assert_eq!((e.start, e.end), (at, at));
            let e = apply(&text, at, units(&text), "toggleTasks", "mac").unwrap();
            assert_eq!(
                e.text,
                text.replace("[ ] 父", "[x] 父").replace("[ ] 后", "[x] 后")
            );
        }
        let compact = "- * [x] 子\n    续写";
        let end = units(compact);
        let edit = apply(compact, end, end, "toggleTasks", "mac").unwrap();
        assert_eq!(edit.text, "- * [ ] 子\n    续写");
        for text in ["- 父\n  - [x] 子\n\n  说明", "- * [x] 子\n\n  说明"] {
            let at = units(text);
            assert!(apply(text, at, at, "toggleTasks", "mac").is_err());
        }
    }

    #[test]
    fn literal_child_marker_reopens_as_text_and_existing_rule_stays_a_rule() {
        for mark in ["*", "-", "+"] {
            let line = format!("{mark} {mark} {mark}");
            let edit = line_break(&line, 5, 5, false).unwrap();
            assert_eq!(edit.text, format!("{mark} {mark} \\{mark}\n  {mark} "));
            assert_eq!(edit.start, units(&edit.text));
            let blocks = crate::markup::render(&format!("{}After", edit.text), false);
            assert_eq!(blocks.len(), 1);
            assert_eq!(blocks[0].kind, "list");
            assert_eq!(blocks[0].html.matches("<li>").count(), 3);
            assert!(blocks[0].html.contains(&format!("<li>{mark}</li>")));
            assert!(blocks[0].html.contains("<li>After</li>"));
            if mark != "+" {
                assert_eq!(crate::markup::render(&line, false)[0].kind, "rule");
            }
        }
    }

    #[test]
    fn task_shortcut_targets_the_owner_of_a_soft_line_without_moving_the_caret() {
        let s = "- [ ] 同名🌙\n  续行\n- [ ] 同名🌙\n  续行\n  末行\n- [x] 结尾";
        let pos = units(&s[..s.find("末行").unwrap()]);
        let e = apply(s, pos, pos + 1, "toggleTasks", "mac").unwrap();
        assert_eq!(
            e.text,
            "- [ ] 同名🌙\n  续行\n- [x] 同名🌙\n  续行\n  末行\n- [x] 结尾"
        );
        assert_eq!((e.start, e.end), (pos, pos + 1));
        assert!(apply(s, pos, pos + 1, "toggleTasks", "").is_err());
        assert!(apply(s, pos + 1, pos, "toggleTasks", "mac").is_err());
        for text in [
            "- [ ] 甲\n正文",
            "- [ ] 甲\n   过宽",
            "- [ ] 甲\n\n\n  无关",
            "- [ ] 甲\n- 无关\n  续行",
        ] {
            let end = units(text);
            assert!(
                apply(text, end, end, "toggleTasks", "mac").is_err(),
                "{text}"
            );
        }
    }

    #[test]
    fn splitting_a_numbered_item_shifts_only_its_consecutive_peers() {
        let list = "9. 晨🌙光\n10. 晚\n  1. 子\n11. 末\n15. 保持";
        let e = line_break(list, 6, 6, false).unwrap();
        assert_eq!(e.text, "9. 晨🌙\n10. 光\n11. 晚\n  1. 子\n12. 末\n15. 保持");
        assert_eq!(e.start, 11);
        let e = line_break("9. 甲乙\n   说明\n10. 丙", 4, 4, false).unwrap();
        assert_eq!(e.text, "9. 甲\n10. 乙\n    说明\n11. 丙");
        let e = line_break("8. 甲\n9. 乙\n   说明\n10. 丙", 4, 4, false).unwrap();
        assert_eq!(e.text, "8. 甲\n9. \n10. 乙\n    说明\n11. 丙");
        let e = line_break("1. 甲\n2. 乙\n3. 丙", 8, 8, false).unwrap();
        assert_eq!(e.text, "1. 甲\n2. \n3. 乙\n4. 丙");
    }

    #[test]
    fn joining_literal_years_preserves_the_number_and_parent_marker() {
        for (parent, pad, next) in [
            ("- [ ] 雨量🌱", "  ", "- [ ] "),
            ("10. 水位", "    ", "11. "),
        ] {
            let year = "2026. 检测";
            let note = format!("{parent}\n{pad}{year}");
            let at = units(parent);
            assert_eq!(
                literal_number_owner(&note, parent.len() + 1),
                Some((0, parent))
            );
            let e = delete_next(&note, at).unwrap();
            assert_eq!(e.text, format!("{parent}{year}"));
            assert_eq!(backspace(&note, at + pad.len() + 1).unwrap(), e);
            let end = units(&note);
            assert_eq!(
                line_break(&note, end, end, false).unwrap().text,
                format!("{note}\n{next}")
            );
            assert_eq!(
                line_break(&note, end, end, true).unwrap().text,
                format!("{note}\n{pad}")
            );
            assert_eq!(task_owner(&note, note.len()), Some(0));
        }
    }

    #[test]
    fn real_ordinal_markers_still_belong_to_their_own_item() {
        for note in [
            "- 雨量\n  1. 测站",
            "- 雨量\n\n  9. 测站",
            "- 雨量\n  1. A\n  2. B",
            "10. 甲\n11. 乙",
        ] {
            let start = note.rfind('\n').unwrap() + 1;
            assert!(literal_number_owner(note, start).is_none());
            assert_eq!(item_start(note, note.len()), Some(start));
        }
        let two = "- 雨量\n  2025. 早\n  2026. 晚";
        let at = two.rfind("2026").unwrap();
        let joined = "- 雨量\n  2025. 早2026. 晚";
        assert_eq!(backspace(two, units(&two[..at])).unwrap().text, joined);
        assert_eq!(
            delete_next(two, units(&two[..at - 3])).unwrap().text,
            joined
        );
    }

    #[test]
    fn renumbering_moves_whole_subtrees_across_a_digit_boundary() {
        let a = "8. 起🌙";
        let body = "\n9. 测量\n   - [x] 记数\n     1. 复核\n        晚间\n\n   备注\n10. 返回";
        let shifted =
            "\n10. 测量\n    - [x] 记数\n      1. 复核\n         晚间\n\n    备注\n11. 返回";
        let at = units(a);
        let input = format!("{a}{body}");
        let edit = line_break(&input, at, at, false).unwrap();
        assert_eq!(edit.text, format!("{a}\n9. {shifted}"));
        assert_eq!((edit.start, edit.end), (at + 4, at + 4));
        assert_eq!(delete_next(&edit.text, at).unwrap().text, input);
        // Reparenting the split suffix must preserve relative indentation,
        // including a further nested marker and extra spaces in its body.
        let edit = line_break("9. 晨光\n   * 山\n     + 风\n       回声", 4, 4, false).unwrap();
        assert_eq!(
            edit.text,
            "9. 晨\n10. 光\n    * 山\n      + 风\n        回声"
        );
        assert_eq!(
            delete_next(&edit.text, 4).unwrap().text,
            "9. 晨光\n   * 山\n     + 风\n       回声"
        );
    }

    #[test]
    fn renumbering_preserves_blank_separators_and_stops_at_restarts() {
        let tail = "\n  99) 页\n      - 甲\n      \n          代码\n   旁注\n  4) 另起\n     - 乙\n3) 外层";
        let new = "\n  100) 页\n       - 甲\n      \n           代码\n   旁注\n  4) 另起\n     - 乙\n3) 外层";
        assert_eq!(shift_siblings(tail, "  98) 前", 1), new);
        assert_eq!(shift_siblings(new, "  99) 前", -1), tail);
    }

    #[test]
    fn shift_does_not_rewrite_restarts_or_other_indentation() {
        assert_eq!(
            shift_siblings("\n2) 乙\n2. 丙", "1. 甲", 1),
            "\n2) 乙\n2. 丙"
        );
        assert_eq!(
            shift_siblings("\n1. 乙\n2. 丙", "1. 甲", 1),
            "\n1. 乙\n2. 丙"
        );
        assert_eq!(
            shift_siblings("\n  2. 乙\n2. 丙", "  1. 甲", 1),
            "\n  3. 乙\n2. 丙"
        );
        assert_eq!(
            shift_siblings("\n999999999. 乙", "999999998. 甲", 1),
            "\n999999999. 乙"
        );
        assert_eq!(shift_siblings("\n01. 乙", "0. 甲", 1), "\n01. 乙");
        assert!(line_break("1. \n2. 甲", 3, 3, false).is_none());
    }

    #[test]
    fn return_commits_the_visible_start_in_one_edit() {
        let s = "9. Oak🌿\n10. Fir";
        let edit = break_at_origin(s, 8, 8, 8).unwrap();
        assert_eq!(edit.text, "8. Oak🌿\n9. \n10. Fir");
        assert_eq!((edit.start, edit.end), (12, 12));
        let s = "1) 甲\n1) 乙🌊丙\n1) 丁";
        let edit = break_at_origin(s, 9, 11, 98).unwrap();
        assert_eq!(edit.text, "98) 甲\n99) 乙\n100) 丙\n101) 丁");
        assert_eq!(edit.start, units("98) 甲\n99) 乙\n100) "));
        let s = "10. 甲\n    - 子\n11. 乙";
        let edit = break_at_origin(s, units(s), units(s), 9).unwrap();
        assert_eq!(edit.text, "9. 甲\n   - 子\n10. 乙\n11. ");
        for (s, at) in [
            ("1. 🌿", 4),
            ("1. 甲\n2) 乙", 4),
            ("1. 甲\n  注", 4),
            ("1. 甲\n- 乙", 4),
            ("1. 甲", 1),
        ] {
            assert!(break_at_origin(s, at, at, 8).is_none(), "{s}");
        }
        assert!(break_at_origin("9. 尾", 4, 4, 999_999_999).is_none());
    }

    #[test]
    fn pulling_an_item_keeps_the_original_list_tail() {
        for (source, expected) in [
            ("8. 北\n9. 南\n10. 东", "北\n\n9. 南\n10. 东"),
            ("1. 早\n2. 午\n3. 晚", "早\n\n2. 午\n3. 晚"),
            ("9) 早\n10) 午\n11) 晚", "早\n\n10) 午\n11) 晚"),
            ("8. 早\n1. 午\n1. 晚", "早\n\n1. 午\n1. 晚"),
            ("- [x] **甲**\n\n- [ ] 乙", "**甲**\n\n- [ ] 乙"),
            ("- [x] 晨🌅\n- [ ] 夜", "晨🌅\n\n- [ ] 夜"),
            ("- 甲\n\n- 乙", "甲\n\n- 乙"),
            ("* 岸🌿", "岸🌿"),
            ("+ 尾项", "尾项"),
        ] {
            let end = source.find('\n').unwrap_or(source.len());
            assert_eq!(take_first(source).unwrap() + &source[end..], expected);
        }
    }

    #[test]
    fn do_not_pull_empty_or_ambiguous_items() {
        for s in [
            "正文",
            "- ",
            "- 甲\n  - 子",
            "- 甲\n  注",
            "- 甲\n\n\n- 乙",
            "  - 子",
            "- - 子",
            "- [ ] ",
            "8.   ",
        ] {
            assert!(take_first(s).is_none(), "{s:?}");
        }
    }

    #[test]
    fn forward_delete_keeps_left_task_and_closes_ordinal_gap() {
        for (left, right, expected) in [
            ("9. 甲🌙", "10. 乙\n11. 丙\n12. 丁", "乙\n10. 丙\n11. 丁"),
            ("- [ ] 甲", "- [x] 乙\n- [x] 丙", "乙\n- [x] 丙"),
            ("- 甲", "\n  乙\n- 丙", "乙\n- 丙"),
            ("1. 甲\n   乙", "2. 丙\n3. 丁", "丙\n2. 丁"),
            ("- 甲", "  说明\n- 乙", "说明\n- 乙"),
            ("1. 甲", "5. 乙\n6. 丙", "乙\n6. 丙"),
            ("9. 甲", "10. 乙\n    说明\n11. 丙", "乙\n   说明\n10. 丙"),
        ] {
            let at = units(left);
            let e = delete_next(&format!("{left}\n{right}"), at).unwrap();
            assert_eq!(e, super::super::caret(format!("{left}{expected}"), at));
        }
    }

    #[test]
    fn forward_delete_across_levels_retains_the_two_numbering_sequences() {
        let s = "1. 父项\n   1. 早\n   2. 晚\n2. 末项\n3. 终章";
        let e = delete_next(s, 5).unwrap();
        assert_eq!(e.text, "1. 父项早\n\n   2. 晚\n2. 末项\n3. 终章");
        let e = delete_next(&e.text, 15).unwrap();
        assert_eq!(e.text, "1. 父项早\n\n   2. 晚末项\n3. 终章");
        // Without a blank line 2. and 3. are text in the first item.
        // A blank line starts a real nested list at 2.
        let s = "1. 甲\n   2. 乙\n   3. 丙\n2. 丁";
        assert_eq!(
            delete_next(s, 4).unwrap().text,
            "1. 甲2. 乙\n   3. 丙\n2. 丁"
        );
        let s = "1. 甲\n\n   2. 乙\n   3. 丙\n2. 丁";
        assert_eq!(
            delete_next(s, 4).unwrap().text,
            "1. 甲乙\n\n   3. 丙\n2. 丁"
        );
    }

    #[test]
    fn joining_the_first_child_keeps_a_remaining_numbered_list() {
        for (tail, expected) in [
            ("\n  2. 晚", "\n\n  2. 晚"),
            ("\n  23) 晚", "\n\n  23) 晚"),
            ("\n\n  2. 晚", "\n\n  2. 晚"),
            ("\n  1. 晚", "\n  1. 晚"),
            ("\n  - 晚", "\n  - 晚"),
            ("\n- 返回", "\n- 返回"),
        ] {
            let src = format!("- 河\n  1. 早{tail}");
            let e = delete_next(&src, 3).unwrap();
            assert_eq!(e.text, format!("- 河早{expected}"));
            assert_eq!(e.start, 3);
        }
    }

    #[test]
    fn deleting_into_parent_notes_joins_the_same_bytes_from_either_side() {
        for (first, indent) in [
            ("- 父🌙\n  - 子", "  "),
            ("- * 子", "  "),
            ("10. 父\n    1. 子", "    "),
            ("- 父\n  - 子\n    - 孙", "    "),
            ("- 甲\n  - 乙\n\n  旁注", "  "),
        ] {
            let before = format!("{first}\n\n{indent}");
            let source = format!("{before}继续🌱\n- 末");
            let at = units(first);
            let e = delete_next(&source, at).unwrap();
            assert_eq!(e.text, format!("{first}继续🌱\n- 末"));
            assert_eq!(e.start, at);
            assert_eq!(e, backspace(&source, units(&before)).unwrap());
        }
        let note = "9. 甲\n   1. 乙\n\n   说明";
        let src = format!("{note}\n10. 续\n11. 末");
        assert_eq!(
            delete_next(&src, units(note)).unwrap().text,
            format!("{note}续\n10. 末")
        );
        assert!(delete_next("- 甲\n  - 子\n\n 无关", 9).is_none());
    }

    #[test]
    fn forward_delete_rejects_non_edges_and_invalid_ranges() {
        assert!(delete_next("- 甲\n- 乙", 2).is_none());
        assert!(delete_next("- 甲\n- 乙", 7).is_none());
        assert!(delete_next("- 甲\n\n正文", 3).is_none());
        assert!(delete_next("- 🌜\n- 乙", 3).is_none());
    }

    #[test]
    fn soft_lines_align_under_text_and_return_continues_the_owning_list() {
        for (line, spaces, next) in [
            ("- 甲🌃", "  ", "- "),
            ("- [x] 甲🌃", "  ", "- [ ] "),
            ("  10. [X] 晨", "      ", "  11. [ ] "),
            ("9) 晨", "   ", "10) "),
        ] {
            let at = units(line);
            let e = line_break(line, at, at, true).unwrap();
            assert_eq!(e.text, format!("{line}\n{spaces}"));
            assert_eq!(backspace(&e.text, e.start).unwrap().text, line);
            let first = format!("{}说明", e.text);
            let end = units(&first);
            let second = line_break(&first, end, end, true).unwrap();
            let text = format!("{}第二行", second.text);
            let end = units(&text);
            assert_eq!(
                line_break(&text, end, end, false).unwrap().text,
                format!("{text}\n{next}")
            );
            assert_eq!(
                backspace(&text, second.start).unwrap().text,
                format!("{first}第二行")
            );
        }
    }

    #[test]
    fn soft_lines_reject_invalid_owners_and_cross_item_selections() {
        assert!(line_break("- 🌙", 3, 3, true).is_none());
        assert!(line_break("- 甲\n- 乙", 2, 6, true).is_none());
        assert!(line_break("正文\n  乙", 6, 6, false).is_none());
        assert!(line_break("1. 甲\n  乙", 8, 8, false).is_none());
        assert_eq!(
            line_break("- 甲乙丙", 3, 4, true).unwrap().text,
            "- 甲\n  丙"
        );
    }

    #[test]
    fn two_steps_preserve_indentation_content_and_following_list_items() {
        for (first, marker, indent) in [
            ("- 甲🌜", "- ", "  "),
            ("9. 甲🌜", "10. ", "   "),
            ("- [x] 甲🌜", "- [ ] ", "  "),
        ] {
            let before = format!("{first}\n{marker}");
            let text = format!("{before}乙\n{marker}丙");
            let edit = backspace(&text, units(&before)).unwrap();
            assert_eq!(edit.text, format!("{first}\n\n{indent}乙\n\n{marker}丙"));
            assert_eq!(edit.start, units(first) + 2 + indent.len());
            let joined = backspace(&edit.text, edit.start).unwrap();
            assert_eq!(joined.text, format!("{first}乙\n\n{marker}丙"));
            assert_eq!(joined.start, units(first));
        }
    }

    #[test]
    fn several_indented_paragraphs_keep_their_parent() {
        let s = "- 甲\n\n  乙\n\n- 丙";
        let e = backspace(s, units(s) - 1).unwrap();
        assert_eq!(e.text, "- 甲\n\n  乙\n\n  丙");
        let e = backspace(&e.text, e.start).unwrap();
        assert_eq!(e.text, "- 甲\n\n  乙丙");
    }

    #[test]
    fn first_nested_empty_and_invalid_positions() {
        assert_eq!(backspace("- 甲\n- 乙", 2).unwrap().text, "甲\n\n- 乙");
        assert_eq!(backspace("- 甲\n  - 乙", 8).unwrap().text, "- 甲\n- 乙");
        assert_eq!(backspace("- 甲\n- ", 6).unwrap().text, "- 甲\n\n");
        assert!(backspace("- 🌜", 3).is_none());
        assert!(backspace("- 甲", 3).is_none());
        assert!(backspace("- 甲\n\n  普通段", 6).is_none());
        assert!(backspace("甲\n\n  普通段", 5).is_none());
    }
}
