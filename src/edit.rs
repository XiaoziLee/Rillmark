//! DOM coordinates are UTF-16 code units. Never round across a surrogate pair.
mod alert;
mod clear;
pub(crate) mod format_word;
pub(crate) mod front_matter;
pub(crate) mod inline_tab;
mod lines;
pub(crate) mod mac_heading;
mod mac_link;
pub(crate) mod mac_list;
mod mac_math;
pub(crate) mod mac_quote;
mod note;
mod paste;
mod reference;
mod scope;
pub(crate) use scope::Scope;
use serde::Serialize;

#[derive(Serialize, Debug, PartialEq)]
pub struct Edit {
    pub text: String,
    pub start: usize,
    pub end: usize,
}

fn byte(s: &str, offset: usize) -> Option<usize> {
    let mut n = 0;
    for (i, ch) in s.char_indices() {
        if n == offset {
            return Some(i);
        }
        n += ch.len_utf16();
        if n > offset {
            return None;
        }
    }
    (n == offset).then_some(s.len())
}

fn units(s: &str) -> usize {
    s.encode_utf16().count()
}

pub fn apply(s: &str, start: usize, end: usize, op: &str, value: &str) -> Result<Edit, String> {
    apply_with_references(s, start, end, op, value, &Default::default())
}

pub(crate) fn apply_with_references(
    s: &str,
    start: usize,
    end: usize,
    op: &str,
    value: &str,
    definitions: &crate::markup::Definitions,
) -> Result<Edit, String> {
    let a = byte(s, start).ok_or("选区起点无效")?;
    let b = byte(s, end).ok_or("选区终点无效")?;
    if op == "mac-math" {
        return mac_math::apply(s, a, b, value);
    }
    if op == "link" && value == "mac" {
        return mac_link::apply(s, a, b, definitions);
    }
    if op == "reference-link" {
        return reference::insert(s, a, b, value);
    }
    if matches!(op, "add-note" | "reuse-note") {
        return note::insert(s, b, value, op == "reuse-note");
    }
    if op == "clear-format" {
        return clear::clear(s, a, b, value);
    }
    if let Some(kind) = op.strip_prefix("alert-") {
        return alert::apply(s, a, b, kind);
    }
    if op == "frontmatter" {
        if s != "---" || a != 3 || b != a {
            return Err("请在文首单独输入三个连字符".into());
        }
        return Ok(caret("---\n\n---".into(), 4));
    }
    if op == "toggleTasks" {
        if a > b {
            return Err("选区方向错误".into());
        }
        let owner = matches!(value, "mac" | "mac-two")
            .then(|| mac_list::task_owner(s, a))
            .flatten();
        return Ok(Edit {
            text: crate::tasks::toggle_lines(s, a, b, matches!(value, "two" | "mac-two"), owner)?,
            start,
            end,
        });
    }
    if matches!(op, "bullets" | "numbers" | "tasks" | "quote") {
        return lines::format(s, a, b, op);
    }
    if matches!(op, "nest" | "unnest") {
        return lines::nest_width(
            s,
            a,
            b,
            op == "unnest",
            matches!(value, "two" | "mac-two"),
            matches!(value, "mac" | "mac-two"),
        );
    }
    if matches!(op, "heading" | "writing-heading") {
        let level = match value {
            "promote" => Heading::Promote,
            "demote" => Heading::Demote,
            _ => Heading::Fixed(value.parse().map_err(|_| "标题级别无效")?),
        };
        if op == "writing-heading" {
            return mac_heading::change(s, start, end, level)
                .ok_or_else(|| "请在标题文字内选择".into());
        }
        return heading(s, a, b, level);
    }
    let middle = s.get(a..b).ok_or("选区方向错误")?;
    let (left, right) = (&s[..a], &s[b..]);
    if op == "code" && value == "mac" {
        return inline_code(s, a, b);
    }
    if matches!(op, "pair" | "unpair" | "block-pair") {
        return pair(left, middle, right, value, op);
    }
    if op == "pasteHtml" {
        let md = paste::markdown(value)?;
        return Ok(caret(format!("{left}{md}{right}"), start + units(&md)));
    }
    let (open, close, placeholder) = match op {
        "bold" => ("**", "**", "粗体"),
        "italic" => ("*", "*", "斜体"),
        "strike" => ("~~", "~~", "删除线"),
        "underline" => ("<u>", "</u>", "下划线"),
        "mark" => ("<mark>", "</mark>", "高亮"),
        "sup" => ("<sup>", "</sup>", "上标"),
        "sub" => ("<sub>", "</sub>", "下标"),
        "kbd" => ("<kbd>", "</kbd>", "按键"),
        "comment" => ("<!-- ", " -->", "注释"),
        "code" => ("`", "`", "代码"),
        "link" => ("[", "](https://)", "链接"),
        "inlineMath" => ("$", "$", "x^2"),
        "insert" => return Ok(caret(format!("{left}{value}{right}"), start + units(value))),
        _ => return Err("未知排版操作".into()),
    };
    let content = if middle.is_empty() {
        placeholder
    } else {
        middle
    };
    // A pair of stars is one strong delimiter. The single-star toggle
    // must add emphasis around that text, not eat half of each marker.
    let strong_only = op == "italic"
        && left.ends_with("**")
        && right.starts_with("**")
        && !(left.ends_with("***") && right.starts_with("***"));
    if let (Some(l), Some(r)) = (left.strip_suffix(open), right.strip_prefix(close))
        && !strong_only
    {
        return Ok(Edit {
            text: format!("{l}{middle}{r}"),
            start: units(l),
            end: units(l) + units(middle),
        });
    }
    let pos = start + units(open);
    Ok(Edit {
        text: format!("{left}{open}{content}{close}{right}"),
        start: pos,
        end: pos + units(content),
    })
}

