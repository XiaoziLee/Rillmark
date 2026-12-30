//! A text-style radical around a fraction. TeX splits excess radical
//! height above and below the radicand. MathML leaves it all below.
//! Keep native stretching, adjusting only the box inside the radical.
use super::{Argument, atom};
use std::fmt::Write;

// A single digit beside the fraction never exceeds the fraction's
// vertical extents. Leave its operator and spacing to the math engine.
fn digit(s: &str) -> Option<&str> {
    let (c, rest) = atom(s)?;
    c.is_ascii_digit().then_some(rest)
}

fn sign(s: &str) -> Option<&str> {
    s.strip_prefix("<mo>+</mo>")
        .or_else(|| s.strip_prefix("<mo>−</mo>"))
}

fn extents(top: &Argument, bottom: &Argument) -> Option<(f32, f32)> {
    let (_, above, below) = super::ratio_metrics(top, bottom, true);
    // The next cmex10 sign is needed when both scripts descend or a
    // tall exponent forces the denominator away from the fraction rule.
    let size = [12., 18., 24.]
        .into_iter()
        .find(|&n| above + below + 0.9 <= n)?;
    let lift = (size - above - below - 0.9) / 2.;
    let height = above + lift + 1.3;
    // Avoid a spurious jump from 12 to 18pt when Gecko rounds a
    // descending numerator to a device pixel. Limit the depth used
    // to select the sign, keeping the fraction's own baseline intact.
    Some((height, below.min(size - height - 0.25)))
}

pub(in super::super) fn mark(prefix: &str, src: &str, out: &mut String) -> Option<usize> {
    let body = src.strip_prefix("<msqrt>")?;
    let row = body.strip_prefix("<mrow>");
    let first = row.unwrap_or(body);
    let start = if first.starts_with("<mn>") && row.is_some() {
        sign(digit(first)?)?
    } else {
        first
    };
    let (top, rest) = Argument::read(start.strip_prefix("<mfrac>")?)?;
    let (bottom, rest) = Argument::read(rest)?;
    let end = rest.strip_prefix("</mfrac>")?;
    let after = if row.is_some() {
        let tail = if start.len() == first.len() {
            digit(sign(end)?)?
        } else {
            end
        };
        tail.strip_prefix("</mrow>")?
    } else {
        end
    };
    let final_tail = after.strip_prefix("</msqrt>")?;
    let (height, depth) = extents(&top, &bottom)?;
    // Latin Modern Math already reserves .129em over the argument
    // (gap + rule + extra ascender). Do not count this space twice.
    let (h, d) = (height / 10. - 0.129, depth / 10.);
    out.push_str(prefix);
    write!(
        out,
        r#"<msqrt class="rm-ratio-root"><mpadded height="{h:.5}em" depth="{d:.5}em">"#
    )
    .unwrap();
    out.push_str(&body[..body.len() - start.len()]);
    out.push_str("<mfrac>");
    top.write(true, out);
    bottom.write(true, out);
    out.push_str("</mfrac>");
    out.push_str(&end[..end.len() - after.len()]);
    out.push_str("</mpadded></msqrt>");
    Some(src.len() - final_tail.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::render;

    #[test]
    fn radical_shares_clearance_across_the_fraction_baseline() {
        let term = |base| Argument {
            first: super::super::Term { base, script: None },
            second: None,
        };
        // Traced heights of the complete radicals, including the two
        // different cmex10 sizes and an extra shift for the tail of y.
        for (a, b, h) in [
            (b'1', b'2', 12.35005),
            (b'a', b'b', 8.60141),
            (b'x', b'y', 10.92088),
            (b'y', b'x', 8.86328),
            (b'f', b'g', 12.10637),
        ] {
            assert!((extents(&term(a), &term(b)).unwrap().0 - h).abs() < 0.001);
        }
    }

    #[test]
    fn both_fraction_arguments_under_a_root_are_cramped() {
        let html = &render(
            r"$\sqrt{\frac{x^2+y^2}{2}}+\sqrt{\frac{a^2}{b^2}}+\sqrt{\frac{1}{a+b}}$",
            true,
        )[0]
        .html;
        assert_eq!(html.matches("rm-ratio-root").count(), 3, "{html}");
        assert_eq!(html.matches(r#"voffset="-.0046em""#).count(), 4);
        assert_eq!(html.matches("<msup>").count(), 4);
        assert_eq!(html.matches("<mfrac>").count(), 3);
    }

    #[test]
    fn indexed_ratios_clear_the_rule_and_extend_the_outer_sign() {
        // pdfTeX textstyle widths and heights, with both arguments
        // cramped. An upper j needs the 24pt sign when repeated below.
        let power = |high| format!("<msubsup><mi>x</mi><mi>i</mi>{high}</msubsup>");
        let square = power("<mn>2</mn>");
        let letter = power("<mi>j</mi>");
        for (num, den, w, h) in [
            (square.as_str(), "<mi>n</mi>", 20.83757, 13.63306),
            ("<mn>1</mn>", square.as_str(), 20.83757, 11.06703),
            (letter.as_str(), letter.as_str(), 20.6706, 15.35007),
        ] {
            let top = Argument::read(num).unwrap().0;
            let bottom = Argument::read(den).unwrap().0;
            let width = super::super::ratio_metrics(&top, &bottom, true).0 + 10.;
            let height = extents(&top, &bottom).unwrap().0;
            assert!(
                (w - width).abs() < 0.001 && (h - height).abs() < 0.001,
                "{width} {height}"
            );
        }
        let html = &render(r"$\sqrt{\frac{x_i^2+y_i^2}{n}}+\sqrt{\frac{1}{x_i}}$", true)[0].html;
        assert_eq!(html.matches("rm-ratio-root").count(), 2, "{html}");
        assert_eq!(html.matches("<msubsup>").count(), 2);
        assert_eq!(html.matches("<msub>").count(), 1);
    }

    #[test]
    fn only_complete_text_style_ratios_keep_their_optionally_adjacent_digit() {
        let html = &render(r"$A=\sqrt{1-\frac{a}{2}}+\sqrt{\frac{x}{y}+2}$", true)[0].html;
        assert_eq!(html.matches("rm-ratio-root").count(), 2, "{html}");
        assert!(html.contains("<mrow><mn>1</mn><mo>−</mo><mfrac>"));
        assert!(html.contains("</mfrac><mo>+</mo><mn>2</mn></mrow></mpadded></msqrt>"));
        for src in [
            r"$$\sqrt{\frac{1}{2}}$$",
            r"$\sqrt{\dfrac{1}{2}}$",
            r"$\sqrt{\frac{\alpha}{2}}$",
            r"$\sqrt{\frac{1}{a+b+c}}$",
            r"$\sqrt{\frac{x^{n^2}}{2}}$",
            r"$\sqrt{\frac{1}{x_{i_j}}}$",
            r"$\sqrt{\frac{1}{2}+2+3}$",
            r"$\sqrt{1+\frac{1}{2}-3}$",
            r"$x^{\sqrt{\frac{1}{2}}}$",
            r"$\sqrt[3]{\frac{a}{b}}$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-ratio-root"),
                "{src} {html}"
            );
        }
    }
}
