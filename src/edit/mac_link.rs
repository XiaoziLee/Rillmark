//! A fresh Mac link has an empty destination. A second command on an
//! existing link removes only the wrapper, never its label or definition.
use super::{Edit, byte, format_word, units};
use crate::markup::{Definitions, InlineInput};
use pulldown_cmark::{Event, LinkType, Parser, Tag, TagEnd};

pub(super) fn apply(
    s: &str,
    a: usize,
    b: usize,
    definitions: &Definitions,
) -> Result<Edit, String> {
    if a > b || s[a..b].contains(['\n', '\r']) {
        return Err("请在同一行选择链接文字".into());
    }
    let (source, options) = crate::markup::prepare(s);
    let input = InlineInput::new(&source, options);
    let mut events = input.events(Some(definitions));
    while let Some((event, span)) = events.next() {
        if span.end <= a || span.start >= b {
            continue;
        }
        match event {
            Event::Start(Tag::Link { .. })
                if s.get(span.clone()).is_some_and(|raw| raw.starts_with('[')) =>
            {
                // Only parser events delimit the label. A code span in the
                // label can contain a literal ]( or even a whole link.
                let mut end = span.start + 1;
                let mut closed = false;
                for (child, part) in events.by_ref() {
                    if matches!(child, Event::End(TagEnd::Link)) {
                        closed = part == span;
                        break;
                    }
                    end = part.end;
                }
                if closed
                    && s.get(..span.start).is_some()
                    && s.get(end..span.end).is_some_and(|rest| {
                        rest == "]"
                            || rest.starts_with("](") && rest.ends_with(')')
                            || rest.starts_with("][") && rest.ends_with(']')
                    })
                    && ((a > span.start && b <= end) || (a == span.start && b == span.end))
                {
                    let label = s.get(span.start + 1..end).ok_or("链接范围无效")?;
                    let base = units(&s[..span.start]);
                    let pos = |x: usize| {
                        base + units(&label[..x.saturating_sub(span.start + 1).min(label.len())])
                    };
                    return Ok(Edit {
                        text: format!("{}{}{}", &s[..span.start], label, &s[span.end..]),
                        start: pos(a),
                        end: pos(b),
                    });
                }
                return Err("请把光标放在链接文字中".into());
            }
            Event::Start(
                Tag::Link { .. }
                | Tag::Image { .. }
                | Tag::CodeBlock(_)
                | Tag::MetadataBlock(_)
                | Tag::HtmlBlock,
            )
            | Event::Code(_) => return Err("请在普通文字中插入链接".into()),
            _ => {}
        }
    }
    let mut from = a;
    let mut to = b;
    if a == b
        && let Some([i, j]) = format_word::range(s, units(&s[..a]))
    {
        from = byte(s, i).ok_or("无效链接起点")?;
        to = byte(s, j).ok_or("无效链接终点")?;
    }
    let label = &s[from..to];
    let text = format!("{}[{label}](){}", &s[..from], &s[to..]);
    // A literal ']' or an image prefix could silently change the
    // structure of adjacent content. Confirm the exact new source span.
    let expected = from..to + 4;
    if !Parser::new_ext(&text, options)
        .into_offset_iter()
        .any(|(event, span)| {
            span == expected
                && matches!(
                    event,
                    Event::Start(Tag::Link {
                        link_type: LinkType::Inline,
                        ..
                    })
                )
        })
    {
        return Err("这处文字不能直接转换为链接".into());
    }
    Ok(Edit {
        text,
        start: units(&s[..a]) + 1,
        end: units(&s[..b]) + 1,
    })
}

#[cfg(test)]
mod tests {
    use super::super::apply;
    use super::Edit;
    fn link(text: &str, a: usize, b: usize) -> Edit {
        apply(text, a, b, "link", "mac").unwrap()
    }
    #[test]
    fn unwrap_only_the_chosen_reference_and_preserve_caption_markup() {
        let defs = super::Definitions::from([("bay".into(), ("one.md".into(), String::new()))]);
        let edit = |text: &str, a, b| {
            super::super::apply_with_references(text, a, b, "link", "mac", &defs)
        };
        for raw in ["[bay]", "[Bay][]", "[Bay][bay]", "[Bay](one.md)"] {
            let text = format!("🌊 {raw} [bay]");
            let body = &raw[1..4];
            let mut expected = Edit {
                text: format!("🌊 {body} [bay]"),
                start: 4,
                end: 5,
            };
            assert_eq!(edit(&text, 5, 6).unwrap(), expected);
            expected.start = 3;
            expected.end = 6;
            assert_eq!(edit(&text, 3, 3 + raw.len()).unwrap(), expected);
        }
        let nested = "[**湾🌅**][bay]";
        assert_eq!(
            edit(nested, 4, 6).unwrap(),
            Edit {
                text: "**湾🌅**".into(),
                start: 3,
                end: 5
            }
        );
        assert_eq!(
            edit("[A][bay]\n\n[bay]: #Here", 2, 2).unwrap().text,
            "A\n\n[bay]: #Here"
        );
        for (raw, at) in [
            ("[A][bay]", 5),
            ("[bay][]", 6),
            ("![bay][]", 3),
            ("<https://example.org>", 5),
        ] {
            assert!(edit(raw, at, at).is_err(), "{raw}");
        }
    }

    #[test]
    fn insertion_resumes_inside_label() {
        let text = "观察 sunrise";
        let wrapped = link(text, 8, 8);
        assert_eq!(
            wrapped,
            Edit {
                text: "观察 [sunrise]()".into(),
                start: 9,
                end: 9
            }
        );
        assert_eq!(
            link(&wrapped.text, 9, 9),
            Edit {
                text: text.into(),
                start: 8,
                end: 8
            }
        );
        assert_eq!(
            link("今天。", 3, 3),
            Edit {
                text: "今天。[]()".into(),
                start: 4,
                end: 4
            }
        );
        assert_eq!(
            link("🌅今天", 2, 4),
            Edit {
                text: "🌅[今天]()".into(),
                start: 3,
                end: 5
            }
        );
    }
    #[test]
    fn remove_only_verified_inline_link() {
        assert_eq!(
            link("看 [河**流**](./图(1).md) 后", 4, 4),
            Edit {
                text: "看 河**流** 后".into(),
                start: 3,
                end: 3
            }
        );
        assert_eq!(link("[a\x60](\x60b](x)", 2, 2).text, "a\x60](\x60b");
        for (s, a, b) in [
            ("![图](a)", 2, 2),
            ("看 [图](a)", 6, 6),
            ("a\nb", 0, 3),
            ("a]b", 0, 3),
            ("!abc", 2, 2),
            ("[ab](cd)后", 1, 9),
            ("\x60abc\x60", 2, 2),
        ] {
            assert!(apply(s, a, b, "link", "mac").is_err(), "{s}");
        }
    }
}
