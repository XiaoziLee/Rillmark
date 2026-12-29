//! Loose nesting is a parser projection only. Insert missing indentation
//! before list markers and map every event range back to source bytes.
use pulldown_cmark::{Event, Options, Parser, Tag};
use std::ops::Range;

#[derive(Default)]
pub(crate) struct Projection {
    normalized: String,
    // Each point stores the expanded offset and total added bytes so far.
    changes: Vec<(usize, usize)>,
}
impl Projection {
    pub(crate) fn markdown<'a>(&'a self, original: &'a str) -> &'a str {
        if self.changes.is_empty() {
            original
        } else {
            &self.normalized
        }
    }
    fn source(&self, at: usize) -> usize {
        let i = self.changes.partition_point(|&(end, _)| end <= at);
        let prior = if i == 0 { 0 } else { self.changes[i - 1].1 };
        let mapped = at - prior;
        self.changes
            .get(i)
            .map_or(mapped, |&(end, extra)| mapped.min(end - extra))
    }
    pub(crate) fn range(&self, r: Range<usize>) -> Range<usize> {
        if self.changes.is_empty() {
            return r;
        }
        self.source(r.start)..self.source(r.end)
    }
}

fn marker(line: &str) -> Option<usize> {
    let n = line.bytes().take_while(u8::is_ascii_digit).count();
    let width = if line.starts_with(['-', '*', '+']) {
        1
    } else if (1..=9).contains(&n) && line[n..].starts_with(['.', ')']) {
        n + 1
    } else {
        return None;
    };
    line[width..].starts_with(' ').then_some(width + 1)
}
struct Parent {
    indent: usize,
    extra: usize,
    width: usize,
}

pub(crate) fn project(markdown: &str, options: Options) -> Projection {
    let mut p = Projection::default();
    if !markdown.contains("  ") || !markdown.contains(['.', ')']) {
        return p;
    }
    let mut stack = Vec::<Parent>::new();
    let (mut old_quote, mut copied, mut total) = (0, 0, 0);
    // Once an under-indented item becomes a sibling, strict parsing may
    // interpret its descendants as continuations. Only require a real
    // parser item to begin a chain, then follow adjacent marker lines.
    let mut items = Parser::new_ext(markdown, options)
        .into_offset_iter()
        .filter_map(|(e, r)| matches!(e, Event::Start(Tag::Item)).then_some(r.start))
        .peekable();
    let mut cursor = 0;
    for row in markdown.split_inclusive('\n') {
        let left = cursor;
        cursor += row.len();
        let mut line = row.strip_suffix('\n').unwrap_or(row);
        let right = left + line.len();
        if line.trim().is_empty() {
            continue;
        }
        while items.peek().is_some_and(|&start| start < left) {
            items.next();
        }
        let recognized = items.peek().is_some_and(|&start| start < right);
        let mut quotes = 0;
        while let Some(inner) = line.strip_prefix('>') {
            line = inner.strip_prefix(' ').unwrap_or(inner);
            quotes += 1;
        }
        let body = line.trim_start_matches(' ');
        let indent = line.len() - body.len();
        let Some(width) = marker(body) else {
            stack.clear();
            continue;
        };
        if old_quote != quotes {
            stack.clear();
        }
        old_quote = quotes;
        while stack
            .last()
            .is_some_and(|parent| indent < parent.indent + 2)
        {
            stack.pop();
        }
        if !recognized && stack.is_empty() {
            continue;
        }
        let extra = stack.last().map_or(0, |parent| {
            parent.extra + (parent.indent + parent.width).saturating_sub(indent)
        });
        if extra > 0 {
            if extra > 64 || total + extra > markdown.len() {
                return Projection::default();
            }
            let at = right - body.len();
            if at < copied {
                continue;
            }
            p.normalized.push_str(&markdown[copied..at]);
            p.normalized.extend(std::iter::repeat_n(' ', extra));
            total += extra;
            p.changes.push((at + total, total));
            copied = at;
        }
        stack.push(Parent {
            indent,
            extra,
            width,
        });
    }
    if copied > 0 {
        p.normalized.push_str(&markdown[copied..]);
    }
    p
}

#[cfg(test)]
mod tests {
    use super::super::{Syntax, render_with};
    use math_core::TaggingStrategy;
    #[test]
    fn loose_lists_across_quoted_tasks_and_utf16_offsets() {
        for quote in ["", "> "] {
            for pad in ["  ", "    "] {
                for loose in [true, false] {
                    let text = format!(
                        "{quote}10. 🌏父\n{quote}{pad}- [ ] 子项\n{quote}11. 下项\n\n## 结尾"
                    );
                    let blocks = render_with(
                        &text,
                        false,
                        TaggingStrategy::None,
                        Syntax {
                            loose_lists: loose,
                            ..Default::default()
                        },
                    );
                    let html = blocks.iter().map(|b| &*b.html).collect::<String>();
                    let nested = html.find("<ul>").unwrap() < html.find("</ol>").unwrap();
                    assert_eq!(nested, loose || pad.len() == 4, "{text} {html}");
                    let expected = text.split("##").next().unwrap().encode_utf16().count();
                    assert_eq!(blocks.last().unwrap().start, expected);
                    assert!(html.contains("checkbox"));
                }
            }
        }
    }
    #[test]
    fn loose_lists_nested_task_and_math_events_point_at_original_source() {
        use pulldown_cmark::{Event, Options, Parser};
        let text = "10. 中文\n  1. 🦀\n    - [ ] 子项 $x$\n    - [x] 末项\n11. 外层";
        let opts = Options::ENABLE_TASKLISTS | Options::ENABLE_MATH;
        let p = super::project(text, opts);
        assert_eq!(
            p.markdown(text),
            "10. 中文\n    1. 🦀\n       - [ ] 子项 $x$\n       - [x] 末项\n11. 外层"
        );
        let spans: Vec<_> = Parser::new_ext(p.markdown(text), opts)
            .into_offset_iter()
            .filter(|(event, _)| matches!(event, Event::TaskListMarker(_) | Event::InlineMath(_)))
            .map(|(_, range)| &text[p.range(range)])
            .collect();
        assert_eq!(spans, ["[ ]", "$x$", "[x]"]);
    }
    #[test]
    fn loose_lists_do_not_rewrite_examples_or_cross_unrelated_paragraphs() {
        let text = "~~~\n10. parent\n  - child\n~~~\n\n10. 一级\n\n正文\n\n  - sibling";
        let plain = render_with(text, false, TaggingStrategy::None, Syntax::default());
        let projected = render_with(
            text,
            false,
            TaggingStrategy::None,
            Syntax {
                loose_lists: true,
                ..Default::default()
            },
        );
        for (a, b) in plain.iter().zip(projected) {
            assert_eq!(a.html, b.html);
        }
    }
}
