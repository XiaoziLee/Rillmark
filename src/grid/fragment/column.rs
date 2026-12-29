//! Plan one batch of complete physical rows. Only the caller commits a fully
//! checked table. A synthetic heading is used for validation only.
use super::{Grid, slots};
use pulldown_cmark::{Event, Options, Parser, Tag};
use serde_json::{Value, json};

const AMBIGUOUS: &str = "表格边界或列数无法确认，请先在源码中补齐数据行";
const LIMIT: &str = "单行过长或表格过宽，未修改原文";
enum Operation {
    Insert,
    Delete,
    Swap(usize),
}
struct Column {
    index: usize,
    width: usize,
    operation: Operation,
}

impl Column {
    fn append(output: &mut String, raw: &str) {
        output.push_str(raw);
        // A final unbordered cell ending in a slash must not swallow
        // the newly supplied trailing separator.
        if raw.ends_with('\\') && raw.bytes().rev().take_while(|b| *b == b'\\').count() % 2 == 1 {
            output.push(' ');
        }
        output.push('|');
    }

    fn rewrite(&self, line: &str, delimiter: bool) -> Result<(String, bool), String> {
        if line.len() > 16384 {
            return Err(LIMIT.into());
        }
        let left = line.trim_start_matches([' ', '\t']);
        let indent = &line[..line.len() - left.len()];
        if indent.len() > 3 || indent.contains('\t') {
            return Err(AMBIGUOUS.into());
        }
        let mut spans = slots(line);
        // A row is bounded to 64 cells. Borrow the original spellings so a
        // distant swap is one pass, including escaped pipes and alignment.
        let mut cells = [""; 64];
        let cells = &mut cells[..self.width];
        for cell in cells.iter_mut() {
            *cell = &line[spans.next().ok_or(AMBIGUOUS)?];
        }
        if spans.next().is_some() {
            return Err(AMBIGUOUS.into());
        }
        if let Operation::Swap(to) = self.operation {
            cells.swap(self.index, to);
        }
        let mut output = String::with_capacity(line.len() + 8);
        output.push_str(indent);
        output.push('|');
        let mut filled = false;
        let blank = if delimiter { " --- |" } else { "  |" };
        for (i, cell) in cells.iter().enumerate() {
            if i == self.index {
                match self.operation {
                    Operation::Insert => output.push_str(blank),
                    Operation::Delete => {
                        filled = !cell.trim().is_empty();
                        continue;
                    }
                    Operation::Swap(_) => {}
                }
            }
            Self::append(&mut output, cell);
        }
        if self.index == self.width {
            output.push_str(blank)
        }
        output.push_str(&line[line.trim_end_matches([' ', '\t']).len()..]);
        if output.encode_utf16().count() >= 4096 {
            return Err(LIMIT.into());
        }
        Ok((output, filled))
    }
}

fn split_row(text: &str) -> (&str, &str, &str) {
    let content = text.find(['\r', '\n']).unwrap_or(text.len());
    let (line, suffix) = text.split_at(content);
    let size = if suffix.starts_with("\r\n") {
        2
    } else {
        usize::from(!suffix.is_empty())
    };
    (line, &suffix[..size], &suffix[size..])
}

// For a line without a leading pipe, let the same Markdown parser distinguish
// a following heading/fence from an actual table row or a ragged continuation.
fn belongs(header: &str, line: &str) -> bool {
    let source = format!("{header}\n{line}\n");
    Parser::new_ext(&source, Options::ENABLE_TABLES)
        .any(|e| matches!(e, Event::Start(Tag::TableRow)))
}

