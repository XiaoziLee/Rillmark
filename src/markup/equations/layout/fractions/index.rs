//! Scripts in a text fraction use 5pt type. Preserve the source digits
//! as one MathML number, even for signed powers and offsets like n-012.
use super::super::variable::UPRIGHT;
use super::Glyph;
use std::fmt::Write;

#[derive(Clone, Copy)]
enum Item<'a> {
    Single(Glyph),
    Number(&'a str, f32),
}

impl<'a> Item<'a> {
    fn read(src: &'a str) -> Option<(Self, &'a str)> {
        if let Some((glyph, rest)) = Glyph::read(src) {
            return Some((Self::Single(glyph), rest));
        }
        let (text, rest) = src.strip_prefix("<mn>")?.split_once("</mn>")?;
        let width = super::numeral_width(text, super::deep(b'0').0, 2.29169)?;
        Some((Self::Number(text, width), rest))
    }

    fn size(self) -> (f32, f32, f32) {
        match self {
            Self::Single(g) => (g.width, g.height, g.depth),
            Self::Number(_, width) => (width, super::deep(b'0').1, 0.),
        }
    }

    fn write(self, out: &mut String) {
        write!(out, r#"<mpadded width="{:.5}em">"#, self.size().0 / 5.).unwrap();
        match self {
            Self::Single(g) => g.write(out),
            Self::Number(s, _) => write!(out, "<mn>{s}</mn>").unwrap(),
        }
        out.push_str("</mpadded>");
    }
}

// The two items in -2t and 2-t have the same advances. Preserve where
// the sign belongs when writing the adjusted MathML.
#[derive(Clone, Copy)]
enum Sign {
    Prefix(char),
    Between(char),
}

impl Sign {
    fn read(row: &str) -> Option<(char, &str)> {
        let op = row.strip_prefix(r#"<mo lspace="0" rspace="0">"#)?;
        let c = op.chars().next()?;
        if !matches!(c, '+' | '−') {
            return None;
        }
        Some((c, op[c.len_utf8()..].strip_prefix("</mo>")?))
    }

    fn symbol(self) -> char {
        match self {
            Self::Prefix(c) | Self::Between(c) => c,
        }
    }

    // No implicit binary glue at this size. The 5pt minus is wider than the plus.
    fn advance(self) -> f32 {
        if self.symbol() == '+' {
            5.13898
        } else {
            5.41673
        }
    }

    fn write(self, out: &mut String) {
        write!(
            out,
            r#"<mpadded width="{:.5}em"><mo lspace="0" rspace="0">{}</mo></mpadded>"#,
            self.advance() / 5.,
            self.symbol(),
        )
        .unwrap();
    }
}

#[derive(Clone, Copy)]
pub(super) struct Label<'a> {
    first: Option<Item<'a>>,
    sign: Option<Sign>,
    last: Item<'a>,
}

impl<'a> Label<'a> {
    pub(super) fn read(input: &'a str) -> Option<(Self, &'a str)> {
        if !input.starts_with(UPRIGHT)
            && let Some(row) = input.strip_prefix("<mrow>")
        {
            let (prefix, row) =
                Sign::read(row).map_or((None, row), |(c, tail)| (Some(Sign::Prefix(c)), tail));
            let (item, row) = Item::read(row)?;
            if prefix.is_some()
                && let Some(rest) = row.strip_prefix("</mrow>")
            {
                return Some((
                    Self {
                        first: None,
                        sign: prefix,
                        last: item,
                    },
                    rest,
                ));
            }
            let (sign, row) = match prefix {
                Some(_) => (prefix, row),
                None => {
                    Sign::read(row).map_or((None, row), |(c, tail)| (Some(Sign::Between(c)), tail))
                }
            };
            let first = Some(item);
            let (last, rest) = Item::read(row)?;
            return Some((Self { first, sign, last }, rest.strip_prefix("</mrow>")?));
        }
        let (last, rest) = Item::read(input)?;
        Some((
            Self {
                first: None,
                sign: None,
                last,
            },
            rest,
        ))
    }

    pub(super) fn width(self) -> f32 {
        self.first.map_or(0., |a| a.size().0)
            + self.sign.map_or(0., Sign::advance)
            + self.last.size().0
    }

