//! Operators in the 7pt arguments of inline fractions. The upright
//! letters use cmr7 metrics, including the descenders of log and exp.
use super::{Factor, Fixed, Label, Series, write_atom, write_script};

// pdfTeX, 10pt article with amsmath, \setbox0=\hbox{$\scriptstyle\sin$}.
// Values are widths, heights and depths in pt before adding thinmuskip.
fn metrics(name: &str) -> Option<(f32, f32, f32)> {
    Some(match name {
        "sin" => (9.84866, 4.70834, 0.00000),
        "cos" => (10.70978, 3.01389, 0.00000),
        "tan" => (11.52783, 4.30556, 0.00000),
        "cot" => (10.66672, 4.30556, 0.00000),
        "sec" => (10.27922, 3.01389, 0.00000),
        "csc" => (10.27922, 3.01389, 0.00000),
        "log" => (10.34378, 4.86110, 1.36110),
        "ln" => (6.68059, 4.86110, 0.00000),
        "sinh" => (14.26535, 4.86110, 0.00000),
        "cosh" => (15.12646, 4.86110, 0.00000),
        "tanh" => (15.94452, 4.86110, 0.00000),
        "exp" => (12.17368, 3.01389, 1.36110),
        "arcsin" => (20.51538, 4.70834, 0.00000),
        "arccos" => (21.37650, 3.01389, 0.00000),
        "arctan" => (22.19455, 4.30556, 0.00000),
        "coth" => (15.08340, 4.86110, 0.00000),
        _ => return None,
    })
}

pub(in super::super) struct Function<'a> {
    glyph: &'a str,
    size: (f32, f32, f32),
    script: Option<(Label<'a>, bool)>,
    argument: Input<'a>,
}

