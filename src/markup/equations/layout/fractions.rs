//! Top-level text fractions use 7pt arguments and 5pt scripts. A
//! denominator is cramped, so the same exponent has a different shift.
//! Recognise complete generated terms, short products and signed sums.
//! Handle short roots in cramped style. Nested fractions and explicitly
//! spaced products keep native layout.
use super::super::scripts;
use super::{spacing::Spacing, variable::Variable};
use std::fmt::Write;
pub(super) mod delimiters;
mod glyph;
use glyph::Glyph;
mod index;
use index::Label;
mod pair;
pub(super) mod radicals;
mod surds;

// TeX Live 2026: 10pt article, \setbox0=\hbox{$\scriptscriptstyle x$}.
// Width in thousandths of a point, including italic correction, a-z,A-Z.
const DEEP: [u16; 52] = [
    3872, 3167, 3247, 3699, 3385, 4010, 3682, 4138, 2668, 3236, 3872, 2402, 6140, 4404, 3514, 3699,
    3474, 3530, 3351, 2818, 4230, 3791, 5179, 3958, 3832, 3628, 5181, 5418, 5320, 5723, 5292, 5205,
    5320, 5924, 3517, 4340, 6035, 4778, 6965, 5924, 5411, 5245, 5411, 5158, 4535, 5030, 5265, 5528,
    7264, 5948, 5510, 5056,
];

// The same scriptstyle Latin base omits its italic correction before
// a subscript. Take \wd0 of \setbox0=\hbox{$\scriptstyle x_1$} and
// subtract 3.90283pt (one digit in cmr5 and .5pt script space).
const BEFORE_SUB: [u16; 52] = [
    4338, 3517, 3574, 4163, 3794, 3899, 3901, 4682, 2829, 3309, 4251, 2529, 7096, 4943, 3947, 4122,
    3665, 3713, 3774, 3021, 4728, 4000, 5785, 4535, 4056, 3821, 6014, 6042, 5736, 6539, 5871, 5072,
    6226, 6549, 3544, 4424, 6720, 5486, 7626, 6334, 6082, 5091, 6298, 6024, 4910, 4723, 5448, 4722,
    7521, 6558, 4701, 5449,
];

fn latin(c: u8) -> usize {
    if c.is_ascii_lowercase() {
        usize::from(c - b'a')
    } else {
        usize::from(c - b'A' + 26)
    }
}

// Consume one plain Latin letter or numeral and return the unparsed suffix.
fn atom(src: &str) -> Option<(u8, &str)> {
    if let Some(body) = src.strip_prefix("<mi>") {
        let c = *body.as_bytes().first()?;
        if c.is_ascii_alphabetic() {
            return Some((c, body[1..].strip_prefix("</mi>")?));
        }
    }
    let body = src.strip_prefix("<mn>")?;
    let c = *body.as_bytes().first()?;
    if !c.is_ascii_digit() {
        return None;
    }
    Some((c, body[1..].strip_prefix("</mn>")?))
}

fn deep(c: u8) -> (f32, f32) {
    if c.is_ascii_digit() {
        return (3.40283, 3.22221);
    }
    let width = f32::from(DEEP[latin(c)]) / 1000.;
    let height = if matches!(c, b'i' | b'j') {
        3.33234
    } else {
        scripts::vertical(c).0 * 5.0
    };
    (width, height)
}

#[derive(Clone, Copy)]
enum Script {
    Power(Label),
    Index(Label),
    Pair(Glyph, Glyph),
}

fn lower_advance(base: u8) -> f32 {
    if base.is_ascii_digit() {
        3.98613
    } else {
        f32::from(BEFORE_SUB[latin(base)]) / 1000.0
    }
}

struct Term {
    base: u8,
    script: Option<Script>,
}

// A superscript on a 7pt base is set in 5pt type. Use the same
// rise both to size the term and to choose any surrounding signs.
fn power_extent(label: Label, denom: bool) -> f32 {
    label.height() + if denom { 1.99998 } else { 3.01779 }
}

