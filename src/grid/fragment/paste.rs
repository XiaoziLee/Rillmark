//! A rectangle is one atomic, bounded source replacement. Do not materialize
//! missing columns or write synthetic headings into the actual document.
use super::{AMBIGUOUS, Grid, cells, encode, slots};
use serde_json::{Value, json};

const MAX_BYTES: usize = 256 * 1024;
const LIMIT: &str = "每次最多粘贴 512 行、4096 格和 256 KiB 的表格数据";
const SHAPE: &str = "粘贴的行列数需要与矩形选区一致";

fn clipboard(tsv: &str) -> Result<(Vec<Vec<String>>, usize), String> {
    if tsv.len() > MAX_BYTES {
        return Err(LIMIT.into());
    }
    let (values, width) = Grid::clipboard(tsv, 0, 0, 1)?;
    if values.len() > 512 || width * values.len() > 4096 {
        return Err(LIMIT.into());
    }
    if values.iter().any(|r| r.len() != width) {
        return Err(SHAPE.into());
    }
    Ok((values, width))
}

// Ask the actual TSV reader how many rows are needed before touching any
// additional file pages. Escaped tabs are part of a cell, never a column.
pub(in crate::grid) fn paste_shape(tsv: &str) -> Result<Value, String> {
    let (values, width) = clipboard(tsv)?;
    Ok(json!({"height":values.len(),"width":width}))
}

// A single clicked cell is weaker evidence than a rectangle. Verify that
// all the implied rows still belong to the same physical table, including
// those that have not been displayed yet.
pub(in crate::grid) fn paste_cell(
    text: &str,
    row: usize,
    col: usize,
    tsv: &str,
) -> Result<Value, String> {
    if text.len() > MAX_BYTES {
        return Err(LIMIT.into());
    }
    if let Some((at, _)) = text.match_indices('\n').nth(1) {
        let data = &text[at + 1..];
        super::rows::validate(&text[..at], data.lines().count(), col, data)?;
    }
    paste(text, row, col, tsv)
}

fn rewrite(line: &str, left: usize, columns: usize, values: &[String]) -> Result<String, String> {
    let mut expected = cells(line)?;
    if expected.len() > columns || left + values.len() > expected.len() {
        return Err("选区包含缺失的单元格，请先补全数据行".into());
    }
    let mut result = String::new();
    let mut spans = slots(line).skip(left);
    let mut cursor = 0;
    for (value, current) in values.iter().zip(&mut expected[left..]) {
        let span = spans.next().ok_or(AMBIGUOUS)?;
        if value == current {
            continue;
        }
        result.push_str(&line[cursor..span.start]);
        encode(&mut result, line, &span, value);
        cursor = span.end;
        current.clone_from(value);
    }
    result.push_str(&line[cursor..]);
    if result.encode_utf16().count() >= 4096 {
        return Err("粘贴后的单行过长，请缩短内容".into());
    }
    if cells(&result)? != expected {
        return Err(AMBIGUOUS.into());
    }
    Ok(result)
}

