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

// When pasting a flat list into the middle of an item, only the first
// marker joins the existing one. The clipboard owns every later marker.
// Never consume a checkbox, nested item or ambiguous continuation.
fn flat_clip(body: &str) -> Option<(&str, i32)> {
    let mut rows = body.split('\n');
    let first = rows.next()?;
    let (n, _) = list_prefix(first)?;
    if n != indent(first)?
        || first.starts_with([' ', '\t'])
        || first[n..].trim().is_empty()
        || compact_child(first).is_some()
    {
        return None;
    }
    let mut extra = 0i32;
    for row in rows {
        let (width, _) = list_prefix(row)?;
        if row.starts_with([' ', '\t'])
            || row[width..].trim().is_empty()
            || compact_child(row).is_some()
        {
            return None;
        }
        extra = extra.checked_add(1)?;
    }
    (extra > 0).then_some((&body[n..], extra))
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
    if !body.contains('\n') {
        return None;
    }
    if list_prefix(body).is_some() {
        if b == stop || line.starts_with(' ') {
            return None;
        }
        let (items, extra) = flat_clip(body)?;
        let mut out = format!("{}{}{}", &s[..a], items, &s[b..stop]);
        let at = units(&out);
        out.push_str(&shift_siblings(&s[stop..], line, extra));
        return Some(caret(out, at));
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
    fn flat_list_keeps_later_markers_and_places_the_caret_after_the_suffix() {
        check(
            "- Left|Right\n- End",
            "- 甲\n- 乙",
            "- Left甲\n- 乙Right|\n- End",
        );
        check(
            "8. Left|Right\n9. End",
            "1. 甲\n2. 乙",
            "8. Left甲\n2. 乙Right|\n10. End",
        );
        check(
            "8. A|🌊\n9. B\n1. C",
            "- 一\n- 二\n- 三",
            "8. A一\n- 二\n- 三🌊|\n11. B\n1. C",
        );
        for clip in ["- [x] task\n- B", "- a\n  - b", "- a\ntext", "- a\n- "] {
            assert!(paste("- AB", 3, 3, clip).is_none());
        }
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
        for clip in ["\n", "a", "x\r\ny", "- one\n  - two"] {
            assert!(paste(s, 5, 5, clip).is_none());
        }
    }
}
