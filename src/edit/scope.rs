//! Plan exactly one source replacement and the resulting UTF-16 selection.
//! The caller can supply a bounded slice of a paged document. Its outer
//! units are not safe editing targets unless a real boundary is known.
use super::{byte, units};
use serde::{Deserialize, Serialize};
use std::ops::Range;
use unicode_segmentation::UnicodeSegmentation;
mod style;

#[derive(Default, Deserialize)]
#[serde(default)]
pub(crate) struct Scope {
    truncated_left: bool,
    truncated_right: bool,
    // A platform word breaker can combine individual Han characters into
    // dictionary words. Its proposed ranges are validated below.
    words: Vec<[usize; 2]>,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Plan {
    from: usize,
    to: usize,
    text: String,
    start: usize,
    end: usize,
}

fn lines(text: &str) -> Vec<Range<usize>> {
    let mut at = 0;
    text.split('\n')
        .map(|line| {
            let start = at;
            at += line.len() + 1;
            start..start + line.len()
        })
        .collect()
}

fn sentences(text: &str) -> Vec<Range<usize>> {
    text.split_sentence_bound_indices()
        .filter_map(|(start, part)| {
            let body = part.trim();
            let from = start + part.len() - part.trim_start().len();
            (!body.is_empty()).then_some(from..from + body.len())
        })
        .collect()
}

fn token(s: &str) -> bool {
    s.chars().any(|c| {
        c.is_alphanumeric()
            || c == '_'
            || matches!(c,'\u{2600}'..='\u{27ff}'|'\u{1f000}'..='\u{1faff}')
    })
}

fn words(text: &str, hints: &[[usize; 2]]) -> Result<Vec<Range<usize>>, String> {
    if hints.is_empty() {
        return Ok(text
            .split_word_bound_indices()
            .filter(|(_, s)| token(s))
            .map(|(i, s)| i..i + s.len())
            .collect());
    }
    let mut count = 0;
    let mut boundaries = text
        .grapheme_indices(true)
        .map(|(i, s)| {
            let offset = count;
            count += units(s);
            (offset, i)
        })
        .chain(std::iter::once((units(text), text.len())))
        .peekable();
    let mut edge = |pos| {
        while boundaries.peek().is_some_and(|(n, _)| *n < pos) {
            boundaries.next();
        }
        boundaries
            .peek()
            .filter(|(n, _)| *n == pos)
            .map(|(_, i)| *i)
            .ok_or("词界无效")
    };
    let mut result = Vec::new();
    for &[left, right] in hints {
        let (a, b) = (edge(left)?, edge(right)?);
        if a >= b || text[a..b].contains(char::is_whitespace) {
            return Err("词界无效".into());
        }
        result.push(a..b);
    }
    Ok(result)
}

/// A caret at the end of a unit still addresses that unit unless a new
/// one starts there. A selection ending at column zero excludes that line.
fn target(text: &str, ranges: &[Range<usize>], a: usize, b: usize) -> Option<(usize, usize)> {
    let i = ranges
        .iter()
        .position(|r| r.contains(&a) || r.start == a)
        .or_else(|| ranges.iter().rposition(|r| a == b && r.end == a))
        .or_else(|| {
            ranges.iter().position(|r| r.start >= a).filter(|i| {
                if a == b {
                    !text[a..ranges[*i].start].contains('\n')
                } else {
                    ranges[*i].start < b
                }
            })
        })?;
    let j = if b <= ranges[i].end {
        i
    } else {
        ranges.iter().rposition(|r| r.start < b).unwrap_or(i).max(i)
    };
    Some((i, j))
}

impl Scope {
    pub fn apply(
        &self,
        text: &str,
        start: usize,
        end: usize,
        action: &str,
        value: &str,
    ) -> Result<Plan, String> {
        let a = byte(text, start).ok_or("选区起点无效")?;
        let b = byte(text, end).ok_or("选区终点无效")?;
        if a > b {
            return Err("选区方向错误".into());
        }
        let ranges = match value {
            "line" => lines(text),
            "block" => crate::stream::source_blocks(text, !self.truncated_right),
            "word" => words(text, &self.words)?,
            "sentence" => sentences(text),
            "style" => style::siblings(text, a, b, action == "select")?,
            _ => return Err("未知编辑范围".into()),
        };
        let (i, j) = target(text, &ranges, a, b).ok_or("当前位置没有可用的编辑范围")?;
        let selected = ranges[i].start..ranges[j].end;
        let before = i.checked_sub(1).map(|idx| &ranges[idx]);
        let after = ranges.get(j + 1);
        let check = |r: &Range<usize>| {
            if (self.truncated_left && r.start == 0)
                || (self.truncated_right && r.end == text.len())
            {
                return Err("范围超出已加载的文稿，请先手动选择原文");
            }
            Ok(())
        };
        check(&selected)?;
        let content = &text[selected.clone()];
        let (mut from, mut to) = (selected.start, selected.end);
        let mut replacement = String::new();
        let mut at = units(&text[..from]);
        let mut length = units(content);
        match action {
            "select" => to = from,
            "delete" => {
                match value {
                    "line" | "block" => {
                        if let Some(neighbor) = after {
                            to = neighbor.start
                        } else if let Some(neighbor) = before {
                            from = neighbor.end
                        }
                    }
                    "style" => {}
                    _ => {
                        let trailing = text[to..].trim_start_matches([' ', '\t']);
                        if trailing.len() < text.len() - to {
                            to = text.len() - trailing.len()
                        } else if text[to..].is_empty() || text[to..].starts_with('\n') {
                            from = text[..from].trim_end_matches([' ', '\t']).len()
                        }
                    }
                }
                at = units(&text[..from]);
                length = 0;
            }
            "previous" | "next" => {
                let left = action == "previous";
                let neighbor = if left { before } else { after }.ok_or("已经到达编辑范围的边界")?;
                check(neighbor)?;
                let other = &text[neighbor.clone()];
                if left {
                    from = neighbor.start;
                    let gap = &text[neighbor.end..selected.start];
                    replacement = format!("{content}{gap}{other}");
                    at = units(&text[..from]);
                } else {
                    to = neighbor.end;
                    let gap = &text[selected.end..neighbor.start];
                    replacement = format!("{other}{gap}{content}");
                    at += units(other) + units(gap);
                }
            }
            _ => return Err("未知编辑动作".into()),
        }
        check(&(from..to))?;
        Ok(Plan {
            from: units(&text[..from]),
            to: units(&text[..to]),
            text: replacement,
            start: at,
            end: at + length,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn run(s: &str, a: usize, b: usize, op: &str, unit: &str) -> (String, usize, usize) {
        let p = Scope::default().apply(s, a, b, op, unit).unwrap();
        let mut out = s.to_owned();
        out.replace_range(byte(s, p.from).unwrap()..byte(s, p.to).unwrap(), &p.text);
        (out, p.start, p.end)
    }
    #[test]
    fn lines_keep_indentation_and_boundaries() {
        let s = "头\n  一\n🪐二\n尾";
        assert_eq!(
            run(s, 3, 10, "previous", "line"),
            ("  一\n🪐二\n头\n尾".into(), 0, 7)
        );
        assert_eq!(
            run(s, 2, 6, "delete", "line"),
            ("头\n🪐二\n尾".into(), 2, 2)
        );
        assert_eq!(
            run(s, 10, 10, "delete", "line"),
            ("头\n  一\n🪐二".into(), 9, 9)
        );
        assert_eq!(run("a\n\nb", 2, 2, "delete", "line"), ("a\nb".into(), 2, 2));
        assert_eq!(run("a\n", 2, 2, "delete", "line"), ("a".into(), 1, 1));
    }
    #[test]
    fn blocks_use_markdown_boundaries_and_preserve_gaps() {
        let s = "# T\n\n$$\nx\n\ny\n$$\n\n\n末";
        let (edited, a, b) = run(s, 10, 10, "next", "block");
        assert_eq!(edited, "# T\n\n末\n\n\n$$\nx\n\ny\n$$");
        assert_eq!(
            &edited[byte(&edited, a).unwrap()..byte(&edited, b).unwrap()],
            "$$\nx\n\ny\n$$"
        );
        assert_eq!(run(s, 10, 10, "delete", "block").0, "# T\n\n末");
        assert_eq!(run("~~~\na\n\nb\n~~~\n\nx", 4, 4, "delete", "block").0, "x");
    }
    #[test]
    fn utf16_sentences_and_emoji_words() {
        let t = "开场。第二句！最后？";
        assert_eq!(run(t, 3, 3, "delete", "sentence").0, "开场。最后？");
        assert_eq!(
            run(t, 4, 4, "previous", "sentence").0,
            "第二句！开场。最后？"
        );
        assert_eq!(run("go 👩‍💻 now", 5, 5, "select", "word").1, 3);
        assert!(
            Scope::default()
                .apply("go 👩‍💻 now", 4, 4, "select", "word")
                .is_err()
        );
        assert!(
            Scope::default()
                .apply("a\n\nb", 2, 2, "delete", "sentence")
                .is_err()
        );
        assert_eq!(run("go 👩‍💻 now", 5, 5, "delete", "word").0, "go now");
        assert_eq!(run("a b c", 2, 2, "next", "word"), ("a c b".into(), 4, 5));
    }
    #[test]
    fn hints_cannot_split_a_grapheme_or_surrogate_pair() {
        let mut scope = Scope {
            words: vec![[0, 2], [2, 4]],
            ..Scope::default()
        };
        assert_eq!(
            scope.apply("编辑文稿", 1, 1, "select", "word").unwrap().end,
            2
        );
        scope.words = vec![[0, 1]];
        for t in ["a\u{0301}", "🪐"] {
            assert!(scope.apply(t, 0, 0, "select", "word").is_err());
        }
    }
    #[test]
    fn outer_window_edges_are_not_document_edges() {
        let scope = Scope {
            truncated_left: true,
            truncated_right: true,
            ..Scope::default()
        };
        let text = "first\nsecond\nthird";
        assert!(scope.apply(text, 0, 0, "delete", "line").is_err());
        assert!(scope.apply(text, 8, 8, "next", "line").is_err());
        assert!(scope.apply(text, 17, 17, "select", "line").is_err());
        assert!(scope.apply(text, 7, 7, "delete", "line").is_ok());
    }
}
