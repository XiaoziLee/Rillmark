//! The desktop worker and Wasm share one Unicode matcher. The page owning
//! a match's start reports it. A consumed prefix is carried in bytes while
//! all positions shown to the editor are normalized UTF-16 coordinates.
use regex::{Regex, RegexBuilder};
use serde::Serialize;
use std::cell::RefCell;

const MAX_MATCH: usize = 4096;
const LOOKAHEAD: usize = 8192;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    page: u64,
    start: usize,
    end_page: u64,
    end: usize,
    before: String,
    matched: String,
    after: String,
}

#[derive(Debug, Default, Serialize)]
pub struct Scan {
    pub hits: Vec<Hit>,
    pub skip: usize,
    pub limited: bool,
    pub stopped: bool,
}

#[derive(Clone)]
pub struct Matcher(Regex);

#[derive(PartialEq, Eq)]
struct Key {
    query: String,
    sensitive: bool,
    whole: bool,
    regex: bool,
}
thread_local! {
    static LAST: RefCell<Option<(Key, Matcher)>> = const { RefCell::new(None) };
}

impl Matcher {
    pub fn new(query: &str, sensitive: bool, whole: bool, regex: bool) -> Result<Self, String> {
        if query.is_empty() || query.len() > 1024 || query.contains(['\r', '\n']) {
            return Err("请输入不超过 1024 字节的单行搜索词".into());
        }
        let key = Key {
            query: query.into(),
            sensitive,
            whole,
            regex,
        };
        LAST.with(|cell| {
            if let Some((old, matcher)) = cell.borrow().as_ref()
                && *old == key
            {
                return Ok(matcher.clone());
            }
            let mut pattern = if regex {
                query.to_owned()
            } else {
                regex::escape(query)
            };
            if whole {
                pattern = format!(r"\b(?:{pattern})\b");
            }
            let re = RegexBuilder::new(&pattern)
                .case_insensitive(!sensitive)
                .multi_line(true)
                .size_limit(2 * 1024 * 1024)
                .dfa_size_limit(2 * 1024 * 1024)
                .build()
                .map_err(|e| {
                    format!(
                        "无效正则 · {}",
                        e.to_string().lines().last().unwrap_or("请检查表达式")
                    )
                })?;
            if regex && re.is_match("") {
                return Err("请使用不能匹配空文本的正则表达式".into());
            }
            let matcher = Self(re);
            *cell.borrow_mut() = Some((key, matcher.clone()));
            Ok(matcher)
        })
    }

