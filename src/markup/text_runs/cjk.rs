//! A tight Chinese phrase like 题目**「晨光」** has punctuation on
//! the inside and an ideograph on the outside. CommonMark leaves the
//! delimiters literal. Recover only a complete, quoted phrase in plain
//! text, preserving both source spans and the existing block grammar.
use super::Span;
use pulldown_cmark::{Event, Tag, TagEnd};
use std::collections::VecDeque;

fn east_asian(c: char) -> bool {
    matches!(c,'\u{3040}'..='\u{30ff}'|'\u{3400}'..='\u{4dbf}'|'\u{4e00}'..='\u{9fff}'|
        '\u{ac00}'..='\u{d7af}'|'\u{f900}'..='\u{faff}'|'\u{20000}'..='\u{323af}')
}

fn close(c: char) -> Option<char> {
    Some(match c {
        '(' => ')',
        '[' => ']',
        '{' => '}',
        '（' => '）',
        '【' => '】',
        '「' => '」',
        '『' => '』',
        '《' => '》',
        '〈' => '〉',
        '“' => '”',
        '‘' => '’',
        '"' => '"',
        '\'' => '\'',
        _ => return None,
    })
}

fn split<'a>(source: &'a str, from: usize, to: usize, out: &mut VecDeque<Span<'a>>) {
    let mut cursor = from;
    let s = &source[from..to];
    if s.contains("://") {
        return;
    }
    for (index, marker) in s.match_indices(['*', '~']) {
        let at = from + index;
        let left = &source[..at];
        if at < cursor || left.ends_with(marker) || left.ends_with('\\') {
            continue;
        }
        let tail = &source[at..to];
        let (marker, tag) = if tail.starts_with("**") {
            ("**", Tag::Strong)
        } else if tail.starts_with("~~") {
            ("~~", Tag::Strikethrough)
        } else if marker == "*" {
            ("*", Tag::Emphasis)
        } else {
            continue;
        };
        let start = at + marker.len();
        let Some(closing) = source[start..to].chars().next().and_then(close) else {
            continue;
        };
        let Some(n) = source[start..to].find(marker) else {
            continue;
        };
        let end = start + n;
        let right = end + marker.len();
        let body = &source[start..end];
        if !body.ends_with(closing)
            || body.chars().count() < 2
            || source.as_bytes().get(right) == marker.as_bytes().first()
            || !left.ends_with(east_asian) && !source[right..].starts_with(east_asian)
        {
            continue;
        }
        if cursor < at {
            out.push_back((Event::Text(source[cursor..at].into()), cursor..at))
        }
        let finish = tag.to_end();
        out.push_back((Event::Start(tag), at..right));
        out.push_back((Event::Text(body.into()), start..end));
        out.push_back((Event::End(finish), at..right));
        cursor = right;
    }
    if cursor != from && cursor < to {
        out.push_back((Event::Text(source[cursor..to].into()), cursor..to))
    }
}

pub(crate) fn project<'a>(
    source: &'a str,
    input: impl Iterator<Item = Span<'a>>,
) -> impl Iterator<Item = Span<'a>> {
    let enabled = !source.is_ascii() && source.contains(['*', '~']);
    let mut input = input.peekable();
    let mut out = VecDeque::new();
    let mut blocked = 0usize;
    std::iter::from_fn(move || {
        if !enabled {
            return input.next();
        }
        if let Some(item) = out.pop_front() {
            return Some(item);
        }
        let item = input.next()?;
        match &item.0 {
            Event::Start(
                Tag::CodeBlock(_) | Tag::HtmlBlock | Tag::MetadataBlock(_) | Tag::Image { .. },
            ) => blocked += 1,
            Event::End(
                TagEnd::CodeBlock | TagEnd::HtmlBlock | TagEnd::MetadataBlock(_) | TagEnd::Image,
            ) => blocked = blocked.saturating_sub(1),
            Event::Text(value)
                if blocked == 0
                    && value.contains(['*', '~'])
                    && source.get(item.1.clone()) == Some(value.as_ref()) =>
            {
                // The parser can split unmatched '*' and brackets into
                // separate events. Never cross an escape, entity or tag.
                let from = item.1.start;
                let mut to = item.1.end;
                let mut following = Vec::new();
                while following.len() < 512
                    && let Some((Event::Text(next), range)) = input.peek()
                    && range.start == to
                    && range.end - from <= 32768
                    && source.get(range.clone()) == Some(next.as_ref())
                {
                    to = range.end;
                    following.push(input.next()?);
                }
                split(source, from, to, &mut out);
                if !out.is_empty() {
                    return out.pop_front();
                }
                out.extend(following);
            }
            _ => {}
        }
        Some(item)
    })
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn chinese_paired_punctuation_can_touch_emphasis() {
        for body in [
            "(晨)",
            "（早）",
            "[晨]",
            "《日出》",
            "「甲」",
            "“引号”",
            "‘光’",
            "【山】",
            "()",
        ] {
            for (mark, tag) in [("**", "strong"), ("*", "em"), ("~~", "del")] {
                for (left, right) in [("题目", ""), ("", "之后"), ("开始", "之后")] {
                    let s = format!("{left}{mark}{body}{mark}{right}");
                    let html = &render(&s, false)[0].html;
                    assert!(
                        html.contains(&format!("<{tag}>{body}</{tag}>")),
                        "{s} {html}"
                    );
                }
            }
        }
    }
    #[test]
    fn quoted_stars_in_literals_and_unpaired_text_stay_literal() {
        for s in [
            "a**(b)**",
            r"甲\**(b)**",
            "甲**(b]**",
            "甲**(b)***",
            "~~~txt\n甲**(b)**\n~~~",
            "甲**(a\nb)**",
            "甲**(a\x60b\x60c)**",
        ] {
            let html = &render(s, true)[0].html;
            assert!(!html.contains("<strong>"), "{s} {html}");
        }
        let html = &render("甲**(b)**\x60甲**(c)**\x60", true)[0].html;
        assert!(html.contains("<strong>(b)</strong>"), "{html}");
        assert!(html.contains("<code>甲**(c)**</code>"), "{html}");
    }
}
