//! Change the alert header without rewriting nested list markers, formatting
//! or punctuation. Byte positions come from UTF-16 checked by edit::apply.
use super::{Edit, units};

const KINDS: [&str; 5] = ["note", "tip", "important", "warning", "caution"];

pub(super) fn header(line: &str) -> bool {
    line.strip_prefix('>')
        .map(str::trim)
        .and_then(|s| s.strip_prefix("[!"))
        .and_then(|s| s.strip_suffix(']'))
        .is_some_and(|s| KINDS.iter().any(|k| s.eq_ignore_ascii_case(k)))
}

pub(super) fn apply(s: &str, a: usize, b: usize, kind: &str) -> Result<Edit, String> {
    if a > b || (!KINDS.contains(&kind) && kind != "plain") {
        return Err("无效的提示块操作".into());
    }
    let mut first = s[..a].rfind('\n').map_or(0, |i| i + 1);
    let mut last = if b > a && s[..b].ends_with('\n') {
        b - 1
    } else {
        s[b..].find('\n').map_or(s.len(), |i| i + b)
    };
    // Treat a contiguous block of quoted lines as one unit even if the
    // cursor is in its body. Stop at an ordinary blank separator.
    if s[first..].starts_with('>') {
        while first > 0 {
            let prev = s[..first - 1].rfind('\n').map_or(0, |i| i + 1);
            if !s[prev..].starts_with('>') {
                break;
            }
            first = prev;
        }
        while last < s.len() && s[last + 1..].starts_with('>') {
            last = s[last + 1..].find('\n').map_or(s.len(), |i| last + 1 + i);
        }
    }
    let lines = &s[first..last];
    let top = lines.split('\n').next().unwrap_or_default();
    let has_header = header(top);
    if !has_header && kind == "plain" {
        return Err("请将光标放在提示块中".into());
    }
    let mut text = s[..first].to_owned();
    if kind != "plain" {
        text.push_str("> [!");
        text.push_str(&kind.to_ascii_uppercase());
        text.push_str("]\n");
    }
    let origin = if has_header {
        (first + top.len() + 1).min(last)
    } else {
        first
    };
    let mut offset = origin;
    let mut mapped = [None, None];
    for (i, line) in s[origin..last].split('\n').enumerate() {
        if i != 0 {
            text.push('\n')
        }
        if !line.starts_with('>') {
            text.push_str("> ")
        }
        for (index, point) in [a, b].into_iter().enumerate() {
            if mapped[index].is_none() && point <= offset + line.len() {
                mapped[index] = Some(text.len() + point.saturating_sub(offset))
            }
        }
        text.push_str(line);
        offset += line.len() + 1;
    }
    let at = |i: usize, point: usize| {
        units(&text[..mapped[i].unwrap_or(text.len())]) + point.saturating_sub(last)
    };
    let (start, end) = (at(0, a), at(1, b));
    text.push_str(&s[last..]);
    Ok(Edit { text, start, end })
}

#[cfg(test)]
mod tests {
    use crate::edit::apply;
    #[test]
    fn wraps_exact_lines_with_blank_body_and_selection() {
        let out = apply("甲\n🌏乙\n\n丙\n外", 2, 9, "alert-tip", "").unwrap();
        assert_eq!(out.text, "甲\n> [!TIP]\n> 🌏乙\n> \n> 丙\n外");
        let selected: Vec<_> = out
            .text
            .encode_utf16()
            .skip(out.start)
            .take(out.end - out.start)
            .collect();
        assert_eq!(String::from_utf16(&selected).unwrap(), "🌏乙\n> \n> 丙\n");
        let empty = apply("", 0, 0, "alert-note", "").unwrap();
        assert_eq!(empty.text, "> [!NOTE]\n> ");
        assert_eq!((empty.start, empty.end), (12, 12));
    }
    #[test]
    fn switching_kind_preserves_quoted_list_and_caret() {
        let text = "> [!Tip]\n> - **文字**\n> > 内层";
        let first = apply(text, 16, 18, "alert-important", "").unwrap();
        assert_eq!(first.text, text.replace("Tip", "IMPORTANT"));
        assert_eq!((first.start, first.end), (22, 24));
        let plain = apply(&first.text, first.start, first.end, "alert-plain", "").unwrap();
        assert_eq!(plain.text, "> - **文字**\n> > 内层");
        assert!(apply("普通", 0, 0, "alert-plain", "").is_err());
        assert!(apply("x", 0, 0, "alert-user", "").is_err());
    }
}
