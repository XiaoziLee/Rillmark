//! Bounded regular-expression windows. Never publish a truncated greedy
//! match, or a short fallback of an earlier alternative still in progress.
use super::{Hit, Input, LIMIT, Output, append, prefix};
use crate::search;
use regex::{Regex, RegexBuilder};
use regex_syntax::hir::{Dot, Hir, HirKind, Look, Repetition};
use std::{cell::RefCell, rc::Rc};

const MAX_HIT: usize = 8192;
const UNCERTAIN: &str = "正则可能跨越 8 KiB 预读范围，未应用更改，请限制匹配长度";
const EXPENSIVE: &str = "分段正则过于复杂，未应用更改，请缩小查找范围";

struct Expression {
    query: String,
    whole: bool,
    insensitive: bool,
    pattern: Regex,
    guard: Option<Regex>,
    bound: Option<usize>,
    linear_repeat: bool,
}
thread_local! {
    static LAST: RefCell<Option<Rc<Expression>>> = const { RefCell::new(None) };
}

fn optional(hir: Hir, max: Option<u32>) -> Hir {
    Hir::repetition(Repetition {
        min: 0,
        max,
        greedy: true,
        sub: Box::new(hir),
    })
}

// Return a capture-free equivalent and a conservative prefix language P.
// P(AB) = P(A) | A P(B); P(A*) = A* P(A). Dropping a final look assertion
// and accepting all partial literals may reject ambiguous writes but cannot
// falsely certify a write. This guard is only needed for long/unbounded HIR.
fn prefixes(hir: &Hir, depth: usize, budget: &mut usize) -> Result<(Hir, Hir), String> {
    if depth > 40 || *budget == 0 {
        return Err(EXPENSIVE.into());
    }
    *budget -= 1;
    let next = depth + 1;
    Ok(match hir.kind() {
        HirKind::Empty | HirKind::Look(_) => (hir.clone(), Hir::empty()),
        HirKind::Literal(lit) => (
            hir.clone(),
            optional(Hir::dot(Dot::AnyChar), Some(lit.0.len() as u32)),
        ),
        HirKind::Class(_) => (hir.clone(), optional(hir.clone(), Some(1))),
        HirKind::Capture(cap) => return prefixes(&cap.sub, next, budget),
        HirKind::Repetition(rep) => {
            let (all, part) = prefixes(&rep.sub, next, budget)?;
            let full = Hir::repetition(rep.with(all.clone()));
            let prior = optional(all, rep.max.map(|m| m.saturating_sub(1)));
            (full, Hir::concat(vec![prior, part]))
        }
        HirKind::Concat(subs) => {
            let mut full = Vec::new();
            let mut tail = Hir::empty();
            for sub in subs.iter().rev() {
                let (all, part) = prefixes(sub, next, budget)?;
                tail = Hir::alternation(vec![part, Hir::concat(vec![all.clone(), tail])]);
                full.push(all);
            }
            full.reverse();
            (Hir::concat(full), tail)
        }
        HirKind::Alternation(subs) => {
            let (mut full, mut parts) = (Vec::new(), Vec::new());
            for sub in subs {
                let (all, part) = prefixes(sub, next, budget)?;
                full.push(all);
                parts.push(part);
            }
            (Hir::alternation(full), Hir::alternation(parts))
        }
    })
}

// A lone repeated character has no trailing alternative or suffix to
// backtrack over. Its successful scans consume disjoint input ranges.
fn linear_repeat(hir: &Hir) -> bool {
    match hir.kind() {
        HirKind::Capture(cap) => linear_repeat(&cap.sub),
        HirKind::Repetition(rep) if rep.min == 0 => match rep.sub.kind() {
            HirKind::Class(_) => true,
            HirKind::Literal(lit) => lit.0.len() <= 4,
            _ => false,
        },
        _ => false,
    }
}

