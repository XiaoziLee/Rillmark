//! Search Markdown source. The browser exchanges UTF-16 selections, while
//! regex offsets are UTF-8 byte positions. Never split a surrogate pair.
use regex::{Regex, RegexBuilder};
use serde_json::{Value, json};

#[derive(Default)]
pub struct Options {
    pub regex: bool,
    pub case_sensitive: bool,
    pub whole: bool,
}

pub(crate) fn compile(query: &str, options: &Options) -> Result<Regex, String> {
    if query.is_empty() {
        return Err("请输入查找内容".into());
    }
    if query.len() > 16384 {
        return Err("查找内容过长".into());
    }
    let mut pattern = if options.regex {
        query.to_owned()
    } else {
        regex::escape(query)
    };
    if options.whole {
        pattern = format!(r"\b(?:{pattern})\b");
    }
    RegexBuilder::new(&pattern)
        .case_insensitive(!options.case_sensitive)
        .multi_line(true)
        .size_limit(2 * 1024 * 1024)
        .build()
        .map_err(|err| {
            format!(
                "无效正则 · {}",
                err.to_string().lines().last().unwrap_or("请检查表达式")
            )
        })
}

fn byte_position(text: &str, mut remaining: usize) -> Result<usize, String> {
    for (byte, ch) in text.char_indices() {
        if remaining == 0 {
            return Ok(byte);
        }
        remaining = remaining
            .checked_sub(ch.len_utf16())
            .ok_or("选区位于字符中间")?;
    }
    if remaining == 0 {
        Ok(text.len())
    } else {
        Err("选区超出文档范围".into())
    }
}

pub(crate) enum Part<'a> {
    Literal(&'a str),
    Group(usize),
}

// Compile once. Reject unknown groups rather than deleting matches, and
// bound expansion before allocating the entire output.
pub(crate) fn template<'a>(
    replacement: &'a str,
    pattern: &Regex,
    regex: bool,
) -> Result<Vec<Part<'a>>, String> {
    if !regex || !replacement.contains('$') {
        return Ok(vec![Part::Literal(replacement)]);
    }
    static TOKENS: std::sync::LazyLock<Regex> = std::sync::LazyLock::new(|| {
        Regex::new(r"\$(?:\$|\{[^{}]+\}|[0-9]+|[A-Za-z_][A-Za-z_0-9]*)").unwrap()
    });
    let mut parts = vec![];
    let mut last = 0;
    for token in TOKENS.find_iter(replacement) {
        if token.start() > last {
            parts.push(Part::Literal(&replacement[last..token.start()]));
        }
        let key = &token.as_str()[1..];
        if key == "$" {
            parts.push(Part::Literal("$"));
        } else {
            let name = key
                .strip_prefix('{')
                .and_then(|s| s.strip_suffix('}'))
                .unwrap_or(key);
            let idx = name
                .parse::<usize>()
                .ok()
                .filter(|&i| i < pattern.captures_len())
                .or_else(|| pattern.capture_names().position(|n| n == Some(name)))
                .ok_or_else(|| format!("没有对应的捕获组 {}", token.as_str()))?;
            parts.push(Part::Group(idx));
        }
        last = token.end();
    }
    if last < replacement.len() {
        parts.push(Part::Literal(&replacement[last..]));
    }
    Ok(parts)
}

fn append(out: &mut String, chunk: &str) -> Result<(), String> {
    if chunk.len() > 2 * 1024 * 1024 - out.len() {
        return Err("替换后将超过 2 MiB 编辑上限".into());
    }
    out.push_str(chunk);
    Ok(())
}

// The textarea has one LF per logical break. In mixed files the editor
// also supplies the original separator codes, one byte per LF. Index them
// once so even out-of-order and repeated captures can copy exact breaks.
struct Separators<'a> {
    source: &'a str,
    positions: Vec<usize>,
    output: String,
}

impl<'a> Separators<'a> {
    fn new(text: &str, source: &'a str) -> Result<Self, String> {
        let positions: Vec<_> = text.match_indices('\n').map(|(i, _)| i).collect();
        if positions.len() != source.len()
            || !source.bytes().all(|b| matches!(b, b'B' | b'\n' | b'\r'))
        {
            return Err("原始换行信息与正文不一致，未应用替换".into());
        }
        Ok(Self {
            source,
            positions,
            output: String::new(),
        })
    }

