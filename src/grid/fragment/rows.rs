//! Validate complete data rows before a rectangular selection can affect
//! cells outside its visible columns. No header bytes enter the edit.
use super::{AMBIGUOUS, Grid, slots};
use pulldown_cmark::{Event, Options, Parser, Tag};
use serde_json::{Value, json};

const BUDGET: &str = "整行操作每次最多 512 行、4096 格和 256 KiB";
const SHAPE: &str = "选区包含缺失或多余的单元格，请先核对整行源码";

pub(super) fn validate(
    header: &str,
    height: usize,
    right: usize,
    data: &str,
) -> Result<usize, String> {
    if height > 512 || data.len() > 256 * 1024 || header.len() > 16384 {
        return Err(BUDGET.into());
    }
    if height == 0
        || header.contains('\r')
        || header.split('\n').count() != 2
        || data.contains('\r')
        || data.lines().count() != height
    {
        return Err(AMBIGUOUS.into());
    }
    let width = Grid::parse(header)?.align.len();
    if right >= width || width > 64 {
        return Err(AMBIGUOUS.into());
    }
    if width * height > 4096 {
        return Err(BUDGET.into());
    }
    for line in data.lines() {
        if !line.contains('|')
            || line.encode_utf16().count() >= 4096
            || slots(line).count() != width
        {
            return Err(SHAPE.into());
        }
    }
    // A heading, fence or blank between two valid endpoints terminates
    // the table. Re-parse the bounded selection, including unmounted rows.
    let text = format!("{header}\n{data}");
    let rows = Parser::new_ext(&text, Options::ENABLE_TABLES)
        .take_while(|event| !matches!(event, Event::End(pulldown_cmark::TagEnd::Table)))
        .filter(|event| matches!(event, Event::Start(Tag::TableRow)))
        .count();
    if rows != height {
        return Err(AMBIGUOUS.into());
    }
    Ok(width)
}

pub(in crate::grid) fn delete_rows(
    header: &str,
    height: usize,
    right: usize,
    data: &str,
) -> Result<Value, String> {
    let width = validate(header, height, right, data)?;
    // The final unterminated data row also owns its preceding separator.
    // Otherwise leave the preceding newline untouched, including its style.
    Ok(json!({"width":width,"end":data.encode_utf16().count(),"before":!data.ends_with('\n')}))
}

/// Rotate a contiguous set of rows past one adjacent data row. The caller
/// excludes the last separator so EOF and the following block stay put.
pub(in crate::grid) fn move_rows(
    header: &str,
    height: usize,
    right: usize,
    data: &str,
    down: bool,
) -> Result<Value, String> {
    if height == 0 || data.ends_with('\n') {
        return Err(AMBIGUOUS.into());
    }
    let count = height.checked_add(1).ok_or(BUDGET)?;
    validate(header, count, right, data)?;
    let (first, last) = if down {
        data.rsplit_once('\n')
    } else {
        data.split_once('\n')
    }
    .ok_or(AMBIGUOUS)?;
    // Move raw cells including escaped pipes, spacing and trailing tabs.
    // LF and CRLF separators are restored by the document's edit path.
    let value = format!("{last}\n{first}");
    validate(header, count, right, &value)?;
    let focus = if down {
        last.encode_utf16().count() + 1
    } else {
        0
    };
    Ok(json!({"value":value,"focus":focus}))
}

/// Dragging exchanges just the endpoint rows. Leave the rows in between
/// and all physical separators in place, even when row lengths differ.
pub(in crate::grid) fn swap_rows(
    header: &str,
    height: usize,
    col: usize,
    data: &str,
    down: bool,
) -> Result<Value, String> {
    if height < 2 || data.ends_with('\n') {
        return Err(AMBIGUOUS.into());
    }
    validate(header, height, col, data)?;
    let (first, rest) = data.split_once('\n').ok_or(AMBIGUOUS)?;
    let at = rest.rfind('\n').map_or(0, |i| i + 1);
    let (middle, last) = rest.split_at(at);
    let value = format!("{last}\n{middle}{first}");
    validate(header, height, col, &value)?;
    let focus = if down {
        last.encode_utf16().count() + 1 + middle.encode_utf16().count()
    } else {
        0
    };
    Ok(json!({"value":value,"focus":focus}))
}