// A longer delimiter and its optional padding are not selected. Verify
// the exact rendered span before removing any user-authored backticks.
fn inline_code(s: &str, a: usize, b: usize) -> Result<Edit, String> {
    use pulldown_cmark::{Event, Parser};
    let middle = &s[a..b];
    if middle.contains(['\n', '\r']) {
        return Err("请在同一行选择文字，或使用代码块".into());
    }
    let left = s[..a].rfind('\n').map_or(0, |i| i + 1);
    let right = s[b..].find('\n').map_or(s.len(), |n| b + n);
    let line = &s[left..right];
    let body = if middle.is_empty() { "代码" } else { middle };
    let spans = |text: &str, start: usize, end: usize| {
        Parser::new(text)
            .into_offset_iter()
            .find_map(|(event, span)| {
                let Event::Code(value) = event else {
                    return None;
                };
                (span.start < start
                    && span.end > end
                    && value.as_ref() == body
                    && start - span.start == span.end - end)
                    .then_some(span)
            })
    };
    if !middle.is_empty()
        && let Some(span) = spans(line, a - left, b - left)
    {
        let prefix = &s[..left + span.start];
        let suffix = &s[left + span.end..];
        let start = units(prefix);
        return Ok(Edit {
            text: format!("{prefix}{body}{suffix}"),
            start,
            end: start + units(body),
        });
    }
    let wrapped = paste::code(body, false);
    let pad = (wrapped.len() - body.len()) / 2;
    let result = format!("{}{}{}", &s[..a], wrapped, &s[b..]);
    let line = &result[left..right + wrapped.len() - middle.len()];
    let at = a - left + pad;
    if spans(line, at, at + body.len()).is_none_or(|span| span.start != a - left) {
        return Err("请完整选中行内代码，避免与相邻的反引号合并".into());
    }
    let start = units(&s[..a]) + pad;
    Ok(Edit {
        text: result,
        start,
        end: start + units(body),
    })
}

/// Complement punctuation at a word boundary or wrap an explicit selection.
/// Delimiters that also introduce blocks require selected content. A bare
/// asterisk must still be able to start a list and $ must start an equation.
fn pair(left: &str, selected: &str, right: &str, key: &str, action: &str) -> Result<Edit, String> {
    let close = match key {
        "(" => ")",
        "[" => "]",
        "{" => "}",
        "（" => "）",
        "【" => "】",
        "“" => "”",
        "‘" => "’",
        "「" => "」",
        "『" => "』",
        "《" => "》",
        "\"" | "'" => key,
        "*" | "_" | "`" | "=" | "~" | "$" if !selected.is_empty() => key,
        _ => return Err("无需补齐".into()),
    };
    if action == "unpair" {
        let Some((before, after)) = left.strip_suffix(key).zip(right.strip_prefix(close)) else {
            return Err("不相邻的符号".into());
        };
        if !selected.is_empty() {
            return Err("请先取消选区".into());
        }
        return Ok(caret(format!("{before}{after}"), units(before)));
    }
    // In an equation or program the next token decides whether an
    // opening bracket wraps an empty argument or is typed literally.
    if action == "block-pair" {
        if !matches!(key, "(" | "[" | "{")
            || selected.is_empty()
                && right
                    .chars()
                    .next()
                    .is_some_and(|ch| !ch.is_whitespace() && !")]}>:;\"'".contains(ch))
        {
            return Err("保留字面输入".into());
        }
    } else if selected.is_empty()
        && (left.bytes().rev().take_while(|&b| b == b'\\').count() % 2 == 1
            || right.starts_with(char::is_alphanumeric)
            || matches!(key, "'" | "\"") && left.ends_with(char::is_alphanumeric))
    {
        return Err("保留字面输入".into());
    }
    let pos = units(left) + units(key);
    Ok(Edit {
        text: format!("{left}{key}{selected}{close}{right}"),
        start: pos,
        end: pos + units(selected),
    })
}

