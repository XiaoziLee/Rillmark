//! Edits in the projected TeX body. Excluding both delimiters makes
//! compact equations and fenced math use identical column coordinates.
use super::{Edit, caret, units};

fn column(line: &str) -> usize {
    line.chars().fold(0, |n, c| {
        n + if c == '\t' { 2 - n % 2 } else { c.len_utf16() }
    })
}

pub(super) fn apply(s: &str, a: usize, b: usize, action: &str) -> Result<Edit, String> {
    if a > b {
        return Err("选区方向错误".into());
    }
    let line = s[..a].rsplit('\n').next().unwrap();
    if action == "backspace" {
        // Leave ordinary text, non-leading spaces and odd columns for
        // native deletion. A no-op signals that the key was not consumed.
        if a == b
            && line.ends_with("  ")
            && line.trim_matches([' ', '\t']).is_empty()
            && column(line).is_multiple_of(2)
        {
            return Ok(caret([&s[..a - 2], &s[b..]].concat(), units(&s[..a - 2])));
        }
        return Ok(Edit {
            text: s.into(),
            start: units(&s[..a]),
            end: units(&s[..b]),
        });
    }
    if matches!(action, "newline" | "plain") {
        // Only inherit leading whitespace to the left of the selection.
        // Splitting a line must not consume indentation on the right.
        let pad = if action == "newline" {
            &line[..line.len() - line.trim_start_matches([' ', '\t']).len()]
        } else {
            ""
        };
        let text = [&s[..a], "\n", pad, &s[b..]].concat();
        return Ok(caret(text, units(&s[..a]) + 1 + pad.len()));
    }
    if action == "indent" && a == b {
        let pad = if column(line).is_multiple_of(2) {
            "  "
        } else {
            " "
        };
        let text = [&s[..a], pad, &s[b..]].concat();
        return Ok(caret(text, units(&s[..a]) + pad.len()));
    }
    if matches!(action, "indent" | "outdent") {
        return crate::highlight::fragment(s, action, units(&s[..a]), units(&s[..b]), "2", 0, "");
    }
    Err("未知公式编辑操作".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::edit::apply as command;

    fn edit(s: &str, a: usize, b: usize, action: &str) -> Edit {
        command(s, a, b, "mac-math", action).unwrap()
    }

    #[test]
    fn leading_tab_stop_deletes_only_spaces_before_the_caret() {
        assert_eq!(
            edit("x\n    z", 6, 6, "backspace"),
            caret("x\n  z".into(), 4)
        );
        assert_eq!(edit("\t  文", 3, 3, "backspace"), caret("\t文".into(), 1));
        for s in ["   ", "x  ", "  x", " \t", ""] {
            assert_eq!(
                edit(s, s.len(), s.len(), "backspace"),
                caret(s.into(), s.len())
            );
        }
        assert_eq!(edit("  x", 2, 3, "backspace").text, "  x");
    }

    #[test]
    fn split_indents_without_discarding_suffix_line_or_selection() {
        let s = "  a+b";
        assert_eq!(edit(s, 3, 3, "newline"), caret("  a\n  +b".into(), 6));
        assert_eq!(edit(s, 3, 3, "plain"), caret("  a\n+b".into(), 4));
        assert_eq!(edit(s, 0, 0, "newline"), caret("\n  a+b".into(), 1));
        assert_eq!(edit(s, 1, 1, "newline"), caret(" \n  a+b".into(), 3));
        let s = "v\n\t甲🌙+x";
        assert_eq!(edit(s, 4, 7, "newline"), caret("v\n\t甲\n\tx".into(), 6));
        assert_eq!(edit("  ", 2, 2, "newline"), caret("  \n  ".into(), 5));
    }

    #[test]
    fn tab_stops_in_body_do_not_count_prior_lines() {
        for (text, count) in [("", 2), ("a", 1), ("+T", 2), ("x\n\tb", 1), ("文🌙", 1)] {
            let n = units(text);
            let value = edit(text, n, n, "indent");
            assert_eq!(
                value,
                caret(format!("{text}{}", " ".repeat(count)), n + count)
            );
        }
        assert_eq!(edit("x+y", 1, 1, "indent"), caret("x +y".into(), 2));
        assert!(command("🌙", 1, 1, "mac-math", "indent").is_err());
    }

    #[test]
    fn selected_rows_exclude_the_next_line_and_preserve_internal_tabs() {
        let text = "x\n  y\tz\n尾";
        let indented = edit(text, 0, 8, "indent");
        assert_eq!(indented.text, "  x\n    y\tz\n尾");
        assert_eq!((indented.start, indented.end), (2, 12));
        let back = edit(&indented.text, 2, 12, "outdent");
        assert_eq!(back.text, text);
        assert_eq!((back.start, back.end), (0, 8));
        assert_eq!(edit("\txy", 2, 2, "outdent"), caret("xy".into(), 1));
        assert_eq!(edit("  x", 1, 1, "outdent"), caret("x".into(), 0));
        assert!(command("ab", 2, 1, "mac-math", "outdent").is_err());
    }
}
