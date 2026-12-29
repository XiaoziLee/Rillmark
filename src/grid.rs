//! Markdown table commands. The UI works with cell text, never byte offsets
//! inside the serialized row. Keep inline Markdown intact.

use serde_json::{Value, json};

mod fragment;
mod preserve;
pub(crate) use fragment::column;

// Bound the editor widget's allocations, including implicit empty cells in
// sparse tables. Oversized tables can still be edited as ordinary Markdown.
const MAX_BYTES: usize = 8 * 1024 * 1024;
const MAX_CELLS: usize = 250_000;
const TOO_BIG: &str = "表格过大，请在源码模式下编辑";

#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum Alignment {
    None,
    Left,
    Right,
    Center,
}

impl Alignment {
    fn parse(cell: &str) -> Result<Self, String> {
        let text = cell.trim_matches([' ', '\t']);
        let body = text.strip_prefix(':').unwrap_or(text);
        let body = body.strip_suffix(':').unwrap_or(body);
        if body.is_empty() || !body.bytes().all(|b| b == b'-') {
            return Err("无效的表格分隔行".into());
        }
        Ok(match (text.starts_with(':'), text.ends_with(':')) {
            (true, true) => Self::Center,
            (true, false) => Self::Left,
            (false, true) => Self::Right,
            (false, false) => Self::None,
        })
    }

    fn marker(self) -> &'static str {
        match self {
            Self::None => "---",
            Self::Left => ":---",
            Self::Right => "---:",
            Self::Center => ":---:",
        }
    }
}

struct Grid {
    rows: Vec<Vec<String>>,
    align: Vec<Alignment>,
    eol: &'static str,
}

fn cells(line: &str) -> Result<Vec<String>, String> {
    let text = line.trim_matches([' ', '\t']);
    if text.is_empty() || text.contains('\r') {
        return Err("无效的表格行".into());
    }
    let mut cells = Vec::new();
    let mut current = String::new();
    let mut slashes = 0;
    let mut push = |cell: String| -> Result<(), String> {
        if cells.len() >= MAX_CELLS {
            return Err(TOO_BIG.into());
        }
        // The writer inserts one space on either side. Preserve additional
        // spaces, including trailing spaces while the user is still typing.
        let inner = cell.strip_prefix(' ').unwrap_or(&cell);
        let inner = inner.strip_suffix(' ').unwrap_or(inner);
        cells.push(inner.to_owned());
        Ok(())
    };

    for c in text.strip_prefix('|').unwrap_or(text).chars() {
        match c {
            '\\' => {
                current.push(c);
                slashes += 1;
                continue;
            }
            '|' if slashes % 2 == 0 => push(std::mem::take(&mut current))?,
            '|' => {
                // 2n + 1 backslashes before a literal pipe encode n slashes.
                current.truncate(current.len() - (slashes / 2 + 1));
                current.push('|');
            }
            _ => current.push(c),
        }
        slashes = 0;
    }
    if !current.is_empty() {
        push(current)?;
    }
    if cells.is_empty() {
        return Err("表格至少需要一列".into());
    }
    Ok(cells)
}

pub(crate) fn write_cell(out: &mut String, text: &str) {
    let mut slashes = 0;
    for c in text.chars() {
        if c == '|' {
            out.extend(std::iter::repeat_n('\\', slashes + 1));
        }
        out.push(c);
        slashes = if c == '\\' { slashes + 1 } else { 0 };
    }
}

impl Grid {
    fn create(source: &str) -> Result<Self, String> {
        if source.len() > MAX_BYTES {
            return Err(TOO_BIG.into());
        }
        let line = source
            .strip_suffix("\r\n")
            .or_else(|| source.strip_suffix('\n'))
            .unwrap_or(source);
        let text = line.trim_matches([' ', '\t']);
        let before_last = text.strip_suffix('|').ok_or("表头需要以竖线结尾")?;
        let escapes = before_last
            .bytes()
            .rev()
            .take_while(|b| *b == b'\\')
            .count();
        if !text.starts_with('|') || escapes % 2 == 1 || text.contains(['\r', '\n']) {
            return Err("请使用一行表头，例如 |长度|单位|".into());
        }
        let header = cells(text)?;
        let width = header.len();
        if width > MAX_CELLS / 2 {
            return Err(TOO_BIG.into());
        }
        Ok(Self {
            rows: vec![header, vec![String::new(); width]],
            align: vec![Alignment::None; width],
            eol: if source.ends_with("\r\n") {
                "\r\n"
            } else {
                "\n"
            },
        })
    }

