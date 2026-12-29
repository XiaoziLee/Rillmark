//! A full-sized Latin letter with two scripts in \textstyle. Work in
//! units of 10pt. Fractions and other script styles use different drops.
use super::super::scripts;
use super::{flat_script::Script, indices, powers};
use std::fmt::Write;

// TeX Live 2026, 10pt article: cmsy10 sup2/sub2 and cmex10
// rule thickness. Guarantee four rule thicknesses of clearance.
// Only if they would collide, shift the stack to keep the bottom
// edge of the superscript at least .8 x-heights above the baseline.
pub(super) fn clearance(lower: &Script, upper: &Script, mut rise: f32) -> (f32, f32) {
    let mut drop = 0.247217;
    let bottom = rise - upper.depth;
    let missing = 4. * 0.039999 - (bottom + drop - lower.height);
    if missing > 0. {
        let lift = (0.8 * 0.430554 - bottom).max(0.);
        rise += lift;
        drop += missing - lift;
    }
    (rise, drop)
}

pub(super) struct Pair {
    base: u8,
    lower_x: f32,
    upper_x: f32,
    lower: Script,
    upper: Script,
    drop: f32,
    rise: f32,
    cramped: bool,
}

impl Pair {
    pub(super) fn read(tag: &str) -> Option<(Self, &str)> {
        Self::read_style(tag, false)
    }

    pub(super) fn read_style(tag: &str, cramped: bool) -> Option<(Self, &str)> {
        let head = tag.strip_prefix("<msubsup><mi>")?;
        let base = *head.as_bytes().first()?;
        let lower_x = f32::from(indices::advance(base)?) / 10000.;
        let upper_x = powers::advance(base)?;
        let mut lower = Script::default();
        let mut upper = Script::default();
        let tail = lower.read(head[1..].strip_prefix("</mi>")?)?;
        let tail = upper.read(tail)?.strip_prefix("</msubsup>")?;

        // A radical sets the labels in cramped style, selecting sup3
        // before the clearance adjustment, even for an inline square.
        let initial = if cramped { 0.288888 } else { 0.362892 };
        let (rise, drop) = clearance(&lower, &upper, initial);
        Some((
            Self {
                base,
                lower_x,
                upper_x,
                lower,
                upper,
                drop,
                rise,
                cramped,
            },
            tail,
        ))
    }

    pub(super) fn metrics(&self) -> (f32, f32, f32) {
        // The upper script follows the italic correction, the lower
        // script starts at the uncorrected advance. Either can be wider.
        let w = (self.lower_x + self.lower.width).max(self.upper_x + self.upper.width) + 0.05;
        // The dot of the 10pt base sits slightly lower than in cmmi7.
        let top = match self.base {
            b'i' | b'j' => 0.65953,
            _ => scripts::vertical(self.base).0,
        };
        let h = top.max(self.rise + self.upper.height);
        (w, h, self.drop + self.lower.depth)
    }

    pub(super) fn write(&self, out: &mut String) {
        let (w, h, d) = self.metrics();
        let x = self.lower_x;
        let base = char::from(self.base);
        let italic = (self.upper_x - x).max(0.) / 0.7;
        // Mask script ascenders/descenders while MathML positions the
        // pair. Apply the difference from Latin Modern's default shifts
        // in units of the 7pt script, retaining the full box above.
        let low = (0.247 - self.drop) / 0.7;
        let high = (self.rise - if self.cramped { 0.289 } else { 0.363 }) / 0.7;
        write!(out,r#"<mpadded class="rm-inline-pair" width="{w:.5}em" height="{h:.5}em" depth="{d:.5}em"><msubsup><mpadded width="{x:.4}em" height=".43055em" depth="0"><mi>{base}</mi></mpadded>"#).unwrap();
        write!(
            out,
            r#"<mpadded height=".25em" depth="0" voffset="{low:.5}em">{}</mpadded>"#,
            self.lower.body
        )
        .unwrap();
        write!(out,r#"<mpadded height=".25em" depth="0" lspace="{italic:.5}em" voffset="{high:.5}em">{}</mpadded></msubsup></mpadded>"#,self.upper.body).unwrap();
    }
}

pub(super) fn mark(before: &str, tag: &str, out: &mut String) -> Option<usize> {
    let (pair, tail) = Pair::read(tag)?;
    out.push_str(before);
    pair.write(out);
    Some(tag.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn both_scripts_share_a_clearance_but_not_the_italic_correction() {
        for (tex, w, h, d) in [
            ("x_i^2", 10.2014, 8.14003, 2.60292),
            ("x^2_i", 10.2014, 8.14003, 2.60292),
            ("x_n^n", 11.1586, 6.6428, 2.47217),
            ("x_1^2", 10.2014, 8.14003, 2.4821),
            ("f_i^2", 10.45839, 8.14003, 2.60292),
            ("T_i^2", 11.71878, 8.14003, 2.60292),
            ("x_j^j", 9.92883, 9.43745, 4.14851),
            ("a_{ij}^k", 12.32874, 8.49002, 3.96402),
            ("x_{i+1}^2", 19.1696, 8.14003, 3.43626),
            ("x_i^{n+1}", 21.28365, 8.78888, 2.78741),
            ("x_{n-1}^{n+1}", 21.39474, 8.78888, 3.49994),
        ] {
            let html = &render(&format!("${tex}$"), true)[0].html;
            assert!(html.contains("rm-inline-pair"), "{tex} {html}");
            for (name, val) in [("width", w), ("height", h), ("depth", d)] {
                let got = html
                    .split_once(&format!("{name}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f32>()
                    .unwrap();
                assert!((got * 10. - val).abs() < 0.002, "{tex} {name} {got} {val}");
            }
            assert_eq!(html.matches("<msubsup>").count(), 1);
            assert_eq!(
                html.matches("<mpadded").count(),
                html.matches("</mpadded>").count()
            );
        }
    }

    #[test]
    fn explicit_nested_and_non_latin_scripts_keep_native_mathml() {
        for tex in [
            r"$x_{i+\alpha}^2$",
            r"$x_i^{j^2}$",
            r"$x_{i\,j}^2$",
            r"$x_i^{1234567}$",
            r"$x_{n+1+i+k}^2$",
            r"$\alpha_i^2$",
            r"$\sqrt{\sqrt{x_i^2}}$",
            r"$\frac{x_i^2}{y}$",
            r"$$x_i^2$$",
            r"$\displaystyle x_i^2$",
            r"$x_i^\prime$",
        ] {
            let html = &render(tex, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-inline-pair"),
                "{tex} {html}"
            );
        }
    }
}
