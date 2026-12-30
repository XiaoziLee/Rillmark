//! Incremental heading discovery for both WASM and the desktop reader.
//! Only retain the unfinished line, a possible Setext title and fence state.
//! Coordinates match the editor's BOM-free, LF-normalized UTF-16 text.
use serde::{Deserialize, Serialize};

const MAX_TITLE: usize = 2048;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Scanner {
    #[serde(default, rename = "writingTitles")]
    writing_titles: bool,
    fence: Option<Fence>,
    partial: Option<Line>,
    #[serde(default)]
    comment_end: CommentEnd,
    paragraph: Option<Line>,
}

// A comment may close far beyond the retained title prefix. Track only
// whether the line contains "-->" and up to two trailing '-' characters.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct CommentEnd {
    found: bool,
    dashes: u8,
}

impl CommentEnd {
    fn push(&mut self, part: &str) {
        if self.found || part.is_empty() {
            return;
        }
        self.found = (self.dashes == 2 && part.starts_with('>'))
            || (self.dashes >= 1 && part.starts_with("->"))
            || part.contains("-->");
        self.dashes = match part.as_bytes() {
            [b'-'] if self.dashes > 0 => 2,
            [.., b'-', b'-'] => 2,
            [.., b'-'] => 1,
            _ => 0,
        };
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
enum Fence {
    Code(u8, usize),
    Math,
    Brackets,
    Metadata(u8),
    Comment,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Line {
    page: u64,
    offset: usize,
    text: String,
    overflow: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Heading {
    pub page: u64,
    pub offset: usize,
    pub level: u8,
    pub source: String,
}

impl Line {
    fn new(page: u64, offset: usize) -> Self {
        Self {
            page,
            offset,
            text: String::new(),
            overflow: false,
        }
    }

    fn push(&mut self, part: &str) {
        if self.overflow {
            return;
        }
        let n = part.floor_char_boundary(MAX_TITLE.saturating_sub(self.text.len()).min(part.len()));
        self.text.push_str(&part[..n]);
        self.overflow = n < part.len();
    }
}

fn emit(page: u64, offset: usize, level: u8, title: &str, overflow: bool, rows: &mut Vec<Heading>) {
    let mut source = title.trim().to_owned();
    if overflow {
        source.push('…');
    }
    rows.push(Heading {
        page,
        offset,
        level,
        source,
    });
}

fn indent(line: &str) -> Option<&str> {
    let n = line.bytes().take(4).take_while(|&c| c == b' ').count();
    (n < 4 && line.as_bytes().get(n) != Some(&b'\t')).then_some(&line[n..])
}

impl Scanner {
    /// Feed consecutive physical pieces, never splitting a CRLF or Unicode scalar.
    /// A dense in-memory document uses page 0 with an explicit UTF-16 base.
    pub fn feed(&mut self, page: u64, base: usize, raw: &str, last: bool, rows: &mut Vec<Heading>) {
        let text = if page == 0 && base == 0 {
            raw.strip_prefix('\u{feff}').unwrap_or(raw)
        } else {
            raw
        };
        let mut start = 0;
        let mut offset = base;
        for end in memchr::memchr2_iter(b'\n', b'\r', text.as_bytes()) {
            if end < start {
                continue;
            }
            let part = &text[start..end];
            self.finish(page, offset, part, rows);
            let units = if part.is_ascii() {
                part.len()
            } else {
                part.encode_utf16().count()
            };
            offset = offset.saturating_add(units + 1);
            start = end + 1;
            if text.as_bytes()[end] == b'\r' && text.as_bytes().get(start) == Some(&b'\n') {
                start += 1;
            }
        }
        if last {
            self.finish(page, offset, &text[start..], rows);
        } else if start < text.len() {
            self.comment_end.push(&text[start..]);
            self.partial
                .get_or_insert_with(|| Line::new(page, offset))
                .push(&text[start..]);
        }
    }

    fn finish(&mut self, page: u64, offset: usize, part: &str, rows: &mut Vec<Heading>) {
        if let Some(mut line) = self.partial.take() {
            line.push(part);
            let mut end = std::mem::take(&mut self.comment_end);
            end.push(part);
            self.line(
                line.page,
                line.offset,
                &line.text,
                line.overflow,
                end.found,
                rows,
            );
        } else {
            let n = part.floor_char_boundary(part.len().min(MAX_TITLE));
            let possible_comment = matches!(self.fence, Some(Fence::Comment))
                || part.starts_with("<!--")
                || (part.starts_with(' ') && indent(part).is_some_and(|s| s.starts_with("<!--")));
            let closes = possible_comment && part.contains("-->");
            self.line(page, offset, &part[..n], n < part.len(), closes, rows);
        }
    }

    fn line(
        &mut self,
        page: u64,
        offset: usize,
        line: &str,
        overflow: bool,
        closes_comment: bool,
        rows: &mut Vec<Heading>,
    ) {
        let mut previous = self.paragraph.take();
        if let Some(fence) = &self.fence {
            let close = match *fence {
                Fence::Code(marker, width) => {
                    !overflow
                        && indent(line).is_some_and(|s| {
                            let len = s.bytes().take_while(|&b| b == marker).count();
                            len >= width && s[len..].trim_ascii().is_empty()
                        })
                }
                Fence::Math => line.trim() == "$$",
                Fence::Brackets => line.trim() == r"\]",
                Fence::Metadata(b'-') => matches!(line.trim(), "---" | "..."),
                Fence::Metadata(_) => line.trim() == "+++",
                Fence::Comment => closes_comment,
            };
            if close {
                self.fence = None;
            }
            return;
        }
        let Some(s) = indent(line).map(str::trim_ascii_end) else {
            return;
        };
        let Some(&first) = s.as_bytes().first() else {
            return;
        };
        if first == b'#' {
            let n = s.bytes().take_while(|&b| b == b'#').count();
            if n <= 6
                && s.as_bytes()
                    .get(n)
                    .is_none_or(|c| matches!(*c, b' ' | b'\t'))
            {
                let mut title = &s[n..];
                let stripped = title.trim_end_matches('#');
                if !overflow && stripped.ends_with([' ', '\t']) {
                    title = stripped;
                }
                emit(page, offset, n as u8, title, overflow, rows);
                return;
            }
        }
        let open = match first {
            b'`' | b'~' => {
                let n = s.bytes().take_while(|&b| b == first).count();
                (n >= 3 && (first != b'`' || !s[n..].contains('`')))
                    .then_some(Fence::Code(first, n))
            }
            b'$' if s == "$$" => Some(Fence::Math),
            b'\\' if s == r"\[" => Some(Fence::Brackets),
            b'-' | b'+' if page == 0 && offset == 0 && matches!(s, "---" | "+++") => {
                Some(Fence::Metadata(first))
            }
            b'<' if s.starts_with("<!--") && !closes_comment => Some(Fence::Comment),
            _ => None,
        };
        if open.is_some() {
            self.fence = open;
            return;
        }
        if matches!(first, b'=' | b'-') && s.bytes().all(|b| b == first) {
            if let Some(title) = previous {
                emit(
                    title.page,
                    title.offset,
                    if first == b'=' { 1 } else { 2 },
                    &title.text,
                    title.overflow,
                    rows,
                );
            }
            return;
        }
        // Do not promote nested headings or thematic separators to the outline.
        if matches!(first, b'>' | b'|')
            || matches!(s.as_bytes(), [b'-' | b'+' | b'*', b' ' | b'\t', ..])
            || (matches!(first, b'*' | b'_' | b'-')
                && s.len() >= 3
                && s.bytes().all(|b| b == first || b.is_ascii_whitespace()))
        {
            return;
        }
        // Match the writing surface even if the underline arrives in
        // another batch. Keep the title's own page and UTF-16 offset.
        if self.writing_titles {
            previous = None;
        }
        let title = previous.get_or_insert_with(|| Line::new(page, offset));
        if !title.text.is_empty() {
            title.push(" ");
        }
        title.push(s);
        title.overflow |= overflow;
        self.paragraph = previous;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writing_outline_carries_only_the_last_line_across_batches() {
        let mut scanner: Scanner = serde_json::from_str(r#"{"writingTitles":true}"#).unwrap();
        let mut rows = Vec::new();
        scanner.feed(0, 0, "\u{feff}Early\r\nNext", false, &mut rows);
        scanner.feed(1, 0, "🌙\r\n**晚", false, &mut rows);
        let wire = serde_json::to_string(&scanner).unwrap();
        let mut resumed: Scanner = serde_json::from_str(&wire).unwrap();
        resumed.feed(2, 0, "霞**\r\n--", false, &mut rows);
        resumed.feed(3, 0, "-\n\n### Day ###\n", true, &mut rows);
        assert_eq!(rows.len(), 2);
        assert_eq!(
            rows[0],
            Heading {
                page: 1,
                offset: 3,
                level: 2,
                source: "**晚霞**".into()
            }
        );
        assert_eq!(rows[1].source, "Day");
        let mut ordinary = Vec::new();
        Scanner::default().feed(0, 0, "Early\nNext\n---", true, &mut ordinary);
        assert_eq!(ordinary[0].source, "Early Next");
    }

    #[test]
    fn incremental_titles_ignore_nested_examples_and_track_normalized_coordinates() {
        let parts = [
            "\u{feff}😀\r\n# 🧪 **标",
            "题** ###\r\n\n  ~~~~md\n# 假\n~~~\n",
            "## 示例\n~~~~\n> # 引用\n\n标题\n",
            "---\n\n#### 尾声",
        ];
        let mut scan = Scanner::default();
        let mut rows = vec![];
        for (i, part) in parts.iter().enumerate() {
            scan.feed(i as u64, 0, part, i + 1 == parts.len(), &mut rows);
            scan = serde_json::from_str(&serde_json::to_string(&scan).unwrap()).unwrap();
        }
        assert_eq!(
            rows,
            [
                Heading {
                    page: 0,
                    offset: 3,
                    level: 1,
                    source: "🧪 **标题**".into()
                },
                Heading {
                    page: 2,
                    offset: "## 示例\n~~~~\n> # 引用\n\n".encode_utf16().count(),
                    level: 2,
                    source: "标题".into()
                },
                Heading {
                    page: 3,
                    offset: 5,
                    level: 4,
                    source: "尾声".into()
                },
            ]
        );
    }

    #[test]
    fn suppress_front_matter_equations_comments_and_indented_code() {
        let mut scan = Scanner::default();
        let mut rows = vec![];
        scan.feed(0,0,"---\n# 示例\n---\n$$\n# 公式\n$$\n\\[\n# 不可见\n\\]\n<!--\n# 注释\n-->\n    # 源码\n#有效吗\n\n###\n",true,&mut rows);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].source, "");
        assert_eq!(rows[0].level, 3);
    }

    #[test]
    fn long_comments_and_split_closers_agree_with_short_lines_and_never_expose_code() {
        fn titles(parts: &[&str]) -> Vec<String> {
            let mut scan = Scanner::default();
            let mut rows = Vec::new();
            for (page, part) in parts.iter().enumerate() {
                scan.feed(page as u64, 0, part, page + 1 == parts.len(), &mut rows);
                if let Some(line) = &scan.partial {
                    assert!(line.text.len() <= MAX_TITLE);
                }
                let wire = serde_json::to_string(&scan).unwrap();
                scan = serde_json::from_str(&wire).unwrap();
            }
            rows.into_iter().map(|row| row.source).collect()
        }
        fn sample(inner: &str) -> String {
            format!(
                "# 头\r\n<!-- {inner} --> <!-- 第二条 -->\r\n## 一\n<!-- 多行\n# 隐藏\n{inner} -->\n# 二\n~~~html\n<!-- {inner} -->\n# 代码\n~~~\n<!-- {inner} -->\n## 尾🪐"
            )
        }
        let short = titles(&[&sample("甲")]);
        assert_eq!(short, ["头", "一", "二", "尾🪐"]);
        for amount in [MAX_TITLE - 7, MAX_TITLE - 6, MAX_TITLE - 5, 65536 + 3] {
            let text = sample(&("x".repeat(amount) + "🪐"));
            assert_eq!(titles(&[&text]), short);
            let mut splits = Vec::new();
            let mut start = 0;
            for (i, _) in text.match_indices("-->") {
                splits.extend([&text[start..i + 1], &text[i + 1..i + 2]]);
                start = i + 2;
            }
            splits.push(&text[start..]);
            assert_eq!(titles(&splits), short);
        }
        assert_eq!(
            titles(&["<!-- --", "\n>\n# 隐藏\n-", "-", ">\n# 末行"]),
            ["末行"]
        );
        assert_eq!(titles(&["<!--", " 甲-", "->", "\n# 闭合"]), ["闭合"]);
        assert_eq!(titles(&["<!--", " 甲--", ">\n# 闭合"]), ["闭合"]);
        let last = "\n# 结束";
        for edge in [1, 2] {
            let line = " <!-- ".to_owned() + &"a".repeat(65536 - 6 - edge) + "-->";
            assert_eq!(titles(&[&line[..65536], &line[65536..], last]), ["结束"]);
        }
        assert!(titles(&["<!--", "🪐", "-", "-\n>", "\n# 不应显示"]).is_empty());
    }

    #[test]
    fn bounded_memory_and_dense_positions() {
        let mut scan = Scanner::default();
        let mut rows = vec![];
        let giant = "文".repeat(65536);
        for i in 0..4 {
            scan.feed(0, i * 65536, &giant, false, &mut rows);
        }
        assert!(scan.partial.as_ref().unwrap().text.len() <= MAX_TITLE);
        scan.feed(0, 4 * 65536, "\r\n\r\n## 章", true, &mut rows);
        assert_eq!(rows[0].offset, 4 * 65536 + 2);
        assert_eq!(rows[0].source, "章");
    }
}
