//! Inline dollar delimiters, with source offsets shared by reading and editing.
use super::{Definitions, equations::InlineLocations, reference_links::Resolve};
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};
use std::borrow::Cow;
use std::ops::Range;

/// Pulldown scans from a dollar opener before resolving later code spans.
/// In "$2 and $3, `$x$`", it therefore ends an equation at the first dollar
/// in the code. Use the non-math parser to confirm a real code span. A
/// temporary space after the price dollar prevents *opening* math there
/// while retaining the delimiter that stops a previous price from pairing
/// with the same code. Both the byte and UTF-16 lengths stay unchanged.
fn protect_prices(source: &str, options: Options) -> Cow<'_, str> {
    let mut input = Cow::Borrowed(source);
    if !options.contains(Options::ENABLE_MATH)
        || !source.contains('`')
        || !source
            .match_indices('$')
            .any(|(i, _)| source.as_bytes().get(i + 1).is_some_and(u8::is_ascii_digit))
    {
        return input;
    }
    let mut price = None;
    for (event, span) in Parser::new_ext(source, options - Options::ENABLE_MATH).into_offset_iter()
    {
        if let Event::Code(code) = &event
            && let Some(at) = price
            && code.contains('$')
        {
            input.to_mut().replace_range(at..at + 1, " ");
        }
        price = None;
        if let Event::Text(value) = event
            && let Some(offset) = value.rfind('$')
            && value
                .as_bytes()
                .get(offset + 1)
                .is_some_and(u8::is_ascii_digit)
            && value.as_ref() == &source[span.clone()]
        {
            let pos = span.start + offset;
            if !source[..pos].ends_with(['$', '\\']) && !value[offset..].contains(['{', '}', '\\'])
            {
                price = Some(pos + 1);
            }
        }
    }
    input
}

/// Keep the temporary input alive through parsing. Restore literal text
/// before the reader and projection consume events, never substituting
/// decoded entities, escapes or smart punctuation.
pub(crate) struct InlineInput<'a> {
    source: &'a str,
    input: Cow<'a, str>,
    options: Options,
}

impl<'a> InlineInput<'a> {
    pub(crate) fn new(source: &'a str, options: Options) -> Self {
        Self {
            source,
            input: protect_prices(source, options),
            options,
        }
    }

    pub(crate) fn events<'b>(
        &'b self,
        definitions: Option<&'b Definitions>,
    ) -> impl Iterator<Item = (Event<'b>, Range<usize>)> {
        let mut collapsed = Vec::new();
        Parser::new_with_broken_link_callback(
            &self.input,
            self.options,
            definitions.and_then(Resolve::new),
        )
        .into_offset_iter()
        .map(move |(mut event, mut span)| {
            // Pulldown consumes both brackets of [label][] but reports
            // only [label]. Restore them on the exact opening and closing
            // events, also for images nested inside a link. A shortcut or
            // inline link followed by literal brackets stays untouched.
            match &event {
                Event::Start(Tag::Link { link_type, .. } | Tag::Image { link_type, .. })
                    if matches!(link_type, LinkType::Collapsed | LinkType::CollapsedUnknown)
                        && self.source[span.end..].starts_with("[]") =>
                {
                    collapsed.push(span.clone());
                    span.end += 2;
                }
                Event::End(TagEnd::Link | TagEnd::Image) if collapsed.last() == Some(&span) => {
                    collapsed.pop();
                    span.end += 2;
                }
                _ => {}
            }
            if let Cow::Owned(masked) = &self.input
                && let Event::Text(value) = &event
                && value.as_ref() == &masked[span.clone()]
            {
                event = Event::Text(self.source[span.clone()].into());
            }
            (event, span)
        })
    }
}