// An alignment lives entirely in the original separator. Preserve the
// author's dash count and surrounding whitespace, even in a large table.
pub(crate) fn alignment(header: &str, col: usize, kind: &str) -> Result<Value, String> {
    if header.len() > 4096 || header.contains('\r') || header.split('\n').count() != 2 {
        return Err(AMBIGUOUS.into());
    }
    let (head, delimiter) = header.split_once('\n').ok_or(AMBIGUOUS)?;
    let grid = Grid::parse(header)?;
    if grid.align.len() > 64 || col >= grid.align.len() {
        return Err(AMBIGUOUS.into());
    }
    let span = slots(delimiter).nth(col).ok_or(AMBIGUOUS)?;
    let cell = &delimiter[span.clone()];
    let trimmed = cell.trim_matches([' ', '\t']);
    let dashes = trimmed.trim_matches(':');
    let value = match kind {
        "none" => dashes.to_owned(),
        "left" => format!(":{dashes}"),
        "center" => format!(":{dashes}:"),
        "right" => format!("{dashes}:"),
        _ => return Err(AMBIGUOUS.into()),
    };
    if header.len() - trimmed.len() + value.len() > 2048 {
        return Err("新表头太长，无法继续核对跨段表格".into());
    }
    let pad = cell.len() - cell.trim_start_matches([' ', '\t']).len();
    let start = head.encode_utf16().count() + 1 + span.start + pad;
    Ok(json!({"start":start,"end":start+trimmed.len(),"value":value,"same":trimmed==value}))
}