// A lone subscript uses the uncorrected advance of the base. Its
// minimum 1pt shift is independent of the side of the fraction rule.
fn subscript(base: u8, index: Label, depth: f32) -> (f32, f32) {
    (
        lower_advance(base),
        depth.max(index.lowering().0 + index.depth()),
    )
}

impl Script {
    // A closing delimiter takes the same MathML wrappers and labels as
    // a single variable. Consume the wrapper only if both ends match.
    fn read<'a, T>(
        src: &'a str,
        base: impl FnOnce(&'a str) -> Option<(T, &'a str)>,
    ) -> Option<(T, Option<Self>, &'a str)> {
        if let Some(start) = src.strip_prefix("<msubsup>") {
            let (base, rest) = base(start)?;
            let (lower, rest) = Glyph::read(rest)?;
            let (upper, rest) = Glyph::read(rest)?;
            return Some((
                base,
                Some(Self::Pair(lower, upper)),
                rest.strip_prefix("</msubsup>")?,
            ));
        }
        let (body, close, upper) = if let Some(s) = src.strip_prefix("<msup>") {
            (s, "</msup>", true)
        } else if let Some(s) = src.strip_prefix("<msub>") {
            (s, "</msub>", false)
        } else {
            let (base, rest) = base(src)?;
            return Some((base, None, rest));
        };
        let (base, rest) = base(body)?;
        let (label, tail) = Label::read(rest)?;
        let script = if upper {
            Self::Power(label)
        } else {
            Self::Index(label)
        };
        Some((base, Some(script), tail.strip_prefix(close)?))
    }
}

impl Term {
    fn read(src: &str) -> Option<(Self, &str)> {
        let (base, script, tail) = Script::read(src, atom)?;
        Some((Self { base, script }, tail))
    }

    fn metrics(&self) -> (f32, f32, f32) {
        if self.base.is_ascii_digit() {
            (3.98613, 4.51111, 0.0)
        } else {
            let (height, depth) = scripts::vertical(self.base);
            (scripts::advance(self.base) * 7.0, height * 7.0, depth * 7.0)
        }
    }

    // cmmi7.tfm has four letter kern pairs after d. A script on
    // the next letter keeps the kern, a script on d removes it.
    fn kern(&self, next: Option<u8>) -> f32 {
        7. * match (self.base, next) {
            (b'd', Some(b'Y')) => 0.061508,
            (b'd', Some(b'Z')) => -0.061508,
            (b'd', Some(b'j')) => -0.123016,
            (b'd', Some(b'f')) => -0.184525,
            _ => 0.,
        }
    }

    // The top-level 7pt terms and the 5pt scripts have different
    // advances. One half point follows each 5pt script.
    fn measure(&self, next: Option<u8>, cramped: bool) -> (f32, f32, f32) {
        let (mut w, mut h, mut d) = self.metrics();
        match self.script {
            None => w += self.kern(next),
            Some(Script::Power(c)) => {
                h = h.max(power_extent(c, cramped));
                w += c.width() + 0.5;
            }
            Some(Script::Index(c)) => {
                (w, d) = subscript(self.base, c, d);
                w += c.width() + 0.5;
            }
            Some(Script::Pair(low, high)) => {
                let metrics = pair::metrics(self.base, w, low, high, cramped);
                w = metrics.width;
                h = h.max(metrics.height);
                d = d.max(metrics.depth);
            }
        }
        (w, h, d)
    }

