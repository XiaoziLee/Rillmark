//! The sign in a 7pt numerator or denominator comes from cmsy7.
//! The shortest Latin Modern radical instead scales a 10pt sign down.
//! Preserve the script glyphs but restore the original advance and gap.
use super::{Argument, Script, Term, atom};
use std::fmt::Write;

struct Operand {
    arg: Argument,
    sign: Option<(f32, f32, f32)>,
}

// The radical always sets its content in cramped style, even in the
// numerator. A digit superscript therefore rises by only 1.99998pt.
fn cramped(term: &Term) -> Option<(f32, f32, f32)> {
    let (w, h, d) = term.metrics();
    match term.script {
        None => Some((w, h, d)),
        Some(Script::Power(super::Label::Single(n))) if n.symbol.is_ascii_digit() => {
            let (advance, rise) = (n.width, n.height);
            Some((w + advance + 0.5, h.max(1.99998 + rise), d))
        }
        _ => None,
    }
}

impl Argument {
    // A fraction inside a radical also sets both arguments in cramped
    // style, even when the outer formula is in regular text style.
    pub(super) fn cramped_metrics(&self) -> Option<(f32, f32, f32)> {
        let (mut advance, mut h, mut d) = cramped(&self.first)?;
        if let Some((op, second)) = &self.second {
            let (right, up, down) = cramped(second)?;
            // 7pt TeX plus and minus have the same vertical box, but
            // different advances. Neither gets extra glue at this size.
            advance += right + if *op == '+' { 6.1389 } else { 6.25 };
            h = h.max(4.33334).max(up);
            d = d.max(0.83334).max(down);
        }
        Some((advance, h, d))
    }
}

impl Operand {
    fn read(s: &str) -> Option<(Self, &str)> {
        if let Some(inner) = s.strip_prefix("<msqrt>") {
            let (arg, tail) = Argument::read(inner)?;
            let rest = tail.strip_prefix("</msqrt>")?;
            let sign = Some(Self::size(&arg)?);
            return Some((Self { arg, sign }, rest));
        }
        let (base, rest) = atom(s)?;
        let arg = Argument {
            first: Term { base, script: None },
            second: None,
        };
        Some((Self { arg, sign: None }, rest))
    }

    fn size(arg: &Argument) -> Option<(f32, f32, f32)> {
        let (advance, h, d) = arg.cramped_metrics()?;
        // In TeX's 7pt script style the rule is .33998pt and its
        // clearance is 1.25 rules. Split the sign's remaining height.
        let rule = 0.33998;
        let gap = 1.25 * rule;
        let extra = (7.0 - h - d - rule - gap) / 2.;
        // A taller expression needs a different sign. Preserve
        // native stretching rather than squeezing e.g. x²+y².
        if extra < 0. {
            return None;
        }
        let above = h + 2. * rule + gap + extra;
        Some((6.56947 + advance, above, 7. + rule - above))
    }

    fn write(&self, denom: bool, out: &mut String) {
        let Some((w, h, d)) = self.sign else {
            return self.arg.write(denom, out);
        };
        let (w, h, d) = (w / 7., h / 7., d / 7.);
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

pub(super) fn mark(prefix: &str, body: &str, args: &str, out: &mut String) -> Option<usize> {
    let (above, rest) = Operand::read(args)?;
    let (below, rest) = Operand::read(rest)?;
    let tail = rest.strip_prefix("</mfrac>")?;
    out.push_str(prefix);
    out.push_str(&body[..body.len() - args.len()]);
    above.write(false, out);
    below.write(true, out);
    out.push_str("</mfrac>");
    Some(body.len() - tail.len())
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
            let (actual, _) = Operand::read(&format!("<msqrt>{src}</msqrt>")).unwrap();
            let (aw, ah, ad) = actual.sign.unwrap();
            assert!(
                (aw - w).abs() < 0.001 && (ah - h).abs() < 0.001 && (ad - d).abs() < 0.001,
                "{src} {aw} {ah} {ad}"
            );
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
            r"$\frac{1}{\sqrt{x^2+y^2}}$",
            r"$\frac{1}{\sqrt{x_i}}$",
            r"$\frac{1}{\sqrt{x^n}}$",
            r"$\frac{1}{\sqrt{1+x+2}}$",
            r"$\frac{1}{\sqrt{x^{12}}}$",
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
            r"$\frac{x_i}{\sqrt{a}}$",
            r"$\frac{\sqrt{x}}{1+y}$",
            r"$\frac{1}{\sqrt{\alpha}}$",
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