pub(crate) fn column(
    text: &str,
    header: &str,
    action: &str,
    col: usize,
    first: bool,
    focus: Option<usize>,
) -> Result<Value, String> {
    if header.len() > 4096
        || text.len() > 1024 * 1024
        || header.contains('\r')
        || header.split('\n').count() != 2
    {
        return Err(LIMIT.into());
    }
    let width = Grid::parse(header)?.align.len();
    if col >= width || width > 64 {
        return Err(AMBIGUOUS.into());
    }
    let (operation, index, target) = match action {
        "before" if width < 64 => (Operation::Insert, col, col),
        "after" if width < 64 => (Operation::Insert, col + 1, col + 1),
        "delete" if width > 1 => (Operation::Delete, col, col.min(width - 2)),
        "delete" => return Err("不能删除表格的最后一列".into()),
        "moveLeft" if col > 0 => (Operation::Swap(col - 1), col, col - 1),
        "moveRight" if col + 1 < width => (Operation::Swap(col + 1), col, col + 1),
        "moveLeft" | "moveRight" => return Err("当前列已在表格边缘".into()),
        _ => {
            let to = action
                .strip_prefix("swapColumn:")
                .ok_or(LIMIT)?
                .parse::<usize>()
                .ok()
                .filter(|&index| index != col && index < width)
                .ok_or("请拖到另一列")?;
            (Operation::Swap(to), col, to)
        }
    };
    let plan = Column {
        width,
        index,
        operation,
    };
    let mut rows = 0;
    let mut filled = 0;
    let mut done = false;
    let mut left = text;
    let mut output = String::with_capacity(text.len());
    let mut wanted = focus;
    let mut new_offset = 0;
    let mut located = None;
    let mut headings = header.split('\n');
    let mut header_bytes = 0;
    let mut line_no = if first { 0 } else { 2 };
    while !left.is_empty() {
        let (line, ending, next) = split_row(left);
        let heading = line_no < 2;
        if heading {
            if headings.next() != Some(line) {
                return Err(AMBIGUOUS.into());
            }
        } else {
            if line.len() > 16384 {
                return Err(LIMIT.into());
            }
            if line.trim().is_empty()
                || !line.trim_start().starts_with('|') && !belongs(header, line)
            {
                output.push_str(left);
                done = true;
                break;
            }
            if !line.contains('|') {
                return Err(AMBIGUOUS.into());
            }
            rows += 1;
        }
        let (new, nonempty) = plan.rewrite(line, line_no == 1)?;
        if !heading && nonempty {
            filled += 1;
        }
        if let Some(at) = wanted {
            if at == 0 {
                if line_no == 1 {
                    return Err(AMBIGUOUS.into());
                }
                located =
                    Some(json!({"offset":new_offset,"before":line,"source":new,"col":target}));
                wanted = None;
            } else {
                wanted = Some(
                    at.checked_sub(line.encode_utf16().count() + usize::from(!ending.is_empty()))
                        .ok_or(AMBIGUOUS)?,
                );
                new_offset += new.encode_utf16().count() + usize::from(!ending.is_empty());
            }
        }
        output.push_str(&new);
        output.push_str(ending);
        if heading {
            header_bytes += new.len() + usize::from(line_no == 0);
        }
        if header_bytes > 2048 {
            return Err("新表头太长，无法继续核对跨段表格".into());
        }
        line_no += 1;
        left = next;
    }
    if line_no < 2 || wanted.is_some() {
        return Err(AMBIGUOUS.into());
    }
    Ok(json!({"text":output,"rows":rows,"filled":filled,"done":done,"focus":located}))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEAD: &str = "| 名称 | 🌏 |\n| :--- | ---: |";

    #[test]
    fn align_changes_only_the_real_marker_using_utf16_offsets() {
        let header = "| 名🌏 | 乙\\|丙 |\n| :---  |\t  -------:   |";
        let at = header
            .split_once("-------:")
            .unwrap()
            .0
            .encode_utf16()
            .count();
        for (kind, value) in [
            ("left", ":-------"),
            ("none", "-------"),
            ("center", ":-------:"),
            ("right", "-------:"),
        ] {
            assert_eq!(
                alignment(header, 1, kind).unwrap(),
                json!({"start":at,"end":at+8,"value":value,"same":kind=="right"})
            );
        }
        assert!(alignment(header, 2, "center").is_err());
        assert!(alignment(header, 0, "invalid").is_err());
        assert!(alignment(&format!("{header}\n| a | b |"), 0, "left").is_err());
    }

    #[test]
    fn moving_a_column_swaps_its_exact_styling_source_and_alignment() {
        let raw = format!("{HEAD}\r\n| 甲\\|乙 |  🌏  |\n|  | **斜线** |\r\n\nOutside.");
        let next =
            "| 🌏 | 名称 |\n| ---: | :--- |\r\n|  🌏  | 甲\\|乙 |\n| **斜线** |  |\r\n\nOutside.";
        let result = column(&raw, HEAD, "moveLeft", 1, true, Some(0)).unwrap();
        assert_eq!(result["text"], next);
        assert_eq!(result["focus"]["col"], 0);
        let new_head = next.split_once('\r').unwrap().0;
        let restore = column(next, new_head, "moveRight", 0, true, Some(0)).unwrap();
        assert_eq!(restore["text"], raw);
        assert_eq!(restore["focus"]["col"], 1);
        assert!(column(&raw, HEAD, "moveLeft", 0, true, None).is_err());
        assert!(column(&raw, HEAD, "moveRight", 1, true, None).is_err());
        assert!(column("|甲|", HEAD, "moveLeft", 1, false, None).is_err());
    }

    #[test]
    fn distant_column_grip_swaps_exact_cells_and_rejects_a_stale_target() {
        let header = "| A | 乙 | C |\n| :--- | :---: | ---: |";
        let input = format!("{header}\r\n| a\\|b | `中` |  🪐 |\r| 1 | 2 | 3 |\n\n其他");
        let offset = header.encode_utf16().count() + 1;
        let moved = column(&input, header, "swapColumn:2", 0, true, Some(offset)).unwrap();
        let expected = "| C | 乙 | A |\n| ---: | :---: | :--- |\r\n|  🪐 | `中` | a\\|b |\r| 3 | 2 | 1 |\n\n其他";
        assert_eq!(moved["text"], expected);
        assert_eq!(moved["rows"], 2);
        assert_eq!(moved["focus"]["col"], 2);
        assert_eq!(moved["focus"]["source"], "|  🪐 | `中` | a\\|b |");
        let new_header = expected.split_once('\r').unwrap().0;
        let restored = column(expected, new_header, "swapColumn:0", 2, true, Some(0)).unwrap();
        assert_eq!(restored["text"], input);
        for bad in [
            "swapColumn:",
            "swapColumn:0",
            "swapColumn:3",
            "swapColumn:-1",
        ] {
            assert!(column(&input, header, bad, 0, true, None).is_err());
        }
        for ragged in ["| 1 | 2 |", "| 1 | 2 | 3 | 4 |"] {
            assert!(column(ragged, header, "swapColumn:2", 0, false, None).is_err());
        }
    }

    #[test]
    fn before_and_after_keep_escaped_pipes_alignment_mixed_endings_and_tail() {
        let input = "| 名称 | 🌏 |\r\n| :--- | ---: |\n  | 甲\\|乙 | **保留** | \r| b | v |\n\n|另|表|\r\n|--|--|";
        let offset = HEAD.encode_utf16().count() + 1;
        let result = column(input, HEAD, "after", 0, true, Some(offset)).unwrap();
        assert_eq!(
            result,
            column(input, HEAD, "before", 1, true, Some(offset)).unwrap()
        );
        assert_eq!(result["rows"], 2);
        assert_eq!(result["filled"], 0);
        assert_eq!(result["done"], true);
        assert_eq!(
            result["text"],
            "| 名称 |  | 🌏 |\r\n| :--- | --- | ---: |\n  | 甲\\|乙 |  | **保留** | \r| b |  | v |\n\n|另|表|\r\n|--|--|"
        );
        assert_eq!(
            result["focus"],
            json!({"offset":offset+9,"before":"  | 甲\\|乙 | **保留** | ","source":"  | 甲\\|乙 |  | **保留** | ","col":1})
        );
    }

    #[test]
    fn deletion_counts_only_nonempty_data_cells_and_never_repeats_a_heading() {
        let result = column(
            "|甲|箭头|\n|乙|  |\r\n|丙|🌏|",
            HEAD,
            "delete",
            1,
            false,
            Some(0),
        )
        .unwrap();
        assert_eq!(result["text"], "|甲|\n|乙|\r\n|丙|");
        assert_eq!(result["done"], false);
        assert_eq!(result["rows"], 3);
        assert_eq!(result["filled"], 2);
        assert_eq!(result["focus"]["col"], 0);
        let end = column(
            "甲|乙\n# 后续 | 正文\n|x|y|",
            HEAD,
            "delete",
            0,
            false,
            None,
        )
        .unwrap();
        assert_eq!(end["text"], "|乙|\n# 后续 | 正文\n|x|y|");
        assert_eq!(end["done"], true);
    }

    #[test]
    fn refuse_ambiguous_rows_stale_anchors_overflow_and_last_column() {
        for text in ["|a|", "|a|b|c|", "|x|y|\n|short|", "|x|y|\n没有竖线"] {
            assert!(
                column(text, HEAD, "before", 1, false, None).is_err(),
                "{text:?}"
            );
        }
        assert!(column("|a|b|", HEAD, "after", 0, false, Some(2)).is_err());
        assert!(column("|a|b|\n|---|---|", HEAD, "after", 0, true, None).is_err());
        assert!(
            column(
                HEAD,
                HEAD,
                "before",
                0,
                true,
                Some(HEAD.find('\n').unwrap())
            )
            .is_err()
        );
        assert!(column("|a|", "|A|\n|---|", "delete", 0, false, None).is_err());
        let wide = format!("|{}\n|{}", "x|".repeat(64), "---|".repeat(64));
        assert!(column(&wide, &wide, "after", 63, true, None).is_err());
        assert!(
            column(
                &format!("|x|{}|", "a".repeat(4096)),
                HEAD,
                "delete",
                0,
                false,
                None
            )
            .is_err()
        );
    }
}