    fn copy(&mut self, start: usize, end: usize) {
        let line = |byte| self.positions.partition_point(|&p| p < byte);
        self.output.push_str(&self.source[line(start)..line(end)]);
    }
}

fn replace(
    text: &str,
    pattern: &Regex,
    replacement: &str,
    regex: bool,
    at: usize,
    all: bool,
    endings: Option<&str>,
) -> Result<Value, String> {
    if replacement.len() > 16384 {
        return Err("替换内容过长".into());
    }
    let parts = template(replacement, pattern, regex)?;
    let mut breaks = endings.map(|s| Separators::new(text, s)).transpose()?;
    let mut out = String::new();
    let mut last = 0;
    let mut count = 0;
    let mut start = 0;
    let mut end = 0;
    for caps in pattern.captures_iter(text) {
        let hit = caps.get(0).unwrap();
        if !all && hit.start() != at {
            continue;
        }
        append(&mut out, &text[last..hit.start()])?;
        if let Some(map) = &mut breaks {
            map.copy(last, hit.start());
        }
        let before = out.len();
        for part in &parts {
            match part {
                Part::Literal(s) => {
                    append(&mut out, s)?;
                    if let Some(map) = &mut breaks {
                        let code = map.source.chars().next().unwrap_or('\n');
                        map.output.extend(s.matches('\n').map(|_| code));
                    }
                }
                Part::Group(i) => {
                    if let Some(group) = caps.get(*i) {
                        append(&mut out, group.as_str())?;
                        if let Some(map) = &mut breaks {
                            map.copy(group.start(), group.end());
                        }
                    }
                }
            }
        }
        if count == 0 {
            start = text[..hit.start()].encode_utf16().count();
            end = start + out[before..].encode_utf16().count();
        }
        count += 1;
        last = hit.end();
        if !all {
            break;
        }
    }
    if count == 0 {
        return Err("未找到匹配内容，请重新查找".into());
    }
    append(&mut out, &text[last..])?;
    let mut result = json!({"text":out,"count":count,"start":start,"end":end});
    if let Some(mut map) = breaks {
        map.copy(last, text.len());
        result["endings"] = Value::String(map.output);
    }
    Ok(result)
}

pub fn search(
    text: &str,
    query: &str,
    action: &str,
    value: &str,
    start: usize,
    options: Options,
) -> Result<Value, String> {
    search_with_endings(text, query, action, value, start, options, None)
}

