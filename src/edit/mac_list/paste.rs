//! A multiline paste can introduce an item even if the clipboard contains
//! no marker. The continuation indent belongs to the receiving list item.
use super::{
    Edit, byte, compact_child, indent, list_prefix, literal_number_owner, ordinal, shift_siblings,
    units,
};
use crate::edit::caret;

fn append_body(out: &mut String, body: &str, width: usize) {
    let pad = " ".repeat(width);
    for (i, row) in body.split('\n').enumerate() {
        if i > 0 {
            out.push('\n');
            if !row.is_empty() {
                out.push_str(&pad);
            }
        }
        out.push_str(row);
    }
}

pub(crate) fn paste(s: &str, start: usize, end: usize, value: &str) -> Option<Edit> {
    let (a, b) = (byte(s, start)?, byte(s, end)?);
    let begin = s[..a].rfind('\n').map_or(0, |i| i + 1);
    let stop = s[a..].find('\n').map_or(s.len(), |i| a + i);
    if a > b || b > stop || value.contains('\r') {
        return None;
    }
    let line = &s[begin..stop];
    let (n, next) = list_prefix(line)?;
    if a < begin + n
        || n > 28
        || line[..n].contains('\t')
        || compact_child(line).is_some()
        || literal_number_owner(s, begin).is_some()
        || ordinal(line).is_some_and(|(_, i, _)| i == 999_999_999)
    {
        return None;
    }
    let body = value.trim_matches('\n');
    if !body.contains('\n') || list_prefix(body).is_some() {
        return None;
    }
    let width = indent(line)?;
    let marker = next.strip_suffix("[ ] ").unwrap_or(&next);
    let loose = body.contains("\n\n");
    let mut out = s[..a].to_owned();
    let pos;
    if b == stop && a > begin + n {
        // Pasting at the end creates a fresh, ordinary sibling. A task
        // belongs to the existing text, never to the new paragraph.
        out.push('\n');
        out.push_str(marker);
        append_body(&mut out, body, marker.len());
        pos = units(&out);
        if loose
            && s[stop..]
                .strip_prefix('\n')
                .is_some_and(|row| !row.starts_with('\n') && list_prefix(row).is_some())
        {
            out.push('\n');
        }
    } else {
        append_body(&mut out, body, width);
        let before = units(&out);
        if b < stop {
            // The right half keeps its checkbox, including a checked state.
            out.push('\n');
            out.push_str(marker);
            out.push_str(&line[width..n]);
        }
        pos = if loose { before } else { units(&out) };
        out.push_str(&s[b..stop]);
    }
    if b < stop || a > begin + n {
        out.push_str(&shift_siblings(&s[stop..], line, 1));
    } else {
        out.push_str(&s[stop..]);
    }
    Some(caret(out, pos))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(source: &str, clip: &str, expected: &str) {
        let (left, right) = source.split_once('|').unwrap();
        let (before, after) = expected.split_once('|').unwrap();
        let at = units(left);
        let edit = paste(&format!("{left}{right}"), at, at, clip).unwrap();
        assert_eq!(edit.text, format!("{before}{after}"));
        assert_eq!((edit.start, edit.end), (units(before), units(before)));
    }

    #[test]
    fn single_and_double_breaks_land_on_opposite_sides_of_the_split() {
        check(
            "8. Left|Right\n9. End",
            "甲\n乙",
            "8. Left甲\n   乙\n9. |Right\n10. End",
        );
        check(
            "- Left|Right\n- End",
            "甲\n\n乙",
            "- Left甲\n\n  乙|\n- Right\n- End",
        );
        check("- |Right\n- End", "甲\n乙", "- 甲\n  乙\n- |Right\n- End");
        check("- [x] 🌱|Right", "甲\n乙", "- [x] 🌱甲\n  乙\n- [x] |Right");
        check(
            "  * Left|Right",
            "a\nb\nc",
            "  * Lefta\n    b\n    c\n  * |Right",
        );
    }

    #[test]
    fn ending_a_task_creates_plain_prose_and_uses_the_new_marker_column() {
        check(
            "- [x] Left|\n- [ ] End",
            "甲\n乙",
            "- [x] Left\n- 甲\n  乙|\n- [ ] End",
        );
        check(
            "- Left|\n- End",
            "甲\n\n乙",
            "- Left\n- 甲\n\n  乙|\n\n- End",
        );
        check(
            "9. Left|\n10. End\n1. Again",
            "甲\n乙🌿",
            "9. Left\n10. 甲\n    乙🌿|\n11. End\n1. Again",
        );
        check("9. [ ] |", "甲\n乙", "9. [ ] 甲\n   乙|");
    }

    #[test]
    fn paste_changes_only_selected_characters_in_one_verified_item() {
        let s = "8. 🌱XY\n9. Z";
        assert_eq!(
            paste(s, 5, 6, "甲\n乙").unwrap().text,
            "8. 🌱甲\n   乙\n9. Y\n10. Z"
        );
        for (a, b) in [(0, 0), (4, 5), (5, 4), (5, 8), (40, 40)] {
            assert!(paste(s, a, b, "a\nb").is_none());
        }
        for clip in ["\n", "a", "x\r\ny", "- one\n- two"] {
            assert!(paste(s, 5, 5, clip).is_none());
        }
    }
}
