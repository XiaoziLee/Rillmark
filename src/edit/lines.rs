//! Multi-line list and quotation formatting. Columns exchanged with the
//! frontend are UTF-16. Source slices below always start on byte boundaries.
use super::{Edit, units};

fn marker(line: &str) -> (&'static str, usize) {
    let digits = line.bytes().take_while(u8::is_ascii_digit).count();
    let (kind, len) = if line.starts_with(['-', '*', '+']) {
        ("bullets", 1)
    } else if (1..=9).contains(&digits) && line[digits..].starts_with(['.', ')']) {
        ("numbers", digits + 1)
    } else {
        return ("", 0);
    };
    if !line[len..].starts_with([' ', '\t']) {
        return ("", 0);
    }
    let tail = &line[len + 1..];
    if matches!(tail.get(..3), Some("[ ]" | "[x]" | "[X]"))
        && tail.get(3..).is_some_and(|s| s.starts_with([' ', '\t']))
    {
        return ("tasks", len + 5);
    }
    (kind, len + 1)
}

fn classify<'a>(line: &'a str, op: &str) -> (&'a str, &'static str, usize) {
    let rest = line.trim_start_matches([' ', '\t']);
    let indent = &line[..line.len() - rest.len()];
    if op == "quote" {
        return match rest.strip_prefix('>') {
            Some(s) => (indent, "quote", 1 + usize::from(s.starts_with([' ', '\t']))),
            None => (indent, "", 0),
        };
    }
    let (kind, len) = marker(rest);
    (indent, kind, len)
}

pub(super) fn format(s: &str, a: usize, b: usize, op: &str) -> Result<Edit, String> {
    if a > b {
        return Err("选区方向错误".into());
    }
    let first = s[..a].rfind('\n').map_or(0, |i| i + 1);
    let last = if b > a && s[..b].ends_with('\n') {
        b - 1
    } else {
        s[b..].find('\n').map_or(s.len(), |i| b + i)
    };
    let body = &s[first..last];
    let skip_empty = a != b && !body.trim().is_empty();
    let remove = body
        .split('\n')
        .filter(|s| !skip_empty || !s.trim().is_empty())
        .all(|s| classify(s, op).1 == op);
    let mut text = s[..first].to_owned();
    let mut positions = [a, b];
    let mut number = 1;
    for (i, line) in body.split('\n').enumerate() {
        if i > 0 {
            text.push('\n')
        }
        if skip_empty && line.trim().is_empty() {
            text.push_str(line);
            continue;
        }
        let (indent, kind, len) = classify(line, op);
        let content = &line[indent.len()..];
        let prefix = match op {
            _ if remove => String::new(),
            "quote" | "tasks" if kind == op => content[..len].into(),
            "quote" => "> ".into(),
            "bullets" => "- ".into(),
            "numbers" => {
                let val = format!("{number}. ");
                number += 1;
                val
            }
            "tasks" => "- [ ] ".into(),
            _ => return Err("未知段落格式".into()),
        };
        text.push_str(indent);
        let here = text.len();
        for p in &mut positions {
            if *p >= here {
                *p = (*p).saturating_sub(len).max(here) + prefix.len()
            }
        }
        text.push_str(&prefix);
        text.push_str(&content[len..]);
    }
    text.push_str(&s[last..]);
    Ok(Edit {
        start: units(&text[..positions[0]]),
        end: units(&text[..positions[1]]),
        text,
    })
}

