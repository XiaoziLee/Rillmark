//! Scripts in a text fraction use 5pt type. Preserve the source digits
//! as one MathML number, even for signed powers and offsets like n-012.
use super::super::variable::UPRIGHT;
use super::Glyph;
use std::fmt::Write;

#[derive(Clone, Copy)]
enum Item<'a> {
    Single(Glyph),
    Number(&'a str, f32),
    Sign(char),
    Comma,
    Fence(char),
    Prime(char, u8),
}

const COMMA: &str = r#"<mo rspace="0">,</mo>"#;

impl<'a> Item<'a> {
    fn read(src: &'a str) -> Option<(Self, &'a str)> {
        if let Some(rest) = src.strip_prefix(r#"<mo stretchy="false">"#) {
            let c = rest.chars().next().filter(|c| "()[]".contains(*c))?;
            return Some((Self::Fence(c), rest[1..].strip_prefix("</mo>")?));
        }
        if let Some(rest) = src.strip_prefix("<mo>") {
            let (op, tail) = rest.split_once("</mo>")?;
            let n = match op {
                "′" => 1,
                "″" => 2,
                "‴" => 3,
                "⁗" => 4,
                _ => return None,
            };
            return Some((Self::Prime(op.chars().next()?, n), tail));
        }
        if let Some(rest) = src.strip_prefix(COMMA) {
            return Some((Self::Comma, rest));
        }
        if let Some((mut glyph, rest)) = Glyph::read(src) {
            // cmmi5.tfm KRN O 73. A comma is tight against some
            // italic letters. Move the entire remaining row with it.
            if rest.starts_with(COMMA) {
                glyph.width -= match glyph.symbol {
                    'V' | 'W' | 'Y' => 1.04168,
                    'F' | 'J' | 'P' | 'U' => 0.69446,
                    c if "fjrCHKMNSTXZδνστ".contains(c) => 0.34723,
                    _ => 0.,
                };
            }
            return Some((Self::Single(glyph), rest));
        }
        if let Some(op) = src.strip_prefix(r#"<mo lspace="0" rspace="0">"#) {
            let sign = op.chars().next().filter(|c| matches!(c, '+' | '−'))?;
            return Some((
                Self::Sign(sign),
                op[sign.len_utf8()..].strip_prefix("</mo>")?,
            ));
        }
        let (text, rest) = src.strip_prefix("<mn>")?.split_once("</mn>")?;
        let width = super::numeral_width(text, super::deep(b'0').0, 2.29169)?;
        Some((Self::Number(text, width), rest))
    }

    fn size(self) -> (f32, f32, f32) {
        match self {
            Self::Single(g) => (g.width, g.height, g.depth),
            // cmr5, fixed fences in derivative orders and indexed families.
            Self::Fence(c) => (
                if matches!(c, '(' | ')') {
                    2.70836
                } else {
                    2.01392
                },
                3.75,
                1.25,
            ),
            Self::Comma => (2.29169, 0.61111, 0.97221),
            // One cmsy5 mark per derivative, even when math-core
            // combines the source apostrophes into a single operator.
            Self::Prime(_, n) => (2.20488 * f32::from(n), 2.77779, 0.),
            // No binary glue in scriptscriptstyle. The minus is wider.
            Self::Sign(c) => (if c == '+' { 5.13898 } else { 5.41673 }, 3.33336, 0.83336),
            Self::Number(_, width) => (width, super::deep(b'0').1, 0.),
        }
    }