impl Expression {
    fn compile(input: &Input) -> Result<Rc<Self>, String> {
        let Input {
            query,
            whole,
            insensitive,
            ..
        } = input;
        if query.is_empty() || query.len() > 4096 || query.contains(['\r', '\n']) {
            return Err("请输入单行正则表达式，最多 4096 字节".into());
        }
        LAST.with(|slot| {
            if let Some(old) = slot.borrow().as_ref()
                && old.query == *query
                && old.whole == *whole
                && old.insensitive == *insensitive
            {
                return Ok(old.clone());
            }
            let pattern = search::compile(
                query,
                &search::Options {
                    case_sensitive: !*insensitive,
                    whole: *whole,
                    regex: true,
                },
            )?;
            let hir = regex_syntax::ParserBuilder::new()
                .case_insensitive(*insensitive)
                .multi_line(true)
                .build()
                .parse(pattern.as_str())
                .map_err(|_| EXPENSIVE.to_string())?;
            let bound = hir.properties().maximum_len();
            let guard = if bound.is_some_and(|len| len <= MAX_HIT) {
                None
            } else {
                let (_, partial) = prefixes(&hir, 0, &mut 256)?;
                let anchored = Hir::concat(vec![partial, Hir::look(Look::End)]).to_string();
                if anchored.len() > 512 * 1024 {
                    return Err(EXPENSIVE.into());
                }
                Some(
                    RegexBuilder::new(&anchored)
                        .size_limit(2 * 1024 * 1024)
                        .dfa_size_limit(2 * 1024 * 1024)
                        .nest_limit(512)
                        .build()
                        .map_err(|_| EXPENSIVE.to_string())?,
                )
            };
            let value = Rc::new(Self {
                query: query.clone(),
                whole: *whole,
                insensitive: *insensitive,
                pattern,
                guard,
                bound,
                linear_repeat: linear_repeat(&hir),
            });
            *slot.borrow_mut() = Some(value.clone());
            Ok(value)
        })
    }

    fn verify(
        &self,
        body: &str,
        start: usize,
        stop: usize,
        edge: usize,
        more: bool,
    ) -> Result<(), String> {
        if !more || start >= stop {
            return Ok(());
        }
        if body.len() - edge <= MAX_HIT {
            return Err(UNCERTAIN.into());
        }
        if let Some(guard) = &self.guard
            && guard.find_at(body, start).is_some_and(|m| m.start() < stop)
        {
            return Err(UNCERTAIN.into());
        }
        Ok(())
    }

    // A repeated leftmost-first search can rescan its tail once per hit.
    // Charge the pessimistic byte span before every attempt to bound work.
    fn charge(&self, budget: &mut usize, span: usize) -> Result<(), String> {
        let cost = if self.linear_repeat {
            4
        } else {
            self.bound.map_or(span, |n| n.min(span))
        };
        *budget = budget.checked_sub(cost).ok_or(EXPENSIVE)?;
        Ok(())
    }
}

// A zero-width match consumes no source. Advance the search position only,
// leaving the output cursor before the next scalar (including astral text).
fn resume(body: &str, hit: regex::Match<'_>) -> usize {
    if hit.is_empty() {
        hit.end() + body[hit.end()..].chars().next().map_or(1, char::len_utf8)
    } else {
        hit.end()
    }
}

fn owns_end(input: &Input) -> bool {
    input.eof && input.suffix.is_empty() && !input.more
}

