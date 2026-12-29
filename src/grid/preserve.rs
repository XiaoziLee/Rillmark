//! Keep delimiters, unselected cells, inline escapes and individual EOLs
//! byte-for-byte for non-structural edits in the ordinary table editor.
use super::fragment::{encode, slots};
use super::{Grid, MAX_BYTES, TOO_BIG, cells, write_cell};
use serde_json::{Value, json};
use std::ops::Range;

fn rewrite(line: &str, next: &[String], out: &mut String) -> Result<(), String> {
    let old = cells(line)?;
    let before = out.len();
    let mut cursor = 0;
    let mut spans = slots(line);
    for (column, current) in old.iter().enumerate() {
        let span = spans.next().ok_or("无法确认原始单元格范围")?;
        if current != &next[column] {
            out.push_str(&line[cursor..span.start]);
            encode(out, line, &span, &next[column]);
            cursor = span.end;
        }
    }
    // A sparse row can omit trailing cells. Materialize only through
    // the last non-empty new value, keeping any original outer padding.
    let missing = &next[old.len()..];
    if let Some(right) = missing.iter().rposition(|s| !s.is_empty()) {
        let end = line.trim_end_matches([' ', '\t']).len();
        out.push_str(&line[cursor..end]);
        // A final escaped pipe belongs to the data, not the frame.
        let written = &out[before..];
        if slots(written)
            .last()
            .is_some_and(|span| span.end == written.len())
        {
            if written.ends_with('\\') {
                out.push(' ');
            }
            out.push('|');
        }
        for value in &missing[..=right] {
            out.push(' ');
            write_cell(out, value);
            out.push_str(" |");
        }
        cursor = end;
    }
    out.push_str(&line[cursor..]);
    let mut decoded = cells(&out[before..])?;
    if decoded.len() > next.len() {
        return Err("无法保留原始表格边界".into());
    }
    decoded.resize_with(next.len(), String::new);
    if decoded != next {
        return Err("无法确认单元格边界，请在源码模式下编辑".into());
    }
    Ok(())
}

pub(super) fn edited(source: &str, table: Grid, changed: Range<usize>) -> Result<Value, String> {
    let mut out = String::with_capacity(source.len());
    for (index, physical) in source.split_inclusive('\n').enumerate() {
        let row = index.saturating_sub(1);
        if index == 1 || !changed.contains(&row) {
            out.push_str(physical);
        } else {
            let line = physical.trim_end_matches(['\n', '\r']);
            rewrite(line, &table.rows[row], &mut out)?;
            out.push_str(&physical[line.len()..]);
        }
        if out.len() > MAX_BYTES {
            return Err(TOO_BIG.into());
        }
    }
    Ok(json!({"source":out, "rows":table.rows, "align":table.align}))
}

#[cfg(test)]
mod tests {
    use crate::grid::grid;

    fn check(src: &str, op: &str, row: usize, col: usize, value: &str, expected: &str) {
        let result = grid(src, op, row, col, value).unwrap();
        assert_eq!(result["source"], expected);
        let parsed = grid(expected, "parse", 0, 0, "").unwrap();
        assert_eq!(parsed["align"], result["align"]);
        assert_eq!(parsed["rows"], result["rows"]);
    }

    #[test]
    fn retains_unframed_cells_row_indentation_markers_and_mixed_endings() {
        let t = "A |B| C\r\n:-|:----:|--:\n  |a\\|b| x |**y**|  \r\np|q|r\n";
        check(t, "setCell", 1, 1, "么|尾", &t.replace(" x ", " 么\\|尾 "));
        check(t, "setCell", 2, 1, "q", t);
        check(t, "setCell", 0, 0, "", &t.replacen("A |", "| |", 1));
        check(t, "setCell", 2, 2, "", &t.replace("p|q|r", "p|q||"));
        check(
            t,
            "setCell",
            2,
            1,
            "end\\",
            &t.replace("p|q|r", "p|end\\ |r"),
        );
    }

    #[test]
    fn paste_can_span_the_separator_and_retain_literal_pipes_and_tabs() {
        let t = "|A|B|C|\r\n|:--|:-:|----:|\nx| y |z\r\none|two|three";
        check(
            t,
            "pasteCells",
            0,
            1,
            "甲|乙\t**C**\r\n新\t\"制\t表\"",
            "|A|甲\\|乙|**C**|\r\n|:--|:-:|----:|\nx| 新 |制\t表\r\none|two|three",
        );
        check(t, "pasteCells", 1, 0, "x\ty\tz", t);
        assert!(grid(t, "pasteCells", 0, 0, "x\t\"unfinished").is_err());
    }

    #[test]
    fn sparse_rows_extend_only_as_far_as_needed_even_after_an_escaped_pipe() {
        let t = "a|b|c|d\n--|--|--|--\n| one |   \r\nv\\|\nq|r";
        check(
            t,
            "setCell",
            1,
            2,
            "三",
            &t.replace("| one |   ", "| one |  | 三 |   "),
        );
        check(t, "setCell", 2, 1, "二", &t.replace("v\\|", "v\\|| 二 |"));
        check(
            t,
            "pasteCells",
            3,
            0,
            "X\tY\tZ",
            &t.replace("q|r", "X|Y| Z |"),
        );
        check(t, "setCell", 2, 3, "", t);
    }

    #[test]
    fn table_growth_still_materializes_every_new_column() {
        let result = grid("a|b\n--|--\nx|y", "pasteCells", 1, 1, "X\tY\nZ\tW").unwrap();
        assert_eq!(
            result["rows"],
            serde_json::json!([["a", "b", ""], ["x", "X", "Y"], ["", "Z", "W"]])
        );
        assert_eq!(
            grid(result["source"].as_str().unwrap(), "parse", 0, 0, "").unwrap(),
            result
        );
    }
}
