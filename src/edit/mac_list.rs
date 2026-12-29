//! Backspace in a list passes through an indented paragraph before joining.
//! Offsets are supplied in UTF-16 and validated against the actual source.
use super::{Edit, apply, byte, lines, list_prefix, units};

fn indent(line: &str) -> Option<usize> {
    let n = list_prefix(line)?.0;
    let prefix = &line[..n];
    Some(if prefix.ends_with("] ") { n - 4 } else { n })
}

// Resolve a soft line or a second paragraph to its actual marker. Do not
// count a task checkbox as indentation or guess across unrelated prose.
fn parent(previous: &str) -> Option<&str> {
    parent_at(previous).map(|(_, item)| item)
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

// A continuation created with Shift-Return shares its checkbox and list
// depth with its marker line. Both source positions here are byte offsets.
pub(super) fn item_start(s: &str, at: usize) -> Option<usize> {
    let first = s[..at].rfind('\n').map_or(0, |n| n + 1);
    let line = s[first..].split('\n').next()?;
    if list_prefix(line).is_some() {
        return Some(first);
    }
    let padding = line.len() - line.trim_start_matches(' ').len();
    let previous = s[..first].trim_end_matches('\n');
    if padding == 0 || first - previous.len() > 2 {
        return None;
    }
    let (start, item) = parent_at(previous)?;
    (indent(item)? == padding).then_some(start)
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
    // Following soft lines before the next marker now belong to the
    // newly inserted (or preceding) item, even across a digit boundary.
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
                && spaces == before
                && list_prefix(row).is_none()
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
    let (width, next, item) = if let Some((n, next)) = list_prefix(line) {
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
        (width, list_prefix(item)?.1, item)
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

/// Pull just the first flat item into a preceding paragraph or heading.
/// A subtree or continuation needs a separate decision about its owner.
pub(crate) fn take_first(s: &str) -> Option<String> {
    let first = s.split('\n').next()?;
    let (n, _) = list_prefix(first)?;
    if first.starts_with([' ', '\t']) || n == first.len() {
        return None;
    }
    let body = &first[n..];
    let tail = &s[first.len()..];
    if tail.is_empty() {
        return Some(body.to_owned());
    }
    let next = tail
        .strip_prefix("\n\n")
        .or_else(|| tail.strip_prefix('\n'))?;
    if next.starts_with([' ', '\t', '\n']) || list_prefix(next.lines().next()?).is_none() {
        return None;
    }
    let rest = shift_siblings(tail, first, -1);
    Some(format!("{body}\n\n{}", rest.trim_start_matches('\n')))
}

// Forward Delete is asymmetric with Backspace. It joins the next visible
// line immediately and leaves the caret where the two texts meet.
pub(crate) fn delete_next(s: &str, at: usize) -> Option<Edit> {
    let a = byte(s, at)?;
    let left = &s[..a];
    let owner = parent(left)?;
    let after = s[a..].strip_prefix('\n')?;
    let rest = after.strip_prefix('\n').unwrap_or(after);
    let next = rest.split('\n').next()?;
    let tail = &rest[next.len()..];
    let (n, suffix) = if let Some((n, _)) = list_prefix(next) {
        // Across levels the remaining sequence retains its own starting
        // number. Only same-depth neighbours close the numbering gap.
        let chain = matches!((ordinal(owner), ordinal(next)),
            (Some((left_pad, first, a)), Some((right_pad, second, b)))
                if left_pad == right_pad && a == b && first + 1 == second);
        let tail = if chain {
            shift_siblings(tail, next, -1)
        } else {
            tail.to_owned()
        };
        (n, tail)
    } else {
        let n = indent(owner)?;
        if !next.starts_with(&" ".repeat(n)) {
            return None;
        }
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
        if !(1..=2).contains(&(start - prev.len())) || owner(prev)? != prefix.len() {
            return None;
        }
        return apply(s, units(prev), at, "insert", "").ok();
    }
    if list_prefix(&s[start..end])?.0 != prefix.len() {
        return None;
    }
    if prefix.starts_with(' ') {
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
    fn pulling_an_item_keeps_remaining_tasks_and_restarts_at_the_first_number() {
        assert_eq!(
            take_first("1. 早\n2. 午\n3. 晚").unwrap(),
            "早\n\n1. 午\n2. 晚"
        );
        assert_eq!(
            take_first("9) 早\n10) 午\n11) 晚").unwrap(),
            "早\n\n9) 午\n10) 晚"
        );
        assert_eq!(
            take_first("- [x] 晨🌅\n- [ ] 夜").unwrap(),
            "晨🌅\n\n- [ ] 夜"
        );
        assert_eq!(take_first("- 甲\n\n- 乙").unwrap(), "甲\n\n- 乙");
        assert_eq!(take_first("+ 尾项").unwrap(), "尾项");
        for s in [
            "正文",
            "- ",
            "- 甲\n  - 子",
            "- 甲\n  注",
            "- 甲\n\n\n- 乙",
            "  - 子",
        ] {
            assert!(take_first(s).is_none());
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
        assert_eq!(e.text, "1. 父项早\n   2. 晚\n2. 末项\n3. 终章");
        let e = delete_next(&e.text, 14).unwrap();
        assert_eq!(e.text, "1. 父项早\n   2. 晚末项\n3. 终章");
        let s = "1. 甲\n   2. 乙\n   3. 丙\n2. 丁";
        assert_eq!(delete_next(s, 4).unwrap().text, "1. 甲乙\n   3. 丙\n2. 丁");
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
