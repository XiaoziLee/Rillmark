//! Replace matches owned by a single source page. Only their starts must
//! fall here. A crossing match consumes a UTF-16 prefix of later pages.
use crate::search;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
mod regular;

const LIMIT: usize = 1024 * 1024;

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Input {
    text: String,
    query: String,
    value: String,
    left: String,
    suffix: String,
    skip: usize,
    keep: bool,
    // Suppress an empty hit immediately following a nonempty one, including
    // when the previous match consumed a prefix of the current window.
    adjacent: bool,
    remaining: usize,
    insensitive: bool,
    whole: bool,
    regex: bool,
    more: bool,
    // Only the last window owns an insertion after its final scalar.
    eof: bool,
    single: Option<Single>,
    consume_only: bool,
    scan: Option<Scan>,
}

#[derive(Deserialize)]
struct Single {
    start: usize,
    matched: String,
}

#[derive(Deserialize)]
struct Scan {
    lo: usize,
    hi: usize,
    reverse: bool,
}

#[derive(Debug, Serialize, PartialEq)]
struct Hit {
    start: usize,
    end: usize,
}

#[derive(Default, Serialize, Debug)]
pub struct Output {
    count: usize,
    text: Option<String>,
    skip: usize,
    keep: bool,
    adjacent: bool,
    found: bool,
    hit: Option<Hit>,
    #[serde(skip_serializing_if = "Option::is_none")]
    caret: Option<usize>,
}

struct Compiled {
    query: String,
    insensitive: bool,
    whole: bool,
    pattern: Regex,
}

thread_local! {
    // One compiled pattern per editor, not one compilation per disk page.
    static LAST: RefCell<Option<Compiled>> = const { RefCell::new(None) };
}

fn pattern(query: &str, insensitive: bool, whole: bool) -> Result<Regex, String> {
    LAST.with(|slot| {
        if let Some(old) = slot.borrow().as_ref()
            && old.insensitive == insensitive
            && old.whole == whole
            && old.query == query
        {
            return Ok(old.pattern.clone());
        }
        let pattern = search::compile(
            query,
            &search::Options {
                case_sensitive: !insensitive,
                whole,
                regex: false,
            },
        )?;
        *slot.borrow_mut() = Some(Compiled {
            query: query.into(),
            insensitive,
            whole,
            pattern: pattern.clone(),
        });
        Ok(pattern)
    })
}

fn append(out: &mut String, chunk: &str) -> Result<(), String> {
    // Deleting the text between two different line endings must not
    // collapse the resulting CR and LF into a single editor newline.
    let separate = out.ends_with('\r') && chunk.starts_with('\n');
    if chunk.len() + usize::from(separate) > LIMIT.saturating_sub(out.len()) {
        return Err("单个区段替换后超过 1 MiB，未应用更改".into());
    }
    if separate {
        out.push('\r');
    }
    out.push_str(chunk);
    Ok(())
}

fn prefix(text: &str, mut units: usize) -> Result<(usize, usize), String> {
    for (i, c) in text.char_indices() {
        if units == 0 {
            return Ok((i, 0));
        }
        units = units
            .checked_sub(c.len_utf16())
            .ok_or("替换范围切分了 Unicode 字符")?;
    }
    Ok((text.len(), units))
}