    fn write(self, out: &mut String) {
        let width = self.size().0 / 5.;
        if let Self::Prime(mark, _) = self {
            write!(out, r#"<mpadded class="rm-frac-prime" aria-label="{mark}" width="{width:.5}em" height=".55556em" depth="0" voffset="-.61em">"#).unwrap();
        } else {
            write!(out, r#"<mpadded width="{width:.5}em">"#).unwrap();
        }
        match self {
            Self::Single(g) => g.write(out),
            Self::Fence(c) => write!(
                out,
                r#"<mo stretchy="false" lspace="0" rspace="0">{c}</mo>"#
            )
            .unwrap(),
            Self::Comma => out.push_str(r#"<mo lspace="0" rspace="0">,</mo>"#),
            // The combined Latin Modern glyph is too tightly spaced at
            // 5pt. Preserve its accessible name and place each stroke at
            // the cmsy5 advance without stretching the stroke itself.
            Self::Prime(_, count) => {
                for _ in 0..count {
                    out.push_str(
                        r#"<mpadded width=".440976em"><mo lspace="0" rspace="0">′</mo></mpadded>"#,
                    );
                }
            }
            Self::Sign(c) => write!(out, r#"<mo lspace="0" rspace="0">{c}</mo>"#).unwrap(),
            Self::Number(s, _) => write!(out, "<mn>{s}</mn>").unwrap(),
        }
        out.push_str("</mpadded>");
    }
}

// Keep the measured row as a slice of the original MathML. This avoids
// copying an array of glyphs into every factor of a paired script.
#[derive(Clone, Copy)]
enum Content<'a> {
    Atom(Item<'a>),
    Row(&'a str),
}

#[derive(Clone, Copy)]
pub(super) struct Label<'a> {
    content: Content<'a>,
    size: (f32, f32, f32),
}

impl<'a> Label<'a> {
    pub(super) fn read(input: &'a str) -> Option<(Self, &'a str)> {
        let Some(row) = input
            .strip_prefix("<mrow>")
            .filter(|_| !input.starts_with(UPRIGHT))
        else {
            let (item, rest) = Item::read(input)?;
            if matches!(item, Item::Sign(_) | Item::Comma | Item::Fence(_)) {
                return None;
            }
            return Some((
                Self {
                    content: Content::Atom(item),
                    size: item.size(),
                },
                rest,
            ));
        };
        // Each comma-separated component may have a prefix or infix
        // sign. Keep the total factor limit across the entire index.
        let mut rest = row;
        let mut factors = 0;
        let mut closer = None;
        let mut closed = false;
        let mut signed = false;
        let mut complete = false;
        let (mut width, mut height, mut depth) = (0., 0_f32, 0_f32);
        while !rest.starts_with("</mrow>") {
            let (item, next) = Item::read(rest)?;
            match item {
                // Only one matching pair around the entire label. Leave
                // nested, stretchy or incomplete groups to native MathML.
                Item::Fence(c @ ('(' | '[')) if rest.len() == row.len() => {
                    closer = Some(if c == '(' { ')' } else { ']' });
                }
                Item::Fence(c) if closer == Some(c) && complete && next.starts_with("</mrow>") => {
                    closed = true;
                }
                Item::Fence(_) => return None,
                Item::Comma if complete => {
                    signed = false;
                    complete = false;
                }
                Item::Sign(_) if !signed => {
                    signed = true;
                    complete = false;
                }
                Item::Comma | Item::Sign(_) => return None,
                _ => {
                    factors += 1;
                    if factors > 8 {
                        return None;
                    }
                    complete = true;
                }
            }
            let (w, h, d) = item.size();
            width += w;
            height = height.max(h);
            depth = depth.max(d);
            rest = next;
        }
        if !complete || closer.is_some() != closed || factors == 1 && !signed && !closed {
            return None;
        }
        let content = Content::Row(&row[..row.len() - rest.len()]);
        Some((
            Self {
                content,
                size: (width, height, depth),
            },
            rest.strip_prefix("</mrow>")?,
        ))
    }

    pub(super) fn width(self) -> f32 {
        self.size.0
    }

    pub(super) fn height(self) -> f32 {
        self.size.1
    }

    pub(super) fn depth(self) -> f32 {
        self.size.2
    }

    // The bottom of a raised label clears a quarter x-height.
    // Fixed parentheses are deep enough to change a cramped exponent.
    pub(super) fn raising(self, cramped: bool) -> (f32, &'static str) {
        if !cramped {
            (3.01779, ".09536")
        } else if self.depth() >= 1.25 {
            (2.00346, "-.003908")
        } else {
            (1.99998, "-.0046")
        }
    }

    // TeX takes max(sub1, ht(script)-0.8*xheight) with sub1=1pt and
    // xheight=3.01389pt. A tall k therefore drops 1.06111pt. Latin
    // Modern's .247em at 7pt already drops 1.729pt, so move the 5pt
    // script upward by (1.729 - desired_drop)/5 em.
    pub(super) fn lowering(self) -> (f32, &'static str) {
        let height = self.height();
        if height == 3.75 {
            (1.33890, ".07802")
        } else if height > 3.45 {
            (1.06111, ".133578")
        } else if height > 3.41 {
            (1.00557, ".144686")
        } else {
            (1., ".1458")
        }
    }

    pub(super) fn write(self, out: &mut String) {
        match self.content {
            Content::Atom(Item::Single(g)) => g.write(out),
            Content::Atom(item) => item.write(out),
            Content::Row(mut rest) => {
                out.push_str("<mrow>");
                while !rest.is_empty() {
                    let (item, next) = Item::read(rest).expect("validated script row");
                    item.write(out);
                    rest = next;
                }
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
            ("i,j", 8.19539, 1.97221),
            ("i,j,k", 14.01141, 2.03332),
            ("j,r,f", 14.66536, 2.03332),
            ("V,W,Y", 20.80232, 1.97778),
            ("P,J,F", 17.98453, 1.97778),
            (r"\delta,\nu,\tau", 15.22234, 2.03332),
            (r"\alpha,\beta", 11.06839, 2.03332),
            ("10,001", 19.30585, 1.97221),
            ("i+1,j-1", 25.55676, 1.97221),
            ("i,-2j", 17.01495, 1.97221),
            ("ik", 6.53941, 1.06111),
            ("ijk", 9.77527, 2.03332),
            ("-ijk", 15.192, 2.03332),
            ("abcd", 13.98447, 1.06111),
            ("2n+1", 16.34863, 1.83336),
            ("ij+1", 14.44551, 1.97221),
            (r"-i\omega t", 15.51404, 1.83336),
            (r"-2\pi i t", 18.64084, 1.83336),
            (r"-i\theta j", 14.87949, 2.03332),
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
            if index.bytes().all(|c| c.is_ascii_digit() || c == b'.') {
                assert!(html.contains(&format!("<mn>{index}</mn>")), "{html}");
            }
        }
    }

    #[test]
    fn product_labels_work_inside_existing_pairs_groups_and_roots() {
        for (src, expected) in [
            (r"$\frac{x_{ijk}}{y_j}$", "rm-frac-index"),
            (r"$\frac{x_{ijk}^2}{y_j}$", "rm-frac-pair"),
            (r"$\frac{|x|_{abcd}}{2}$", "rm-frac-abs"),
            (r"$\frac{|x|_{ijk}^2}{2}$", "rm-frac-pair"),
            (r"$\frac{1}{\sqrt{x^2+y_{ijk}^2}}$", "rm-script-root"),
            (r"$\frac{1+\sqrt{x^2+y^{n+2k}}}{2a}$", "rm-script-root"),
        ] {
            let html = &render(src, true)[0].html;
            assert!(html.contains(expected), "{src} {html}");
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
    fn ordered_derivatives_use_the_five_point_fence_box_and_two_script_baselines() {
        // TeX Live 2026, 10pt article, \showbox0 of the measured fractions.
        for (left, right, width) in [('(', ')', 9.82071), ('[', ']', 8.43182)] {
            let input = format!(
                r#"<mrow><mo stretchy="false">{left}</mo><mi>n</mi><mo stretchy="false">{right}</mo></mrow></msup>"#
            );
            let (label, tail) = super::Label::read(&input).unwrap();
            assert_eq!(tail, "</msup>");
            assert!((label.width() - width).abs() < 0.0001);
            assert_eq!((label.height(), label.depth()), (3.75, 1.25));
            assert_eq!(label.lowering().0, 1.33890);
            assert_eq!(label.raising(false).0, 3.01779);
            assert_eq!(label.raising(true).0, 2.00346);
        }
        let html = &render(r"$\frac{f^{(n)}(x)}{a_{[i,j]}^{(k-1)}}$", true)[0].html;
        assert!(
            html.contains("rm-frac-power") && html.contains("rm-frac-pair"),
            "{html}"
        );
        assert_eq!(html.matches(r#"width="0.54167em""#).count(), 4, "{html}");
        assert_eq!(html.matches(r#"width="0.40278em""#).count(), 2, "{html}");
        let den = &render(r"$\frac{x_{(i)}}{x^{(n)}}$", true)[0].html;
        assert!(
            den.contains(".07802em") && den.contains("-.003908em"),
            "{den}"
        );
    }

    #[test]
    fn only_complete_fixed_fences_surrounding_one_index_are_measured() {
        for order in [
            "(",
            ")",
            "()",
            "(i",
            "i)",
            "(i]",
            "([i])",
            "(i)j",
            "i(j)",
            "(i,)",
            "[x+]",
            r"\left(x\right)",
            r"(n\,k)",
            "(abcdefghi)",
        ] {
            let src = format!(r"$\frac{{f^{{{order}}}}}{{1}}$");
            let html = &render(&src, true)[0].html;
            assert!(
                html.contains("<msup>") && !html.contains("rm-frac-power"),
                "{order} {html}"
            );
        }
    }

    #[test]
    fn derivative_names_and_apostrophes_share_the_scriptscript_metrics() {
        for (i, mark) in ['′', '″', '‴', '⁗'].into_iter().enumerate() {
            let input = format!("<mo>{mark}</mo></msup>");
            let (label, tail) = super::Label::read(&input).unwrap();
            assert_eq!(tail, "</msup>");
            assert!((label.width() - 2.20488 * (i + 1) as f32).abs() < 0.0001);
            assert_eq!((label.height(), label.depth()), (2.77779, 0.));
            let source = format!(r"$\frac{{f{}_i}}{{n}}$", "'".repeat(i + 1));
            let html = &render(&source, true)[0].html;
            assert_eq!(html.matches("rm-frac-prime").count(), 1, "{html}");
            assert_eq!(html.matches(">′</mo>").count(), i + 1, "{html}");
            assert!(
                html.contains("rm-frac-pair") && html.contains(mark),
                "{html}"
            );
        }
        let html = &render(r"$\frac{x^{\prime\prime}}{\sqrt{x^\prime}}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-prime").count(), 3, "{html}");
        assert!(super::Label::read("<mo>′+</mo>").is_none());
        assert!(super::Label::read("<mo>′").is_none());
        assert!(super::Label::read("<mo>′′</mo>").is_none());
    }

    #[test]
    fn leave_nested_labels_unbounded_rows_and_manual_spacing_untouched() {
        for src in [
            r"$\frac{x_{,j}}1$",
            r"$\frac{x_{i,,j}}1$",
            r"$\frac{x_{i,}}1$",
            r"$\frac{x_{i+,j}}1$",
            r"$\frac{x_{i,j-}}1$",
            r"$\frac{x_{i,j,k,l,m,n,o,p,q}}1$",
            r"$\frac{x_{i\!j}}1$",
            r"$\frac{x_{abcdefghi}}1$",
            r"$\frac{x_{-abcdefghi}}1$",
            r"$\frac{x_{-i+j}}1$",
            r"$\frac{x_{ijk-}}1$",
            r"$\frac{x_{--ijk}}1$",
            r"$\frac{x_{i+j+k}}1$",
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
