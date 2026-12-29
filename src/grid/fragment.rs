//! A virtual table owns only a group of physical rows. Never serialize a
//! repeated heading, an inferred empty column, or another row into the file.
use super::{Grid, cells, write_cell};
use serde_json::{Value, json};
use std::ops::Range;
mod paste;
pub(super) use paste::{paste, paste_cell, paste_shape};
mod rows;
pub(super) use rows::{delete_rows, insert_rows, move_rows, swap_rows};
mod column;
pub(crate) use column::{alignment, column};

const LIMIT: usize = 64 * 1024;
const AMBIGUOUS: &str = "无法安全定位此单元格，请编辑本行源码";

// Insert/delete receives one verified row including its terminator if present.
// Swap receives two adjacent data rows with just their internal separator.
// Repeated headings never enter either operation. Offsets are UTF-16.
pub(super) fn row(
    header: &str,
    action: &str,
    row: usize,
    col: usize,
    physical: &str,
) -> Result<Value, String> {
    if header.len() > LIMIT
        || physical.len() > LIMIT
        || header.lines().count() != 2
        || header.ends_with('\n')
        || header.contains('\r')
        || physical.contains('\r')
    {
        return Err(AMBIGUOUS.into());
    }
    let grid = Grid::parse(header)?;
    let width = grid.align.len();
    if width > 64 || col >= width {
        return Err(AMBIGUOUS.into());
    }
    if matches!(action, "fragmentRowUp" | "fragmentRowDown") {
        let (a, b) = physical.split_once('\n').ok_or(AMBIGUOUS)?;
        if row == 0 || b.contains('\n') {
            return Err("只能移动相邻的数据行".into());
        }
        let down = action == "fragmentRowDown";
        let (left, right) = (cells(a)?.len(), cells(b)?.len());
        if left > width || right > width || col >= if down { left } else { right } {
            return Err(AMBIGUOUS.into());
        }
        // Keep the exact source instead of serializing cells. streamEdit
        // reuses the original physical separator between them.
        let focus = if down {
            b.encode_utf16().count() + 1
        } else {
            0
        };
        return Ok(json!({"value":format!("{b}\n{a}"), "focus":focus}));
    }
    let line = physical.strip_suffix('\n').unwrap_or(physical);
    if row == 0 {
        if action != "fragmentRowAfter" || header != line {
            return Err("不能删除表头或在表头上方插入数据行".into());
        }
    } else {
        if line.contains('\n') {
            return Err(AMBIGUOUS.into());
        }
        let values = cells(line)?;
        if values.len() > width || col >= values.len() {
            return Err(AMBIGUOUS.into());
        }
    }
    let len = physical.encode_utf16().count();
    let terminated = physical.ends_with('\n');
    if action == "fragmentRowDelete" {
        // Removing a final unterminated line consumes its preceding
        // separator, preserving a document without a final newline.
        return Ok(json!({"start":0,"end":len,"before":!terminated,"value":""}));
    }
    let blank = format!("|{}", "  |".repeat(width));
    let at = if action == "fragmentRowBefore" {
        0
    } else {
        len
    };
    let (value, focus) = if !terminated && at != 0 {
        (format!("\n{blank}"), at + 1)
    } else {
        (format!("{blank}\n"), at)
    };
    Ok(json!({"start":at,"end":at,"value":value,"focus":focus}))
}

// The byte interval includes the original padding. Count a pipe only after
// an even-length slash run, just as the shared Markdown grid reader does.
pub(super) fn slots(source: &str) -> impl Iterator<Item = Range<usize>> {
    let row = source.trim_matches([' ', '\t']);
    let indent = source.len() - source.trim_start_matches([' ', '\t']).len();
    let mut start = usize::from(row.starts_with('|'));
    let mut bytes = row.as_bytes().iter().enumerate().skip(start);
    std::iter::from_fn(move || {
        let mut escape = false;
        for (at, &byte) in bytes.by_ref() {
            if byte == b'|' && !escape {
                let span = indent + start..indent + at;
                start = at + 1;
                return Some(span);
            }
            escape = byte == b'\\' && !escape;
        }
        let last = (start < row.len()).then_some(indent + start..indent + row.len());
        start = row.len();
        last
    })
}

pub(super) fn encode(out: &mut String, source: &str, span: &Range<usize>, value: &str) {
    let old = &source[span.clone()];
    // Empty or space-prefixed first/last cells need explicit borders
    // when the author originally omitted the outside pipes.
    let leading = source[..span.start].trim().is_empty();
    let trailing = source[span.end..].trim().is_empty();
    if leading && (value.is_empty() || value.starts_with([' ', '\t'])) {
        out.push('|');
    }
    if old.starts_with(' ') || value.starts_with(' ') {
        out.push(' ');
    }
    write_cell(out, value);
    if old.ends_with(' ') || value.ends_with([' ', '\\']) {
        out.push(' ');
    }
    if trailing && (value.is_empty() || value.ends_with([' ', '\t'])) {
        out.push('|');
    }
}

