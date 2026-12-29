//! Pair literal == markers at the same Markdown depth. Passing the resulting
//! static <mark> tags through the normal HTML allowlist keeps all inline
//! content (especially code, destinations and TeX) in its own renderer.
use super::Span;
use pulldown_cmark::{Event, Tag, TagEnd};
use std::collections::VecDeque;

pub(super) fn project<'a>(
    input: impl Iterator<Item = Span<'a>>,
    source: &'a str,
    enabled: bool,
) -> impl Iterator<Item = Span<'a>> {
    let enabled = enabled && source.contains("==");
    let mut input = input.peekable();
    let mut ready = VecDeque::new();
    let mut blocked = 0usize;
    std::iter::from_fn(move || {
        if !enabled {
            return input.next();
        }
        if let Some(item) = ready.pop_front() {
            return Some(item);
        }
        let item = input.next()?;
        match &item.0 {
            Event::Start(Tag::CodeBlock(_) | Tag::Image { .. } | Tag::HtmlBlock) => blocked += 1,
            Event::End(TagEnd::CodeBlock | TagEnd::Image | TagEnd::HtmlBlock) => {
                blocked = blocked.saturating_sub(1)
            }
            Event::Text(s)
                if blocked == 0
                    && s.contains("==")
                    && source.get(item.1.clone()) == Some(s.as_ref()) =>
            {
                let start = item.1.start;
                let mut line = vec![item];
                let mut depth = 0;
                // Bound lookahead on unterminated markers. A line break,
                // cell edge, code block, raw tag or unbalanced closing
                // delimiter can never belong to this highlight.
                while line.len() < 2048
                    && let Some((event, span)) = input.peek()
                {
                    if span.end.saturating_sub(start) > 32768 {
                        break;
                    }
                    match event {
                        Event::Start(
                            Tag::Strong
                            | Tag::Emphasis
                            | Tag::Strikethrough
                            | Tag::Subscript
                            | Tag::Link { .. },
                        ) if depth < 32 => depth += 1,
                        Event::End(
                            TagEnd::Strong
                            | TagEnd::Emphasis
                            | TagEnd::Strikethrough
                            | TagEnd::Subscript
                            | TagEnd::Link,
                        ) if depth > 0 => depth -= 1,
                        Event::Text(_) | Event::Code(_) | Event::InlineMath(_) => {}
                        _ => break,
                    }
                    line.push(input.next()?);
                }
                split(source, line, &mut ready);
                return ready.pop_front();
            }
            _ => {}
        }
        Some(item)
    })
}

fn split<'a>(source: &'a str, line: Vec<Span<'a>>, ready: &mut VecDeque<Span<'a>>) {
    let mut stack = vec![None];
    let mut markers = Vec::new();
    for (i, (event, range)) in line.iter().enumerate() {
        match event {
            Event::Start(_) => stack.push(None),
            Event::End(_) => {
                stack.pop();
            }
            Event::Text(value)
                if source.get(range.clone()) == Some(value.as_ref()) && !value.contains("://") =>
            {
                let Some(open) = stack.last_mut() else {
                    continue;
                };
                for (at, _) in value.match_indices("==") {
                    let start = range.start + at;
                    let before = &source[..start];
                    let after = &source[start + 2..];
                    if before.ends_with(['=', '\\']) || after.starts_with('=') {
                        continue;
                    }
                    if let Some((old, first)) = open.take() {
                        // Pairs in one literal text event use the existing
                        // single-pass decoration and escaping logic.
                        if old != i && !before.ends_with(char::is_whitespace) {
                            markers.push((old, first, "<mark>"));
                            markers.push((i, start, "</mark>"));
                        }
                    } else if !after.starts_with(char::is_whitespace) {
                        *open = Some((i, start))
                    }
                }
            }
            _ => {}
        }
    }
    if markers.is_empty() {
        ready.extend(line);
        return;
    }
    markers.sort_unstable();
    let mut markers = markers.into_iter().peekable();
    for (i, (event, range)) in line.into_iter().enumerate() {
        if markers.peek().is_none_or(|m| m.0 != i) {
            ready.push_back((event, range));
            continue;
        }
        let mut cursor = range.start;
        while let Some((_, start, tag)) = markers.next_if(|m| m.0 == i) {
            if start > cursor {
                ready.push_back((Event::Text(source[cursor..start].into()), cursor..start))
            }
            ready.push_back((Event::InlineHtml(tag.into()), start..start + 2));
            cursor = start + 2;
        }
        if cursor < range.end {
            ready.push_back((
                Event::Text(source[cursor..range.end].into()),
                cursor..range.end,
            ))
        }
    }
}
