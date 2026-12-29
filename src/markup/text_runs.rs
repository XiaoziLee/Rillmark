//! Keep the reading view and its UTF-16 projection on the same text runs.
use super::Syntax;
use pulldown_cmark::Event;
use std::ops::Range;

type Span<'a> = (Event<'a>, Range<usize>);
pub(crate) mod cjk;
mod mixed;

pub(crate) fn text_runs<'a>(
    source: &'a str,
    input: impl Iterator<Item = Span<'a>>,
    syntax: Syntax,
) -> impl Iterator<Item = Span<'a>> {
    let mut input = cjk::project(source, input).peekable();
    let runs = std::iter::from_fn(move || {
        let (event, mut range) = input.next()?;
        // Literal comparison signs and decoded entities split text in an
        // otherwise single highlight. Never span Markdown structure, an
        // escape (a gap in source bytes), a link tag, code or math.
        if syntax.highlight
            && let Event::Text(value) = &event
            && value.contains("==")
            && source.get(range.clone()) == Some(value.as_ref())
            && !source[..range.start].ends_with('\\')
        {
            let mut decoded: Option<String> = None;
            while let Some((Event::Text(next), span)) = input.peek()
                && range.end == span.start
                && let Some(raw) = source.get(span.clone())
            {
                if next.as_ref() != raw {
                    // Keep entity-produced delimiters literal. Only join
                    // punctuation that cannot create Markdown syntax here.
                    if !raw.starts_with('&')
                        || !raw.ends_with(';')
                        || !matches!(next.as_ref(), "&" | "<" | ">" | "\"" | "'")
                    {
                        break;
                    }
                    decoded.get_or_insert_with(|| source[range.clone()].to_owned());
                }
                if let Some(value) = &mut decoded {
                    value.push_str(next);
                }
                range.end = span.end;
                input.next();
            }
            let text = decoded.map_or_else(|| source[range.clone()].into(), Into::into);
            return Some((Event::Text(text), range));
        }
        // Pulldown may leave the final tilde as a separate unmatched
        // delimiter token in "CO~2~," or at end of input. Borrow the two
        // chunks together only when both correspond to the literal bytes.
        // In particular, never bridge an escaped delimiter or an entity.
        if syntax.subscript
            && let Event::Text(value) = &event
            && source.as_bytes().get(range.end) == Some(&b'~')
            && value.contains('~')
            && !value.ends_with('~')
            && source.get(range.clone()) == Some(value.as_ref())
            && let Some((Event::Text(next), span)) = input.peek()
            && span.start == range.end
            && span.end == range.end + 1
            && next.as_ref() == "~"
        {
            input.next();
            range.end += 1;
            return Some((Event::Text(source[range.clone()].into()), range));
        }
        Some((event, range))
    });
    mixed::project(runs, source, syntax.highlight)
}

#[cfg(test)]
mod tests {
    use super::super::{Syntax, render_with};
    use math_core::TaggingStrategy;

    fn render(text: &str, enabled: bool) -> String {
        let syntax = Syntax {
            subscript: enabled,
            ..Syntax::default()
        };
        render_with(text, true, TaggingStrategy::None, syntax)
            .into_iter()
            .map(|block| block.html)
            .collect()
    }

    #[test]
    fn a_subscript_can_end_at_a_word_boundary() {
        for end in [
            "",
            " ",
            ",!",
            "。",
            "，CO",
            "、",
            "：",
            " + ",
            "\n下一行",
            "🌏",
        ] {
            let source = format!("H~2~O、CO~2~{end}");
            let html = render(&source, true);
            assert!(
                html.contains("H<sub>2</sub>O、CO<sub>2</sub>"),
                "{source} {html}"
            );
            assert!(!render(&source, false).contains("<sub>"), "{source}");
        }
        let html = render("x~n~+y~m~=z~α~，**CO~2~**", true);
        assert!(
            html.contains(
                "x<sub>n</sub>+y<sub>m</sub>=z<sub>α</sub>，<strong>CO<sub>2</sub></strong>"
            ),
            "{html}"
        );
    }