    fn parse(source: &str) -> Result<Self, String> {
        if source.len() > MAX_BYTES {
            return Err(TOO_BIG.into());
        }
        let mut lines = source.lines();
        let first = lines.next().ok_or("缺少表头")?;
        let second = lines.next().ok_or("缺少表格分隔行")?;
        if !first.contains('|') && !second.contains('|') {
            return Err("无法识别表格".into());
        }
        let header = cells(first)?;
        let width = header.len();
        let align = cells(second)?
            .iter()
            .map(|s| Alignment::parse(s))
            .collect::<Result<Vec<_>, _>>()?;
        if align.len() != width {
            return Err("表头与分隔行的列数不一致".into());
        }
        let mut rows = vec![header];
        for line in lines {
            if rows.len() >= MAX_CELLS / width {
                return Err(TOO_BIG.into());
            }
            let mut row = cells(line)?;
            if row.len() > width {
                return Err("数据行超出表头列数，请检查未转义的竖线".into());
            }
            row.resize_with(width, String::new);
            rows.push(row);
        }
        Ok(Self {
            rows,
            align,
            eol: if source.contains("\r\n") {
                "\r\n"
            } else {
                "\n"
            },
        })
    }

    fn resize(&mut self, height: usize, width: usize, allow_loss: bool) -> Result<(), String> {
        if height == 0 || width == 0 || height > MAX_CELLS / width {
            return Err("行列数必须大于零，且不能超过表格容量".into());
        }
        if !allow_loss
            && self.rows.iter().enumerate().any(|(r, cells)| {
                cells
                    .iter()
                    .enumerate()
                    .any(|(c, value)| (r >= height || c >= width) && !value.is_empty())
            })
        {
            return Err("缩小会移除非空单元格，请先确认".into());
        }
        self.align.resize(width, Alignment::None);
        self.rows.resize_with(height, Vec::new);
        for cells in &mut self.rows {
            cells.resize_with(width, String::new)
        }
        Ok(())
    }
    // The clipboard supplies tab-delimited text. Validate the final bounding
    // rectangle before allocating empty cells or replacing the source block.
    fn clipboard(
        text: &str,
        row: usize,
        col: usize,
        mut width: usize,
    ) -> Result<(Vec<Vec<String>>, usize), String> {
        if text.len() > MAX_BYTES {
            return Err(TOO_BIG.into());
        }
        let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
        let value = normalized.strip_suffix('\n').unwrap_or(&normalized);
        let mut rows = vec![vec![]];
        let mut field = String::new();
        let mut quoted = false;
        let mut at_start = true;
        let mut it = value.chars().peekable();
        while let Some(ch) = it.next() {
            match ch {
                '"' if quoted && it.peek() == Some(&'"') => {
                    field.push('"');
                    it.next();
                }
                '"' if quoted && matches!(it.peek(), None | Some('\t' | '\n')) => quoted = false,
                '"' if at_start => quoted = true,
                '\n' if quoted => return Err("含跨行单元格，请先将换行替换为空格".into()),
                '\t' | '\n' if !quoted => {
                    let cells = rows.last_mut().unwrap();
                    cells.push(std::mem::take(&mut field));
                    if cells.len() > 5000 {
                        return Err(TOO_BIG.into());
                    }
                    if ch == '\n' {
                        width = width.max(col + cells.len());
                        rows.push(vec![]);
                        if row + rows.len() > 5000 / width {
                            return Err(TOO_BIG.into());
                        }
                    }
                    at_start = true;
                    continue;
                }
                _ => field.push(ch),
            }
            at_start = false;
        }
        if quoted {
            return Err("粘贴的表格有未闭合的双引号".into());
        }
        let cells = rows.last_mut().unwrap();
        cells.push(field);
        width = width.max(col + cells.len());
        Ok((rows, width))
    }
    fn paste(&mut self, row: usize, col: usize, text: &str) -> Result<usize, String> {
        let (rows, width) = Self::clipboard(text, row, col, self.align.len())?;
        let end = row + rows.len();
        let height = self.rows.len().max(end);
        if height > 5000 / width {
            return Err(TOO_BIG.into());
        }
        self.resize(height, width, false)?;
        for (r, cells) in rows.into_iter().enumerate() {
            for (c, text) in cells.into_iter().enumerate() {
                self.rows[row + r][col + c] = text;
            }
        }
        Ok(end)
    }

