//! TeX first tries cmsy7 in a text fraction. A descending letter under
//! a power can require cmsy10, and a pair of compound scripts may need
//! cmex7. The enclosed expression keeps its cramped script size.
use super::factor::Series;
use std::fmt::Write;

#[derive(Clone, Copy, PartialEq)]
enum Radical {
    Script,
    Text,
    Extended,
}

pub(super) struct Root<'a> {
    arg: Series<'a>,
    sign: (f32, f32, f32),
    variant: Radical,
}

impl<'a> Root<'a> {
    pub(super) fn read(s: &'a str) -> Option<(Self, &'a str)> {
        let (arg, tail) = Series::radicand(s.strip_prefix("<msqrt>")?)?;
        let rest = tail.strip_prefix("</msqrt>")?;
        let (advance, h, d) = arg.root_metrics()?;
        // The requested clearance uses the 7pt rule even when TeX
        // chooses the next sign. The bar then inherits that sign's
        // thickness and half the unused depth goes above the argument.
        let gap = 1.25 * 0.33998;
        let needed = h + d + gap + 0.33998;
        let (variant, size, width, rule) = if needed <= 7. {
            (Radical::Script, 7., 6.56947, 0.33998)
        } else if needed <= 10. {
            (Radical::Text, 10., 8.33336, 0.39998)
        } else {
            // TeX Live 2026, \showbox0 for \scriptstyle\sqrt{x_{i-1}^{n+1}}:
            // OMX/cmex/m/n/7 q, (0.33998+12.26013) x 7.86115.
            (Radical::Extended, 12.60011, 7.86115, 0.33998)
        };
        let extra = (size - h - d - rule - gap) / 2.;
        if extra < 0. {
            return None;
        }
        let above = h + 2. * rule + gap + extra;
        let sign = (width + advance, above, size + rule - above);
        Some((Self { arg, sign, variant }, rest))
    }

    pub(super) fn advance(&self) -> f32 {
        self.sign.0
    }

