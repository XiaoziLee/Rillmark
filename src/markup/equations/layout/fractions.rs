//! Top-level text fractions use 7pt arguments and 5pt scripts. A
//! denominator is cramped, so the same exponent has a different shift.
//! Recognise only complete generated MathML terms and one optional sum.
//! Display, nested and explicitly spaced arguments keep native layout.
use super::super::scripts;
use std::fmt::Write;
pub(super) mod delimiters;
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
    Pair(u8, u8),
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

impl Term {
    fn read(src: &str) -> Option<(Self, &str)> {
        if let Some(start) = src.strip_prefix("<msubsup>") {
            let (base, rest) = atom(start)?;
            let (lower, rest) = atom(rest)?;
            let (upper, rest) = atom(rest)?;
            return Some((
                Self {
                    base,
                    script: Some(Script::Pair(lower, upper)),
                },
                rest.strip_prefix("</msubsup>")?,
            ));
        }
        let (body, close, upper) = if let Some(s) = src.strip_prefix("<msup>") {
            (s, "</msup>", true)
        } else if let Some(s) = src.strip_prefix("<msub>") {
            (s, "</msub>", false)
        } else {
            let (base, rest) = atom(src)?;
            return Some((Self { base, script: None }, rest));
        };
        let (base, rest) = atom(body)?;
        let (label, tail) = Label::read(rest)?;
        let script = if upper {
            Script::Power(label)
        } else {
            Script::Index(label)
        };
        Some((
            Self {
                base,
                script: Some(script),
            },
            tail.strip_prefix(close)?,
        ))
    }

    fn metrics(&self) -> (f32, f32, f32) {
        if self.base.is_ascii_digit() {
            (3.98613, 4.51111, 0.0)
        } else {
            let (height, depth) = scripts::vertical(self.base);
            (scripts::advance(self.base) * 7.0, height * 7.0, depth * 7.0)
        }
    }

    fn write(&self, denom: bool, out: &mut String) {
        let (base, height, depth) = self.metrics();
        let glyph = char::from(self.base);
        let tag = if glyph.is_ascii_digit() { "mn" } else { "mi" };
        let Some(script) = self.script else {
            let (w, h, d) = (base / 7., height / 7., depth / 7.);
            write!(out,r#"<mpadded width="{w:.5}em" height="{h:.5}em" depth="{d:.5}em"><{tag}>{glyph}</{tag}></mpadded>"#).unwrap();
            return;
        };
        let (base, h, d, label, kind, node, vpos) = match script {
            Script::Power(c) => {
                // \tracingoutput=1 for \frac{x^2}{x^2} gives a 3.01779pt
                // rise in script style and 1.99998pt in cramped style.
                let voffset = if denom { "-.0046" } else { ".09536" };
                (
                    base,
                    height.max(power_extent(c, denom)),
                    depth,
                    c,
                    "power",
                    "msup",
                    voffset,
                )
            }
            Script::Index(c) => {
                let (base, bottom) = subscript(self.base, c, depth);
                (base, height, bottom, c, "index", "msub", c.lowering().1)
            }
            Script::Pair(low, high) => return pair::write(self.base, base, low, high, denom, out),
        };
        let width = (base + label.width() + 0.5) / 7.;
        let (h, d, base) = (h / 7., d / 7., base / 7.);
        write!(out,r#"<mpadded class="rm-frac-{kind}" width="{width:.5}em" height="{h:.5}em" depth="{d:.5}em"><{node}>"#).unwrap();
        write!(out,r#"<mpadded width="{base:.5}em" height=".43055em" depth="0"><{tag}>{glyph}</{tag}></mpadded>"#).unwrap();
        write!(
            out,
            r#"<mpadded height=".6em" depth="0" voffset="{vpos}em">"#
        )
        .unwrap();
        label.write(out);
        write!(out, "</mpadded></{node}></mpadded>").unwrap();
    }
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
    fn write(&self, denom: bool, out: &mut String) {
        if let Some((sign, second)) = &self.second {
            let width = if *sign == '+' { ".87699" } else { ".89286" };
            out.push_str("<mrow>");
            self.first.write(denom, out);
            write!(out,r#"<mpadded width="{width}em" height=".61905em" depth=".11905em"><mo lspace="0" rspace="0">{sign}</mo></mpadded>"#).unwrap();
            second.write(denom, out);
            out.push_str("</mrow>");
        } else {
            self.first.write(denom, out)
        }
    }
}

pub(super) fn mark(before: &str, body: &str, operand: bool, out: &mut String) -> Option<usize> {
    let args = body
        .strip_prefix("<mfrac>")
        .or_else(|| body.strip_prefix(r#"<mfrac displaystyle="false">"#))?;
    if args.starts_with("<msqrt>")
        || atom(args).is_some_and(|(_, tail)| tail.starts_with("<msqrt>"))
    {
        return surds::mark(before, body, args, out);
    }
    let (upper, rest) = Argument::read(args)?;
    let (lower, rest) = Argument::read(rest)?;
    let tail = rest.strip_prefix("</mfrac>")?;
    if !operand
        && !upper.scripted()
        && !lower.scripted()
        && !super::spacing::Spacing::follows_fraction(tail)
    {
        return None;
    }
    out.push_str(before);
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
    let tail = if operand {
        out.push_str("</mpadded>");
        super::spacing::Spacing::after_fraction(tail, out)
    } else {
        tail
    };
    Some(body.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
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
            r"$\sum_{i=1}^n\frac1{x+y+z}$",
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
            r"$\frac{x_{\alpha}}{1}$",
            r"$\frac{x_{ij}^2}{y_j}$",
            r"$\frac{x_i^{n+1}}{y_j}$",
            r"$$\frac{x_i}{x_j}$$",
            r"$\dfrac{x_i}{y_j}$",
            r"$\frac{x_i}{\sqrt{2}}$",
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
        for src in [
            r"$\frac{1}{2}$",
            r"$$\frac{x^2}{y^2}$$",
            r"$\dfrac{x^2}{y^2}$",
            r"$x^{\frac{x^2}{y^2}}$",
            r"$\frac{x^\alpha}{y^2}$",
            r"$\frac{1}{a+b+x^2}$",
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