    fn output(self) -> Result<Value, String> {
        let mut source = String::new();
        for (index, row) in self.rows.iter().enumerate() {
            if index > 0 {
                source.push_str(self.eol);
            }
            source.push('|');
            for cell in row {
                source.push(' ');
                write_cell(&mut source, cell);
                source.push_str(" |");
            }
            if index == 0 {
                source.push_str(self.eol);
                source.push('|');
                for alignment in &self.align {
                    source.push(' ');
                    source.push_str(alignment.marker());
                    source.push_str(" |");
                }
            }
            if source.len() > MAX_BYTES {
                return Err(TOO_BIG.into());
            }
        }
        Ok(json!({ "source": source, "rows": self.rows, "align": self.align }))
    }
}

/// Row zero is the header. The Markdown separator never counts as a row.
pub fn grid(
    source: &str,
    action: &str,
    row: usize,
    col: usize,
    value: &str,
) -> Result<Value, String> {
    if matches!(action, "fragmentCell" | "setFragmentCell") {
        return fragment::cell(source, col, (action == "setFragmentCell").then_some(value));
    }
    if action == "fragmentPaste" {
        return fragment::paste(source, row, col, value);
    }
    if action == "fragmentPasteShape" {
        return fragment::paste_shape(value);
    }
    if action == "fragmentPasteCell" {
        return fragment::paste_cell(source, row, col, value);
    }
    if action == "fragmentRowsDelete" {
        return fragment::delete_rows(source, row, col, value);
    }
    if matches!(action, "fragmentRowsBefore" | "fragmentRowsAfter") {
        return fragment::insert_rows(source, row, col, value, action == "fragmentRowsBefore");
    }
    if matches!(action, "fragmentRowsUp" | "fragmentRowsDown") {
        return fragment::move_rows(source, row, col, value, action == "fragmentRowsDown");
    }
    if matches!(action, "fragmentSwapUp" | "fragmentSwapDown") {
        return fragment::swap_rows(source, row, col, value, action == "fragmentSwapDown");
    }
    if action == "fragmentAlign" {
        return fragment::alignment(source, col, value);
    }
    if matches!(
        action,
        "fragmentRowBefore"
            | "fragmentRowAfter"
            | "fragmentRowDelete"
            | "fragmentRowUp"
            | "fragmentRowDown"
    ) {
        return fragment::row(source, action, row, col, value);
    }
    if action == "blank" {
        // Match the interactive editor's budget before allocating a matrix.
        // A blank table is only for insertion, never an in-place resize.
        if !source.is_empty() || row == 0 || col == 0 || row > 5000 / col {
            return Err("新表格需要正整数行列数，最多 5000 格".into());
        }
        return Grid {
            rows: vec![vec![String::new(); col]; row],
            align: vec![Alignment::None; col],
            eol: "\n",
        }
        .output();
    }
    if action == "create" {
        return Grid::create(source)?.output();
    }
    let mut table = Grid::parse(source)?;
    if action == "parse" {
        return table.output();
    }
    if action == "resize" {
        table.resize(row, col, value == "confirm")?;
        return table.output();
    }
    if row >= table.rows.len() || col >= table.align.len() {
        return Err("单元格坐标超出表格范围".into());
    }
    let original = (table.rows.len(), table.align.len());
    let mut end = row + 1;
    match action {
        "paste" | "pasteCells" => end = table.paste(row, col, value)?,
        "set" | "setCell" => {
            if value.len() > MAX_BYTES {
                return Err(TOO_BIG.into());
            }
            if value.contains(['\r', '\n']) {
                return Err("单元格不能跨行，请使用 <br> 换行".into());
            }
            table.rows[row][col] = value.to_owned();
        }
        "row" | "rowBefore" => {
            if action == "rowBefore" && row == 0 {
                return Err("表头前不能插入数据行".into());
            }
            let width = table.align.len();
            if table.rows.len() >= MAX_CELLS / width {
                return Err(TOO_BIG.into());
            }
            table.rows.insert(
                row + usize::from(action == "row"),
                vec![String::new(); width],
            );
        }
        "column" | "columnBefore" => {
            if table.align.len() >= MAX_CELLS / table.rows.len() {
                return Err(TOO_BIG.into());
            }
            let target = col + usize::from(action == "column");
            table.align.insert(target, Alignment::None);
            for cells in &mut table.rows {
                cells.insert(target, String::new());
            }
        }
        "delRow" => {
            if row == 0 {
                return Err("表头不能删除".into());
            }
            table.rows.remove(row);
        }
        "delColumn" => {
            if table.align.len() == 1 {
                return Err("请至少保留一列".into());
            }
            table.align.remove(col);
            for cells in &mut table.rows {
                cells.remove(col);
            }
        }
        "align" => {
            table.align[col] = match value {
                "left" => Alignment::Left,
                "center" => Alignment::Center,
                "right" => Alignment::Right,
                "none" => Alignment::None,
                _ => return Err("无效的列对齐方式".into()),
            };
        }
        "swapRow" | "swapColumn" => {
            let index = value.parse::<usize>().map_err(|_| "无效的目标位置")?;
            if action == "swapRow" {
                if row == 0 || index == 0 || index >= table.rows.len() {
                    return Err("只能交换数据行".into());
                }
                table.rows.swap(row, index);
            } else {
                if index >= table.align.len() {
                    return Err("目标列超出范围".into());
                }
                table.align.swap(col, index);
                for cells in &mut table.rows {
                    cells.swap(col, index)
                }
            }
        }
        "up" | "down" => {
            let target = match action {
                "up" if row > 1 => row - 1,
                "down" if row > 0 && row + 1 < table.rows.len() => row + 1,
                _ => return Err("无法移出数据行范围".into()),
            };
            table.rows.swap(row, target);
        }
        "left" | "right" => {
            let target = match action {
                "left" if col > 0 => col - 1,
                "right" if col + 1 < table.align.len() => col + 1,
                _ => return Err("无法移出列范围".into()),
            };
            table.align.swap(col, target);
            for cells in &mut table.rows {
                cells.swap(col, target);
            }
        }
        _ => return Err("无效的表格操作".into()),
    }
    // The canonical parser and structural commands keep their original
    // output contract. In-place edits can keep the author's physical rows.
    if matches!(action, "setCell" | "pasteCells")
        && original == (table.rows.len(), table.align.len())
    {
        return preserve::edited(source, table, row..end);
    }
    table.output()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "|长度|单位|\n|:---|---:|\n|12|米|\n|13|寸|";

    #[test]
    fn blank_grid_round_trips_without_placeholder_text_or_an_extra_row() {
        for (height, width) in [(1, 1), (2, 2), (10, 6), (1, 8), (100, 50)] {
            let result = grid("", "blank", height, width, "").unwrap();
            let text = result["source"].as_str().unwrap();
            assert_eq!(result["rows"], json!(vec![vec![""; width]; height]));
            assert_eq!(grid(text, "parse", 0, 0, "").unwrap(), result);
        }
        for (height, width) in [(1, 0), (0, 1), (1, usize::MAX), (5001, 1)] {
            assert!(grid("", "blank", height, width, "").is_err());
        }
        assert!(grid(SAMPLE, "blank", 2, 2, "").is_err());
    }

    #[test]
    fn resize_keeps_alignment_and_protects_cropped_data() {
        let wide = grid(SAMPLE, "resize", 11, 7, "").unwrap();
        assert_eq!(wide["rows"].as_array().unwrap().len(), 11);
        assert_eq!(wide["rows"][1][1], "米");
        assert_eq!(
            wide["align"],
            json!(["left", "right", "none", "none", "none", "none", "none"])
        );
        let s = wide["source"].as_str().unwrap();
        assert_eq!(grid(s, "resize", 3, 2, "").unwrap(), parse(SAMPLE));
        assert!(grid(s, "resize", 2, 1, "").is_err());
        assert_eq!(
            grid(s, "resize", 2, 1, "confirm").unwrap()["rows"],
            json!([["长度"], ["12"]])
        );
        for (rows, cols) in [(0, 1), (2, 0), (usize::MAX, usize::MAX)] {
            assert!(grid(SAMPLE, "resize", rows, cols, "confirm").is_err());
        }
    }

    #[test]
    fn paste_grows_both_axes_and_preserves_unrelated_cells() {
        let pasted = grid(
            SAMPLE,
            "paste",
            2,
            1,
            "\"a\tb\"\t中|文\t\r\n\"\"\"引号\"\"\"\t**新**\r\n",
        )
        .unwrap();
        assert_eq!(
            pasted["rows"],
            json!([
                ["长度", "单位", "", ""],
                ["12", "米", "", ""],
                ["13", "a\tb", "中|文", ""],
                ["", "\"引号\"", "**新**", ""]
            ])
        );
        assert_eq!(pasted["align"], json!(["left", "right", "none", "none"]));
        assert_eq!(parse(pasted["source"].as_str().unwrap()), pasted);
        assert!(grid(SAMPLE, "paste", 0, 0, "\"a\nb\"\tc").is_err());
        assert!(grid(SAMPLE, "paste", 0, 1, &"\t".repeat(5000)).is_err());
        assert!(grid(SAMPLE, "paste", 1, 1, &"\n".repeat(5000)).is_err());
    }

    #[test]
    fn edit_literal_pipes_and_markdown_without_touching_neighbors() {
        for text in [
            "",
            " ",
            "  12   ",
            "a|b",
            "\\|",
            "\\\\||",
            "反斜杠\\",
            "**强调**",
            "🚀\t",
        ] {
            let result = grid(SAMPLE, "set", 1, 0, text).unwrap();
            assert_eq!(
                result["rows"],
                json!([["长度", "单位"], [text, "米"], ["13", "寸"]])
            );
            assert_eq!(parse(result["source"].as_str().unwrap()), result);
        }
        let result = grid(SAMPLE, "set", 0, 1, "中|英").unwrap();
        assert!(
            result["source"]
                .as_str()
                .unwrap()
                .starts_with("| 长度 | 中\\|英 |")
        );
    }

    #[test]
    fn insert_row_after_header_or_last_cell() {
        let first = grid(SAMPLE, "row", 0, 0, "").unwrap();
        assert_eq!(
            first["rows"],
            json!([["长度", "单位"], ["", ""], ["12", "米"], ["13", "寸"]])
        );
        let last = grid(SAMPLE, "row", 2, 1, "").unwrap();
        assert_eq!(last["rows"][3], json!(["", ""]));
        assert_eq!(parse(last["source"].as_str().unwrap()), last);
    }

    #[test]
    fn insert_on_both_leading_edges_keeps_header_and_alignment() {
        let added = grid(SAMPLE, "columnBefore", 1, 0, "").unwrap();
        assert_eq!(added["rows"][0], json!(["", "长度", "单位"]));
        assert_eq!(added["rows"][2], json!(["", "13", "寸"]));
        assert_eq!(added["align"], json!(["none", "left", "right"]));
        let added = grid(SAMPLE, "rowBefore", 1, 0, "").unwrap();
        assert_eq!(added["rows"][0], json!(["长度", "单位"]));
        assert_eq!(added["rows"][1], json!(["", ""]));
        assert_eq!(added["rows"][2], json!(["12", "米"]));
        assert!(grid(SAMPLE, "rowBefore", 0, 1, "").is_err());
    }

    #[test]
    fn insert_column_keeps_neighbors_and_their_alignments() {
        let result = grid(SAMPLE, "column", 1, 0, "").unwrap();
        assert_eq!(
            result["rows"],
            json!([["长度", "", "单位"], ["12", "", "米"], ["13", "", "寸"]])
        );
        assert_eq!(result["align"], json!(["left", "none", "right"]));
        let last = grid(SAMPLE, "column", 0, 1, "").unwrap();
        assert_eq!(last["rows"][0], json!(["长度", "单位", ""]));
        assert_eq!(parse(last["source"].as_str().unwrap()), last);
    }

    #[test]
    fn remove_data_rows_while_protecting_header() {
        assert!(grid(SAMPLE, "delRow", 0, 1, "").is_err());
        let result = grid(SAMPLE, "delRow", 1, 1, "").unwrap();
        assert_eq!(result["rows"], json!([["长度", "单位"], ["13", "寸"]]));
        let header = grid(result["source"].as_str().unwrap(), "delRow", 1, 0, "").unwrap();
        assert_eq!(header["rows"], json!([["长度", "单位"]]));
        assert_eq!(parse(header["source"].as_str().unwrap()), header);
    }

    #[test]
    fn remove_column_drops_only_its_alignment_and_keeps_last_column() {
        let result = grid(SAMPLE, "delColumn", 2, 0, "").unwrap();
        assert_eq!(result["rows"], json!([["单位"], ["米"], ["寸"]]));
        assert_eq!(result["align"], json!(["right"]));
        assert!(grid(result["source"].as_str().unwrap(), "delColumn", 0, 0, "").is_err());
    }

    #[test]
    fn set_all_alignment_styles_without_editing_cells() {
        for alignment in ["none", "left", "right", "center"] {
            let result = grid(SAMPLE, "align", 1, 0, alignment).unwrap();
            assert_eq!(result["rows"], parse(SAMPLE)["rows"]);
            assert_eq!(result["align"], json!([alignment, "right"]));
            assert_eq!(parse(result["source"].as_str().unwrap()), result);
        }
        assert!(grid(SAMPLE, "align", 0, 0, "middle").is_err());
    }

    #[test]
    fn swap_distant_rows_and_columns_preserves_the_alignment_and_header() {
        let source = "|名|中|值|\n|:---|:---:|---:|\n|甲|🌏|1|\n|乙|x|2|\n|丙|y|3|";
        let cols = grid(source, "swapColumn", 0, 2, "0").unwrap();
        assert_eq!(cols["rows"][0], json!(["值", "中", "名"]));
        assert_eq!(cols["rows"][1], json!(["1", "🌏", "甲"]));
        assert_eq!(cols["align"], json!(["right", "center", "left"]));
        let rows = grid(source, "swapRow", 1, 0, "3").unwrap();
        assert_eq!(rows["rows"][3], json!(["甲", "🌏", "1"]));
        assert_eq!(rows["rows"][2], json!(["乙", "x", "2"]));
        assert!(grid(source, "swapRow", 0, 0, "1").is_err());
        assert!(grid(source, "swapRow", 2, 1, "0").is_err());
        assert!(grid(source, "swapColumn", 0, 1, "33").is_err());
    }

    #[test]
    fn move_data_rows_both_directions_with_fixed_header() {
        let result = grid(SAMPLE, "up", 2, 0, "").unwrap();
        assert_eq!(
            result["rows"],
            json!([["长度", "单位"], ["13", "寸"], ["12", "米"]])
        );
        let restored = grid(result["source"].as_str().unwrap(), "down", 1, 1, "").unwrap();
        assert_eq!(restored, parse(SAMPLE));
        for (action, row) in [
            ("up", 0),
            ("down", 0),
            ("up", 1),
            ("down", 2),
            ("down", usize::MAX),
        ] {
            assert!(grid(SAMPLE, action, row, 0, "").is_err());
        }
    }

    #[test]
    fn move_header_data_and_alignment_together() {
        let result = grid(SAMPLE, "right", 2, 0, "").unwrap();
        assert_eq!(
            result["rows"],
            json!([["单位", "长度"], ["米", "12"], ["寸", "13"]])
        );
        assert_eq!(result["align"], json!(["right", "left"]));
        let restored = grid(result["source"].as_str().unwrap(), "left", 0, 1, "").unwrap();
        assert_eq!(restored, parse(SAMPLE));
        for (action, col) in [("left", 0), ("right", 1), ("right", usize::MAX)] {
            assert!(grid(SAMPLE, action, 1, col, "").is_err());
        }
    }

    #[test]
    fn invalid_edits_return_errors() {
        for (r, c, v) in [
            (usize::MAX, 0, "x"),
            (0, usize::MAX, "x"),
            (0, 0, "x\ny"),
            (0, 0, "x\ry"),
        ] {
            assert!(grid(SAMPLE, "set", r, c, v).is_err());
        }
        assert!(grid(SAMPLE, "unknown", 0, 0, "").is_err());
    }

    fn parse(source: &str) -> Value {
        grid(source, "parse", 0, 0, "").unwrap()
    }

    #[test]
    fn create_from_one_complete_header_and_supply_an_empty_row() {
        let created = grid("|长度|单位|", "create", 0, 0, "").unwrap();
        assert_eq!(created["source"], "| 长度 | 单位 |\n| --- | --- |\n|  |  |");
        assert_eq!(parse(created["source"].as_str().unwrap()), created);
        let escaped = grid(" |a\\|b|| \r\n", "create", 0, 0, "").unwrap();
        assert_eq!(escaped["rows"], json!([["a|b", ""], ["", ""]]));
        assert!(escaped["source"].as_str().unwrap().contains("\r\n"));
        for invalid in ["|", "a|b", "|a\\|", "|a|b", "|a|\n|b|"] {
            assert!(grid(invalid, "create", 0, 0, "").is_err());
        }
    }

    #[test]
    fn parse_alignments_and_sparse_rows_with_optional_outer_pipes() {
        let parsed = parse("长度|单位|备注|标签\r\n:-|:-:|-:|---\r\n12|米\r\n");
        assert_eq!(
            parsed["rows"],
            json!([["长度", "单位", "备注", "标签"], ["12", "米", "", ""]])
        );
        assert_eq!(parsed["align"], json!(["left", "center", "right", "none"]));
        assert_eq!(
            parsed["source"],
            "| 长度 | 单位 | 备注 | 标签 |\r\n| :--- | :---: | ---: | --- |\r\n| 12 | 米 |  |  |"
        );
        assert_eq!(parse(parsed["source"].as_str().unwrap()), parsed);
    }

    #[test]
    fn escaped_pipes_and_extra_spaces_survive_normalization() {
        let parsed = parse("| A | B | C |\n|---|---|---|\n|  α\\|β  |c\\\\|\\*d\\\\\\|e|");
        assert_eq!(parsed["rows"][1], json!([" α|β ", "c\\\\", "\\*d\\|e"]));
        assert_eq!(parse(parsed["source"].as_str().unwrap()), parsed);
        assert_eq!(parse("||\n|-|")["rows"], json!([[""]]));
    }

    #[test]
    fn reject_invalid_shapes_and_sparse_amplification() {
        for source in [
            "",
            "|",
            "A\n---",
            "|\n|-|",
            "|a|b|\n|-|",
            "|a|\n|::|",
            "|a|\n|-|\n|b|c|",
            "|a|\n|-|\n\n",
        ] {
            assert!(grid(source, "parse", 0, 0, "").is_err(), "{source:?}");
        }
        let sparse = format!(
            "|{}\n|{}\n{}",
            "a|".repeat(1000),
            "-|".repeat(1000),
            "||\n".repeat(250)
        );
        assert!(grid(&sparse, "parse", 0, 0, "").is_err());
    }
}