    pub(super) fn write(&self, out: &mut String) {
        let (w, h, d) = self.sign;
        let (w, h, d) = (w / 7., h / 7., d / 7.);
        if self.variant == Radical::Extended {
            // Select the stretched 7pt radical without rescaling the
            // scripts. Account for LM Math's .129em headroom only once.
            let inner = h - 0.129;
            let depth = d - 0.11;
            write!(out,r#"<mpadded class="rm-script-root" width="{w:.5}em" height="{h:.5}em" depth="{d:.5}em"><msqrt><mpadded height="{inner:.5}em" depth="{depth:.5}em">"#).unwrap();
            self.arg.write(true, out);
            out.push_str("</mpadded></msqrt></mpadded>");
            return;
        }
        if self.variant == Radical::Text {
            // The outer box is in 7pt units. Inside the enlarged sign the
            // shift back to the text baseline is measured in 10pt units.
            let shift = h - 0.869 / 0.7;
            let reverse = -0.7 * shift;
            write!(out,r#"<mpadded class="rm-script-root" width="{w:.5}em" height="{h:.5}em" depth="{d:.5}em" voffset="{shift:.5}em"><msqrt scriptlevel="0"><mpadded height=".74em" depth=".135em" voffset="{reverse:.5}em"><mrow scriptlevel="1">"#).unwrap();
            self.arg.write(true, out);
            out.push_str("</mrow></mpadded></msqrt></mpadded>");
            return;
        }
        // The visible .833em sign sits in the centre of a .9385em
        // advance. Offer the same .875em box to the sign for every
        // letter; otherwise Gecko can shorten it above a descender.
        // Latin Modern contributes .129em above the box. Cancel the
        // shift inside the root to keep the content on its baseline.
        let shift = h - 0.74 - 0.129;
        let reverse = -shift;
        write!(out,r#"<mpadded class="rm-script-root" width="{w:.5}em" height="{h:.5}em" depth="{d:.5}em" lspace=".05275em" voffset="{shift:.5}em"><msqrt><mpadded height=".74em" depth=".135em" voffset="{reverse:.5}em">"#).unwrap();
        self.arg.write(true, out);
        out.push_str("</mpadded></msqrt></mpadded>");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::render;
    #[test]
    fn script_roots_match_cmsy_seven_and_cover_descenders() {
        // TeX Live, article 10pt, trace the vbox inside \frac.
        for (src, w, h, d) in [
            ("<mn>2</mn>", 10.5556, 6.47801, 0.86195),
            ("<mi>x</mi>", 11.1042, 5.72940, 1.61057),
            ("<mi>y</mi>", 10.87622, 5.04884, 2.29112),
            ("<mi>f</mi>", 11.25356, 5.97246, 1.36751),
        ] {
            let input = format!("<msqrt>{src}</msqrt>");
            let (actual, _) = Root::read(&input).unwrap();
            let (aw, ah, ad) = actual.sign;
            assert!(
                (aw - w).abs() < 0.001 && (ah - h).abs() < 0.001 && (ad - d).abs() < 0.001,
                "{src} {aw} {ah} {ad}"
            );
        }
    }

    #[test]
    fn compound_scripts_use_the_extended_script_radical() {
        let sign = r#"<mo lspace="0" rspace="0">−</mo>"#;
        let s = format!(
            "<msqrt><msubsup><mi>σ</mi><mrow><mi>n</mi>{sign}<mn>1</mn></mrow><mrow>{sign}<mn>1</mn></mrow></msubsup></msqrt>"
        );
        let (root, end) = Root::read(&s).unwrap();
        assert!(end.is_empty() && root.variant == Radical::Extended);
        let (w, h, d) = root.sign;
        assert!(
            (w - 26.21864).abs() < 0.001
                && (h - 8.75366).abs() < 0.001
                && (d - 4.18643).abs() < 0.001,
            "{w} {h} {d}"
        );
    }

    #[test]
    fn operators_set_the_clearance_of_a_cramped_radicand() {
        // pdfTeX, \scriptstyle\sqrt{x <op> z}. The slash alone needs
        // cmsy10, while the point operators are shallower than a plus.
        for (op, w, h, d) in [
            ('×', 21.4619, 5.97246, 1.36751),
            ('±', 21.4619, 5.97246, 1.36751),
            ('∓', 21.4619, 5.97246, 1.36751),
            ('÷', 21.4619, 5.97246, 1.36751),
            ('⋅', 17.58688, 5.85092, 1.48904),
            ('∗', 19.30911, 5.85092, 1.48904),
            ('∘', 19.30911, 5.85092, 1.48904),
            ('/', 21.073, 7.56245, 2.83751),
        ] {
            let src = format!(
                r#"<msqrt><mrow><mi>x</mi><mo lspace="0" rspace="0">{op}</mo><mi>z</mi></mrow></msqrt>"#
            );
            let root = Root::read(&src).unwrap().0;
            let (aw, ah, ad) = root.sign;
            assert_eq!(root.variant == Radical::Text, op == '/');
            assert!(
                (aw - w).abs() < 0.001 && (ah - h).abs() < 0.001 && (ad - d).abs() < 0.001,
                "{op} {aw} {ah} {ad}"
            );
        }
        let html = &render(r"$\frac{\sqrt{x\cdot z}}{\sqrt{x/z}}$", true)[0].html;
        assert_eq!(html.matches("rm-script-root").count(), 2, "{html}");
        assert_eq!(html.matches(r#"<msqrt scriptlevel="0">"#).count(), 1);
        let unsupported = &render(r"$\frac{\sqrt{x\cdot z}}{\sqrt{a=b}}$", true)[0].html;
        assert!(!unsupported.contains("rm-script-root"), "{unsupported}");
    }

    #[test]
    fn scripted_greek_descenders_change_the_size_of_the_radical() {
        // pdfTeX scriptstyle. A beta under the square requires cmsy10,
        // while the same exponent on a sigma fits the 7pt radical.
        for (src, w, h, d, tall) in [
            ("<mi>α</mi>", 11.76823, 5.72940, 1.61057, false),
            (
                "<mrow><mn>2</mn><mi>π</mi></mrow>",
                15.48308,
                6.47801,
                0.86195,
                false,
            ),
            (
                "<msup><mi>σ</mi><mn>2</mn></msup>",
                15.3574,
                6.83356,
                0.50641,
                false,
            ),
            (
                r#"<mrow><msup><mi>α</mi><mn>2</mn></msup><mo lspace="0" rspace="0">+</mo><msup><mi>β</mi><mn>2</mn></msup></mrow>"#,
                32.37083,
                7.743,
                2.65697,
                true,
            ),
        ] {
            let input = format!("<msqrt>{src}</msqrt>");
            let (root, _) = Root::read(&input).unwrap();
            let (aw, ah, ad) = root.sign;
            assert_eq!(root.variant == Radical::Text, tall);
            assert!(
                (aw - w).abs() < 0.001 && (ah - h).abs() < 0.001 && (ad - d).abs() < 0.001,
                "{src} {aw} {ah} {ad}"
            );
        }
        let html = &render(r"$\frac{\sqrt{\alpha^2+\beta^2}}{\sqrt{2\pi}}$", true)[0].html;
        assert_eq!(html.matches("rm-script-root").count(), 2, "{html}");
        assert_eq!(html.matches("rm-frac-power").count(), 2);
        assert!(Root::read("<msqrt><mi>αβ</mi></msqrt>").is_none());
    }

    #[test]
    fn a_group_inside_a_radical_keeps_the_closing_script() {
        let fixed =
            r#"<mo stretchy="false">(</mo><mi>x</mi><mo lspace="0" rspace="0">+</mo><mi>y</mi>"#;
        let close = r#"<mo stretchy="false">)</mo>"#;
        let src = format!(
            "<msqrt><mrow>{fixed}<msubsup>{close}<mi>i</mi><mn>2</mn></msubsup></mrow></msqrt>"
        );
        let root = Root::read(&src).unwrap().0;
        let (w, h, d) = root.sign;
        assert!(root.variant == Radical::Text);
        assert!(
            (w - 33.46661).abs() < 0.001
                && (h - 7.48853).abs() < 0.001
                && (d - 2.91144).abs() < 0.001,
            "{w} {h} {d}"
        );
        let html = &render(r"$\frac{\sqrt{(x-a)^2+(y-b)^2}}{\sqrt{p(1-p)}}$", true)[0].html;
        assert_eq!(html.matches("rm-script-root").count(), 2, "{html}");
        assert_eq!(html.matches("rm-frac-parens").count(), 3);
        assert_eq!(html.matches("rm-frac-power").count(), 2);
        for bad in [r"\sqrt{(x]}", r"\sqrt{((((x))))}", r"\sqrt{(a=b)}"] {
            let src = format!(r"$\frac{{1}}{{{bad}}}$");
            assert!(!render(&src, true)[0].html.contains("rm-script-root"));
        }
    }

    #[test]
    fn factorials_lift_a_radical_bar_without_changing_its_rule() {
        for (n, width) in [(1, 13.77670), (2, 16.04060)] {
            let suffix = r#"<mo form="postfix">!</mo>"#.repeat(n);
            let src = format!("<msqrt><mrow><mi>n</mi>{suffix}</mrow></msqrt>");
            let root = Root::read(&src).unwrap().0;
            let (w, h, d) = root.sign;
            assert!(root.variant == Radical::Script);
            assert!(
                (width - w).abs() < 0.001
                    && (h - 6.653).abs() < 0.001
                    && (d - 0.68697).abs() < 0.001
            );
        }
        let html = &render(r"$\frac{\sqrt{n!}}{\sqrt{k!(n-k)!}}$", true)[0].html;
        assert_eq!(html.matches("rm-script-root").count(), 2, "{html}");
        assert_eq!(html.matches(">!</mo>").count(), 3);
        let invalid = &render(r"$\frac{\sqrt{!n}}{\sqrt{k!}}$", true)[0].html;
        assert!(!invalid.contains("rm-script-root"));
    }

    #[test]
    fn greek_subscripts_and_pairs_choose_the_sign_by_cramped_ink() {
        for (atom, width, height, depth, tall) in [
            (
                "<msub><mi>σ</mi><mi>i</mi></msub>",
                14.37126,
                5.2294,
                2.11057,
                false,
            ),
            (
                "<msub><mi>τ</mi><mi>j</mi></msub>",
                13.9932,
                4.74329,
                2.59668,
                false,
            ),
            (
                "<msubsup><mi>σ</mi><mi>i</mi><mn>2</mn></msubsup>",
                17.12129,
                7.48853,
                2.91144,
                true,
            ),
            (
                "<msubsup><mi>τ</mi><mi>j</mi><mn>2</mn></msubsup>",
                16.7331,
                7.00243,
                3.39754,
                true,
            ),
        ] {
            let src = format!("<msqrt>{atom}</msqrt>tail");
            let (root, rest) = Root::read(&src).unwrap();
            assert_eq!(rest, "tail");
            assert_eq!(root.variant == Radical::Text, tall);
            let (w, h, d) = root.sign;
            assert!(
                (w - width).abs() < 0.001
                    && (h - height).abs() < 0.001
                    && (d - depth).abs() < 0.001,
                "{atom} {w} {h} {d}"
            );
        }
        let html = &render(
            r"$\frac{\sqrt{\sigma_i^2+\tau_i^2}}{\sqrt{\Delta_n}}$",
            true,
        )[0]
        .html;
        assert_eq!(html.matches("rm-frac-pair").count(), 2, "{html}");
        assert_eq!(html.matches("rm-frac-index").count(), 1, "{html}");
        assert_eq!(html.matches("rm-script-root").count(), 2, "{html}");
    }

    #[test]
    fn thin_spaces_widen_a_number_without_lowering_the_radical_bar() {
        // \scriptstyle\sqrt{10\,000} and \sqrt{1\,000+x} in pdfTeX.
        let space = r#"<mspace width="0.16666667em"/>"#;
        for (first, tail, w, h, d) in [
            ("10", "", 27.86586, 6.47801, 0.86195),
            (
                "1",
                r#"<mo lspace="0" rspace="0">+</mo><mi>x</mi>"#,
                34.55338,
                6.06134,
                1.27863,
            ),
        ] {
            let src =
                format!("<msqrt><mrow><mn>{first}</mn>{space}<mn>000</mn>{tail}</mrow></msqrt>");
            let (width, above, below) = Root::read(&src).unwrap().0.sign;
            assert!(
                (w - width).abs() < 0.001 && (h - above).abs() < 0.001 && (d - below).abs() < 0.001
            );
        }
    }

    #[test]
    fn inline_roots_share_the_fraction_parser_and_keep_one_cramped_script() {
        let h = &render(r"$\frac{-b\pm\sqrt{b^2-4ac}}{2a}$", true)[0].html;
        assert_eq!(h.matches("rm-script-root").count(), 1, "{h}");
        assert!(h.contains(r#"height="0.91670em""#));
        assert_eq!(h.matches(r#"voffset="-.0046em""#).count(), 1);
        assert!(h.contains("rm-frac-product") && h.contains("rm-frac-series"));
        assert!(h.find('±').unwrap() < h.find("<msqrt>").unwrap());
        assert!(h.contains("<mn>4</mn>") && h.contains("<mi>c</mi>"));

        for (tex, expected) in [
            (r"$\frac{dy}{\sqrt{dx}}$", "rm-frac-product"),
            (r"$\frac{x_i}{\sqrt{2}}$", "rm-frac-index"),
            (r"$\frac{x_i}{\sqrt{a}}$", "rm-frac-index"),
            (r"$\frac{\sqrt{x}}{1+y}$", "<mi>y</mi>"),
            (r"$\frac{1}{\sqrt{1+x+2}}$", "<mn>2</mn>"),
            (r"$\frac{1}{\sqrt{1+0.5x}}$", "<mn>0.5</mn>"),
        ] {
            let h = &render(tex, true)[0].html;
            assert!(
                h.contains("rm-script-root") && h.contains(expected),
                "{tex} {h}"
            );
        }
        let h = &render(r"$\frac{\sqrt{2}-\sqrt{3}}{\sqrt{2}+\sqrt{3}}$", true)[0].html;
        assert_eq!(h.matches("rm-script-root").count(), 4);
    }

    #[test]
    fn a_tall_script_radical_changes_the_sign_only() {
        // TeX Live 2026, article 10pt. The box for sqrt(x²+y²) has
        // dimensions 31.11942 x (7.743 + 2.65697) inside the fraction.
        let src = r#"<msqrt><mrow><msup><mi>x</mi><mn>2</mn></msup><mo lspace="0" rspace="0">+</mo><msup><mi>y</mi><mn>2</mn></msup></mrow></msqrt>"#;
        let root = Root::read(src).unwrap().0;
        let (w, h, d) = root.sign;
        assert!(
            root.variant == Radical::Text && (w - 31.11942).abs() < 0.001,
            "{w}"
        );
        assert!(
            (h - 7.743).abs() < 0.001 && (d - 2.65697).abs() < 0.001,
            "{h} {d}"
        );
        let html = &render(r"$\frac{\sqrt{x^2+y^2}}{\sqrt{x^2+1}}$", true)[0].html;
        assert_eq!(html.matches("rm-script-root").count(), 2, "{html}");
        assert_eq!(html.matches(r#"<msqrt scriptlevel="0">"#).count(), 1);
        assert_eq!(html.matches(r#"voffset="-.0046em""#).count(), 3);
    }

    #[test]
    fn labels_choose_the_sign_from_the_whole_cramped_box() {
        // pdfTeX, \scriptstyle\sqrt{x_i}, \sqrt{x_i^2}, \sqrt{x_1^2}
        // and \sqrt{x^n}. The lower script changes both sign and clearance.
        for (arg, width, above, below) in [
            (
                "<msub><mi>x</mi><mi>i</mi></msub>",
                14.27205,
                5.2294,
                2.11057,
            ),
            (
                "<msubsup><mi>x</mi><mi>i</mi><mn>2</mn></msubsup>",
                16.77092,
                7.48853,
                2.91144,
            ),
            (
                "<msubsup><mi>x</mi><mn>1</mn><mn>2</mn></msubsup>",
                16.77092,
                7.5436,
                2.85637,
            ),
            (
                "<msup><mi>x</mi><mi>n</mi></msup>",
                16.0082,
                6.29883,
                1.04114,
            ),
        ] {
            let src = format!("<msqrt>{arg}</msqrt>");
            let root = Root::read(&src).unwrap().0;
            let (w, h, d) = root.sign;
            assert_eq!(root.variant == Radical::Text, above + below > 8.);
            assert!(
                (w - width).abs() < 0.001 && (h - above).abs() < 0.001 && (d - below).abs() < 0.001,
                "{arg} {w} {h} {d}"
            );
        }
        let html = &render(r"$\frac{\sqrt{x_i^2+y_i^2}}{\sqrt{x_1+x_2}}$", true)[0].html;
        assert_eq!(html.matches("rm-script-root").count(), 2, "{html}");
        assert_eq!(html.matches("<msubsup>").count(), 2);
        assert_eq!(html.matches("<msub>").count(), 2);
    }

    #[test]
    fn mixed_roots_do_not_partially_style_unsupported_arguments() {
        for tex in [
            r"$\frac{1+\sqrt{x^2+y^{n+2k+1}}}{2a}$",
            r"$\frac{a-\sqrt{x+\sqrt{y}}}{2a}$",
            r"$\frac{-b+\sqrt{b^2-4a\,c}}{2a}$",
            r"$\frac{a+\sqrt{x}}{2\,b}$",
            r"$\frac{x_i}{\sqrt[3]{2}}$",
        ] {
            let h = &render(tex, true)[0].html;
            assert!(
                h.contains("<math") && !h.contains("rm-script-root"),
                "{tex} {h}"
            );
            assert!(!h.contains("rm-frac-series") && !h.contains("rm-frac-product"));
        }
    }

    #[test]
    fn binomial_radicands_use_cramped_powers_in_both_arguments() {
        let html = &render(r"$\frac{\sqrt{1+x^2}}{\sqrt{1-x^2}}$", true)[0].html;
        assert_eq!(html.matches("rm-script-root").count(), 2, "{html}");
        assert_eq!(html.matches("rm-frac-power").count(), 2);
        assert_eq!(html.matches(r#"voffset="-.0046em""#).count(), 2);
        // 6.41689pt is the traced radical vbox height. The sign has
        // a different advance for plus and minus in the radicand.
        assert_eq!(html.matches(r#"height="0.91670em""#).count(), 2, "{html}");
        for src in [
            r"$\frac{1}{\sqrt{x^2+y_{ij_k}^2}}$",
            r"$\frac{1}{\sqrt{x_{i_j}}}$",
            r"$\frac{1}{\sqrt{x^{n^2}}}$",
            r"$\frac{1}{\sqrt{1+x+2+3+4+5+6+7+8}}$",
            r"$\frac{1}{\sqrt{x^{1\,23}}}$",
        ] {
            let raw = &render(src, true)[0].html;
            assert!(
                raw.contains("<msqrt>") && !raw.contains("rm-script-root"),
                "{src} {raw}"
            );
        }
    }

    #[test]
    fn adjacent_and_paired_surd_arguments_are_processed_once() {
        let html = &render(
            r"$\frac{\sqrt{x}}{\sqrt{y}}+\tfrac{1}{\sqrt{2}}+\sqrt{n}$",
            true,
        )[0]
        .html;
        assert_eq!(html.matches("rm-script-root").count(), 3, "{html}");
        assert_eq!(html.matches("rm-short-root").count(), 1, "{html}");
        assert_eq!(html.matches("<msqrt>").count(), 4, "{html}");
        for src in [
            r"$$\frac{1}{\sqrt{2}}$$",
            r"$\dfrac{1}{\sqrt{2}}$",
            r"$\frac{x_{i_j}}{\sqrt{a}}$",
            r"$\frac{\sqrt{x}}{1+\,y}$",
            r"$\frac{1}{\sqrt{\alpha_{i_j}}}$",
            r"$\frac{\sqrt{\frac{1}{2}}}{2}$",
            r"$\frac{1}{\sqrt[3]{2}}$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-script-root"),
                "{src} {html}"
            );
        }
    }
}