#[derive(Copy, Clone)]
enum Heading {
    Fixed(usize),
    Promote,
    Demote,
}

/// Convert selected physical lines to ATX headings or back to body text.
/// A selection ending at column zero does not include the following line.
fn heading(s: &str, a: usize, b: usize, level: Heading) -> Result<Edit, String> {
    if matches!(level, Heading::Fixed(7..)) || a > b {
        return Err("标题级别或选区无效".into());
    }
    let first = s[..a].rfind('\n').map_or(0, |n| n + 1);
    let stop = if b > a && s[..b].ends_with('\n') {
        b - 1
    } else {
        s[b..].find('\n').map_or(s.len(), |n| b + n)
    };
    let mut text = String::from(&s[..first]);
    let mut offset = first;
    let mut selection = [a, b];
    for line in s[first..stop].split('\n') {
        if offset > first {
            text.push('\n');
        }
        let spaces = line.bytes().take(3).take_while(|&b| b == b' ').count();
        let content = &line[spaces..];
        let hashes = content.bytes().take_while(|&c| c == b'#').count();
        let rest = &content[hashes..];
        let removed =
            if (1..=6).contains(&hashes) && (rest.is_empty() || rest.starts_with([' ', '\t'])) {
                hashes + usize::from(!rest.is_empty())
            } else {
                0
            };
        let target = match level {
            Heading::Fixed(n) => Some(n),
            Heading::Promote if removed > 0 && hashes > 1 => Some(hashes - 1),
            Heading::Demote if removed > 0 && hashes < 6 => Some(hashes + 1),
            _ => None,
        };
        let Some(next) = target.filter(|_| a == b || !line.trim().is_empty()) else {
            text.push_str(line);
            offset += line.len() + 1;
            continue;
        };
        text.push_str(&line[..spaces]);
        let marker = if next == 0 {
            String::new()
        } else {
            format!("{} ", "#".repeat(next))
        };
        for position in &mut selection {
            if *position >= text.len() {
                *position = (*position).saturating_sub(removed).max(text.len()) + marker.len();
            }
        }
        text.push_str(&marker);
        text.push_str(&content[removed..]);
        offset += line.len() + 1;
    }
    text.push_str(&s[stop..]);
    Ok(Edit {
        start: units(&text[..selection[0]]),
        end: units(&text[..selection[1]]),
        text,
    })
}