// row=0 selects the original heading and optionally following data.
// row=1 supplies the header only for validation of the projected data.
pub(in crate::grid) fn paste(
    text: &str,
    row: usize,
    col: usize,
    tsv: &str,
) -> Result<Value, String> {
    if text.len() > MAX_BYTES || tsv.len() > MAX_BYTES || text.lines().count() > 514 {
        return Err(LIMIT.into());
    }
    if row > 1 || col >= 64 || text.contains('\r') || text.ends_with('\n') {
        return Err(AMBIGUOUS.into());
    }
    let mut lines = text.split('\n');
    let head = lines.next().ok_or(AMBIGUOUS)?;
    let delimiter = lines.next().ok_or(AMBIGUOUS)?;
    let columns = Grid::parse(&format!("{head}\n{delimiter}"))?.align.len();
    let (values, width) = clipboard(tsv)?;
    let height = values.len();
    if columns > 64 {
        return Err(LIMIT.into());
    }
    let heading = row == 0;
    if width + col > columns || height != lines.clone().count() + usize::from(heading) {
        return Err(SHAPE.into());
    }
    let mut output = String::new();
    let mut clipboard = values.iter();
    if heading {
        output.push_str(&rewrite(
            head,
            col,
            columns,
            clipboard.next().ok_or(SHAPE)?,
        )?);
        if height > 1 {
            output.push('\n');
            output.push_str(delimiter);
        }
    }
    for (line, values) in lines.zip(clipboard) {
        if !output.is_empty() {
            output.push('\n');
        }
        output.push_str(&rewrite(line, col, columns, values)?);
        if output.len() > MAX_BYTES {
            return Err(LIMIT.into());
        }
    }
    Ok(json!({"width":width,"height":height,"value":output}))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: &str = "| ID | Value | Tail |\n| :--- | ---: | --- |";

    #[test]
    fn cell_paste_sizes_quoted_tsv_before_demanding_another_window() {
        let input = "\"a\tb\"\t乙\r\n\"\"\t\"a\"\"b\"\r\n";
        assert_eq!(
            crate::grid::grid("", "fragmentPasteShape", 0, 0, input).unwrap(),
            json!({"height":2,"width":2})
        );
        let text = format!("{HEADER}\n| 1 | old | old |\n| 2 | old | old |");
        let plan = crate::grid::grid(&text, "fragmentPasteCell", 1, 1, input).unwrap();
        assert_eq!(plan["value"], "| 1 | a\tb | 乙 |\n| 2 |  | a\"b |");
        assert!(paste_shape("a\nb\tc").is_err());
        assert!(paste_shape("\"a\nb\"").is_err());
        assert!(paste_shape(&"x\n".repeat(513)).is_err());
    }

    #[test]
    fn a_cell_paste_never_overwrites_a_following_heading_or_missing_column() {
        for next in [
            "# Heading | second | third",
            "| missing | cells |",
            "|x|y|z|extra|",
            "",
        ] {
            let text = format!("{HEADER}\n| 1 | old | old |\n{next}");
            assert!(paste_cell(&text, 1, 0, "a\nb").is_err(), "{next}");
        }
        assert_eq!(
            paste_cell(HEADER, 0, 1, "w\tx").unwrap()["value"],
            "| ID | w | x |"
        );
    }

    #[test]
    fn pasted_text_preserves_escapes_padding_and_untouched_columns() {
        let source = format!("{HEADER}\n  | **甲** | A | B | \t\n| 巨🌏 | C | D |");
        let plan = paste(
            &source,
            1,
            1,
            "甲|乙\t\"含\t制表\"\r\n\"\"\"引用\"\"\"\t尾\\\r\n",
        )
        .unwrap();
        assert_eq!(
            plan,
            json!({"height":2,"width":2,
            "value":"  | **甲** | 甲\\|乙 | 含\t制表 | \t\n| 巨🌏 | \"引用\" | 尾\\ |"})
        );
        let same = paste(&source, 1, 0, "**甲**\tA\n巨🌏\tC").unwrap();
        assert_eq!(
            same["value"],
            source
                .strip_prefix(HEADER)
                .unwrap()
                .trim_start_matches('\n')
        );
    }

    #[test]
    fn heading_paste_excludes_alignment_for_heading_only_and_never_synthesizes_rows() {
        let single = paste(HEADER, 0, 1, "名称\t结果").unwrap();
        assert_eq!(single["value"], "| ID | 名称 | 结果 |");
        let source = format!("{HEADER}\n| 1 | 数值 | 结果 |");
        let all = paste(&source, 0, 0, "标签\t数值\n2\t甲").unwrap();
        assert_eq!(
            all["value"],
            "| 标签 | 数值 | Tail |\n| :--- | ---: | --- |\n| 2 | 甲 | 结果 |"
        );
        let empty = paste(&source, 1, 1, "\"\"").unwrap();
        assert_eq!(empty["value"], "| 1 |  | 结果 |");
    }

    #[test]
    fn malformed_incomplete_or_over_budget_rectangles_never_produce_a_partial_plan() {
        let source = format!("{HEADER}\n|1|2|3|\n|4|5|6|");
        for invalid in [
            "a",
            "a\tb\nc",
            "a\nb\nc",
            "a\tb\tc\nd\te\tf",
            "\"a\nb\"\nc",
            "a\n\"b",
        ] {
            assert!(paste(&source, 1, 1, invalid).is_err(), "{invalid}");
        }
        assert!(paste(&format!("{HEADER}\n|1|"), 1, 1, "a").is_err());
        assert!(paste(&source, 1, 1, &"x".repeat(MAX_BYTES + 1)).is_err());
        assert!(paste(&source, 1, 1, &format!("{}\nb", "x".repeat(4096))).is_err());
        assert!(paste(&source, 1, 1, &"a\n".repeat(513)).is_err());
        let eight = std::iter::repeat_n("a", 8).collect::<Vec<_>>().join("\t");
        let row = format!("{eight}\tb\n");
        assert_eq!(paste(&source, 1, 1, &row.repeat(456)).unwrap_err(), LIMIT);
    }
}
