//! Incremental Markdown context shared by the desktop reader and WASM.
const PREFIX: usize = 2048;

/// Context just before the first byte of a page. Lines are one-based, pages
/// and UTF-8 byte columns are zero-based. Exclude a leading document BOM.
#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PageContext {
    pub page: u64,
    pub offset: u64,
    pub next: u64,
    pub line: u64,
    pub column: u64,
    pub line_page: u64,
    pub continued: bool,
    pub breaks: u64,
    pub block_line: u64,
    pub block_page: u64,
    pub block_kind: &'static str,
    pub fence: String,
    pub fence_length: u64,
    pub language: String,
    pub table_head: String,
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
struct Table {
    line: u64,
    page: u64,
    last: u64,
    header: String,
}

fn inner_cells(line: &[u8]) -> &[u8] {
    let text = line.trim_ascii();
    let text = text.strip_prefix(b"|").unwrap_or(text);
    text.strip_suffix(b"|").unwrap_or(text)
}

fn table_separator(header: &[u8], line: &[u8]) -> bool {
    let mut columns = 1;
    let mut escape = false;
    for &byte in inner_cells(header) {
        if !escape && byte == b'|' {
            columns += 1;
        }
        escape = !escape && byte == b'\\';
    }
    let mut seen = 0;
    for part in inner_cells(line).split(|&b| b == b'|') {
        let text = part.trim_ascii();
        let text = text.strip_prefix(b":").unwrap_or(text);
        let text = text.strip_suffix(b":").unwrap_or(text);
        if text.is_empty() || !text.iter().all(|&b| b == b'-') {
            return false;
        }
        seen += 1;
    }
    seen == columns
}

#[derive(Clone, serde::Serialize)]
struct Block {
    line: u64,
    page: u64,
    kind: &'static str,
}

// A checkpoint may make a round trip through the browser. Only the native
// scanner's finite set of kinds can become static strings again.
impl<'de> serde::Deserialize<'de> for Block {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(serde::Deserialize)]
        struct Record {
            line: u64,
            page: u64,
            kind: String,
        }
        let Record { line, page, kind } = Record::deserialize(deserializer)?;
        let kind = [
            "paragraph",
            "list",
            "table",
            "quote",
            "code",
            "math",
            "indented",
        ]
        .into_iter()
        .find(|value| **value == kind)
        .ok_or_else(|| serde::de::Error::custom("invalid block kind"))?;
        Ok(Block { line, page, kind })
    }
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
enum Fence {
    Code {
        marker: u8,
        width: u64,
        language: String,
    },
    Dollars,
    Brackets,
}

/// Keep only a bounded prefix for lines spanning one or many pages. Persist
/// facts about the omitted suffix needed to rule out false closing markers.
#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
struct Fragment {
    prefix: Vec<u8>,
    extra: bool,
    tick: bool,
}

impl Fragment {
    fn append(&mut self, text: &[u8]) {
        let n = text.len().min(PREFIX - self.prefix.len());
        self.prefix.extend_from_slice(&text[..n]);
        self.extra |= text[n..].iter().any(|c| !c.is_ascii_whitespace());
        self.tick |= text[n..].contains(&b'`');
    }
}

#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct Cursor {
    offset: u64,
    breaks: u64,
    column: u64,
    line_page: u64,
    block: Option<Block>,
    fence: Option<Fence>,
    pending: Fragment,
    table: Option<Table>,
}

fn indent(line: &[u8]) -> Option<&[u8]> {
    let skip = line.iter().take(4).take_while(|&&c| c == b' ').count();
    (skip < 4).then_some(&line[skip..])
}

impl Cursor {
    /// Ingest consecutive pages with their original Unicode and line endings.
    /// Page boundaries must not split CRLF or a Unicode scalar.
    pub fn consume(&mut self, page: u64, bytes: &[u8]) -> PageContext {
        debug_assert!(self.bounded());
        let mut row = self.context(page);
        self.feed(page, bytes);
        row.next = self.offset;
        row.breaks = self.breaks + 1 - row.line;
        row
    }
    /// Validate external checkpoints before appending another source page.
    /// Accumulated byte counts bound the line and column counters.
    pub(super) fn bounded(&self) -> bool {
        self.pending.prefix.len() <= PREFIX
            && self.pending.prefix.len() as u64 <= self.column
            && self.column <= self.offset
            && self.breaks <= self.offset
            && self.offset < u64::MAX / 2
            && self
                .block
                .as_ref()
                .is_none_or(|b| b.line > 0 && b.line <= self.breaks)
            && self.table.as_ref().is_none_or(|t| {
                t.header.len() <= PREFIX && t.line > 0 && t.line <= t.last && t.last <= self.breaks
            })
            && match &self.fence {
                Some(Fence::Code {
                    marker,
                    width,
                    language,
                }) => matches!(marker, b'~' | b'\x60') && *width >= 3 && language.len() <= 240,
                _ => true,
            }
    }

