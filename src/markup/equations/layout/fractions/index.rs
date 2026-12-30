//! Short 5pt lower and upper scripts on a 7pt variable in a text fraction.
//! Keep mn groups intact and distinguish i+j, i-j and juxtaposed ij.
use super::super::variable::UPRIGHT;
use super::Glyph;
use std::fmt::Write;

#[derive(Clone, Copy)]
pub(super) enum Label {
    Single(Glyph),
    Pair(Glyph, Glyph),
    Offset(Glyph, char, Glyph),
}

impl Label {
    pub(super) fn read(input: &str) -> Option<(Self, &str)> {
        if !input.starts_with(UPRIGHT)
            && let Some(row) = input.strip_prefix("<mrow>")
        {
            let (first, row) = Glyph::read(row)?;
            let (index, rest) =
                if let Some(sign) = row.strip_prefix(r#"<mo lspace="0" rspace="0">"#) {
                    let sign_char = sign.chars().next()?;
                    if !matches!(sign_char, '+' | '−') {
                        return None;
                    }
                    let (last, rest) =
                        Glyph::read(sign[sign_char.len_utf8()..].strip_prefix("</mo>")?)?;
                    (Self::Offset(first, sign_char, last), rest)
                } else {
                    let (last, rest) = Glyph::read(row)?;
                    (Self::Pair(first, last), rest)
                };
            return Some((index, rest.strip_prefix("</mrow>")?));
        }
        if let Some(input) = input.strip_prefix("<mn>")
            && let [first, last, ..] = input.as_bytes()
            && first.is_ascii_digit()
            && last.is_ascii_digit()
        {
            return Some((
                Self::Pair(Glyph::latin(*first), Glyph::latin(*last)),
                input[2..].strip_prefix("</mn>")?,
            ));
        }
        Glyph::read(input).map(|(c, rest)| (Self::Single(c), rest))
    }

    // \setbox0=\hbox{$\scriptscriptstyle i+1$}. No implicit binary
    // glue is added at this size. The 5pt minus is wider than the plus.
    fn sign_advance(sign: char) -> f32 {
        if sign == '+' { 5.13898 } else { 5.41673 }
    }

    pub(super) fn width(self) -> f32 {
        match self {
            Self::Single(c) => c.width,
            Self::Pair(a, b) => a.width + b.width,
            Self::Offset(a, sign, b) => a.width + Self::sign_advance(sign) + b.width,
        }
    }

    // The 5pt signs reach 3.33336pt, higher than a digit and even
    // slightly higher than the dotted i. This affects a power such
    // as n+1 in the numerator and the depth of its denominator.
    pub(super) fn height(self) -> f32 {
        match self {
            Self::Single(c) => c.height,
            Self::Pair(a, b) => a.height.max(b.height),
            Self::Offset(a, _, b) => a.height.max(b.height).max(3.33336),
        }
    }

    // TeX takes max(sub1, ht(script)-0.8*xheight) with sub1=1pt and
    // xheight=3.01389pt. A tall k therefore drops 1.06111pt. Latin
    // Modern's .247em at 7pt already drops 1.729pt, so move the 5pt
    // script upward by (1.729 - desired_drop)/5 em.
    pub(super) fn lowering(self) -> (f32, &'static str) {
        let height = self.height();
        if height > 3.45 {
            (1.06111, ".133578")
        } else if height > 3.41 {
            (1.00557, ".144686")
        } else {
            (1., ".1458")
        }
    }

    pub(super) fn depth(self) -> f32 {
        match self {
            Self::Single(c) => c.depth,
            Self::Pair(a, b) => a.depth.max(b.depth),
            Self::Offset(a, _, b) => a.depth.max(b.depth).max(0.83336),
        }
    }

    fn measured_glyph(glyph: Glyph, out: &mut String) {
        write!(out, r#"<mpadded width="{:.5}em">"#, glyph.width / 5.).unwrap();
        glyph.write(out);
        out.push_str("</mpadded>");
    }

    pub(super) fn write(self, out: &mut String) {
        match self {
            Self::Single(c) => c.write(out),
            Self::Pair(a, b) if a.symbol.is_ascii_digit() && b.symbol.is_ascii_digit() => {
                write!(
                    out,
                    r#"<mpadded width="{:.5}em"><mn>{}{}</mn></mpadded>"#,
                    self.width() / 5.,
                    a.symbol,
                    b.symbol
                )
                .unwrap();
            }
            Self::Pair(a, b) | Self::Offset(a, _, b) => {
                out.push_str("<mrow>");
                Self::measured_glyph(a, out);
                if let Self::Offset(_, sign, _) = self {
                    write!(out,r#"<mpadded width="{:.5}em"><mo lspace="0" rspace="0">{sign}</mo></mpadded>"#,Self::sign_advance(sign)/5.).unwrap();
                }
                Self::measured_glyph(b, out);
                out.push_str("</mrow>");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn deep_scripts_reserve_their_own_width_and_descender() {
        for (index, expected, depth) in [
            ("ij", 5.9037, 1.97221),
            ("ik", 6.53941, 1.06111),
            ("12", 6.80566, 1.),
            ("i+1", 11.20966, 1.83336),
            ("i-1", 11.48741, 1.83336),
            ("j-1", 12.05542, 1.97221),
        ] {
            let src = format!(r"$\frac{{x_{{{index}}}}}1$");
            let html = &render(&src, true)[0].html;
            let tag = html
                .split_once(r#"class="rm-frac-index""#)
                .unwrap_or_else(|| panic!("{src} {html}"))
                .1
                .split_once('>')
                .unwrap()
                .0;
            for (name, pt) in [("width", 4.53473 + expected + 0.5), ("depth", depth)] {
                let value = tag
                    .split_once(&format!("{name}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f64>()
                    .unwrap();
                assert!((7. * value - pt).abs() < 0.001, "{src} {html}");
            }
            if index == "12" {
                assert!(html.contains("<mn>12</mn>"), "{html}");
            }
        }
    }

    #[test]
    fn leave_nested_labels_longer_rows_and_manual_spacing_untouched() {
        for src in [
            r"$\frac{x_{i\!j}}1$",
            r"$\frac{x_{ijk}}1$",
            r"$\frac{x_{i_j}}1$",
            r"$\frac{x_{i\cdot j}}1$",
            r"$\frac{x_{i+12}}1$",
            r"$\frac{x_{123}}1$",
            r"$\frac{x_{\text{ij}}}1$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-frac-index"),
                "{src} {html}"
            );
        }
    }
}
