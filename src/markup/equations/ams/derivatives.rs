//! The physics package allows an order in square brackets and up to
//! three braced arguments. A plain two-argument TeX macro consumes "[" as
//! its first argument and "2" as its second, silently changing meaning.
//! Recognize the signature first, then let math-core parse the arguments.
use super::{Rename, after_group};

pub(in crate::markup::equations) const MACROS: &[(&str, &str)] = &[
    ("rmddn", r"\mathrm{d}^{#1}"),
    ("rmdv", r"\frac{\mathrm{d}#1}{\mathrm{d}#2}"),
    ("rmpdv", r"\frac{\partial #1}{\partial #2}"),
    ("rmdvop", r"\frac{\mathrm{d}}{\mathrm{d}#1}"),
    ("rmpdvop", r"\frac{\partial}{\partial #1}"),
    ("rmdvn", r"\frac{\mathrm{d}^{#1}#2}{\mathrm{d}#3^{#1}}"),
    ("rmpdvn", r"\frac{\partial^{#1}#2}{\partial #3^{#1}}"),
    ("rmdvopn", r"\frac{\mathrm{d}^{#1}}{\mathrm{d}#2^{#1}}"),
    ("rmpdvopn", r"\frac{\partial^{#1}}{\partial #2^{#1}}"),
    (
        "rmpdvmixed",
        r"\frac{\partial^2 #1}{\partial #2 \partial #3}",
    ),
];

pub(super) fn rewrite(
    command: &str,
    source: &str,
    rest: &str,
    edits: &mut Vec<Rename>,
) -> Option<()> {
    let partial = match command {
        "dd" | "differential" | "dv" | "derivative" => false,
        "pdv" | "pderivative" | "partialderivative" => true,
        _ => return Some(()),
    };
    let start = source.len() - rest.len() - command.len();
    let mut args = rest.trim_start();
    let ordered = args.starts_with('[');
    let order = if ordered {
        let close = args.bytes().take(130).position(|c| c == b']')?;
        let value = &args[1..close];
        if value.trim().is_empty()
            || !value
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"+- ()".contains(&c))
        {
            return None;
        }
        let open = source.len() - args.len();
        args = args[close + 1..].trim_start();
        Some((open, open + close))
    } else {
        None
    };
    let symbol = if matches!(command, "dd" | "differential") {
        if ordered { "rmddn" } else { "mathrm{d}" }
    } else {
        let next = after_group(args)?;
        if next.starts_with('%') {
            return None;
        }
        if next.starts_with('{') {
            let tail = after_group(next)?;
            if tail.starts_with('%') {
                return None;
            }
            if partial && tail.starts_with('{') {
                after_group(tail)?;
                if ordered {
                    return None;
                }
                "rmpdvmixed"
            } else {
                match (partial, ordered) {
                    (false, false) => "rmdv",
                    (true, false) => "rmpdv",
                    (false, true) => "rmdvn",
                    (true, true) => "rmpdvn",
                }
            }
        } else {
            match (partial, ordered) {
                (false, false) => "rmdvop",
                (true, false) => "rmpdvop",
                (false, true) => "rmdvopn",
                (true, true) => "rmpdvopn",
            }
        }
    };
    edits.push(Rename {
        original: start..start + command.len(),
        replacement: symbol,
    });
    if let Some((open, close)) = order {
        edits.push(Rename {
            original: open..open + 1,
            replacement: "{",
        });
        edits.push(Rename {
            original: close..close + 1,
            replacement: "}",
        });
    }
    Some(())
}

#[cfg(test)]
mod tests {
    use crate::markup::{Syntax, render_with};
    use math_core::TaggingStrategy;

    fn html(expr: &str, physics: bool) -> String {
        let syntax = Syntax {
            physics,
            ..Syntax::default()
        };
        render_with(&format!("$${expr}$$"), false, TaggingStrategy::None, syntax)[0]
            .html
            .clone()
    }

    #[test]
    fn physics_derivatives_render_as_their_tex_expansion() {
        for (expr, tex) in [
            (r"\dv[2]{y}{x}", r"\frac{\mathrm{d}^2 y}{\mathrm{d}x^2}"),
            (r"\pdv[2]{f}{x}", r"\frac{\partial^2 f}{\partial x^2}"),
            (
                r"\pdv{f}{x}{y}",
                r"\frac{\partial^2 f}{\partial x\partial y}",
            ),
            (
                r"\pdv[n+1]{u}{t}",
                r"\frac{\partial^{n+1} u}{\partial t^{n+1}}",
            ),
            (r"\dv[2]{t}", r"\frac{\mathrm{d}^2}{\mathrm{d}t^2}"),
            (r"\dd[2]{x}", r"\mathrm{d}^2{x}"),
            (
                r"\partialderivative {u} {x} {y}",
                r"\frac{\partial^2 u}{\partial x\partial y}",
            ),
            (r"\pdv{x}", r"\frac{\partial}{\partial x}"),
            (
                r"\derivative [n] {x}",
                r"\frac{\mathrm{d}^{n}}{\mathrm{d}x^{n}}",
            ),
            (
                r"\pdv{\dv{f}{t}}{x}",
                r"\frac{\partial\frac{\mathrm{d}f}{\mathrm{d}t}}{\partial x}",
            ),
        ] {
            let actual = html(expr, true);
            assert!(actual.contains("<math"), "{expr} {actual}");
            assert_eq!(actual, html(tex, false), "{expr}");
            assert!(!html(expr, false).contains("<math"), "{expr}");
        }
    }

    #[test]
    fn unsupported_signatures_must_not_be_silently_typeset_as_a_fraction() {
        for expr in [
            r"\pdv[2",
            r"\pdv[][x]",
            r"\dv[]{y}{x}",
            r"\pdv[3]{f}{x}{y}",
            r"\dv[2]{}{x}",
            r"\pdv[2]{}{}",
            r"\pdv[2]{x}{y",
            r"\dv*{y}{x}",
            r"\dv[2]{y}{x}+\pdv[2]",
            r"\pdv[\unknown]{y}{x}",
            r"\dvE[2]{x}{y}",
        ] {
            let actual = html(expr, true);
            assert!(
                actual.contains("math-error") && actual.contains(expr),
                "{expr} {actual}"
            );
        }
        assert!(html(r"\newcommand{\dv}[1]{#1^2}\dv{x}", false).contains("<msup>"));
    }

    #[test]
    fn derivative_expansion_preserves_the_original_error_position() {
        let mut tex = r"\begin{aligned}\pdv[2]{f}{x}&=\badtex\end{aligned}".to_owned();
        let source = super::super::expand_with_physics(&mut tex, true, true).unwrap();
        let at = tex.find(r"\badtex").unwrap();
        let (original, range) = source.span(at..at + 7).unwrap();
        assert_eq!(&original[range], r"\badtex");
    }
}
