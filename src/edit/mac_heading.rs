//! A title's editable body excludes both kinds of closing markers.
//! A marker still being typed and a previously rendered heading behave
//! differently on Return. Both keep the caret outside hidden characters.
use super::{Edit, Heading, byte, caret, units};

#[derive(Debug, serde::Serialize, PartialEq)]
pub(crate) struct Layout {
    level: usize,
    body: usize,
    end: usize,
    setext: bool,
}

// Called only for a heading confirmed by the document parser. Do not
// turn an ordinary paragraph followed by a rule into a title here.
pub(crate) fn layout(text: &str) -> Option<Layout> {
    if text.contains('\r') {
        return None;
    }
    let content = text.trim_start_matches(' ');
    let indent = text.len() - content.len();
    if indent > 3 {
        return None;
    }
    if let Some((line, under)) = content.split_once('\n') {
        let trimmed = under.trim_start_matches(' ');
        let mark = trimmed.trim_end_matches([' ', '\t']);
        let first = *mark.as_bytes().first()?;
        if line.is_empty()
            || under.len() - trimmed.len() > 3
            || !matches!(first, b'=' | b'-')
            || !mark.bytes().all(|c| c == first)
        {
            return None;
        }
        return Some(Layout {
            level: if first == b'=' { 1 } else { 2 },
            body: indent,
            end: indent + units(line),
            setext: true,
        });
    }
    let rest = content.trim_start_matches('#');
    let level = content.len() - rest.len();
    let body = rest.trim_start_matches([' ', '\t']);
    if !(1..=6).contains(&level) || rest.len() == body.len() {
        return None;
    }
    let trimmed = body.trim_end_matches([' ', '\t']);
    let before = trimmed.trim_end_matches('#');
    let visible = if before.len() < trimmed.len() && before.ends_with([' ', '\t']) {
        // Only the last separator belongs to the closing run. A space
        // just typed before it must stay on the editable side of the
        // caret, including between IME commits and across undo.
        &before[..before.len() - 1]
    } else {
        body
    };
    let body_at = text.len() - body.len();
    Some(Layout {
        level,
        body: body_at,
        end: body_at + units(visible),
        setext: false,
    })
}

pub(super) fn change(text: &str, start: usize, end: usize, command: Heading) -> Option<Edit> {
    let row = layout(text)?;
    let level = match command {
        Heading::Promote => row.level.saturating_sub(1).max(1),
        Heading::Demote => (row.level + 1).min(6),
        Heading::Fixed(n @ 0..=6) => n,
        _ => return None,
    };
    if start > end || start < row.body || end > row.end {
        return None;
    }
    let tail = byte(text, row.end)?;
    let content = &text[row.body..tail];
    let indent = text.len() - text.trim_start_matches(' ').len();
    let mut prefix = String::from(&text[..indent]);
    let mut suffix = String::new();
    if row.setext && matches!(level, 1 | 2) {
        suffix = if level == 1 {
            text[tail..].replace('-', "=")
        } else {
            text[tail..].replace('=', "-")
        };
    } else if level > 0 {
        prefix.push_str(&"#".repeat(level));
        if row.setext {
            prefix.push(' ');
        } else {
            prefix.push_str(&text[indent + row.level..row.body]);
            suffix.push_str(&text[tail..]);
        }
    }
    Some(Edit {
        text: format!("{prefix}{content}{suffix}"),
        start: start - row.body + prefix.len(),
        end: end - row.body + prefix.len(),
    })
}