    #[test]
    fn single_tildes_do_not_cross_escapes_code_or_math() {
        let html = render(
            r"X\~1~、Y~2\~、Z~3&#126;、~~A~~、`C~4~`、$a_n$、B~5~。",
            true,
        );
        assert!(
            html.contains("X~1~、Y~2~、Z~3~、<del>A</del>、<code>C~4~</code>"),
            "{html}"
        );
        assert!(html.contains("<msub>"), "{html}");
        assert!(html.contains("B<sub>5</sub>。"), "{html}");
        assert_eq!(html.matches("<sub>").count(), 1, "{html}");
        assert!(!render("A~x *y*~ Z~x y~ C~1\n~", true).contains("<sub>"));
    }

    fn highlighted(source: &str) -> String {
        let syntax = Syntax {
            highlight: true,
            ..Syntax::default()
        };
        render_with(source, true, TaggingStrategy::None, syntax)[0]
            .html
            .clone()
    }

    #[test]
    fn comparisons_and_decoded_punctuation_inside_a_highlight() {
        for (body, expected) in [
            ("a < b", "a &lt; b"),
            ("a &lt; b &amp; b &gt; c", "a &lt; b &amp; b &gt; c"),
            ("甲 &#38; 乙", "甲 &amp; 乙"),
            ("&lt;script&gt;", "&lt;script&gt;"),
            ("A &amp; B", "A &amp; B"),
        ] {
            let source = format!("🌏 =={body}==，==尾==。");
            let html = highlighted(&source);
            assert!(
                html.contains(&format!("🌏 <mark>{expected}</mark>，<mark>尾</mark>。")),
                "{html}"
            );
            assert!(!render(&source, false).contains("<mark>"));
        }
    }

    #[test]
    fn highlights_cannot_promote_delimiters_or_bridge_foreign_content() {
        for source in [
            r"\==a < b==",
            r"==a < b\==",
            "==a &lt; b&#61;&#61;",
            "==a <em>b</em> c==",
            "==a\nb==",
            "==a **b==** c",
            "**==a** b==",
            "==a **b**\\==",
            "\\==a **b**==",
            "===a **b**==",
            "==a **b**===",
            "== a **b**==",
            "==a **b** ==",
            "==甲 *乙*\n丙==",
            "==甲 ![乙](a.png) 丙==",
            "==甲 <!--评论--> 丙==",
            "==甲 [乙==](./c.md)",
            "```md\n==a *b*==\n```",
            "a|b\n---|---\n==甲 *乙* | 丙==",
            "- == *甲*\n- 乙==",
        ] {
            let html = highlighted(source);
            assert!(!html.contains("<mark>"), "{source} {html}");
        }
        let html = highlighted("==x < y== https://example.invalid/?a=2&b=1");
        assert!(html.contains("<mark>x &lt; y</mark>"), "{html}");
        assert!(
            html.contains("data-external=\"https://example.invalid/?a=2&amp;b=1\""),
            "{html}"
        );
    }
    #[test]
    fn mixed_highlights_keep_nested_markdown_and_literal_code() {
        for (source, item) in [
            ("==a $x$ b==", "<mi>"),
            ("==a `code` b==", "<code>code</code>"),
            ("==a [b](./c.md) d==", "<a "),
            ("==a `==code==` b==", "<code>==code==</code>"),
            ("==a **b** ~~/~~ c==", "<strong>b</strong> <del>/</del>"),
            ("==a **b** *c* d==", "<strong>b</strong> <em>c</em>"),
        ] {
            let html = highlighted(source);
            assert!(
                html.contains("<mark>a ") && html.contains(item) && html.contains("</mark>"),
                "{source} {html}"
            );
            assert_eq!(html.matches("<mark>").count(), 1, "{html}");
            assert!(!render(source, false).contains("<mark>"), "{source}");
        }
        let html = highlighted("🌏 ==首==、==**甲**==，==*乙*==。==末==");
        assert!(html.contains("🌏 <mark>首</mark>、<mark><strong>甲</strong></mark>，<mark><em>乙</em></mark>。<mark>末</mark>"),"{html}");
    }
}