pub(super) fn run(input: Input) -> Result<Output, String> {
    let expr = Expression::compile(&input)?;
    if input.text.len() > LIMIT || input.suffix.len() > 65536 || input.left.chars().count() > 1 {
        return Err("单个区段超过 1 MiB 或预读超限，未应用更改".into());
    }
    let eof = owns_end(&input);
    let Some(scan) = input.scan else {
        return replace(&expr, input);
    };
    let base = input.left.len();
    let edge = base + input.text.len();
    let start = base + prefix(&input.text, scan.lo)?.0;
    let hi = base + prefix(&input.text, scan.hi)?.0;
    let stop = hi + usize::from(eof && hi == edge);
    let body = [&*input.left, &*input.text, &*input.suffix].concat();
    let mut pos = start;
    let mut selected = None;
    let mut adjacent = input.adjacent;
    let mut budget = 256 * 1024 * 1024;
    while pos < stop {
        expr.charge(&mut budget, body.len() - pos)?;
        let Some(hit) = expr.pattern.find_at(&body, pos) else {
            break;
        };
        if hit.start() >= stop {
            break;
        }
        if hit.len() > MAX_HIT {
            return Err(UNCERTAIN.into());
        }
        let suppress = adjacent && hit.is_empty() && hit.start() == pos;
        adjacent = !hit.is_empty();
        if suppress {
            pos = resume(&body, hit);
            continue;
        }
        selected = Some(hit);
        if !scan.reverse {
            break;
        }
        pos = resume(&body, hit);
    }
    let through = if scan.reverse {
        stop
    } else {
        selected.map_or(stop, |m| m.start() + 1)
    };
    expr.verify(&body, start, through, edge, input.more)?;
    let hit = selected.map(|m| {
        let start = body[base..m.start()].encode_utf16().count();
        Hit {
            start,
            end: start + m.as_str().encode_utf16().count(),
        }
    });
    Ok(Output {
        found: hit.is_some(),
        hit,
        ..Output::default()
    })
}

// The matcher sees logical line endings. Captures, unchanged spans and
// undo records borrow the original bytes, including mixed CR/LF/CRLF.
struct Source {
    body: String,
    bytes: String,
    extra: Vec<usize>,
}
impl Source {
    fn new(left: &str, text: &str, suffix: &str) -> Self {
        let mut bytes = String::with_capacity(left.len() + text.len() + suffix.len() + 1);
        bytes.push_str(left);
        bytes.push_str(text);
        if text.ends_with('\r') && suffix.starts_with('\n') {
            bytes.push('\r');
        }
        bytes.push_str(suffix);
        let mut body = String::with_capacity(bytes.len());
        let mut extra = Vec::new();
        let mut chars = bytes.chars().peekable();
        while let Some(ch) = chars.next() {
            if ch == '\r' {
                body.push('\n');
                if chars.next_if_eq(&'\n').is_some() {
                    extra.push(body.len());
                }
            } else {
                body.push(ch);
            }
        }
        Self { body, bytes, extra }
    }
    fn raw(&self, start: usize, end: usize) -> &str {
        let index = |n| n + self.extra.partition_point(|&p| p <= n);
        &self.bytes[index(start)..index(end)]
    }
}