enum Input<'a> {
    Bare(Factor<'a>),
    Fenced(Fixed, Series<'a>),
}

impl<'a> Input<'a> {
    fn read(src: &'a str, split: bool) -> Option<(Self, &'a str)> {
        if !split
            && let Some(arg) = src.strip_prefix(r#"<mo lspace="0.1667em">&ApplyFunction;</mo>"#)
        {
            let (atom, tail) = Factor::read(arg)?;
            return Some((Self::Bare(atom), tail));
        }
        // A leading sign puts the opening delimiter inside the operator
        // row. Require exactly that row shape and the matching close.
        let src = src.strip_prefix("<mo>&ApplyFunction;</mo>")?;
        let (pair, rest) = Fixed::open(if split {
            src
        } else {
            src.strip_prefix("<mrow>")?
        })?;
        let body = if split {
            rest.strip_prefix("</mrow>")?
        } else {
            rest
        };
        let (args, tail) = Series::read(body, pair.close(), 1)?;
        let tail = if split {
            args.0.first()?.0?;
            tail
        } else {
            tail.strip_prefix("</mrow>")?
        };
        Some((Self::Fenced(pair, args), tail))
    }

    fn write(&self, next: Option<u8>, denom: bool, out: &mut String) {
        // U+2061 has semantic meaning and horizontal glue, but no ink.
        // Its fallback font box must not lift the numerator in Gecko.
        match self {
            Self::Bare(atom) => {
                // Three mu in cmsy7 measure 1.36574pt.
                out.push_str(r#"<mpadded height="0" depth="0"><mo lspace="0.19511em" rspace="0">&ApplyFunction;</mo></mpadded>"#);
                atom.write(next, denom, out);
            }
            Self::Fenced(pair, args) => {
                // TeX leaves no thin space between an operator and an
                // opening delimiter. Keep the invisible MathML operator.
                out.push_str(r#"<mpadded height="0" depth="0"><mo lspace="0" rspace="0">&ApplyFunction;</mo></mpadded>"#);
                args.fenced(*pair, None, denom, out);
            }
        }
    }
}

impl<'a> Function<'a> {
    pub(super) fn read(input: &'a str) -> Option<(Self, &'a str)> {
        let row = input.strip_prefix("<mrow>")?;
        let split = row.strip_prefix("<mrow>").filter(|s| {
            s.starts_with("<mrow><mspace/>") || s.starts_with("<msup>") || s.starts_with("<msub>")
        });
        let row = split.unwrap_or(row);
        let (start, script) = if let Some(s) = row.strip_prefix("<msup>") {
            (s, Some(true))
        } else if let Some(s) = row.strip_prefix("<msub>") {
            (s, Some(false))
        } else {
            (row, None)
        };
        let (name, rest) = start
            .strip_prefix("<mrow><mspace/><mi>")?
            .split_once("</mi></mrow>")?;
        let size = metrics(name)?;
        let glyph = &start[..start.len() - rest.len()];
        let (script, rest) = if let Some(upper) = script {
            let (label, rest) = Label::read(rest)?;
            let close = if upper { "</msup>" } else { "</msub>" };
            (Some((label, upper)), rest.strip_prefix(close)?)
        } else {
            (None, rest)
        };
        let (argument, tail) = Input::read(rest, split.is_some())?;
        Some((
            Self {
                glyph,
                size,
                script,
                argument,
            },
            tail.strip_prefix("</mrow>")?,
        ))
    }

    pub(super) fn write(&self, next: Option<u8>, denom: bool, out: &mut String) {
        out.push_str(r#"<mrow class="rm-frac-function">"#);
        let (w, h, d) = self.size;
        // A named operator is a box, not a single math italic nucleus.
        // TeX also uses sup_drop and sub_drop from scriptscriptfont2
        // (2.47223pt and .5pt). Express the final offset relative to
        // the 5pt label's native baseline in Latin Modern Math.
        match self.script {
            None => write_atom(self.size, self.glyph, None, denom, out),
            Some((label, true)) => {
                let shift = (h - 2.47223).max(if denom { 1.99998 } else { 3.01779 });
                let offset = (shift - if denom { 2.023 } else { 2.541 }) / 5.;
                write_script(
                    (w, h.max(label.height() + shift), d),
                    self.glyph,
                    label,
                    true,
                    format_args!("{offset:.5}"),
                    out,
                );
            }
            Some((label, false)) => {
                let shift = (d + 0.5).max(label.lowering().0);
                let offset = (1.729 - shift) / 5.;
                write_script(
                    (w, h, d.max(label.depth() + shift)),
                    self.glyph,
                    label,
                    false,
                    format_args!("{offset:.5}"),
                    out,
                );
            }
        }
        self.argument.write(next, denom, out);
        out.push_str("</mrow>");
    }
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn named_operators_keep_semantics_and_the_height_of_each_script() {
        let html = &render(r"$\frac{\sin^2 x}{\sin^2 y}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-function").count(), 2, "{html}");
        assert_eq!(html.matches("&ApplyFunction;").count(), 2);
        assert!(
            html.contains("0.04262em") && html.contains("0.09536em"),
            "{html}"
        );
        let log = &render(r"$\frac{\log_2 n}{\ln n}$", true)[0].html;
        assert!(
            log.contains("-0.02642em") && log.contains("rm-frac-index"),
            "{log}"
        );
    }

    #[test]
    fn invisible_function_application_contributes_no_vertical_extent() {
        let html = &render(r"$\frac{\sin(x/2)}{\log n}$", true)[0].html;
        for glue in ["0", "0.19511em"] {
            let op = format!(
                r#"<mpadded height="0" depth="0"><mo lspace="{glue}" rspace="0">&ApplyFunction;</mo></mpadded>"#
            );
            assert_eq!(html.matches(&op).count(), 1, "{html}");
        }
    }

    #[test]
    fn fixed_parentheses_keep_their_own_spacing_and_baseline() {
        let html = &render(r"$\frac{\sin(2\theta)}{\cos^2(x-y)}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-parens").count(), 2, "{html}");
        assert_eq!(html.matches("&ApplyFunction;").count(), 2);
        assert_eq!(html.matches("0.44643em").count(), 4);
        assert!(html.contains("−</mo>") && !html.contains("0.19511em"));
    }

    #[test]
    fn square_arguments_match_the_operator_row_with_or_without_a_leading_sign() {
        let html = &render(r"$\frac{\sin^2[x+y]}{\exp[-(a+b)]}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-brackets").count(), 2, "{html}");
        assert_eq!(html.matches("rm-frac-parens").count(), 1);
        assert_eq!(html.matches("&ApplyFunction;").count(), 2);
        assert_eq!(html.matches("0.32341em").count(), 4);
        assert!(!html.contains("0.19511em"));
        for tex in [
            r"$\frac{\sin[x)}{2}$",
            r"$\frac{\exp[-x)}{2}$",
            r"$\frac{\sin[x\,y]}{2}$",
            r"$\frac{\cos\left[x\right]}{2}$",
            r"$\frac{\cos[x]}{\sin[-x}$",
        ] {
            assert!(
                !render(tex, true)[0].html.contains("rm-frac-brackets"),
                "{tex}"
            );
        }
    }

    #[test]
    fn fixed_braces_after_a_function_take_no_extra_thin_space() {
        let h = &render(r"$\frac{\sin^2\lbrace x+y\rbrace}{\exp\{-(a+b)\}}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-braces").count(), 2, "{h}");
        assert_eq!(h.matches("0.58532em").count(), 4);
        assert_eq!(h.matches("&ApplyFunction;").count(), 2);
        assert!(!h.contains("0.19511em"));
        for tex in [
            r"$\frac{\sin\{x]}{2}$",
            r"$\frac{\exp\{-x)}{2}$",
            r"$\frac{\cos\left\{x\right\}}{2}$",
        ] {
            assert!(
                !render(tex, true)[0].html.contains("rm-frac-braces"),
                "{tex}"
            );
        }
    }

    #[test]
    fn compound_arguments_keep_both_fences_around_the_entire_expression() {
        let h = &render(r"$\frac{\sin(x+y+z)}{\exp(-x^2)}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-parens").count(), 2, "{h}");
        assert_eq!(h.matches("&ApplyFunction;").count(), 2);
        assert_eq!(h.matches("0.44643em").count(), 4);
        assert_eq!(h.matches("+</mo>").count(), 2);
        assert!(h.contains("−</mo>") && h.contains(r#"voffset="-.0046em""#));
        assert!(!h.contains("0.19511em"));
    }

    #[test]
    fn nested_groups_in_function_inputs_do_not_change_the_outer_operator() {
        let html = &render(r"$\frac{\sin(x+(y-1))}{\log(1+(1+x)^2)}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-parens").count(), 4, "{html}");
        assert_eq!(html.matches("&ApplyFunction;").count(), 2);
        assert_eq!(html.matches("rm-frac-power").count(), 1);
    }

    #[test]
    fn require_verified_top_level_function_arguments() {
        for t in [
            r"$\frac{\sin\,x}{2}$",
            r"$\frac{\sin(x+y+z+u+v+w+a+b+c)}{x}$",
            r"$\frac{\sin(x+2\,y)}{x}$",
            r"$\frac{\sin(-x}{x}$",
            r"$\frac{\sin\left(x\right)}{x}$",
            r"$\frac{\operatorname{other} x}{2}$",
            r"$\dfrac{\sin x}{x}$",
            r"$x^{\frac{\sin x}{x}}$",
            r"$$\frac{\sin x}{x}$$",
        ] {
            let h = &render(t, true)[0].html;
            assert!(
                h.contains("<math") && !h.contains("rm-frac-function"),
                "{t} {h}"
            );
        }
    }
}
