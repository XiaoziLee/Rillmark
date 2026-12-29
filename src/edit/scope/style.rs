//! Use parser spans instead of searching backwards for marker characters.
//! Nested styles can be selected from the inside out.
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use std::ops::Range;

fn ranges(text: &str) -> Vec<Range<usize>> {
    let (masked, mut options) = crate::markup::prepare(text);
    options.insert(Options::ENABLE_SUBSCRIPT | Options::ENABLE_SUPERSCRIPT | Options::ENABLE_MATH);
    let mut spans = Vec::new();
    let mut html = Vec::new();
    let input = Parser::new_ext(&masked, options).into_offset_iter();
    for (event, span) in crate::markup::cjk_formatting(&masked, input) {
        match event {
            Event::Start(
                Tag::Strong
                | Tag::Emphasis
                | Tag::Strikethrough
                | Tag::Superscript
                | Tag::Subscript
                | Tag::Link { .. }
                | Tag::Image { .. },
            )
            | Event::InlineMath(_)
            | Event::Code(_) => spans.push(span),
            Event::InlineHtml(raw) => {
                let name = raw
                    .trim_start_matches('<')
                    .trim_end_matches('>')
                    .to_ascii_lowercase();
                if matches!(
                    name.as_str(),
                    "u" | "kbd"
                        | "mark"
                        | "sub"
                        | "sup"
                        | "b"
                        | "i"
                        | "del"
                        | "s"
                        | "strong"
                        | "em"
                ) {
                    html.push((name, span.start));
                } else if let Some(close) = name.strip_prefix('/')
                    && html.last().is_some_and(|(tag, _)| tag == close)
                {
                    let (_, start) = html.pop().unwrap();
                    spans.push(start..span.end);
                } else if raw.starts_with("<!--") && raw.ends_with("-->") {
                    spans.push(span);
                }
            }
            Event::Text(_) if text[span.clone()].contains("==") => {
                let source = &text[span.clone()];
                let mut matches = source.match_indices("==");
                while let Some((left, _)) = matches.next() {
                    let Some((right, _)) = matches.next() else {
                        break;
                    };
                    let content = &source[left + 2..right];
                    let start = span.start + left;
                    if !content.is_empty()
                        && content.trim() == content
                        && text[..start]
                            .bytes()
                            .rev()
                            .take_while(|v| *v == b'\\')
                            .count()
                            % 2
                            == 0
                    {
                        spans.push(start..span.start + right + 2);
                    }
                }
            }
            Event::End(
                TagEnd::Paragraph | TagEnd::Heading(_) | TagEnd::Item | TagEnd::TableCell,
            ) => html.clear(),
            _ => {}
        }
    }
    spans.sort_unstable_by_key(|r| (r.start, std::cmp::Reverse(r.end)));
    spans
}

pub(super) fn siblings(
    text: &str,
    a: usize,
    b: usize,
    expand: bool,
) -> Result<Vec<Range<usize>>, String> {
    let spans = ranges(text);
    let covers = |r: &&Range<usize>| r.start <= a && r.end >= b && (a != b || a < r.end);
    let mut candidates = spans.iter().filter(covers);
    let mut current = candidates
        .next_back()
        .or_else(|| spans.iter().find(|r| a == b && r.end == a))
        .ok_or("光标不在样式范围内")?;
    if expand
        && current.start == a
        && current.end == b
        && let Some(outer) = candidates.next_back()
    {
        current = outer;
    }
    let mut result: Vec<Range<usize>> = Vec::new();
    for span in &spans {
        if (span == current || span.end <= current.start || span.start >= current.end)
            && result.last().is_none_or(|last| last.end <= span.start)
        {
            result.push(span.clone());
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::super::Scope;
    fn edit(text: &str, start: usize, end: usize, action: &str) -> super::super::Plan {
        Scope::default()
            .apply(text, start, end, action, "style")
            .unwrap()
    }
    #[test]
    fn select_nested_styles_from_inner_to_outer() {
        let source = "**hi _word_**";
        let inner = edit(source, 7, 7, "select");
        assert_eq!((inner.start, inner.end), (5, 11));
        let outer = edit(source, inner.start, inner.end, "select");
        assert_eq!((outer.start, outer.end), (0, 13));
        assert_eq!(edit("好 <mark>🪐</mark>", 8, 8, "delete").to, 17);
    }
    #[test]
    fn delimiters_are_part_of_the_range() {
        for text in [
            "**hi**",
            "~~hi~~",
            "[hi](url)",
            "`**hi**`",
            "<kbd>hi</kbd>",
            "==hi==",
            "$hi$",
        ] {
            let i = text.find("hi").unwrap();
            let edit = edit(text, i, i, "delete");
            assert_eq!((edit.from, edit.to), (0, text.len()), "{text}");
        }
        let edit = edit("**hi** + _abc_", 3, 3, "next");
        assert_eq!(edit.text, "_abc_ + **hi**");
        assert_eq!((edit.start, edit.end), (8, 14));
        assert!(
            Scope::default()
                .apply("plain **hi**", 1, 1, "delete", "style")
                .is_err()
        );
    }
}