    fn start(&mut self, kind: &'static str) {
        self.block = Some(Block {
            line: self.breaks + 1,
            page: self.line_page,
            kind,
        });
    }

    fn table_line(&mut self, bytes: &[u8], length: u64) -> bool {
        if !bytes.contains(&b'|') {
            self.table = None;
            return false;
        }
        if let Some(table) = self.table.as_mut().filter(|t| t.last == self.breaks) {
            if table.last > table.line {
                table.last += 1;
                return true;
            }
            if length <= PREFIX as u64 && table_separator(table.header.as_bytes(), bytes) {
                self.block = Some(Block {
                    line: table.line,
                    page: table.page,
                    kind: "table",
                });
                table.last += 1;
                if table.header.len() + 1 + bytes.len() <= PREFIX {
                    table.header.push('\n');
                    table
                        .header
                        .push_str(std::str::from_utf8(bytes).unwrap_or_default());
                } else {
                    table.header.clear();
                }
                return true;
            }
        }
        self.table = (length < PREFIX as u64).then(|| Table {
            line: self.breaks + 1,
            page: self.line_page,
            last: self.breaks + 1,
            header: std::str::from_utf8(bytes).unwrap_or_default().to_owned(),
        });
        false
    }

    // This is a coarse continuation hint, not the document renderer. Only
    // complete physical lines change the state at a page boundary.
    fn complete_line(&mut self, line: &[u8], length: u64, extra: bool, tick: bool) {
        if let Some(fence) = &self.fence {
            let closed = !extra
                && match fence {
                    Fence::Code { marker, width, .. } => indent(line).is_some_and(|text| {
                        let run = text.iter().take_while(|&&c| c == *marker).count();
                        run as u64 >= *width && text[run..].trim_ascii().is_empty()
                    }),
                    Fence::Dollars => line.trim_ascii() == b"$$",
                    Fence::Brackets => line.trim_ascii() == br"\]",
                };
            if closed {
                self.fence = None;
                self.block = None;
            }
            return;
        }
        if !extra && line.trim_ascii().is_empty() {
            self.block = None;
            return;
        }
        let Some(text) = indent(line) else {
            if self.block.is_none() {
                self.start("indented");
            }
            return;
        };
        if !extra && matches!(text.trim_ascii(), b"$$" | br"\[") {
            self.fence = Some(if text.starts_with(b"$$") {
                Fence::Dollars
            } else {
                Fence::Brackets
            });
            self.start("math");
            return;
        }
        if let Some(&marker @ (b'`' | b'~')) = text.first() {
            let width = text.iter().take_while(|&&c| c == marker).count();
            let info = &text[width..];
            if width >= 3 && (marker != b'`' || (!tick && !info.contains(&b'`'))) {
                let token = info
                    .trim_ascii()
                    .split(u8::is_ascii_whitespace)
                    .next()
                    .unwrap_or_default();
                let language = String::from_utf8_lossy(&token[..token.len().min(80)]).into_owned();
                self.start(if language == "math" { "math" } else { "code" });
                self.fence = Some(Fence::Code {
                    marker,
                    width: width as u64,
                    language,
                });
                return;
            }
        }
        if text.starts_with(b"#") {
            let stars = text.iter().take_while(|&&c| c == b'#').count();
            if stars <= 6 && text.get(stars).is_none_or(u8::is_ascii_whitespace) {
                self.block = None;
                return;
            }
        }
        if self.table_line(line, length) {
            return;
        }
        if self.block.as_ref().is_some_and(|b| b.kind == "table") {
            self.block = None;
        }
        let kind = match text {
            [b'>', ..] => "quote",
            [b'+' | b'-' | b'*', b' ' | b'\t', ..] => "list",
            [b'0'..=b'9', ..]
                if matches!(
                    text.iter().position(|b| !b.is_ascii_digit()),
                    Some(n @ 1..=9) if matches!(&text[n..], [b'.' | b')', b' ' | b'\t', ..])
                ) =>
            {
                "list"
            }
            _ => "paragraph",
        };
        if self
            .block
            .as_ref()
            .is_none_or(|b| kind != "paragraph" && b.kind != kind)
        {
            self.start(kind);
        }
    }

