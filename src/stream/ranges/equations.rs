//! A clipped sample can start inside TeX and pair a closing dollar with
//! the next opener. Keep the parser's real spans for this window, without
//! running a TeX renderer or reading a neighbouring disk page.
use super::{Event, Options, Tag, safe_boundary};
use crate::markup::{
    InlineInput, Syntax,
    parentheses::{Delimiter, Parens},
    text_runs,
};
use std::ops::Range;

pub(super) struct Atom {
    pub span: Range<usize>,
    pub formula: bool,
}

pub(super) fn spans(text: &str) -> Vec<Atom> {
    if !text.contains('$') && !text.contains(r"\(") {
        return Vec::new();
    }
    let opts = Options::ENABLE_MATH | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_SUBSCRIPT;
    let input = InlineInput::new(text, opts);
    let mut parens = Parens::default();
    let mut depth = 0usize;
    let mut atoms = Vec::new();
    let mut inside_picture = false;
    for (event, span) in text_runs(text, input.events(None), Syntax::default()) {
        match event {
            Event::Start(_) => depth += 1,
            Event::End(_) => depth -= 1,
            _ => {}
        }
        // A caption is part of the picture, including any TeX-like text.
        // Only the outer image contributes a span. Its children may
        // otherwise overlap that span and invalidate the binary searches.
        if inside_picture {
            inside_picture = depth >= 2;
            continue;
        }
        match parens.observe(text, &event, &span, depth, atoms.len()) {
            Some(Delimiter::Close { at, body }) => {
                atoms.truncate(at);
                atoms.push(Atom {
                    span: body.start - 2..body.end + 2,
                    formula: true,
                });
            }
            _ if matches!(event, Event::InlineMath(_)) => atoms.push(Atom {
                span,
                formula: true,
            }),
            _ if depth == 2
                && matches!(
                    event,
                    Event::Start(Tag::Image {
                        link_type: pulldown_cmark::LinkType::Inline,
                        ..
                    })
                )
                && !text[span.clone()].contains(['\r', '\n']) =>
            {
                inside_picture = true;
                atoms.push(Atom {
                    span,
                    formula: false,
                });
            }
            // Resizing a Markdown image produces one restricted HTML tag.
            // Leave unknown markup to the unsplit layout.
            _ if depth == 1
                && matches!(&event, Event::InlineHtml(tag)
                    if crate::markup::images::parse(tag).is_some()) =>
            {
                atoms.push(Atom {
                    span,
                    formula: false,
                });
            }
            // A top-level emphasis span made of ordinary prose is also
            // indivisible. Never use the spaces in its label as seams.
            // Reject embedded links, commands and math. Scan at depth two
            // only, so nested markup cannot add overlapping ranges.
            _ if depth == 2
                && matches!(event, Event::Start(Tag::Strong | Tag::Emphasis))
                && !text[span.clone()]
                    .bytes()
                    .any(|b| b"\r\n<>[]=$^~\\\x60:@|".contains(&b)) =>
            {
                atoms.push(Atom {
                    span,
                    formula: false,
                })
            }
            _ => {}
        }
    }
    if !atoms.iter().any(|a| a.formula) {
        atoms.clear()
    }
    atoms
}

pub(super) fn protect(
    math: &[Atom],
    base: usize,
    text: &str,
    cut: (usize, usize),
) -> (usize, usize) {
    let (at, units) = cut;
    let edge = base + at;
    let Some(Atom { span: expr, .. }) = math.get(math.partition_point(|s| s.span.end <= edge))
    else {
        return cut;
    };
    if expr.start <= base || expr.start >= edge {
        return cut;
    }
    let mut start = expr.start - base;
    if start > 1 && text.as_bytes()[start - 1] == b' ' {
        start -= 1;
    }
    safe_boundary(text, start, units - text[start..at].encode_utf16().count())
}

#[cfg(test)]
mod tests {
    use super::super::{View, planned_ranges, ranges, tests::check};
    use crate::markup;

    #[test]
    fn no_display_cut_inside_short_inline_expressions() {
        for (atom, per) in [
            (r"观测 \(\frac{1}{\sqrt{x+1}}\) 溪流👩🏽‍💻 ", 1),
            (r"观测$\frac{1}{\sqrt{x+1}}$，然后计算。", 1),
            (r"观测\(x+2\)，晴天。", 1),
            (r"a \(x+\text{two words}\) hi $y^2$ ", 2),
            (r"观测 **粗体** \(x^2\) 海拔 ", 1),
        ] {
            let text = atom.repeat(880);
            let view = planned_ranges(&text, true, true, 4096, None, View::Typeset);
            let parts = check(&text, &view, 4096);
            let seen: usize = parts
                .iter()
                .map(|s| {
                    markup::render(s, true)
                        .iter()
                        .map(|b| b.html.matches("<math").count())
                        .sum::<usize>()
                })
                .sum();
            assert_eq!(seen, 880 * per, "{atom}");
            assert!(
                parts
                    .iter()
                    .all(|s| s.matches(r"\(").count() == s.matches(r"\)").count())
            );
            let source = ranges(&text, true, true, 4096);
            check(&text, &source, 4096);
        }
    }

    #[test]
    fn only_real_equations_guard_a_cut() {
        for sample in [
            r"literal \\(x\)",
            r"\(x\\)",
            r"unclosed \(x",
            r"literal `\(a\)`",
            r"\(x `a` y\)",
            "broken \\(x\ny\\)",
            r"price $3 and $4",
            r"\(x <i>y</i>\)",
        ] {
            assert!(super::spans(sample).is_empty(), "{sample}");
        }
        let source = r"🌙 \(x+1\) and **$y$** then \(z+a\) and \(a $x$ b\)";
        let seen: Vec<_> = super::spans(source)
            .into_iter()
            .map(|r| &source[r.span])
            .collect();
        assert_eq!(seen, [r"\(x+1\)", "$y$", r"\(z+a\)", r"\(a $x$ b\)"]);
    }

    #[test]
    fn every_cut_in_a_short_expression_and_either_delimiter_moves_together() {
        for term in [
            r"\(\sqrt{x+1}\)",
            r"$\frac{a}{b}$",
            r"\(a+\text{two words}\)",
        ] {
            for inside in 1..term.len() {
                let text = format!("🌙{}{term}，还有一句。", "江".repeat(4094 - inside));
                let plan = planned_ranges(&text, true, true, 4096, None, View::Typeset);
                let parts = check(&text, &plan, 4096);
                assert!(parts.iter().any(|s| s.contains(term)), "{term} {inside}");
            }
        }
        let text = format!(r"a\({}\)z", "x".repeat(10000));
        for limit in [2, 3, 4, 127, 4096] {
            let plan = planned_ranges(&text, true, true, limit, None, View::Typeset);
            check(&text, &plan, limit);
        }
    }
}