pub(in crate::grid) fn insert_rows(
    header: &str,
    height: usize,
    right: usize,
    data: &str,
    above: bool,
) -> Result<Value, String> {
    let width = validate(header, height, right, data)?;
    let blank = format!("|{}", "  |".repeat(width));
    // Leave every existing byte in place, including the previous final
    // line's missing newline. streamEdit supplies the local physical EOL.
    let at = if above {
        0
    } else {
        data.encode_utf16().count()
    };
    let append = !above && !data.ends_with('\n');
    let item = if append {
        format!("\n{blank}")
    } else {
        format!("{blank}\n")
    };
    Ok(json!({"at":at,"focus":at+usize::from(append),"value":item.repeat(height)}))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: &str = "|ID|数据|末列|\n|---|:---:|---:|";

    #[test]
    fn grip_swaps_only_ends_and_maps_the_focus_in_utf16() {
        let data = "| 1 | 甲\\|乙 | c |\n|2|**中**|z| \n|3|🌒|4|";
        let moved = "|3|🌒|4|\n|2|**中**|z| \n| 1 | 甲\\|乙 | c |";
        let down = crate::grid::grid(HEADER, "fragmentSwapDown", 3, 1, data).unwrap();
        assert_eq!(down["value"], moved);
        assert_eq!(
            down["focus"],
            "|3|🌒|4|\n|2|**中**|z| \n".encode_utf16().count()
        );
        let up = crate::grid::grid(HEADER, "fragmentSwapUp", 3, 1, moved).unwrap();
        assert_eq!(up["value"], data);
        assert_eq!(up["focus"], 0);
        let pair = "|A|B|C|\n|a|b|c|";
        assert_eq!(
            swap_rows(HEADER, 2, 2, pair, true).unwrap()["value"],
            "|a|b|c|\n|A|B|C|"
        );
        assert!(swap_rows(HEADER, 2, 1, data, false).is_err());
        assert!(swap_rows(HEADER, 2, 1, "|a|b|c|\n|缺|", false).is_err());
        assert!(swap_rows(HEADER, 3, 1, "|a|b|c|\n# A | B | C\n|x|y|z|", true).is_err());
        assert!(swap_rows(HEADER, 1, 1, "|a|b|c|", true).is_err());
        assert!(swap_rows(HEADER, 513, 1, data, true).is_err());
    }

    #[test]
    fn rotate_adjacent_rows_verbatim_and_focus_the_first_moved_cell() {
        let rows = "|a|甲\\|乙|C|\n  b | q | d  ";
        let next = "|c|🌍|3|\t";
        let source = format!("{rows}\n{next}");
        let moved = format!("{next}\n{rows}");
        let down = crate::grid::grid(HEADER, "fragmentRowsDown", 2, 1, &source).unwrap();
        assert_eq!(
            down,
            json!({"value":moved,"focus":next.encode_utf16().count()+1})
        );
        let up = crate::grid::grid(HEADER, "fragmentRowsUp", 2, 1, &moved).unwrap();
        assert_eq!(up, json!({"value":source,"focus":0}));
    }

    #[test]
    fn row_move_budgets_include_the_adjacent_row() {
        let row = "|1|2|3|";
        for adjacent in ["|four|", "# heading | 2 | 3", "", "~~~"] {
            let input = format!("{row}\n{adjacent}");
            assert!(move_rows(HEADER, 1, 1, &input, true).is_err());
        }
        let input = format!("{row}\n").repeat(512) + row;
        assert_eq!(move_rows(HEADER, 512, 0, &input, true).unwrap_err(), BUDGET);
        assert!(move_rows(HEADER, 0, 0, row, false).is_err());
        assert!(move_rows(HEADER, usize::MAX, 0, row, true).is_err());
    }

    #[test]
    fn insert_the_same_number_of_complete_rows_above_or_below_the_selection() {
        let rows = "|1|甲\\|🌏|C|\n2 | 乙 | D  ";
        let blank = "|  |  |  |";
        for (action, data, at, first) in [
            ("fragmentRowsBefore", rows.to_owned(), 0, 0),
            (
                "fragmentRowsAfter",
                rows.to_owned(),
                rows.encode_utf16().count(),
                1,
            ),
            (
                "fragmentRowsAfter",
                format!("{rows}\n"),
                rows.encode_utf16().count() + 1,
                0,
            ),
        ] {
            let plan = crate::grid::grid(HEADER, action, 2, 1, &data).unwrap();
            let line = if first == 1 {
                format!("\n{blank}")
            } else {
                format!("{blank}\n")
            };
            assert_eq!(
                plan,
                json!({"at":at,"focus":at+first,"value":line.repeat(2)})
            );
        }
    }

    #[test]
    fn insert_requires_full_rows_and_bounds_the_width_of_all_added_rows() {
        let eight = format!("|{}\n|{}", "A|".repeat(8), "---|".repeat(8));
        let data = format!("|{}\n", "x|".repeat(8)).repeat(512);
        let plan = insert_rows(&eight, 512, 1, &data, true).unwrap();
        let rows = plan["value"].as_str().unwrap();
        assert_eq!(rows.lines().count(), 512);
        assert!(rows.lines().all(|line| slots(line).count() == 8));
        assert!(insert_rows(HEADER, 2, 1, "|1|2|3|\n|4|", false).is_err());
        assert!(insert_rows(HEADER, 0, 0, "", true).is_err());
        assert!(insert_rows(&eight, 513, 1, &data, false).is_err());
    }

    #[test]
    fn deleting_data_counts_exact_utf16_without_a_synthetic_header() {
        let rows = "|1|🌏\\|甲|C|\n2 | 乙 | D  ";
        for (ending, before) in [("\n", false), ("", true)] {
            let data = format!("{rows}{ending}");
            let plan = crate::grid::grid(HEADER, "fragmentRowsDelete", 2, 1, &data).unwrap();
            assert_eq!(
                plan,
                json!({"width":3,"before":before,"end":data.encode_utf16().count()})
            );
        }
    }

    #[test]
    fn never_delete_ragged_rows_headers_or_a_following_block() {
        for line in ["|a|b|", "|a|b|c|d|", "# h|b|c", "", "|a|b|c|\r"] {
            let data = format!("|1|2|3|\n{line}\n|4|5|6|\n");
            assert!(delete_rows(HEADER, 3, 1, &data).is_err(), "{line}");
        }
        assert!(delete_rows(HEADER, 0, 1, "").is_err());
        assert!(delete_rows(HEADER, 2, 1, "|a|b|c|\n").is_err());
        assert!(delete_rows(HEADER, 1, 3, "|a|b|c|").is_err());
    }

    #[test]
    fn budget_counts_all_columns_even_if_only_one_is_selected() {
        let head = format!("|{}\n|{}", "A|".repeat(9), "---|".repeat(9));
        let rows = format!("|{}\n", "x|".repeat(9)).repeat(456);
        assert_eq!(delete_rows(&head, 456, 0, &rows).unwrap_err(), BUDGET);
        assert_eq!(delete_rows(HEADER, 513, 0, "").unwrap_err(), BUDGET);
        let rows = "中".repeat(90_000);
        assert_eq!(delete_rows(HEADER, 1, 0, &rows).unwrap_err(), BUDGET);
    }
}