pub(crate) fn search_with_endings(
    text: &str,
    query: &str,
    action: &str,
    value: &str,
    start: usize,
    options: Options,
    endings: Option<&str>,
) -> Result<Value, String> {
    let pattern = compile(query, &options)?;
    let anchor = byte_position(text, start)?;
    if matches!(action, "replace" | "all") {
        return replace(
            text,
            &pattern,
            value,
            options.regex,
            anchor,
            action == "all",
            endings,
        );
    }
    if !matches!(action, "find" | "next" | "prev") {
        return Err("未知查找操作".into());
    }
    // Count matches without materializing a range array. Strict comparison on
    // next/prev makes even empty-width regex results advance and wrap.
    let mut total = 0;
    let mut chosen = None;
    let mut wrap = None;
    for hit in pattern.find_iter(text) {
        total += 1;
        let item = (total, hit);
        if action == "prev" {
            wrap = Some(item);
            if hit.start() < anchor {
                chosen = Some(item);
            }
        } else {
            wrap.get_or_insert(item);
            if hit.start() > anchor || (action == "find" && hit.start() == anchor) {
                chosen.get_or_insert(item);
            }
        }
    }
    let Some((current, hit)) = chosen.or(wrap) else {
        return Ok(json!({"total":0,"current":0}));
    };
    let start = text[..hit.start()].encode_utf16().count();
    let end = start + hit.as_str().encode_utf16().count();
    Ok(json!({"total":total,"current":current,"start":start,"end":end}))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn regex() -> Options {
        Options {
            regex: true,
            ..Default::default()
        }
    }

    #[test]
    fn literal_unicode_offsets_and_forward_backward_wrap() {
        let s = "🪐A. a? a.米";
        let nav = |action, at| search(s, "a.", action, "", at, Options::default()).unwrap();
        let first = json!({"total":2,"current":1,"start":2,"end":4});
        let last = json!({"total":2,"current":2,"start":8,"end":10});
        assert_eq!(nav("find", 2), first);
        assert_eq!(nav("next", 2), last);
        assert_eq!(nav("prev", 8), first);
        assert_eq!(nav("prev", 2), last);
        assert_eq!(nav("next", 8), first);
        assert_eq!(nav("find", 11), first);
    }

    #[test]
    fn case_and_whole_word_are_independent() {
        let opts = Options {
            case_sensitive: true,
            whole: true,
            regex: false,
        };
        let hit = search("Cats cat Cat cat_1 一cat", "cat", "find", "", 0, opts).unwrap();
        assert_eq!(hit, json!({"total":1,"current":1,"start":5,"end":8}));
        let opts = Options {
            whole: true,
            ..regex()
        };
        let both = search("米，厘米。Cat cat2", "米|cat", "find", "", 0, opts).unwrap();
        assert_eq!(both["total"], 2);
        assert_eq!(
            search("空白", "甲", "find", "", 0, Options::default()).unwrap()["total"],
            0
        );
    }

    #[test]
    fn zero_width_matches_progress_in_utf16() {
        let hit = search("🦀\n汉字", "^", "next", "", 0, regex()).unwrap();
        assert_eq!(hit, json!({"total":2,"current":2,"start":3,"end":3}));
        assert_eq!(
            search("🦀\n汉字", "^", "next", "", 3, regex()).unwrap()["start"],
            0
        );
    }

    #[test]
    fn replace_exact_match_only_and_leave_dollars_literal_outside_regex() {
        let text = "🧪ABC abC";
        let hit = search(text, "abc", "replace", "$1🦀", 6, Options::default()).unwrap();
        assert_eq!(
            hit,
            json!({"text":"🧪ABC $1🦀","count":1,"start":6,"end":10})
        );
        assert!(search(text, "abc", "replace", "", 4, Options::default()).is_err());
    }

    #[test]
    fn replace_all_with_numbered_named_and_optional_captures() {
        let data = search(
            "米12 米",
            r"(?P<unit>米)(\d+)?",
            "all",
            "$0=$2$1/$unit$$",
            0,
            regex(),
        )
        .unwrap();
        assert_eq!(data["text"], "米12=12米/米$ 米=米/米$");
        assert_eq!(data["count"], 2);
        assert!(search("X", "(X)", "all", "$9", 0, regex()).is_err());
    }

    #[test]
    fn whole_match_and_literal_dollar_syntax_are_distinct() {
        let value = "$0·$&·$$&·$1·$$0";
        let data = search("a.md", r"(a)\.md", "all", value, 0, regex()).unwrap();
        assert_eq!(data["text"], "a.md·$&·$&·a·$0");
        let raw = search("a.md", "a.md", "all", value, 0, Options::default()).unwrap();
        assert_eq!(raw["text"], value);
    }

    #[test]
    fn mixed_breaks_follow_unchanged_ranges_and_reordered_or_reused_captures() {
        let text = "🪐\n甲\n乙\n中\n甲\n乙\n尾";
        let order = "B\r\nB\n\r";
        let edit = |value, codes| {
            search_with_endings(text, r"(甲\n)(乙\n)", "all", value, 0, regex(), Some(codes))
        };
        let result = edit("$2$1$1", order).unwrap();
        assert_eq!(result["text"], "🪐\n乙\n甲\n甲\n中\n乙\n甲\n甲\n尾");
        assert_eq!(result["endings"], "B\n\r\rB\r\n\n");
        assert_eq!(edit("$0", order).unwrap()["endings"], order);
        assert_eq!(edit("", order).unwrap()["endings"], "BB");
        assert!(edit("$1", "B").is_err());
        assert!(edit("$1", "B\rXBB\n").is_err());
    }

    #[test]
    fn replacement_is_non_recursive_and_limits_expansion() {
        let hits = search("米\n米", "^", "all", "米", 0, regex()).unwrap();
        assert_eq!(hits["text"], "米米\n米米");
        assert!(
            search(
                &"a".repeat(4096),
                ".+",
                "all",
                &"$0".repeat(513),
                0,
                regex()
            )
            .is_err()
        );
        assert_eq!(
            search("ABC", "[A-Z]", "all", "", 0, regex()).unwrap()["text"],
            ""
        );
    }

    #[test]
    fn reject_invalid_patterns_and_offsets() {
        for pattern in ["", "[", "(?=abc)", "a{9999999}"] {
            assert!(
                search("abc", pattern, "find", "", 0, regex()).is_err(),
                "{pattern}"
            );
        }
        for at in [1, usize::MAX] {
            assert!(search("🧪", "a", "find", "", at, regex()).is_err());
        }
    }
}