    /// Give anchors and word boundaries a real neighbour on both sides.
    /// A regex needing more than the bounded lookahead is not a document-wide
    /// assertion. Reject oversize hits instead of returning truncated text.
    pub fn scan(
        &self,
        page: u64,
        text: &str,
        left: &str,
        next: &str,
        skip: usize,
        limit: usize,
    ) -> Scan {
        let mut out = Scan::default();
        if skip >= text.len() {
            out.skip = skip - text.len();
            return out;
        }
        let prefix = left
            .char_indices()
            .next_back()
            .map_or("", |(i, _)| &left[i..]);
        let suffix = &next[..next.floor_char_boundary(LOOKAHEAD)];
        let body = [prefix, text, suffix].concat();
        let edge = prefix.len() + text.len();
        let mut pos = prefix.len();
        let mut units = 0;
        let mut at = pos + text.ceil_char_boundary(skip);
        while at < edge && out.hits.len() < limit.min(32) {
            let Some(hit) = self.0.find_at(&body, at) else {
                break;
            };
            if hit.start() >= edge {
                break;
            }
            if hit.is_empty() {
                // A contextual zero-width assertion (for instance \b) may
                // not match the empty *document*. Do not iterate every such
                // position in arbitrarily long files.
                out.limited = true;
                out.stopped = true;
                break;
            }
            at = hit.end();
            out.skip = at.saturating_sub(edge);
            if hit.len() > MAX_MATCH {
                out.limited = true;
                // A greedy run that reached the lookahead edge may extend
                // arbitrarily far into the file. Reporting its remaining
                // suffix as a fresh short match would be incorrect.
                if at == body.len() && !suffix.is_empty() {
                    out.stopped = true;
                    break;
                }
                continue;
            }
            units += body[pos..hit.start()].encode_utf16().count();
            pos = hit.start();
            let crossed = hit.end() > edge;
            let end = if crossed {
                body[edge..hit.end()].encode_utf16().count()
            } else {
                units + hit.as_str().encode_utf16().count()
            };
            let from = body[..pos]
                .char_indices()
                .rev()
                .take(40)
                .take_while(|(_, ch)| *ch != '\n')
                .last()
                .map_or(pos, |(at, _)| at);
            out.hits.push(Hit {
                page,
                start: units,
                end_page: page.saturating_add(u64::from(crossed)),
                end,
                before: body[from..pos].into(),
                matched: hit.as_str().into(),
                after: body[hit.end()..]
                    .chars()
                    .take(68)
                    .take_while(|c| *c != '\n')
                    .collect(),
            });
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn literal(word: &str, sensitive: bool) -> Matcher {
        Matcher::new(word, sensitive, false, false).unwrap()
    }
    #[test]
    fn unicode_offsets_and_line_context() {
        let m = literal("É🦀猫", false);
        let hits = m.scan(4, "隔行\n🌏é🦀", "", "猫盘\nÉ🦀猫", 0, 32).hits;
        assert_eq!(hits.len(), 1);
        let a = &hits[0];
        assert_eq!((a.page, a.start, a.end_page, a.end), (4, 5, 5, 1));
        assert_eq!((&*a.before, &*a.matched, &*a.after), ("🌏", "é🦀猫", "盘"));
        assert!(
            literal("É", true)
                .scan(0, "é", "", "É", 0, 32)
                .hits
                .is_empty()
        );
    }
    #[test]
    fn bounded_literal_snippets() {
        let a = literal(".*", true)
            .scan(0, &".*".repeat(5000), "", "", 0, 5000)
            .hits;
        assert_eq!(a.len(), 32);
        assert_eq!(a[31].before.len(), 40);
        assert_eq!(a[31].after.len(), 68);
        for word in ["", &"🦀".repeat(257)] {
            assert!(Matcher::new(word, false, false, false).is_err());
        }
    }
    #[test]
    fn unicode_whole_words_respect_real_neighbours() {
        let word = Matcher::new("词", false, true, false).unwrap();
        assert!(word.scan(1, "词", "分", "，", 0, 32).hits.is_empty());
        assert!(word.scan(1, "词", "。", "语", 0, 32).hits.is_empty());
        assert_eq!(word.scan(1, "词", "。", "，", 0, 32).hits.len(), 1);
        let latin = Matcher::new("cafe", false, true, false).unwrap();
        assert!(
            latin
                .scan(1, "Cafe", " ", "\u{301} ", 0, 32)
                .hits
                .is_empty()
        );
        let accented = Matcher::new(r"cafe\p{M}+", false, true, true).unwrap();
        let hits = accented.scan(1, "🌍 Cafe", " ", "\u{301} ", 0, 32).hits;
        assert_eq!((hits[0].start, hits[0].end, hits[0].end_page), (3, 1, 2));
    }
    #[test]
    fn regex_anchors_and_consumed_prefix_cross_pages_without_duplicate_hits() {
        let line = Matcher::new(r"^第\d+章$", true, false, true).unwrap();
        let hits = line.scan(2, "第12", "a\n", "3章\n", 0, 32).hits;
        assert_eq!(hits[0].matched, "第123章");
        assert!(line.scan(2, "第123章", "a", "", 0, 32).hits.is_empty());
        assert!(line.scan(2, "第123章", "\n", "a", 0, 32).hits.is_empty());
        let pairs = Matcher::new("猫{2}", false, false, true).unwrap();
        let first = pairs.scan(1, "猫", "", "猫猫", 0, 32);
        assert_eq!(first.skip, 3);
        assert!(
            pairs
                .scan(2, "猫猫", "猫", "", first.skip, 32)
                .hits
                .is_empty()
        );
    }
    #[test]
    fn invalid_zero_width_and_oversized_patterns_are_bounded() {
        for query in ["[", "(?=abc)", ".*", "x{99999999}"] {
            assert!(Matcher::new(query, true, false, true).is_err());
        }
        let pattern = Matcher::new("X+", true, false, true).unwrap();
        let result = pattern.scan(0, &"X".repeat(MAX_MATCH + 1), "", "", 0, 32);
        assert!(result.hits.is_empty() && result.limited && !result.stopped);
        let tail = "X".repeat(LOOKAHEAD + 2);
        let spanning = pattern.scan(0, "X", "", &tail, 0, 32);
        assert!(spanning.stopped && spanning.limited && spanning.hits.is_empty());
        let edge = Matcher::new(r"\b", true, false, true).unwrap();
        assert!(edge.scan(0, "word", "", "", 0, 32).stopped);
    }
}