fn caret(text: String, at: usize) -> Edit {
    Edit {
        text,
        start: at,
        end: at,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mac_code_and_tex_brackets_follow_the_next_token() {
        for (right, pair) in [
            ("", true),
            (" ", true),
            ("\n", true),
            ("]", true),
            (")", true),
            ("}", true),
            (":", true),
            (";", true),
            ("\"", true),
            (">", true),
            ("+", false),
            (",", false),
            ("A", false),
            ("β", false),
            ("\\frac", false),
            ("$", false),
            ("{", false),
            ("=", false),
        ] {
            let source = format!("α🌱{right}");
            let result = apply(&source, 3, 3, "block-pair", "{");
            if pair {
                assert_eq!(result.unwrap(), caret(format!("α🌱{{}}{right}"), 4));
            } else {
                assert!(result.is_err(), "{right}");
            }
        }
        assert_eq!(
            apply("\\", 1, 1, "block-pair", "{").unwrap(),
            caret("\\{}".into(), 2)
        );
        assert!(apply("\\", 1, 1, "pair", "{").is_err());
        assert!(apply("", 0, 0, "block-pair", "*").is_err());
    }

    #[test]
    fn unpair_removes_only_an_empty_matching_argument_at_a_unicode_caret() {
        for (open, close) in [("(", ")"), ("[", "]"), ("{", "}")] {
            let source = format!("🍋\\{open}{open}{close}{close}β");
            let outer = format!("🍋\\{open}{close}β");
            assert_eq!(
                apply(&source, 5, 5, "unpair", open).unwrap(),
                caret(outer.clone(), 4)
            );
            assert_eq!(
                apply(&outer, 4, 4, "unpair", open).unwrap(),
                caret("🍋\\β".into(), 3)
            );
        }
        assert!(apply("{]", 1, 1, "unpair", "{").is_err());
        assert!(apply("{x}", 1, 2, "unpair", "{").is_err());
        assert!(apply("{ }", 1, 1, "unpair", "{").is_err());
    }

    #[test]
    fn punctuation_pairs_respect_unicode_words_and_selection() {
        let t = apply("图🪐示意", 1, 3, "pair", "【").unwrap();
        assert_eq!(t.text, "图【🪐】示意");
        assert_eq!((t.start, t.end), (2, 4));
        assert_eq!(
            apply("s()", 2, 2, "unpair", "(").unwrap(),
            caret("s".into(), 1)
        );
        assert_eq!(apply("字", 0, 1, "pair", "*").unwrap().text, "*字*");
        for (s, k) in [("can", "'"), ("\\", "("), ("", "*"), ("", "$")] {
            assert!(apply(s, units(s), units(s), "pair", k).is_err());
        }
        assert!(apply("()", 0, 1, "unpair", "(").is_err());
    }
    #[test]
    fn frontmatter_completion_is_lossless_and_places_caret_between_fences() {
        let edit = apply("---", 3, 3, "frontmatter", "").unwrap();
        assert_eq!(edit, caret("---\n\n---".into(), 4));
        let filled = apply(&edit.text, edit.start, edit.end, "insert", "title: 标题").unwrap();
        assert_eq!(
            crate::markup::render(&filled.text, false)[0].kind,
            "metadata"
        );
        for (value, at) in [("---", 2), ("----", 4), (" ---", 4), ("---\n甲", 3)] {
            assert!(apply(value, at, at, "frontmatter", "").is_err());
        }
    }
    #[test]
    fn relative_heading_operations_keep_indentation_and_skip_literals_and_boundaries() {
        let text = "# 甲🙂\n  ### 乙\n正文\n#无空格\n###### 尾";
        let promoted = apply(text, 0, units(text), "heading", "promote").unwrap();
        assert_eq!(promoted.text, "# 甲🙂\n  ## 乙\n正文\n#无空格\n##### 尾");
        assert_eq!((promoted.start, promoted.end), (0, units(text) - 2));
        let demoted = apply(text, 3, units(text), "heading", "demote").unwrap();
        assert_eq!(demoted.text, "## 甲🙂\n  #### 乙\n正文\n#无空格\n###### 尾");
        assert_eq!(demoted.start, 4);
        assert_eq!(demoted.end, units(text) + 2);
        assert_eq!(
            apply("## 甲\n## 乙", 0, 5, "heading", "promote")
                .unwrap()
                .text,
            "# 甲\n## 乙"
        );
    }
    #[test]
    fn heading_selection_survives_multiple_levels_and_unicode() {
        let s = "首\n🪐甲\n\n# 乙\n末";
        let e = apply(s, 2, 11, "heading", "3").unwrap();
        assert_eq!(e.text, "首\n### 🪐甲\n\n### 乙\n末");
        assert_eq!((e.start, e.end), (6, 17));
        let body = apply(&e.text, 6, 17, "heading", "0").unwrap();
        assert_eq!(body.text, "首\n🪐甲\n\n乙\n末");
        assert_eq!((body.start, body.end), (2, 9));
    }
    #[test]
    fn heading_caret_blank_line_and_literal_hash() {
        assert_eq!(
            apply("甲\n", 2, 2, "heading", "2").unwrap(),
            caret("甲\n## ".into(), 5)
        );
        assert_eq!(
            apply("##没空格", 1, 1, "heading", "0").unwrap().text,
            "##没空格"
        );
        assert_eq!(apply("# 标题", 1, 1, "heading", "6").unwrap().start, 7);
        assert!(apply("甲", 0, 1, "heading", "7").is_err());
    }
    #[test]
    fn toggles_safe_inline_formats_and_preserves_the_selected_source() {
        for kind in ["underline", "mark", "sup", "sub", "kbd", "comment"] {
            let edit = apply("a🌎文", 1, 3, kind, "").unwrap();
            assert_eq!(edit.end - edit.start, 2);
            assert_eq!(
                apply(&edit.text, edit.start, edit.end, kind, "").unwrap(),
                Edit {
                    text: "a🌎文".into(),
                    start: 1,
                    end: 3
                }
            );
        }
        assert_eq!(apply("x", 0, 1, "underline", "").unwrap().text, "<u>x</u>");
    }
    #[test]
    fn emphasis_and_strong_toggle_independently_on_the_same_word() {
        let strong = "记录 **光🌜** 和 *影*";
        let combined = apply(strong, 5, 8, "italic", "").unwrap();
        assert_eq!(combined.text, "记录 ***光🌜*** 和 *影*");
        assert_eq!((combined.start, combined.end), (6, 9));
        let back = apply(&combined.text, 6, 9, "italic", "").unwrap();
        assert_eq!((back.text.as_str(), back.start, back.end), (strong, 5, 8));
        let plain_em = apply(&combined.text, 6, 9, "bold", "").unwrap();
        assert_eq!(plain_em.text, "记录 *光🌜* 和 *影*");
        assert_eq!(apply(&plain_em.text, 4, 7, "bold", "").unwrap(), combined);
        assert_eq!(apply("*abc*", 1, 4, "italic", "").unwrap().text, "abc");
    }
    #[test]
    fn code_shortcut_preserves_literal_ticks_spaces_and_utf16_selection() {
        for text in ["中🌏文", "a`b", "`边缘`", "a``b", " x ", "   ", "`"] {
            let input = format!("甲\n前{text}后\n乙");
            let plan = apply(&input, 3, 3 + units(text), "code", "mac").unwrap();
            let back = apply(&plan.text, plan.start, plan.end, "code", "mac").unwrap();
            assert_eq!(
                (back.text, back.start, back.end),
                (input, 3, 3 + units(text))
            );
        }
        assert!(apply("x\ny", 0, 3, "code", "mac").is_err());
        assert!(apply("a`bc`", 2, 3, "code", "mac").is_err());
        assert_eq!(apply("a``bc``", 3, 5, "code", "mac").unwrap().text, "abc");
    }
    #[test]
    fn unicode_selection_and_toggle() {
        let e = apply("图🪐星系", 1, 4, "bold", "").unwrap();
        assert_eq!(e.text, "图**🪐星**系");
        assert_eq!((e.start, e.end), (3, 6));
        assert_eq!(apply(&e.text, 3, 6, "bold", "").unwrap().text, "图🪐星系");
    }
    #[test]
    fn refuses_half_emoji_and_reversed_ranges() {
        for (a, b) in [(1, 2), (0, 1), (2, 1), (2, 7), (2, 0)] {
            assert!(apply("🪐", a, b, "insert", "").is_err());
        }
    }
    #[test]
    fn insert_near_combining_mark() {
        let e = apply("e\u{301}", 2, 2, "insert", "甲").unwrap();
        assert_eq!(e, caret("e\u{301}甲".into(), 3));
    }
    #[test]
    fn empty_mark_selects_placeholder() {
        let e = apply("", 0, 0, "inlineMath", "").unwrap();
        assert_eq!(
            e,
            Edit {
                text: "$x^2$".into(),
                start: 1,
                end: 4
            }
        );
    }
}

/// Continue the current marker without inheriting task completion.
fn marker(line: &str) -> Option<(usize, String)> {
    let inner = line.trim_start_matches([' ', '\t']);
    if let Some(tail) = inner.strip_prefix("> ") {
        let mut rest = tail;
        while let Some(next) = rest.strip_prefix("> ") {
            rest = next;
        }
        let prefix = &line[..line.len() - rest.len()];
        if let Some((n, more)) = list_prefix(rest) {
            return Some((prefix.len() + n, format!("{prefix}{more}")));
        }
        return Some((prefix.len(), prefix.to_owned()));
    }
    list_prefix(line)
}

fn list_prefix(line: &str) -> Option<(usize, String)> {
    let inner = line.trim_start_matches([' ', '\t']);
    let pad = &line[..line.len() - inner.len()];
    for token in ["- ", "* ", "+ "] {
        if let Some(rest) = inner.strip_prefix(token) {
            let task = ["[ ] ", "[x] ", "[X] "].iter().any(|p| rest.starts_with(p));
            return Some((
                pad.len() + token.len() + if task { 4 } else { 0 },
                format!("{pad}{token}{}", if task { "[ ] " } else { "" }),
            ));
        }
    }
    let n = inner.bytes().take_while(u8::is_ascii_digit).count();
    if !(1..=9).contains(&n) {
        return None;
    }
    let sep = inner[n..].get(..2)?;
    if sep != ". " && sep != ") " {
        return None;
    }
    let next = inner[..n].parse::<u32>().ok()? + 1;
    let task = ["[ ] ", "[x] ", "[X] "]
        .iter()
        .any(|t| inner[n + 2..].starts_with(t));
    Some((
        pad.len() + n + 2 + if task { 4 } else { 0 },
        format!("{pad}{next}{sep}{}", if task { "[ ] " } else { "" }),
    ))
}

pub fn enter(s: &str, start: usize, end: usize) -> Result<Edit, String> {
    let a = byte(s, start).ok_or("光标不在字符边界")?;
    let line_start = s[..a].rfind('\n').map_or(0, |i| i + 1);
    let line = &s[line_start..a];
    if let Some((len, prefix)) = marker(line) {
        if line[len..].trim().is_empty() && (s[a..].starts_with('\n') || a == s.len()) {
            if line.starts_with([' ', '\t'])
                && let Ok(edit) = lines::nest(s, a, a, true)
            {
                return Ok(edit);
            }
            if line.starts_with("> ") && len > 2 {
                return apply(s, units(&s[..line_start]) + 2, end, "insert", "");
            }
            let pos = units(&s[..line_start]);
            return apply(
                s,
                pos,
                end,
                "insert",
                if line_start == 0 { "" } else { "\n" },
            );
        }
        return apply(s, start, end, "insert", &format!("\n{prefix}"));
    }
    apply(s, start, end, "insert", "\n\n")
}

#[cfg(test)]
mod breaks {
    use super::*;
    fn at_end(s: &str) -> Edit {
        enter(s, units(s), units(s)).unwrap()
    }
    #[test]
    fn continue_list() {
        for (text, tail) in [
            ("  - [x] 已办", "  - [ ] "),
            ("9. 😁", "10. "),
            ("> 甲", "> "),
            ("1) Item", "2) "),
            ("> 1. [x] 任务", "> 2. [ ] "),
            ("> > 原文", "> > "),
        ] {
            assert_eq!(at_end(text).text, format!("{text}\n{tail}"));
        }
    }
    #[test]
    fn exit_list_or_split_prose() {
        assert_eq!(at_end("- 甲\n- ").text, "- 甲\n\n");
        assert_eq!(at_end("> ").text, "");
        assert_eq!(at_end("> - ").text, "> ");
        assert_eq!(at_end("- 父\n  - ").text, "- 父\n- ");
        assert_eq!(enter("中文", 1, 1).unwrap(), caret("中\n\n文".into(), 3));
        assert_eq!(enter("中😀文", 1, 3).unwrap().text, "中\n\n文");
        assert_eq!(enter("- 字", 2, 2).unwrap().text, "- \n- 字");
    }
}

/// Return the matching closing marker and keep the original language string.
pub fn fence(header: &str) -> Result<Edit, String> {
    let first = header.chars().next().ok_or("未输入围栏")?;
    let n = header.chars().take_while(|&c| c == first).count();
    if !matches!(first, '`' | '~')
        || n < 3
        || header.contains(['\r', '\n'])
        || (first == '`' && header[n..].contains('`'))
    {
        return Err("无效的代码围栏".into());
    }
    Ok(caret(
        format!("{header}\n\n{}", &header[..n]),
        units(header) + 1,
    ))
}

#[cfg(test)]
mod fences {
    use super::*;
    #[test]
    fn match_length_and_language() {
        assert_eq!(
            fence("~~~~rust").unwrap(),
            caret("~~~~rust\n\n~~~~".into(), 9)
        );
        assert_eq!(fence("```数学").unwrap(), caret("```数学\n\n```".into(), 6));
    }
    #[test]
    fn reject_non_starters() {
        for s in ["", "``", "___", "🪐🪐🪐", "```bad`", "~~~\nabc"] {
            assert!(fence(s).is_err())
        }
    }
}