    fn write_factor(&self, next: Option<u8>, denom: bool, out: &mut String) {
        let (mut base, height, mut depth) = self.metrics();
        let glyph = char::from(self.base);
        let tag = if glyph.is_ascii_digit() { "mn" } else { "mi" };
        let script = match self.script {
            None => {
                base += self.kern(next);
                None
            }
            Some(Script::Power(c)) => Some(Attachment::Power(c)),
            Some(Script::Index(c)) => {
                (base, depth) = subscript(self.base, c, depth);
                Some(Attachment::Index(c))
            }
            Some(Script::Pair(low, high)) => {
                return pair::write(self.base, base, low, high, denom, out);
            }
        };
        write_atom(
            (base, height, depth),
            format_args!("<{tag}>{glyph}</{tag}>"),
            script,
            denom,
            out,
        );
    }

    fn write(&self, denom: bool, out: &mut String) {
        self.write_factor(None, denom, out);
    }
}

fn argument_metrics(arg: &Argument, cramped: bool) -> (f32, f32, f32) {
    let (mut w, mut h, mut d) = arg.first.measure(None, cramped);
    if let Some((op, piece)) = &arg.second {
        let (right, up, down) = piece.measure(None, cramped);
        w += right + if *op == '+' { 6.1389 } else { 6.25 };
        h = h.max(up).max(4.33334);
        d = d.max(down).max(0.83334);
    }
    (w, h, d)
}

// A radical cramps both arguments. A regular text fraction only
// cramps the denominator. The fraction rule has the same clearance.
fn ratio_metrics(top: &Argument, bottom: &Argument, cramped: bool) -> (f32, f32, f32) {
    let (left, h, d) = argument_metrics(top, cramped);
    let (right, b, tail) = argument_metrics(bottom, true);
    // Reserve one rule below the lower edge of the line. TeX Live
    // reports axis=163840sp and rule=26213sp at 10pt. TeX rounds the
    // half-rule upward, which matters for x_i^2 over y_j^2.
    let clearance = (163840. - 13107. - 26213.) / 65536.;
    let below = 3.44841_f32.max(b - clearance) + tail;
    let above = h + 3.93732_f32.max(3.09997 + d);
    let width = left.max(right) + 2.4;
    (width, above, below)
}