// Compatibility mode accepts spaces just inside inline dollar delimiters.
#[derive(Default)]
pub(super) struct Legacy {
    opening: Option<(usize, usize, usize)>,
}
impl Legacy {
    pub(super) fn consume<'a>(
        &mut self,
        text: &'a str,
        span: &Range<usize>,
        next: &Event<'a>,
        depth: usize,
        events: &mut Vec<Event<'a>>,
        locations: &mut Option<InlineLocations<'a>>,
    ) -> bool {
        if self.opening.is_some_and(|(_, _, level)| depth < level)
            || matches!(
                next,
                Event::Code(_)
                    | Event::Html(_)
                    | Event::InlineHtml(_)
                    | Event::InlineMath(_)
                    | Event::DisplayMath(_)
                    | Event::HardBreak
                    | Event::SoftBreak
                    | Event::Start(Tag::CodeBlock(_) | Tag::Image { .. } | Tag::Link { .. })
            )
        {
            self.opening = None;
        }
        let Event::Text(value) = next else {
            return false;
        };
        if !value.contains('$') || value.as_ref() != &text[span.clone()] {
            return false;
        }
        let source = text.as_bytes();
        let mut begin = span.start;
        for (offset, _) in value.match_indices('$') {
            let index = span.start + offset;
            if index > 0 && matches!(source[index - 1], b'\\' | b'$')
                || source.get(index + 1) == Some(&b'$')
            {
                continue;
            }
            if let Some((event, body, level)) = self.opening {
                if level != depth || body >= index {
                    continue;
                }
                self.opening = None;
                if text[body..index].trim().is_empty() {
                    continue;
                }
                events.truncate(event);
                if let Some(map) = locations {
                    map.record(event, body..index)
                }
                events.push(Event::InlineMath(text[body..index].into()));
                begin = index + 1;
            } else {
                if begin < index {
                    events.push(Event::Text(text[begin..index].into()))
                }
                self.opening = Some((events.len(), index + 1, depth));
                begin = index;
            }
        }
        if begin < span.end {
            events.push(Event::Text(text[begin..span.end].into()))
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use crate::markup::{MathWindow, Syntax, render, render_with};
    use math_core::TaggingStrategy;
    #[test]
    fn currency_cannot_close_on_a_dollar_inside_code() {
        for code in ["`$x$`", "``a`$x$``", "`print($3)`"] {
            let text = format!(r"🪐 价格 $2 和 $3，{code} 与 $x$ 和 \(y^2\)");
            let html = &render(&text, true)[0].html;
            assert!(html.contains("价格 $2 和 $3，<code>"), "{html}");
            assert!(html.contains(code.trim_matches('`')), "{html}");
            assert_eq!(html.matches("<math").count(), 2, "{html}");
            assert!(!render(&text, false)[0].html.contains("<math"));
        }
        let text = "🪐 价格 $2 和 $3，`$x$` 与 $x$";
        let body = text[..text.rfind("$x$").unwrap()].encode_utf16().count() + 1;
        let window: MathWindow =
            serde_json::from_value(serde_json::json!({"runs":[text],"locate":true})).unwrap();
        let result = window.render_with(true, TaggingStrategy::None, Syntax::default());
        let serialized = serde_json::to_string(&result).unwrap();
        assert!(
            serialized.contains(&format!(r#"data-tex=\"{body} {}\""#, body + 1)),
            "{serialized}"
        );
    }

    #[test]
    fn valid_numeric_formulas_and_literal_dollars_are_untouched() {
        for sample in [
            r"$3 + 4$ 与 `$x$`",
            r"\$3，`$x$` 与 $a$",
            r"`$3`，`$x$` 与 $a$",
            r"$3+\text{`x}$ 和 `$a$`",
            r"$3+\text{`$x$`}$",
        ] {
            let html = &render(sample, true)[0].html;
            assert_eq!(html.matches("<math").count(), 1, "{sample} {html}");
        }
    }

    #[test]
    fn dollars_switch_is_local_and_escaped_closers_stay_text() {
        let count = |s: &str, legacy: bool| {
            render_with(
                s,
                true,
                TaggingStrategy::None,
                Syntax {
                    legacy,
                    ..Default::default()
                },
            )
            .iter()
            .map(|b| b.html.matches("<math").count())
            .sum::<usize>()
        };
        for sample in ["$ x $", "$x$2", "$2 and $3", "$x $", "$ x$"] {
            assert_eq!(count(sample, false), 0, "strict {sample}");
            assert_eq!(count(sample, true), 1, "legacy {sample}");
        }
        for legacy in [true, false] {
            for sample in [
                r"$x\$",
                r"$x\\$",
                r"\$ x $",
                "`$ x $`",
                "~~~md\n$ x $\n~~~",
                "> $ x\n\n> y $",
                "| a | b |\n|---|---|\n| $ x | y $ |",
            ] {
                assert_eq!(count(sample, legacy), 0, "{sample}");
            }
            assert_eq!(count("$x$ and $y$", legacy), 2);
        }
    }
    #[test]
    fn dollar_compatibility_keeps_original_inline_positions() {
        let text = "🪐 $ a $ + $b$2";
        let opts = Syntax {
            legacy: true,
            ..Default::default()
        };
        let window: MathWindow =
            serde_json::from_value(serde_json::json!({"runs":[text],"locate":true})).unwrap();
        let result = window.render_with(true, TaggingStrategy::None, opts);
        let serialized = serde_json::to_string(&result).unwrap();
        assert!(serialized.contains(r#"data-tex=\"4 7\""#), "{serialized}");
        assert!(serialized.contains(r#"data-tex=\"12 13\""#), "{serialized}");
    }
}