pub(super) fn cell(source: &str, col: usize, replacement: Option<&str>) -> Result<Value, String> {
    if source.len() > LIMIT || source.contains(['\r', '\n']) || col >= 64 {
        return Err(AMBIGUOUS.into());
    }
    let mut values = cells(source)?;
    let current = values.get_mut(col).ok_or(AMBIGUOUS)?;
    let span = slots(source).nth(col).ok_or(AMBIGUOUS)?;
    let mut next = source.to_owned();
    if let Some(value) = replacement.filter(|s| s != current) {
        if value.len() > LIMIT || value.contains(['\r', '\n']) {
            return Err("请使用较短的单行文本".into());
        }
        let mut encoded = String::new();
        encode(&mut encoded, source, &span, value);
        next.replace_range(span, &encoded);
        *current = value.to_owned();
        // Authorize only a lossless, single-cell change. In particular
        // a trailing slash must never absorb a neighbouring separator.
        if next.len() > LIMIT || cells(&next)? != values {
            return Err(AMBIGUOUS.into());
        }
    }
    let span = slots(&next).nth(col).ok_or(AMBIGUOUS)?;
    let raw = &next[span.clone()];
    let start = next[..span.start].encode_utf16().count() + usize::from(raw.starts_with(' '));
    let end = next[..span.end].encode_utf16().count() - usize::from(raw.ends_with(' '));
    Ok(json!({"value":values[col], "source":next, "start":start, "end":end.max(start)}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn insert_near_the_real_header_and_adjacent_rows_preserves_boundaries() {
        let head = "| 甲\\|乙 | 🌏 |\n| --- | ---: |";
        let mut source = head.to_string() + "\n";
        let result = row(head, "fragmentRowAfter", 0, 1, &source).unwrap();
        assert_eq!(result["start"], source.encode_utf16().count());
        assert_eq!(result["value"], "|  |  |\n");
        source.push_str(result["value"].as_str().unwrap());
        assert_eq!(Grid::parse(&source).unwrap().rows.len(), 2);
        let last = "| 🌏 | 乙 |";
        let at = last.encode_utf16().count();
        assert_eq!(
            row(head, "fragmentRowAfter", 1, 0, last).unwrap(),
            json!({
              "start":at,"end":at,"value":"\n|  |  |","focus":at+1
            })
        );
        assert_eq!(
            row(head, "fragmentRowBefore", 1, 0, last).unwrap(),
            json!({
              "start":0,"end":0,"value":"|  |  |\n","focus":0
            })
        );
        assert_eq!(
            row(head, "fragmentRowDelete", 1, 1, last).unwrap(),
            json!({
              "start":0,"end":at,"value":"","before":true
            })
        );
        assert_eq!(
            row(head, "fragmentRowDelete", 1, 0, "|x|\n").unwrap(),
            json!({
              "start":0,"end":4,"value":"","before":false
            })
        );
    }

    #[test]
    fn never_delete_or_reorder_a_header_or_a_partial_row() {
        let head = "|A|B|\n|---|---|";
        assert!(row(head, "fragmentRowDelete", 0, 0, head).is_err());
        assert!(row(head, "fragmentRowBefore", 0, 0, head).is_err());
        assert!(row(head, "fragmentRowAfter", 0, 0, "|A|B|").is_err());
        for line in ["|a|b|\n|c|d|", "|a|b|x|", "|a|", "|a|\r\n", ""] {
            assert!(row(head, "fragmentRowDelete", 1, 1, line).is_err());
        }
    }

    #[test]
    fn offsets_are_utf16_and_neighbours_are_not_normalized() {
        let row = " \t| 🌏 | a\\|b  | **字** |  ";
        let part = cell(row, 1, None).unwrap();
        assert_eq!(part["value"], "a|b ");
        assert_eq!(
            (part["start"].as_u64(), part["end"].as_u64()),
            (Some(9), Some(14))
        );
        assert_eq!(cell(row, 1, Some("a|b ")).unwrap()["source"], row);
        assert_eq!(
            cell(row, 1, Some("甲\\|乙")).unwrap()["source"],
            " \t| 🌏 | 甲\\\\\\|乙 | **字** |  "
        );
        assert_eq!(
            cell("|🌏|x|y|", 1, Some("\\")).unwrap()["source"],
            "|🌏|\\ |y|"
        );
    }

    #[test]
    fn unframed_and_empty_cells_roundtrip_without_inventing_a_row() {
        for row in ["one|two", " |a||", "| a\\\\| b |", "|  | |"] {
            for col in 0..2 {
                for value in ["", " ", "  文", "end ", "a|b", "🌏", "\\", r"\\\|"] {
                    let result = cell(row, col, Some(value)).unwrap();
                    let next = cell(result["source"].as_str().unwrap(), col, None).unwrap();
                    assert_eq!(next["value"], value);
                    assert_eq!(result, next);
                }
            }
        }
        assert!(cell("a|b", 2, None).is_err());
        assert!(cell("|a|", 0, Some("x\ny")).is_err());
        assert!(cell("a|b\nc|d", 0, None).is_err());
        assert!(cell("a|b", 0, Some(&"x".repeat(LIMIT))).is_err());
    }

    #[test]
    fn swap_only_adjacent_data_rows_preserving_original_spacing_and_escapes() {
        let head = "| 甲 | 字 |\n| --- | ---: |";
        let one = "  | 甲\\|🌏 | 乙 |  ";
        let two = "丙🎻|  丁";
        let pair = format!("{one}\n{two}");
        let result = row(head, "fragmentRowDown", 1, 1, &pair).unwrap();
        assert_eq!(result["focus"], two.encode_utf16().count() + 1);
        assert_eq!(result["value"], format!("{two}\n{one}"));
        let reverse = row(
            head,
            "fragmentRowUp",
            2,
            1,
            result["value"].as_str().unwrap(),
        )
        .unwrap();
        assert_eq!(reverse["focus"], 0);
        assert_eq!(reverse["value"], pair);
        assert!(row(head, "fragmentRowDown", 0, 0, &pair).is_err());
        for invalid in [
            "a|b\n",
            "a|b",
            "a|b\nc|d\n",
            "a|b|bad\nc|d",
            "a|b\nc|d\ne|f",
        ] {
            assert!(row(head, "fragmentRowUp", 2, 0, invalid).is_err());
        }
    }
}
