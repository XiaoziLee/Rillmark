//! A text-style integral's lower and upper limits start at different x
//! positions. Keep the signed lower limit's width, even when the upper
//! script is much narrower.
use super::super::super::scripts;
use std::fmt::Write;

struct Limit<'a> {
    body: &'a str,
    sign: Option<char>,
    coefficient: Option<char>,
    divisor: Option<char>,
    advance: f32,
    width: f32,
    height: f32,
    depth: f32,
}

impl<'a> Limit<'a> {
    fn read(src: &'a str) -> Option<(Self, &'a str)> {
        let row = src.strip_prefix("<mrow>");
        let (sign, atom) = if let Some(s) = src.strip_prefix(super::SIGN) {
            let sign = s.chars().next()?;
            if !matches!(sign, '+' | '−') {
                return None;
            }
            (Some(sign), s[sign.len_utf8()..].strip_prefix("</mo>")?)
        } else {
            (None, row.unwrap_or(src))
        };
        // A digit followed by a letter, as in 2π, is a product.
        // Do not split a decimal or a multi-digit number into operands.
        let (coefficient, atom) = if row.is_some() && atom.starts_with("<mn>") {
            let (digit, tail) = super::symbol(atom)?;
            if tail.starts_with("<mi>") {
                (Some(digit), tail)
            } else {
                (None, atom)
            }
        } else {
            (None, atom)
        };
        let (c, tail) = super::symbol(atom)?;
        // TeX Live 2026, 10pt article with amsmath. Divide the dimensions
        // of \setbox0=\hbox{$\scriptstyle\pi$}, etc., by 10pt.
        let (mut width, mut height, mut depth) = match c {
            '0'..='9' => (0.398613, 0.451111, 0.0),
            'π' => (0.492747, 0.301389, 0.0),
            '∞' => (0.797224, 0.301389, 0.0),
            'ω' => (0.528893, 0.301389, 0.0),
            'α' => (0.519876, 0.301389, 0.0),
            'β' => (0.489413, 0.48611, 0.13611),
            _ if c.is_ascii_alphabetic() => {
                let (height, depth) = scripts::vertical(c as u8);
                (0.7 * scripts::advance(c as u8), 0.7 * height, 0.7 * depth)
            }
            _ => return None,
        };
        let body = &atom[..atom.len() - tail.len()];
        let mut advance = width / 0.7;
        if coefficient.is_some() {
            width += 0.398613;
            height = height.max(0.451111);
        }
        // In 7pt \scriptstyle a slash advances 4.09723pt and its
        // box extends 5.25pt above the baseline and 1.75pt below.
        let (divisor, tail) = if row.is_some()
            && let Some(tail) = tail.strip_prefix(r#"<mo lspace="0" rspace="0">/</mo>"#)
        {
            let (digit, tail) = super::symbol(tail)?;
            if !digit.is_ascii_digit() {
                return None;
            }
            // cmmi7 kern pairs before a slash. Subtract the width
            // of \scriptstyle T, / and 2 from that of T/2, etc.
            let kern = match c {
                'C' | 'T' => 0.021528,
                'F' | 'H' | 'J' | 'K' | 'M' | 'P' | 'S' | 'U' | 'Z' => 0.043056,
                'N' | 'X' => 0.064584,
                'V' | 'W' | 'Y' => 0.086112,
                _ => 0.,
            };
            advance -= kern / 0.7;
            width += 0.409723 + 0.398613 - kern;
            height = 0.525;
            depth = 0.175;
            (Some(digit), tail)
        } else {
            (None, tail)
        };
        if let Some(sign) = sign {
            width += if sign == '+' { 0.613892 } else { 0.625002 };
            height = height.max(0.433334);
            depth = depth.max(0.083334);
        }
        let rest = if row.is_some() {
            tail.strip_prefix("</mrow>")?
        } else {
            tail
        };
        Some((
            Self {
                body,
                sign,
                coefficient,
                divisor,
                advance,
                width,
                height,
                depth,
            },
            rest,
        ))
    }

    fn write(&self, out: &mut String) {
        out.push_str("<mrow>");
        if let Some(sign) = self.sign {
            let advance = if sign == '+' { ".87699" } else { ".89286" };
            write!(
                out,
                r#"<mpadded width="{advance}em"><mo lspace="0" rspace="0">{sign}</mo></mpadded>"#
            )
            .unwrap();
        }
        if let Some(digit) = self.coefficient {
            write!(
                out,
                r#"<mpadded width=".56945em"><mn>{digit}</mn></mpadded>"#
            )
            .unwrap();
        }
        write!(
            out,
            r#"<mpadded width="{:.5}em">{}</mpadded>"#,
            self.advance, self.body
        )
        .unwrap();
        if let Some(digit) = self.divisor {
            write!(out,r#"<mpadded width=".58532em"><mo lspace="0" rspace="0">/</mo></mpadded><mpadded width=".56945em"><mn>{digit}</mn></mpadded>"#).unwrap();
        }
        out.push_str("</mrow>");
    }
}

pub(in super::super) fn mark(before: &str, body: &str, out: &mut String) -> Option<usize> {
    let head = body.strip_prefix("<msubsup>")?;
    let (gap, body_start) = super::super::spacing::Spacing::read(head)?;
    let (lower, tail) = Limit::read(body_start.strip_prefix("∫</mo>")?)?;
    let (upper, tail) = Limit::read(tail)?;
    let tail = tail.strip_prefix("</msubsup>")?;
    // \tracingoutput=1 shows 4.72223pt for the sign and an additional
    // 1.94444pt italic correction before the upper script only. The two
    // scripts have 0.5pt of final space, followed by 3mu before an operand.
    let edge = (0.472223 + lower.width).max(0.666667 + upper.width);
    let width = edge + 0.05 + gap.width();
    let inset = gap.inset();
    let height = 0.55834 + upper.height;
    let depth = 0.35556 + lower.depth;
    gap.write_prefix(before, out);
    write!(out,r#"<mpadded class="rm-inline-integral"{inset} width="{width:.5}em" height="{height:.5}em" depth="{depth:.5}em"><msubsup><mo lspace="0" rspace="0">∫</mo>"#).unwrap();
    out.push_str(r#"<mpadded height=".25em" depth="0" voffset=".214286em">"#);
    lower.write(out);
    out.push_str(r#"</mpadded><mpadded depth="0" voffset=".0052em">"#);
    upper.write(out);
    out.push_str("</mpadded></msubsup></mpadded>");
    Some(body.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn side_limits_reserve_the_wider_script_with_matching_signs() {
        let html = &render(
            r"$\int_0^1$，$\int_{-\infty}^\infty$，$\int_{-\infty}^{+\infty}$",
            true,
        )[0]
        .html;
        assert_eq!(html.matches("rm-inline-integral").count(), 3, "{html}");
        assert_eq!(html.matches("<msubsup>").count(), 3);
        for width in ["1.11528", "1.94445", "2.12778"] {
            assert!(html.contains(&format!(r#"width="{width}em""#)), "{html}");
        }
        assert_eq!(html.matches(">−</mo>").count(), 2);
        assert_eq!(html.matches(">+</mo>").count(), 1);
    }
    #[test]
    fn quotients_have_full_depth_and_keep_both_script_origins() {
        for (src, width, height, depth) in [
            (r"\int_{-\pi/2}^{\pi/2}", 24.48308, 10.8334, 5.3056),
            (r"\int_{-\pi/2}^{+\pi/2}", 26.31642, 10.8334, 5.3056),
            (r"\int_0^{2\pi}", 16.08028, 10.09451, 3.5556),
            (r"\int_{-1/2}^{1/2}", 23.54173, 10.8334, 5.3056),
            (r"\int_{-T/2}^{T/2}", 25.13997, 10.8334, 5.3056),
        ] {
            let html = &render(&format!("${src}$"), true)[0].html;
            let shape = html
                .split_once(r#"class="rm-inline-integral""#)
                .unwrap_or_else(|| panic!("{html}"))
                .1
                .split_once('>')
                .unwrap()
                .0;
            for (key, expected) in [("width", width), ("height", height), ("depth", depth)] {
                let value = shape
                    .split_once(&format!("{key}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f64>()
                    .unwrap();
                assert!((value * 10. - expected).abs() < 0.001, "{html}");
            }
            assert_eq!(html.matches(">/</mo>").count(), src.matches('/').count());
        }
    }
    #[test]
    fn do_not_rewrite_stacked_display_multiple_or_nested_integrals() {
        for src in [
            r"$$\int_a^b$$",
            r"$\displaystyle\int_0^1$",
            r"$\int\limits_0^1$",
            r"$\iint_0^1$",
            r"$\int_0^{1+x}$",
            r"$\int_0^{\pi/20}$",
            r"$\int_0^{\pi/2+1}$",
            r"$\int_0^{\frac{\pi}2}$",
            r"$\int_0^{\pi\,/2}$",
            r"$\int_{-10}^1$",
            r"$e^{\int_0^1 f}$",
            r"$\int_{\Omega}^1$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-inline-integral"),
                "{src} {html}"
            );
        }
    }
}
