//! Locate the innermost inline format without rewriting the source.
//! Use strict containment. After stepping over one delimiter, the next
//! Tab can see the parent and cannot select the same run again.
use super::{byte, units};
use crate::markup::{self, InlineInput, Syntax};
use pulldown_cmark::{Event, Options, Tag, TagEnd};
use std::ops::Range;

pub(crate) fn bounds(
    text: &str,
    offset: usize,
    inline: bool,
    syntax: Syntax,
    definitions: &markup::Definitions,
) -> Option<[usize; 2]> {
    let point = byte(text, offset)?;
    let (source, mut options, pending) = markup::prepare_window(text);
    // An empty range reserves the key for the literal block's own handler.
    let literal = Some([offset; 2]);
    if pending.is_some_and(|open| point >= open) {
        return literal;
    }
    options.set(Options::ENABLE_MATH, inline);
    options.insert(Options::ENABLE_SUBSCRIPT);
    let lists = if syntax.loose_lists {
        markup::lists::project(&source, options)
    } else {
        Default::default()
    };
    let input = InlineInput::new(lists.markdown(&source), options);
    let events = input
        .events(Some(definitions))
        .map(|(e, r)| (e, lists.range(r)));
    let mut best: Option<Range<usize>> = None;
    let mut consider = |r: Range<usize>| {
        if r.start < point && point < r.end && best.as_ref().is_none_or(|b| r.len() < b.len()) {
            best = Some(r);
        }
    };
    let mut tags = Vec::new();
    for (event, span) in markup::text_runs(&source, events, syntax) {
        let raw = source.get(span.clone())?;
        match event {
            Event::Start(Tag::CodeBlock(_) | Tag::HtmlBlock | Tag::MetadataBlock(_))
            | Event::DisplayMath(_)
            | Event::Rule
                if span.start <= point && point <= span.end =>
            {
                return literal;
            }
            Event::Start(Tag::Strong | Tag::Emphasis | Tag::Link { .. } | Tag::Image { .. })
            | Event::Code(_) => consider(span),
            Event::Start(Tag::Strikethrough) if raw.starts_with("~~") => consider(span),
            Event::Start(Tag::Subscript) if syntax.subscript => consider(span),
            Event::InlineMath(_)
                if !raw.ends_with("\\$")
                    && (syntax.legacy
                        || !source
                            .as_bytes()
                            .get(span.end)
                            .is_some_and(u8::is_ascii_digit)) =>
            {
                consider(span)
            }
            Event::InlineHtml(token) => {
                if token.starts_with("<!--") && token.ends_with("-->") {
                    consider(span);
                } else if let Some(&(_, open, close)) =
                    markup::inline_html::PAIRS.iter().find(|(_, a, b)| {
                        token.eq_ignore_ascii_case(a) || token.eq_ignore_ascii_case(b)
                    })
                {
                    if token.eq_ignore_ascii_case(open) {
                        tags.push((close, span.start, raw == "=="));
                    } else if let Some(&(expected, start, highlight)) = tags.last()
                        && close == expected
                        && highlight == (raw == "==")
                    {
                        tags.pop();
                        consider(start..span.end);
                    }
                }
            }
            Event::End(
                TagEnd::Paragraph | TagEnd::Heading(_) | TagEnd::Item | TagEnd::TableCell,
            ) => tags.clear(),
            Event::Text(token)
                if token.as_ref() == raw
                    && span.contains(&point)
                    && !source[..span.start].ends_with('\\') =>
            {
                markup::visit_decorations(raw, syntax, |_, body, width| {
                    consider(span.start + body.start - width..span.start + body.end + width);
                });
            }
            _ => {}
        }
    }
    let r = best?;
    let left = units(text.get(..r.start)?);
    Some([left, left + units(text.get(r)?)])
}

#[cfg(test)]
mod tests {
    use super::*;
    fn find(s: &str, at: usize) -> Option<[usize; 2]> {
        bounds(s, at, true, Syntax::default(), &Default::default())
    }
    #[test]
    fn exit_one_level_at_a_time_at_both_edges() {
        let s = "🌙 **外 _内_ 层** 后";
        assert_eq!(find(s, 8), Some([7, 10]));
        assert_eq!(find(s, 9), Some([7, 10]));
        for i in [7, 10, 4, 13] {
            assert_eq!(find(s, i), Some([3, 14]));
        }
        for i in [1, 3, 14, 15] {
            assert_eq!(find(s, i), None);
        }
        assert_eq!(find("***a***", 3), Some([1, 6]));
        assert_eq!(find("***a***", 6), Some([0, 7]));
    }
    #[test]
    fn destinations_code_and_math_hide_literal_markers() {
        for s in [
            "[正文](path_(2).md)",
            "![照片](<a b.png>)",
            "\x60\x60 **x** \x60 \x60\x60",
            "$a_{b*c*d}$",
            "~~日出~~",
            "<u>昨天</u>",
        ] {
            let n = units(s);
            for i in 1..n {
                assert_eq!(find(s, i), Some([0, n]), "{s} {i}");
            }
        }
        assert_eq!(find("**[a](b)**", 6), Some([2, 8]));
        assert_eq!(find("[**a**](b)", 3), Some([1, 6]));
    }
    #[test]
    fn protect_literal_blocks_and_ignore_invalid_pairs() {
        for s in [
            "~~~md\n**word**\n~~~",
            "$$\n**word**\n$$",
            "---\nkey: **word**\n---",
            "    **word**",
            "$$\n**word**",
        ] {
            let i = s.find("word").unwrap();
            assert_eq!(find(s, i), Some([i, i]), "{s}");
        }
        for s in [
            "$2 和 $3",
            "$x$2",
            "**open",
            r"\*a\*",
            "`unfinished",
            "a_b_c",
            "H~2~O",
        ] {
            assert_eq!(find(s, 2), None, "{s}");
        }
        assert_eq!(
            bounds("$x$", 1, false, Default::default(), &Default::default()),
            None
        );
    }
    #[test]
    fn same_units_in_a_list_quote_and_extended_formats() {
        for s in [
            "- [ ] **word**",
            "> **word**",
            "### **word**",
            "| A |\n|---|\n| **word** |",
            "前 ==**word**== 后",
        ] {
            let i = units(&s[..s.find("word").unwrap()]);
            assert_eq!(find(s, i), Some([i - 2, i + 6]), "{s}");
        }
        let syntax = Syntax {
            highlight: true,
            superscript: true,
            subscript: true,
            ..Default::default()
        };
        for s in ["==a==", "^a^", "~a~", "==**a**=="] {
            assert_eq!(
                bounds(s, 1, true, syntax, &Default::default()),
                Some([0, s.len()]),
                "{s}"
            );
        }
    }
}