pub(crate) fn enter(
    text: &str,
    start: usize,
    end: usize,
    existing: bool,
    left: &str,
    right: &str,
) -> Option<Edit> {
    let row = layout(text)?;
    if start > end || (row.setext && !existing) {
        return None;
    }
    let marker = &text[..row.body];
    let tail = if existing {
        byte(text, row.end)?
    } else {
        text.len()
    };
    let suffix = &text[tail..];
    let (a, b) = (byte(text, start)?, byte(text, end)?);
    if a < marker.len() || b > tail {
        return None;
    }
    // Complete only the affected separator in compact Markdown. A new
    // empty paragraph needs two line breaks on each side to survive reload.
    if b == tail {
        let gap = if right.starts_with('\n') && !right.starts_with("\n\n") {
            "\n\n\n"
        } else {
            "\n\n"
        };
        // Removing the whole body must not leave a standalone rule.
        if a == marker.len() && !suffix.is_empty() {
            return Some(caret(gap.into(), 2));
        }
        return Some(caret(
            format!("{}{suffix}{gap}", &text[..a]),
            start + units(suffix) + 2,
        ));
    }
    if a == marker.len() {
        let gap = if left.ends_with('\n') && !left.ends_with("\n\n") {
            "\n\n\n"
        } else {
            "\n\n"
        };
        return Some(caret(
            format!("{gap}{marker}{}", &text[b..]),
            start + gap.len(),
        ));
    }
    let prefix = if existing { marker } else { "" };
    Some(caret(
        format!("{}{suffix}\n\n{prefix}{}", &text[..a], &text[b..]),
        start + units(suffix) + 2 + units(prefix),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn closing_hashes_require_a_separator_and_underlines_own_exactly_one_line() {
        for text in ["### C#", "## #tag", r"# \###", "# abc#  "] {
            assert_eq!(layout(text).unwrap().end, units(text));
        }
        assert_eq!(
            layout(" ##  海🌊\t ## "),
            Some(Layout {
                level: 2,
                body: 5,
                end: 9,
                setext: false
            })
        );
        assert_eq!(
            layout(" 星🌙\n  --  "),
            Some(Layout {
                level: 2,
                body: 1,
                end: 4,
                setext: true
            })
        );
        for text in [
            "x\n-=",
            "x\n---\n",
            "x\n    --",
            "a\nb\n---",
            "    ### x",
            "##tag",
        ] {
            assert_eq!(layout(text), None);
        }
    }

    #[test]
    fn an_extra_space_before_closing_hashes_stays_in_the_body() {
        let text = "### River  ###";
        assert_eq!(layout(text).unwrap().end, 10);
        assert_eq!(
            enter(text, 10, 10, true, "", ""),
            Some(caret("### River  ###\n\n".into(), 16))
        );
        assert_eq!(
            change(text, 10, 10, Heading::Fixed(0)),
            Some(caret("River ".into(), 6))
        );
    }

    #[test]
    fn return_keeps_both_copies_of_hidden_markup_and_never_splits_a_scalar() {
        for (s, at, out, pos) in [
            ("甲🌊乙\n----", 3, "甲🌊\n----\n\n乙\n----", 10),
            ("甲🌊乙\n----", 4, "甲🌊乙\n----\n\n", 11),
            ("甲🌊乙\n----", 0, "\n\n甲🌊乙\n----", 2),
            ("### 海浪 ##", 5, "### 海 ##\n\n### 浪 ##", 14),
            ("### 海浪 ##", 6, "### 海浪 ##\n\n", 11),
        ] {
            assert_eq!(enter(s, at, at, true, "", ""), Some(caret(out.into(), pos)));
        }
        assert_eq!(enter("甲🌊乙\n----", 2, 2, true, "", ""), None);
        assert_eq!(enter("甲🌊乙\n----", 5, 5, true, "", ""), None);
        assert_eq!(
            enter("甲🌊乙\n----", 0, 4, true, "", ""),
            Some(caret("\n\n".into(), 2))
        );
        assert_eq!(enter("甲🌊乙\n----", 1, 1, false, "", ""), None);
    }

    #[test]
    fn change_heading_only_moves_the_visible_selection_by_the_new_prefix() {
        for (s, a, b, command, expected, start) in [
            ("甲🌊乙\n --- ", 1, 3, Heading::Promote, "甲🌊乙\n === ", 1),
            ("甲🌊乙\n---", 1, 3, Heading::Demote, "### 甲🌊乙", 5),
            ("甲🌊乙\n==", 1, 3, Heading::Fixed(0), "甲🌊乙", 1),
            (
                " ###\t甲🌊乙 ##",
                6,
                8,
                Heading::Fixed(2),
                " ##\t甲🌊乙 ##",
                5,
            ),
            ("### 甲🌊乙 ##", 5, 7, Heading::Fixed(0), "甲🌊乙", 1),
        ] {
            assert_eq!(
                change(s, a, b, command),
                Some(Edit {
                    text: expected.into(),
                    start,
                    end: start + 2
                })
            );
        }
        assert_eq!(change("甲\n==", 2, 3, Heading::Fixed(0)), None);
    }

    #[test]
    fn return_at_body_inserts_above_and_keeps_the_heading_focused() {
        assert_eq!(
            enter("### 前言光与影", 4, 6, true, "", ""),
            Some(caret("\n\n### 光与影".into(), 6))
        );
        assert_eq!(
            enter("## 标题", 3, 3, true, "段\n", ""),
            Some(caret("\n\n\n## 标题".into(), 6))
        );
    }

    #[test]
    fn existing_split_preserves_level_spacing_and_scalar_boundaries() {
        for level in 1..=6 {
            let prefix = format!("{}\t ", "#".repeat(level));
            let at = prefix.len() + 3;
            let input = format!("{prefix}晨🌅与晚霞");
            let output = format!("{prefix}晨🌅\n\n{prefix}晚霞");
            assert_eq!(
                enter(&input, at, at + 1, true, "", ""),
                Some(caret(output, at + 2 + prefix.len()))
            );
        }
    }

    #[test]
    fn live_marker_and_heading_end_open_prose() {
        assert_eq!(
            enter("# 甲乙", 3, 3, false, "", ""),
            Some(caret("# 甲\n\n乙".into(), 5))
        );
        assert_eq!(
            enter("# 甲乙", 3, 4, true, "", "\n段"),
            Some(caret("# 甲\n\n\n".into(), 5))
        );
        assert_eq!(
            enter("### ", 4, 4, false, "", ""),
            Some(caret("### \n\n".into(), 6))
        );
    }

    #[test]
    fn reject_invalid_marker_range_or_fragment_without_mutating_it() {
        for input in [
            "#标签",
            " #### 标题",
            "####### 标题",
            "# a\nb",
            "###",
            "### \r",
        ] {
            assert_eq!(enter(input, 4, 4, true, "", ""), None);
        }
        for (a, b) in [(0, 4), (4, 5), (5, 6), (6, 4), (6, 8)] {
            assert_eq!(enter("### 🌜光", a, b, true, "", ""), None);
        }
    }
}