/// Indent the item under its preceding sibling, including continuation
/// lines and descendants. An outdent removes just one list level.
pub(super) fn nest(s: &str, a: usize, b: usize, out: bool) -> Result<Edit, String> {
    nest_width(s, a, b, out, false, false)
}
pub(super) fn nest_width(
    s: &str,
    a: usize,
    b: usize,
    out: bool,
    two: bool,
    follow_continuation: bool,
) -> Result<Edit, String> {
    if a > b {
        return Err("选区方向错误".into());
    }
    let first = follow_continuation
        .then(|| super::mac_list::item_start(s, a))
        .flatten()
        .unwrap_or_else(|| s[..a].rfind('\n').map_or(0, |i| i + 1));
    let header = s[first..].split('\n').next().unwrap_or_default();
    let (pad, kind, _) = classify(header, "");
    if kind.is_empty() {
        return Err("当前行不是列表项".into());
    }
    let width = pad.len();
    let mut last = if b > a && s[..b].ends_with('\n') {
        b - 1
    } else {
        s[b..].find('\n').map_or(s.len(), |i| b + i)
    };
    while last < s.len() {
        let child = s[last + 1..].split('\n').next().unwrap_or_default();
        if child.trim().is_empty() || classify(child, "").0.len() <= width {
            break;
        }
        last += child.len() + 1;
    }
    let previous = s[..first]
        .lines()
        .rev()
        .map(|line| classify(line, ""))
        .find(|(indent, kind, _)| {
            !kind.is_empty()
                && if out {
                    indent.len() < width
                } else {
                    indent.len() <= width
                }
        });
    let change = if out {
        previous.map_or(width.min(4), |(parent, _, _)| width - parent.len())
    } else {
        previous
            .filter(|(parent, _, _)| parent.len() == width)
            .map_or(
                0,
                |(_, kind, len)| if kind == "tasks" { len - 4 } else { len },
            )
    };
    let change = if !out && two { change.min(2) } else { change };
    let mut text = s[..first].to_owned();
    let mut positions = [a, b];
    for (i, line) in s[first..last].split('\n').enumerate() {
        if i > 0 {
            text.push('\n')
        }
        let at = text.len();
        let leading = classify(line, "").0.len();
        let remove = if out { leading.min(change) } else { 0 };
        let add = if !out && !line.is_empty() { change } else { 0 };
        for p in &mut positions {
            if *p >= at {
                *p = (*p).saturating_sub(remove).max(at) + add
            }
        }
        text.push_str(&" ".repeat(add));
        text.push_str(&line[remove..]);
    }
    text.push_str(&s[last..]);
    Ok(Edit {
        start: units(&text[..positions[0]]),
        end: units(&text[..positions[1]]),
        text,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mac_continuation_moves_with_its_task_and_nested_items() {
        let s = "- 甲\n- [x] 乙\n  重测🌔\n  - 子项\n- 丙";
        let a = s.find('重').unwrap();
        let b = s.find('🌔').unwrap() + '🌔'.len_utf8();
        let e = nest_width(s, a, b, false, false, true).unwrap();
        assert_eq!(e.text, "- 甲\n  - [x] 乙\n    重测🌔\n    - 子项\n- 丙");
        assert_eq!(e.start, units(&s[..a]) + 4);
        assert_eq!(e.end, units(&s[..b]) + 4);
        let undone = nest_width(&e.text, a + 4, b + 4, true, false, true).unwrap();
        assert_eq!(undone.text, s);
        assert_eq!((undone.start, undone.end), (units(&s[..a]), units(&s[..b])));
        assert!(nest_width(s, a, b, false, false, false).is_err());
    }

    #[test]
    fn loose_lists_two_columns_keep_selection_and_children() {
        let text = "10. 星🌏\n- [ ] 子\n  - 孙\n- 尾";
        let pos = text.find('子').unwrap();
        let edit = nest_width(text, pos, pos + 3, false, true, false).unwrap();
        assert_eq!(edit.text, "10. 星🌏\n  - [ ] 子\n    - 孙\n- 尾");
        assert_eq!((edit.start, edit.end), (16, 17));
        assert_eq!(
            nest_width(&edit.text, pos + 2, pos + 5, true, true, false)
                .unwrap()
                .text,
            text
        );
    }
    #[test]
    fn follow_parent_width_and_retain_children() {
        let s = "10. 🌏\n- [x] 今晚\n  - 子项\n- 平级";
        let n = nest(s, "10. 🌏\n- [x] ".len(), "10. 🌏\n- [x] ".len(), false).unwrap();
        assert_eq!(n.text, "10. 🌏\n    - [x] 今晚\n      - 子项\n- 平级");
        assert_eq!(n.start, 17);
        let pos = "10. 🌏\n    - [x] ".len();
        assert_eq!(nest(&n.text, pos, pos, true).unwrap().text, s);
        assert_eq!(nest(s, 0, 0, false).unwrap().text, s);
        assert!(nest("正文", 0, 0, true).is_err());
    }
    #[test]
    fn list_selection_excludes_next_line_and_round_trips_unicode() {
        let body = "🌏甲\n乙\n丙";
        let result = format(body, 0, "🌏甲\n乙\n".len(), "numbers").unwrap();
        assert_eq!(result.text, "1. 🌏甲\n2. 乙\n丙");
        assert_eq!((result.start, result.end), (3, 12));
        let back = format(&result.text, 3, "1. 🌏甲\n2. 乙\n".len(), "numbers").unwrap();
        assert_eq!(back.text, body);
        assert_eq!((back.start, back.end), (0, 6));
    }
    #[test]
    fn preserves_checks_and_indent_and_quotes_in_a_mixed_selection() {
        let s = "  - [X] 完成\n  12) 明天\n\n原文";
        assert_eq!(
            format(s, 0, s.len(), "tasks").unwrap().text,
            "  - [X] 完成\n  - [ ] 明天\n\n- [ ] 原文"
        );
        let s = "> 已引用\n- 项目";
        assert_eq!(
            format(s, 0, s.len(), "quote").unwrap().text,
            "> 已引用\n> - 项目"
        );
        assert_eq!(format("", 0, 0, "bullets").unwrap().text, "- ");
        let s = "1.2 测量";
        assert_eq!(format(s, 0, 0, "tasks").unwrap().text, "- [ ] 1.2 测量");
    }
}