fn replace(expr: &Expression, input: Input) -> Result<Output, String> {
    const STALE: &str = "匹配范围或上下文已变更，请重新查找";
    if input.value.len() > 16384 || input.value.contains(['\n', '\r']) {
        return Err("替换内容限单行，最多 16384 字节".into());
    }
    if input.left.contains('\r') {
        return Err(STALE.into());
    }
    let parts = search::template(&input.value, &expr.pattern, true)?;
    let src = Source::new(&input.left, &input.text, &input.suffix);
    let base = input.left.len();
    let edge = base + input.text.len() - input.text.matches("\r\n").count();
    let single = input.single.as_ref();
    let offset = single.map_or(input.skip, |s| s.start);
    let (leading, debt) = prefix(&src.body[base..edge], offset)?;
    let start = base + leading;
    let right = edge + usize::from(owns_end(&input));
    let stop = if input.consume_only || debt > 0 {
        start
    } else if single.is_some() {
        right.min(start + 1)
    } else {
        right
    };
    expr.verify(&src.body, start, stop, edge, input.more)?;
    let mut result = Output {
        skip: debt,
        keep: input.keep,
        adjacent: input.adjacent && start == edge,
        ..Output::default()
    };
    let mut out = String::new();
    let trimmed = single.is_none() && !input.keep && leading > 0;
    let mut adjacent = input.adjacent && single.is_none();
    let mut cursor = if trimmed { start } else { base };
    let mut pos = start;
    let mut budget = 256 * 1024 * 1024;
    while pos < stop {
        expr.charge(&mut budget, src.body.len() - pos)?;
        let Some(caps) = expr.pattern.captures_at(&src.body, pos) else {
            break;
        };
        let hit = caps.get(0).ok_or(STALE)?;
        if hit.start() >= stop {
            break;
        }
        if hit.len() > MAX_HIT {
            return Err(UNCERTAIN.into());
        }
        let suppress = adjacent && hit.is_empty() && hit.start() == pos;
        adjacent = !hit.is_empty();
        if suppress {
            pos = resume(&src.body, hit);
            continue;
        }
        result.adjacent = adjacent && hit.end() >= edge;
        if single.is_some_and(|s| s.matched != hit.as_str()) {
            return Err(STALE.into());
        }
        result.found = true;
        let mut value = String::new();
        for part in &parts {
            match part {
                search::Part::Literal(s) => append(&mut value, s)?,
                search::Part::Group(n) => {
                    if let Some(m) = caps.get(*n) {
                        append(&mut value, src.raw(m.start(), m.end()))?;
                    }
                }
            }
        }
        let unchanged = src.raw(hit.start(), hit.end()) == value;
        if !unchanged {
            if result.count >= input.remaining {
                return Err("匹配超过 100000 处，未应用更改，请缩小查找范围".into());
            }
            append(&mut out, src.raw(cursor, hit.start()))?;
            append(&mut out, &value)?;
            if single.is_some() {
                result.caret = Some(out.encode_utf16().count() - out.matches("\r\n").count());
            }
            result.count += 1;
            cursor = hit.end();
        }
        pos = resume(&src.body, hit);
        if hit.end() > edge {
            result.skip = src.body[edge..pos].encode_utf16().count();
            result.keep = unchanged;
            break;
        }
    }
    if single.is_some() && !result.found {
        return Err(STALE.into());
    }
    if trimmed || result.count > 0 {
        append(&mut out, src.raw(cursor.min(edge), edge))?;
        if out != input.text {
            result.text = Some(out)
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stream_replace::Scan;
    fn input(query: &str, text: &str, suffix: &str) -> Input {
        Input {
            query: query.into(),
            text: text.into(),
            suffix: suffix.into(),
            regex: true,
            scan: Some(Scan {
                lo: 0,
                hi: text.encode_utf16().count(),
                reverse: false,
            }),
            ..Input::default()
        }
    }
    #[test]
    fn cross_window_unicode_captures_and_true_word_context() {
        let mut q = input(r"(?P<name>cafe\p{M}+)\s+(\d+)", "😀 Cafe", "\u{301} 42.");
        q.insensitive = true;
        q.whole = true;
        assert_eq!(q.replace().unwrap().hit, Some(Hit { start: 3, end: 11 }));
        let mut q = input(r"^编号\d+$", "编号1", "20\n");
        q.left = "x".into();
        assert!(q.replace().unwrap().hit.is_none());
        let mut q = input(r"编号\d+", "编号1 编号2", "3\n");
        q.scan.as_mut().unwrap().reverse = true;
        assert_eq!(q.replace().unwrap().hit, Some(Hit { start: 4, end: 8 }));
    }
    #[test]
    fn truncated_greedy_alternative_cannot_commit_its_short_fallback() {
        let suffix = "x".repeat(MAX_HIT + 1);
        for query in [
            r"a.*z|a",
            r"a(x+)(?:yz)?",
            r"(ax+){1,3}z|a",
            r"(?s)a(?:.{3})+Z|a",
        ] {
            let mut q = input(query, "a", &suffix);
            q.more = true;
            assert_eq!(q.replace().unwrap_err(), UNCERTAIN);
        }
        let mut q = input(r"a.*z|a", "a", &format!("x\n{suffix}"));
        q.more = true;
        assert_eq!(q.replace().unwrap().hit, Some(Hit { start: 0, end: 1 }));
        let mut q = input(r"a\d+", "a3", &suffix);
        q.more = true;
        assert!(q.replace().unwrap().hit.is_some());
    }
    #[test]
    fn reject_unsafe_sizes_and_invalid_patterns() {
        for query in ["[", "(?=a)"] {
            assert!(input(query, "a", "").replace().is_err());
        }
        assert!(input("a+", &"a".repeat(MAX_HIT + 1), "").replace().is_err());
        let mut q = input("z", "a", "tiny");
        q.more = true;
        assert!(q.replace().is_err());
    }

    #[test]
    fn anchors_are_owned_once_and_empty_matches_advance_by_scalar() {
        let mut q = input(r"\b", "🪐甲乙", " 末");
        assert_eq!(q.replace().unwrap().hit, Some(Hit { start: 2, end: 2 }));
        q = input(r"\b", "甲乙", " 末");
        q.left = "甲".into();
        assert!(q.replace().unwrap().hit.is_none());
        q = input(r"$", "abc\n🪐", "");
        q.scan.as_mut().unwrap().reverse = true;
        assert_eq!(q.replace().unwrap().hit, Some(Hit { start: 3, end: 3 }));
        q = input(r"$", "abc\n🪐", "");
        q.scan.as_mut().unwrap().reverse = true;
        q.eof = true;
        assert_eq!(q.replace().unwrap().hit, Some(Hit { start: 6, end: 6 }));
        let mut q = replace_input(r"^", "甲\r\n🪐\r", "", ">");
        q.eof = true;
        let result = q.replace().unwrap();
        assert_eq!(result.count, 3);
        assert_eq!(result.text.as_deref(), Some(">甲\r\n>🪐\r>"));
        let mut q = replace_input(r"(?:)", "🪐乙", "", "!");
        q.eof = true;
        assert_eq!(q.replace().unwrap().text.as_deref(), Some("!🪐!乙!"));
        let mut q = replace_input(r"\z", "", "", "末");
        q.eof = true;
        assert_eq!(q.replace().unwrap().text.as_deref(), Some("末"));
        let mut q = replace_input(r"$", "甲", "", "末");
        q.single = Some(crate::stream_replace::Single {
            start: 1,
            matched: String::new(),
        });
        q.eof = true;
        assert_eq!(q.replace().unwrap().caret, Some(2));
        assert!(
            replace_input(r"$", "甲", "\n", "!")
                .replace()
                .unwrap()
                .text
                .is_none()
        );
    }

    fn replace_input(query: &str, text: &str, suffix: &str, value: &str) -> Input {
        Input {
            scan: None,
            value: value.into(),
            remaining: 100000,
            ..input(query, text, suffix)
        }
    }
    #[test]
    fn mixed_width_replacements_agree_with_unsplit_regex_at_every_unicode_boundary() {
        for query in [
            "a*",
            "a?",
            "a|$",
            "a*?",
            "(?:🪐+|a?)",
            r"\w*",
            "a{0,2}",
            r"\b|a",
        ] {
            for source in ["", "a", "aaaa", "a🪐汉a", "aa🪐🪐\n aa\n", "🪐汉 a a"] {
                let regex = RegexBuilder::new(query).multi_line(true).build().unwrap();
                let expected = regex.replace_all(source, "<$0>");
                for (cut, _) in source.char_indices().chain([(source.len(), '\0')]) {
                    let (first, last) = source.split_at(cut);
                    let left = replace_input(query, first, last, "<$0>").replace().unwrap();
                    let mut right = replace_input(query, last, "", "<$0>");
                    right.left = first
                        .chars()
                        .next_back()
                        .map(|c| c.to_string())
                        .unwrap_or_default();
                    right.eof = true;
                    right.skip = left.skip;
                    right.keep = left.keep;
                    right.adjacent = left.adjacent;
                    let right = right.replace().unwrap();
                    let actual =
                        left.text.unwrap_or(first.into()) + right.text.as_deref().unwrap_or(last);
                    assert_eq!(
                        actual, expected,
                        "pattern {query}, source {source:?} at byte {cut}"
                    );
                }
            }
        }
    }

    #[test]
    fn mixed_nonempty_then_empty_cursor_suppresses_just_the_adjacent_match() {
        let mut q = input("a*", "🪐a", "");
        q.adjacent = true;
        q.eof = true;
        assert_eq!(q.replace().unwrap().hit, Some(Hit { start: 2, end: 3 }));
        let mut q = input("a?", "a", "");
        q.adjacent = true;
        q.eof = true;
        q.scan.as_mut().unwrap().reverse = true;
        assert_eq!(q.replace().unwrap().hit, Some(Hit { start: 0, end: 1 }));
        let mut q = replace_input("a*", &"b".repeat(65536), "", "!");
        q.eof = true;
        assert_eq!(q.replace().unwrap().count, 65537);
        let left = replace_input("a?", "a", "", "x").replace().unwrap();
        assert!(left.adjacent);
        let mut q = replace_input("a?", "", "", "x");
        q.adjacent = left.adjacent;
        assert!(q.replace().unwrap().adjacent);
    }

    #[test]
    fn capture_expansion_preserves_raw_groups_and_normalized_debt() {
        let query = r"(?P<word>词)(\n🪐)?";
        let value = "$0=$word$$$2";
        let out = replace_input(query, "甲\r词\r\n🪐，词", "\r🪐。词", value)
            .replace()
            .unwrap();
        assert_eq!(out.count, 2);
        assert_eq!(out.skip, 3);
        assert_eq!(out.text.unwrap(), "甲\r词\r\n🪐=词$\r\n🪐，词\r🪐=词$\r🪐");
        let mut next = replace_input(query, "\r🪐。词", "", value);
        next.skip = out.skip;
        let out = next.replace().unwrap();
        assert_eq!(out.count, 1);
        assert_eq!(out.text.unwrap(), "。词=词$");
    }
    #[test]
    fn single_target_rechecks_both_edges_and_only_consumes_its_continuation() {
        let single = |left: &str, tail: &str| {
            let mut q = replace_input(r"(?P<name>例)(\d+)", "例", tail, "$2-$name");
            q.left = left.into();
            q.whole = true;
            q.single = Some(super::super::Single {
                start: 0,
                matched: "例21".into(),
            });
            q.replace()
        };
        assert!(single("字", "21！").is_err());
        assert!(single(" ", "211！").is_err());
        let out = single(" ", "21！例3").unwrap();
        assert_eq!(out.caret, Some(4));
        assert_eq!(out.text.as_deref(), Some("21-例"));
        let mut next = replace_input("例", "21！例3", "", "一");
        next.consume_only = true;
        next.skip = out.skip;
        assert_eq!(next.replace().unwrap().text.unwrap(), "！例3");
    }
    #[test]
    fn unchanged_captures_and_invalid_groups_do_not_edit() {
        let out = replace_input(r"(.)(\n)", "行", "\r\n下一行", "$0")
            .replace()
            .unwrap();
        assert_eq!(out.skip, 1);
        assert!(out.keep && out.text.is_none());
        assert!(replace_input("(a)", "nothing", "", "$2").replace().is_err());
        assert!(
            replace_input(r"(a+)", "aa", "", "$missing")
                .replace()
                .is_err()
        );
        assert!(
            replace_input(r"(a+)", &"a".repeat(8192), "", &"$0".repeat(129))
                .replace()
                .is_err()
        );
    }
}