impl Input {
    pub fn replace(self) -> Result<Output, String> {
        if self.regex {
            return regular::run(self);
        }
        let Self {
            text,
            query,
            value,
            mut left,
            suffix,
            skip,
            keep,
            remaining,
            insensitive,
            whole,
            scan,
            ..
        } = self;
        if query.is_empty()
            || query.len() > 4096
            || value.len() > 16384
            || query.contains(['\n', '\r'])
            || value.contains(['\n', '\r'])
        {
            return Err("请输入单行查找内容（最多 4096 字节）和替换内容（最多 16384 字节）".into());
        }
        // Preserve the original context on both sides of the page. A word
        // cannot be judged from just its visible fragment, even after an edit.
        let base = left.len();
        let size = text.len() + base;
        let (leading, debt) = prefix(&text, scan.as_ref().map_or(skip, |s| s.lo))?;
        let start = base + leading;
        if start == size {
            return Ok(Output {
                skip: debt,
                keep,
                text: (!keep && size > base && scan.is_none()).then(String::new),
                ..Output::default()
            });
        }
        let stop = match &scan {
            Some(s) => base + prefix(&text, s.hi)?.0,
            None => size,
        };
        left.push_str(&text);
        left.push_str(&suffix);
        let body = left;
        let pattern = (insensitive || whole)
            .then(|| pattern(&query, insensitive, whole))
            .transpose()?;
        let mut result = Output::default();
        let mut out = String::new();
        let mut cursor = if keep { base } else { start };
        let mut pos = start;
        let mut chosen = None;
        while pos < stop {
            let found = if let Some(re) = &pattern {
                re.find_at(&body, pos).map(|m| (m.start(), m.end()))
            } else {
                body[pos..]
                    .find(&query)
                    .map(|i| (pos + i, pos + i + query.len()))
            };
            let Some((at, end)) = found else { break };
            if at >= stop {
                break;
            }
            pos = end;
            result.found = true;
            if let Some(s) = &scan {
                chosen = Some((at, end));
                if !s.reverse {
                    break;
                }
                continue;
            }
            let unchanged = body[at..end] == value;
            if !unchanged {
                if result.count >= remaining {
                    return Err("匹配超过 100000 处，未应用更改，请缩小查找范围".into());
                }
                append(&mut out, &body[cursor..at])?;
                append(&mut out, &value)?;
                result.count += 1;
                cursor = end;
            }
            if end > size {
                result.skip = body[size..end].encode_utf16().count();
                // A case-folded match may already equal the replacement.
                // Avoid moving its bytes or matching its tail a second time.
                result.keep = unchanged;
                break;
            }
        }
        if scan.is_some() {
            result.hit = chosen.map(|(a, b)| {
                let start = body[base..a].encode_utf16().count();
                Hit {
                    start,
                    end: start + body[a..b].encode_utf16().count(),
                }
            });
        } else if result.count > 0 || !keep && start > base {
            append(&mut out, &body[cursor.min(size)..size])?;
            if out != text {
                result.text = Some(out);
            }
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn input(text: &str, suffix: &str, query: &str, value: &str, skip: usize) -> Input {
        Input {
            text: text.into(),
            suffix: suffix.into(),
            query: query.into(),
            value: value.into(),
            skip,
            remaining: 100000,
            ..Input::default()
        }
    }
    #[test]
    fn unicode_word_boundaries_include_the_two_adjacent_pages() {
        let mut request = input("cat Cat CAT xCat 中cat cat", "2", "cat", "$1", 0);
        request.left = "字".into();
        request.insensitive = true;
        request.whole = true;
        let output = request.replace().unwrap();
        assert_eq!(output.count, 2);
        assert_eq!(output.text.as_deref(), Some("cat $1 $1 xCat 中cat cat"));
        let mut request = input("中🪐 K", "elvin!", "kelvin", "k", 0);
        request.insensitive = true;
        request.whole = true;
        let output = request.replace().unwrap();
        assert_eq!(output.skip, 5);
        assert_eq!(output.text.as_deref(), Some("中🪐 k"));
    }
    #[test]
    fn case_normalization_keeps_unchanged_crossings_and_consumes_each_match_once() {
        let mut first = input("AAa", "aaA", "aa", "aa", 0);
        first.insensitive = true;
        let output = first.replace().unwrap();
        assert_eq!(output.count, 1);
        assert_eq!(output.text.as_deref(), Some("aaa"));
        assert!(output.keep);
        assert_eq!(output.skip, 1);
        let mut last = input("aaA", "", "aa", "aa", output.skip);
        last.insensitive = true;
        last.keep = output.keep;
        let output = last.replace().unwrap();
        assert_eq!(output.count, 1);
        assert_eq!(output.text.as_deref(), Some("aaa"));
    }
    #[test]
    fn single_match_navigation_uses_utf16_and_the_same_pattern_as_replace_all() {
        let find = |reverse, hi, whole, insensitive| {
            let mut request = input("🌍 Cat xcat CA", "T.", "cat", "", 0);
            request.left = "界".into();
            request.insensitive = insensitive;
            request.whole = whole;
            request.scan = Some(Scan { lo: 0, hi, reverse });
            let output = request.replace().unwrap();
            assert!(output.text.is_none());
            output.hit
        };
        assert_eq!(find(false, 14, true, true), Some(Hit { start: 3, end: 6 }));
        assert_eq!(find(true, 14, true, true), Some(Hit { start: 12, end: 15 }));
        assert_eq!(find(true, 12, true, true), Some(Hit { start: 3, end: 6 }));
        assert_eq!(find(false, 14, true, false), None);
        assert_eq!(
            find(true, 12, false, false),
            Some(Hit { start: 8, end: 11 })
        );
    }
    #[test]
    fn crossing_matches_consume_exact_prefixes_including_empty_pages() {
        let first = input("A🌍中", "文🌍Z", "中文🌍", "$1", 0)
            .replace()
            .unwrap();
        assert_eq!(first.count, 1);
        assert_eq!(first.text.as_deref(), Some("A🌍$1"));
        assert_eq!(first.skip, 3);
        let mid = input("文", "", "中文🌍", "$1", first.skip)
            .replace()
            .unwrap();
        assert_eq!(mid.text.as_deref(), Some(""));
        assert_eq!(mid.skip, 2);
        let empty = input("", "", "中文🌍", "$1", mid.skip).replace().unwrap();
        assert!(empty.text.is_none());
        let last = input("🌍Z中文🌍", "", "中文🌍", "$1", empty.skip)
            .replace()
            .unwrap();
        assert_eq!(last.text.as_deref(), Some("Z$1"));
        assert_eq!(last.skip, 0);
    }
    #[test]
    fn literal_overlap_and_raw_line_endings() {
        let edits = input("aaa\rX\nbb\r\nX", "", "X", "", 0).replace().unwrap();
        assert_eq!(edits.text.as_deref(), Some("aaa\r\r\nbb\r\n"));
        let overlap = input("aaaaa", "", "aa", "b", 0).replace().unwrap();
        assert_eq!(overlap.text.as_deref(), Some("bba"));
        assert_eq!(overlap.count, 2);
        assert!(
            input("abc", "xxx", "xx", "z", 0)
                .replace()
                .unwrap()
                .text
                .is_none()
        );
    }
    #[test]
    fn no_partial_output_on_invalid_unicode_or_overflow() {
        let mut request = input("aa", "", "a", "b", 0);
        request.remaining = 1;
        assert!(request.replace().is_err());
        assert!(input("🧪", "", "x", "y", 1).replace().is_err());
        assert!(
            input(&"a".repeat(128), "", "a", &"b".repeat(16384), 0)
                .replace()
                .is_err()
        );
    }
}