struct Argument {
    first: Term,
    second: Option<(char, Term)>,
}
impl Argument {
    fn read(src: &str) -> Option<(Self, &str)> {
        let start = src.strip_prefix("<mrow>");
        let (first, tail) = Term::read(start.unwrap_or(src))?;
        let (second, rest) = if start.is_some() {
            let op = tail.strip_prefix(r#"<mo lspace="0" rspace="0">"#)?;
            let sign = op.chars().next()?;
            if !matches!(sign, '+' | '−') {
                return None;
            }
            let (term, end) = Term::read(op[sign.len_utf8()..].strip_prefix("</mo>")?)?;
            (Some((sign, term)), end.strip_prefix("</mrow>")?)
        } else {
            (None, tail)
        };
        Some((Self { first, second }, rest))
    }
    fn scripted(&self) -> bool {
        self.first.script.is_some()
            || self
                .second
                .as_ref()
                .is_some_and(|(_, t)| t.script.is_some())
    }
    fn write_sign(sign: char, out: &mut String) {
        let width = if sign == '+' { ".87699" } else { ".89286" };
        write!(out,r#"<mpadded width="{width}em" height=".61905em" depth=".11905em"><mo lspace="0" rspace="0">{sign}</mo></mpadded>"#).unwrap();
    }
    fn write(&self, denom: bool, out: &mut String) {
        if let Some((sign, second)) = &self.second {
            out.push_str("<mrow>");
            self.first.write(denom, out);
            Self::write_sign(*sign, out);
            second.write(denom, out);
            out.push_str("</mrow>");
        } else {
            self.first.write(denom, out)
        }
    }
}

mod factor;
use factor::{Attachment, InlineArgument, write_atom};

// A lone variable on the other side of a sign still owns its full
// italic advance. Limit this to the formula edges. An explicit space,
// a product or a following script has different spacing rules.
fn write_variable(var: &Variable, out: &mut String) {
    write!(
        out,
        r#"<mpadded class="rm-frac-variable" width="{:.5}em">{var}</mpadded>"#,
        var.upper
    )
    .unwrap();
}

pub(super) fn mark(before: &str, body: &str, operand: bool, out: &mut String) -> Option<usize> {
    let args = body
        .strip_prefix("<mfrac>")
        .or_else(|| body.strip_prefix(r#"<mfrac displaystyle="false">"#))?;
    let (upper, rest) = InlineArgument::read(args)?;
    let (lower, rest) = InlineArgument::read(rest)?;
    let tail = rest.strip_prefix("</mfrac>")?;
    let lhs = before
        .strip_prefix("<math>")
        .and_then(Variable::read)
        .filter(|(_, op)| matches!(Spacing::fraction_sign(op), Some((_, _, ""))));
    let rhs = Spacing::fraction_sign(tail)
        .and_then(|(_, _, s)| Variable::read(s))
        .filter(|(_, end)| *end == "</math>");
    if !operand
        && !upper.needs_metrics()
        && !lower.needs_metrics()
        && lhs.is_none()
        && rhs.is_none()
        && !Spacing::follows_fraction(tail)
    {
        return None;
    }
    if let Some((var, op)) = lhs {
        out.push_str("<math>");
        write_variable(&var, out);
        Spacing::after_fraction(op, out);
    } else {
        out.push_str(before);
    }
    // The operator itself already owns a 3mu gap. Gecko otherwise
    // inserts another thin space after an mfrac before ordinary atoms.
    // A neutral mpadded preserves both the rule and explicit spacing.
    if operand {
        out.push_str(r#"<mpadded class="rm-operator-frac">"#);
    }
    out.push_str(&body[..body.len() - args.len()]);
    upper.write(false, out);
    lower.write(true, out);
    out.push_str("</mfrac>");
    if operand {
        out.push_str("</mpadded>");
    }
    // Keep the 4mu binary or 5mu relation space in the outer style.
    // Otherwise rounding the default gap can move the following term.
    let tail = if let Some((var, end)) = rhs {
        Spacing::after_fraction(tail, out);
        write_variable(&var, out);
        end
    } else if operand
        || matches!(upper, InlineArgument::Series(..))
        || matches!(lower, InlineArgument::Series(..))
    {
        Spacing::after_fraction(tail, out)
    } else {
        tail
    };
    Some(body.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn variables_on_either_side_of_a_ratio_keep_their_full_advance() {
        for src in [
            r"$V=\frac{dx}{dt}$",
            r"$\frac{dp}{dt}=V$",
            r"$\frac{df}{dt}-V$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains(r#"rm-frac-variable" width="0.80560em"><mi>V</mi>"#),
                "{html}"
            );
        }
        for src in [
            r"$V_i=\frac{dy}{dx}$",
            r"$\frac{dy}{dx}=V^2$",
            r"$\frac{a}{b}=V\,x$",
            r"$$\frac{dy}{dx}=V$$",
        ] {
            assert!(
                !render(src, true)[0].html.contains("rm-frac-variable"),
                "{src}"
            );
        }
    }

    #[test]
    fn inline_products_keep_both_factors_and_the_denominator_style() {
        let plain = &render(r"$\frac{dy}{dx}$", true)[0].html;
        assert_eq!(plain.matches("rm-frac-product").count(), 2);
        let joined = &render(r"$\frac{dy}{dx}+\frac{dz}{dx}=0$", true)[0].html;
        assert_eq!(joined.matches("rm-frac-product").count(), 4);
        assert!(joined.contains(r#"<mo lspace=".222222em" rspace=".222222em">+</mo>"#));
        assert!(joined.contains(r#"<mo lspace=".277778em" rspace=".277778em">=</mo>"#));
        let html = &render(r"$\frac{d^2y}{dx^2}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-product").count(), 2);
        assert_eq!(html.matches("rm-frac-power").count(), 2);
        assert!(html.contains(r#"voffset=".09536em""#));
        assert!(html.contains(r#"voffset="-.0046em""#));
        let html = &render(r"$\frac{2x_i}{3y_j}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-index").count(), 2);
        for src in [
            r"$\frac{d\,y}{dx}$",
            r"$\frac{ab\,c}{dx}$",
            r"$\dfrac{dy}{dx}$",
            r"$$\frac{dy}{dx}$$",
            r"$x^{\frac{dy}{dx}}$",
            r"$\frac{dy}{\sqrt{d\,x}}$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-frac-product"),
                "{src} {html}"
            );
        }
    }

    #[test]
    fn differential_kerns_end_at_script_boundaries() {
        for (rhs, expected) in [
            ("f", 0.410175),
            ("f^2", 0.410175),
            ("Y", 0.65621),
            ("Z", 0.53319),
            ("j", 0.47168),
            ("x", 0.59470),
        ] {
            let h = &render(&format!(r"$\frac{{d{rhs}}}{{1}}$"), true)[0].html;
            let (_, tail) = h
                .split_once(r#"rm-frac-product"><mpadded width=""#)
                .unwrap();
            let (em, _) = tail.split_once("em").unwrap();
            assert!(
                (em.parse::<f32>().unwrap() - expected).abs() < 0.00001,
                "{h}"
            );
        }
        let html = &render(r"$\frac{d^2f}{1}$", true)[0].html;
        assert!(
            html.contains(r#"<msup><mpadded width="0.59470em""#),
            "{html}"
        );
    }

    #[test]
    fn a_large_operator_and_its_fraction_share_exactly_one_gap() {
        let html = &render(r"$\int_a^b\frac12+1$，$\sum_{i=1}^n\frac1x=1$", true)[0].html;
        assert_eq!(
            html.matches(r#"</mpadded><mo lspace=".222222em" rspace=".222222em">+</mo>"#)
                .count(),
            1,
            "{html}"
        );
        assert_eq!(
            html.matches(r#"</mpadded><mo lspace=".277778em" rspace=".277778em">=</mo>"#)
                .count(),
            1,
            "{html}"
        );
        for src in [
            r"$\int_0^1\frac12$",
            r"$\int_a^b\frac1x\,dx$",
            r"$\sum_{i=1}^n\frac1{x_i}$",
            r"$\sum_{i=1}^n\frac1{x+y+z}$",
            r"$2\prod_{k=1}^n\frac{x_i}{x_j}x$",
        ] {
            let html = &render(src, true)[0].html;
            assert_eq!(
                html.matches(r#"class="rm-operator-frac"><mfrac>"#).count(),
                1,
                "{src} {html}"
            );
            assert_eq!(html.matches("</mfrac></mpadded>").count(), 1);
            assert_eq!(
                html.matches("<mspace ").count(),
                usize::from(src.contains(r"\,"))
            );
        }
        for src in [
            r"$\int_0^1\,\frac12$",
            r"$\int_0^1x\frac12$",
            r"$x_i\frac12$",
            r"$$\int_0^1\frac12$$",
            r"$\sum_{i=1}^n\frac1{x+y\,z}$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(!html.contains("rm-operator-frac"), "{src} {html}");
        }
    }

    #[test]
    fn cramped_fraction_powers_use_smaller_denominator_lift() {
        let html = &render(r"$\frac{x^2}{y^2}+\tfrac{1+a^n}{1-b^n}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-power").count(), 4, "{html}");
        assert_eq!(html.matches("<msup>").count(), 4);
        assert_eq!(html.matches(r#"voffset=".09536em""#).count(), 2);
        assert_eq!(html.matches(r#"voffset="-.0046em""#).count(), 2);
        assert!(html.contains(">+</mo>") && html.contains(">−</mo>"));
        assert!(!html.contains("rm-inline-power"));
    }
    #[test]
    fn fraction_subscripts_keep_their_depth_and_share_the_power_parser() {
        let html = &render(r"$\frac{f_i+g_j}{x_1-y^2}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-index").count(), 3, "{html}");
        assert_eq!(html.matches("rm-frac-power").count(), 1);
        assert_eq!(html.matches("<msub>").count(), 3);
        assert!(html.contains(r#"depth="0.28174em""#));
        assert!(!html.contains("rm-single-index"));
    }

    #[test]
    fn unsupported_fraction_subscripts_keep_native_layout() {
        for src in [
            r"$\frac{x_{ijk}}{y_j}$",
            r"$\frac{x_{\aleph}}{1}$",
            r"$\frac{x_{ij}^2}{y_j}$",
            r"$\frac{x_i^{n+1}}{y_j}$",
            r"$$\frac{x_i}{x_j}$$",
            r"$\dfrac{x_i}{y_j}$",
            r"$\frac{x_i}{\sqrt[3]{2}}$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-frac-index"),
                "{src} {html}"
            );
        }
    }

    #[test]
    fn compound_powers_follow_the_5pt_script_metrics_in_both_arguments() {
        for (tex, exp, expected) in [
            (r"$\frac{x^{n+1}}{2}$", "n+1", 12.9458),
            (r"$\frac{1}{x^{n+1}}$", "n+1", 12.9458),
            (r"$\frac{x^{n-1}}{2}$", "n-1", 13.22356),
            (r"$\frac{1}{x^{12}}$", "12", 6.80566),
            (r"$\frac{1}{x^{ij}}$", "ij", 5.9037),
        ] {
            let h = &render(tex, true)[0].html;
            let box_tag = h
                .split_once(r#"class="rm-frac-power""#)
                .unwrap_or_else(|| panic!("{tex} {h}"))
                .1
                .split_once('>')
                .unwrap()
                .0;
            let width = box_tag
                .split_once("width=\"")
                .unwrap()
                .1
                .split_once("em")
                .unwrap()
                .0
                .parse::<f32>()
                .unwrap();
            assert!(
                (7. * width - 4.53473 - 0.5 - expected).abs() < 0.002,
                "{tex} {exp} {h}"
            );
            if exp == "12" {
                assert!(h.contains("<mn>12</mn>"));
            }
            assert_eq!(h.contains(r#"voffset="-.0046em""#), tex.contains("{1}"));
            assert_eq!(h.matches("<msup>").count(), 1);
        }
        for tex in [
            r"$\left\{\frac{x^{n+1}}{2}\right\}$",
            r"$\left|\frac{x^{12}}{y}\right|$",
        ] {
            let h = &render(tex, true)[0].html;
            assert!(
                h.contains("rm-frac-power")
                    && (h.contains("rm-text-pair") || h.contains("rm-text-bars")),
                "{tex} {h}"
            );
        }
    }

    #[test]
    fn fraction_power_metrics_never_apply_to_complex_or_resized_scripts() {
        let row = &render(r"$\frac{1}{a+b+x^2}$", true)[0].html;
        assert!(row.contains("rm-frac-series") && row.contains("rm-frac-power"));
        assert!(row.contains(r#"voffset="-.0046em""#));
        for src in [
            r"$\frac{1}{2}$",
            r"$$\frac{x^2}{y^2}$$",
            r"$\dfrac{x^2}{y^2}$",
            r"$x^{\frac{x^2}{y^2}}$",
            r"$\frac{x^\aleph}{y^2}$",
            r"$\frac{1}{a+b+x^{1+2+3}}$",
            r"$\frac{x\,y}{x^2}$",
            r"$\frac{1}{x^{123}}$",
            r"$\frac{1}{x^{n+1+i}}$",
            r"$\frac{1}{x^{i\,j}}$",
            r"$\frac{1}{x^{n^2}}$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-frac-power"),
                "{src} {html}"
            );
        }
    }
}