    pub(super) fn feed(&mut self, page: u64, bytes: &[u8]) {
        self.offset += bytes.len() as u64;
        let text = if page == 0 {
            bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes)
        } else {
            bytes
        };
        let mut start = 0;
        for end in memchr::memchr2_iter(b'\n', b'\r', text) {
            if end < start {
                continue;
            } // second byte of CRLF
            if self.column > 0 {
                let mut row = std::mem::take(&mut self.pending);
                row.append(&text[start..end]);
                self.complete_line(
                    &row.prefix,
                    self.column + (end - start) as u64,
                    row.extra,
                    row.tick,
                );
                self.column = 0;
            } else {
                self.complete_line(&text[start..end], (end - start) as u64, false, false);
            }
            self.breaks += 1;
            start = end + 1;
            if text[end] == b'\r' && text.get(start) == Some(&b'\n') {
                start += 1;
            }
            self.line_page = page + u64::from(start == text.len());
        }
        if start < text.len() {
            self.pending.append(&text[start..]);
            self.column += (text.len() - start) as u64;
        }
    }

    fn context(&self, page: u64) -> PageContext {
        let (fence, length, language) = match &self.fence {
            None => (String::new(), 0, String::new()),
            Some(Fence::Brackets) => (r"\[".into(), 2, "math".into()),
            Some(Fence::Dollars) => ("$$".into(), 2, "math".into()),
            Some(Fence::Code {
                marker,
                width,
                language,
            }) => (
                char::from(*marker)
                    .to_string()
                    .repeat((*width).min(64) as usize),
                *width,
                language.clone(),
            ),
        };
        PageContext {
            page,
            offset: self.offset,
            next: 0,
            line: self.breaks + 1,
            column: self.column,
            line_page: self.line_page,
            continued: self.column > 0,
            breaks: 0,
            block_page: self.block.as_ref().map_or(self.line_page, |b| b.page),
            block_line: self.block.as_ref().map_or(self.breaks + 1, |b| b.line),
            block_kind: self.block.as_ref().map_or("", |b| b.kind),
            fence,
            fence_length: length,
            language,
            table_head: self
                .table
                .as_ref()
                .filter(|t| t.last == self.breaks && t.last > t.line)
                .map(|t| t.header.clone())
                .unwrap_or_default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn code_and_display_math_survive_partial_opening_and_closing_lines() {
        let mut state = Cursor::default();
        state.feed(0, b"head\n\n  ``");
        state.feed(1, b"``rust extra\r\ncode\n```\n$$\n");
        let row = state.context(2);
        assert_eq!((row.block_line, row.block_page), (3, 0));
        assert_eq!((row.line, row.column, row.line_page), (7, 0, 2));
        assert_eq!((&*row.fence, &*row.language), ("````", "rust"));
        state.feed(2, b"````");
        state.feed(3, b" \n$$\n\nx\n\\]\n");
        assert_eq!(state.context(4).fence, "$$");
        assert_eq!(state.context(4).block_kind, "math");
        state.feed(4, b"$$\n\\[\nformula\n$$\n");
        assert_eq!(state.context(5).fence, "\\[");
        state.feed(5, b"\\]\n~~~math\n");
        let row = state.context(6);
        assert_eq!((&*row.fence, &*row.language), ("~~~", "math"));
        state.feed(6, b"~~~~\n$$x$$\n```bad`info\n");
        assert!(state.context(7).fence.is_empty());
    }
}
#[test]
fn table_heads_require_matching_cells_and_bounded_context() {
    let mut state = Cursor::default();
    state.feed(0, b"head\n\n | a\\|b |");
    state.feed(1, b" c |\r\n|:----|--:|\n1|2\n");
    let row = state.context(2);
    assert_eq!(row.block_kind, "table");
    assert_eq!((row.block_page, row.block_line), (0, 3));
    assert_eq!(row.table_head, " | a\\|b | c |\n|:----|--:|");
    state.feed(2, b"\nA|B\n---|---|---\n");
    assert!(state.context(3).table_head.is_empty());
    state.feed(3, b"A|B\n---|---\n");
    assert_eq!(state.context(4).table_head, "A|B\n---|---");
    state.feed(4, format!("\n{}|B\n---|---\n", "a".repeat(2047)).as_bytes());
    assert!(state.context(5).table_head.is_empty());
}