    pub(super) fn height(self) -> f32 {
        let h = self
            .first
            .map_or(0., |a| a.size().1)
            .max(self.last.size().1);
        if self.sign.is_some() {
            h.max(3.33336)
        } else {
            h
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
        let d = self
            .first
            .map_or(0., |a| a.size().2)
            .max(self.last.size().2);
        if self.sign.is_some() {
            d.max(0.83336)
        } else {
            d
        }
    }

    pub(super) fn write(self, out: &mut String) {
        if self.first.is_none() && self.sign.is_none() {
            return match self.last {
                Item::Single(c) => c.write(out),
                number => number.write(out),
            };
        }
        out.push_str("<mrow>");
        if let Some(sign @ Sign::Prefix(_)) = self.sign {
            sign.write(out);
        }
        if let Some(a) = self.first {
            a.write(out);
        }
        if let Some(sign @ Sign::Between(_)) = self.sign {
            sign.write(out);
        }
        self.last.write(out);
        out.push_str("</mrow>");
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
            ("001", 10.20849, 1.),
            ("0.5", 9.09735, 1.),
            ("00.50", 15.90301, 1.),
            ("-1.25", 17.91691, 1.83336),
            ("i+0.5", 16.90433, 1.83336),
            ("-1", 8.81956, 1.83336),
            ("+12", 11.94464, 1.83336),
            ("i+12", 14.61264, 1.83336),
            ("-2x", 12.77792, 1.83336),
            ("+0.5t", 17.05464, 1.83336),
            ("-12j", 15.45825, 1.97221),
            (r"-i\theta", 11.64363, 1.89447),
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
            if index.as_bytes()[0].is_ascii_digit() {
                assert!(html.contains(&format!("<mn>{index}</mn>")), "{html}");
            }
        }
    }

    #[test]
    fn decimal_superscripts_keep_their_source_and_their_script_size() {
        for (src, tag) in [
            (r"$\frac{x^{-0.50}}{1}$", "rm-frac-power"),
            (r"$\frac{1}{a_{0.50}}$", "rm-frac-index"),
            (r"$\frac{\sigma_i^{0.50}}{y}$", "rm-frac-pair"),
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains(tag) && html.contains(r#"width="2.50004em"><mn>0.50</mn>"#),
                "{src} {html}"
            );
        }
    }

    #[test]
    fn signed_and_long_labels_require_complete_numeric_tokens() {
        for src in [
            r"$\frac{x^{-1}}{x^{123}}$",
            r"$\frac{1}{\sqrt{x^{123}}}$",
            r"$\left|\frac{x^{123}}{y}\right|$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("rm-frac-power") && html.contains("<mn>123</mn>"),
                "{src} {html}"
            );
        }
        for data in [
            "",
            ".",
            "1.",
            ".1",
            "1.2.3",
            "1x",
            "-1",
            "3 4",
            "1<mi>i</mi>",
        ] {
            let input = format!(r#"<mrow><mo lspace="0" rspace="0">−</mo><mn>{data}</mn></mrow>"#);
            assert!(super::Label::read(&input).is_none(), "{input}");
        }
    }

    #[test]
    fn unary_signs_precede_both_factors_and_binary_signs_stay_between_them() {
        for (term, order) in [
            ("-2x", ["<mo ", "<mn>2", "<mi>x"]),
            ("2-x", ["<mn>2", "<mo ", "<mi>x"]),
            (r"+i\theta", ["<mo ", "<mi>i", "<mi>θ"]),
        ] {
            let src = format!(r"$\frac{{e^{{{term}}}}}1$");
            let html = &render(&src, true)[0].html;
            assert!(html.contains("rm-frac-power"), "{html}");
            let mut rest = html.as_str();
            for token in order {
                rest = rest.split_once(token).unwrap_or_else(|| panic!("{html}")).1;
            }
        }
    }

    #[test]
    fn leave_nested_labels_longer_rows_and_manual_spacing_untouched() {
        for src in [
            r"$\frac{x_{i\!j}}1$",
            r"$\frac{x_{ijk}}1$",
            r"$\frac{x_{-ijk}}1$",
            r"$\frac{x_{-i+j}}1$",
            r"$\frac{x_{-i\,j}}1$",
            r"$\frac{x_{i_j}}1$",
            r"$\frac{x_{i\cdot j}}1$",
            r"$\frac{x_{i+\!12}}1$",
            r"$\frac{x_{1\,23}}1$",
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
