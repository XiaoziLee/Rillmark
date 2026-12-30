//! A full-sized variable with two scripts. Work in
//! units of 10pt. Fractions and other script styles use different drops.
use super::{
    flat_script::{Script, Style},
    variable::Variable,
};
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
    base: Variable,
    lower: Script,
    upper: Script,
    drop: f32,
    rise: f32,
    style: Style,
}

impl Pair {
    pub(super) fn read(tag: &str) -> Option<(Self, &str)> {
        Self::read_style(tag, Style::Text)
    }

    pub(super) fn read_style(tag: &str, style: Style) -> Option<(Self, &str)> {
        let (base, body) = Variable::read(tag.strip_prefix("<msubsup>")?)?;
        let mut lower = Script::default();
        let mut upper = Script::default();
        let tail = lower.read(body)?;
        let tail = upper.read(tail)?.strip_prefix("</msubsup>")?;

        // A radical sets the labels in cramped style, selecting sup3
        // before the clearance adjustment, even for an inline square.
        let (rise, drop) = clearance(&lower, &upper, style.rise());
        Some((
            Self {
                base,
                lower,
                upper,
                drop,
                rise,
                style,
            },
            tail,
        ))
    }

    pub(super) fn metrics(&self) -> (f32, f32, f32) {
        // The upper script follows the italic correction, the lower
        // script starts at the uncorrected advance. Either can be wider.
        let w = (f32::from(self.base.lower) / 10000. + self.lower.width)
            .max(self.base.upper + self.upper.width)
            + 0.05;
        let top = self.base.top as f32 / 100000.;
        let h = top.max(self.rise + self.upper.height);
        (w, h, self.drop + self.lower.depth)
    }

    pub(super) fn write(&self, out: &mut String) {
        let (w, h, d) = self.metrics();
        let base = &self.base;
        let x = f32::from(base.lower) / 10000.;
        let italic = (base.upper - x).max(0.) / 0.7;
        // Mask script ascenders/descenders while MathML positions the
        // pair. Apply the difference from Latin Modern's default shifts
        // in units of the 7pt script, retaining the full box above.
        let low = (0.247 - self.drop) / 0.7;
        let high = (self.rise - self.style.native_rise()) / 0.7;
        let class = if self.style == Style::Display {
            "rm-display-pair"
        } else {
            "rm-inline-pair"
        };
        write!(out,r#"<mpadded class="{class}" width="{w:.5}em" height="{h:.5}em" depth="{d:.5}em"><msubsup><mpadded width="{x:.4}em" height=".43055em" depth="0">{base}</mpadded>"#).unwrap();
        write!(
            out,
            r#"<mpadded height=".25em" depth="0" voffset="{low:.5}em">{}</mpadded>"#,
            self.lower.body
        )
        .unwrap();
        write!(out,r#"<mpadded height=".25em" depth="0" lspace="{italic:.5}em" voffset="{high:.5}em">{}</mpadded></msubsup></mpadded>"#,self.upper.body).unwrap();
    }
}

pub(super) fn mark(before: &str, tag: &str, out: &mut String, style: Style) -> Option<usize> {
    let (pair, tail) = Pair::read_style(tag, style)?;
    out.push_str(before);
    pair.write(out);
    Some(tag.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn display_scripts_lift_powers_before_computing_pair_clearance() {
        for (tex, name, width, height, depth) in [
            ("x^2", "power", 10.2014, 8.64003, 0.),
            (r"A^\dagger", "power", 11.66669, 8.99002, 0.),
            (r"x_i^2", "pair", 10.2014, 8.64003, 2.47217),
            (r"x_{\pm}^2", "pair", 12.46529, 8.64003, 3.30551),
            (r"x_\parallel^\perp", "pair", 12.46529, 8.99002, 4.471),
            (r"J_{\pm}^\dagger", "pair", 12.29515, 9.66663, 3.32217),
        ] {
            let h = &render(&format!("$$ {tex} $$"), true)[0].html;
            assert!(h.contains(&format!("rm-display-{name}")), "{h}");
            for (key, want) in [("width", width), ("height", height), ("depth", depth)] {
                let got = h
                    .split_once(&format!("{key}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f32>()
                    .unwrap();
                assert!((got * 10. - want).abs() < 0.002, "{tex} {key} {got} {h}");
            }
        }
        for source in [
            r"$x_i^2$",
            r"$$\frac{x_i^2}{x^2}$$",
            r"$$\sqrt{x^2}$$",
            r"$$A^{x^2}$$",
        ] {
            let h = &render(source, true)[0].html;
            assert!(
                !h.contains("rm-display-power") && !h.contains("rm-display-pair"),
                "{h}"
            );
        }
    }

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
    fn primes_keep_the_original_operator_and_clear_the_lower_script() {
        for (tex, symbol, width, height, depth) in [
            (r"$x_i^\prime$", '′', 9.04456, 7.51782, 2.60292),
            ("$f_i'$", '′', 8.77782, 7.51782, 2.60292),
            ("$y''_i$", '″', 10.37271, 7.51782, 2.60292),
            ("$F'''$", '‴', 15.23613, 7.51782, 0.),
            ("$$f_i''''$$", '⁗', 15.69449, 8.01782, 2.47217),
        ] {
            let h = &render(tex, true)[0].html;
            assert_eq!(h.matches("rm-prime").count(), 1, "{h}");
            assert_eq!(h.matches(symbol).count(), 1, "{h}");
            assert_eq!(
                h.matches("msubsup>").count(),
                if tex.contains('_') { 2 } else { 0 }
            );
            for (key, target) in [("width", width), ("height", height), ("depth", depth)] {
                let got = h
                    .split_once(&format!("{key}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f32>()
                    .unwrap();
                assert!((10. * got - target).abs() < 0.002, "{tex} {key} {got} {h}");
            }
        }
        assert_eq!(
            render(r"$f^{\prime\prime}$", true)[0]
                .html
                .matches("rm-prime")
                .count(),
            2
        );
        for text in [
            r"$\text{f'}$",
            r"$f^{\prime\,\prime}$",
            r"$f^{x'}$",
            r"$\frac{f'}{x}$",
        ] {
            assert!(!render(text, true)[0].html.contains("rm-prime"), "{text}");
        }
    }

    #[test]
    fn explicit_nested_and_unmeasured_scripts_keep_native_mathml() {
        for tex in [
            r"$x_{i+\aleph}^2$",
            r"$x_i^{j^2}$",
            r"$x_{i\,j}^2$",
            r"$x_i^{1234567}$",
            r"$x_{n+1+i+k}^2$",
            r"$\mathbf{X}_i^2$",
            r"$\sqrt{\sqrt{x_i^2}}$",
            r"$\frac{x_i^2}{y}$",
            r"$$x_i^2$$",
            r"$\displaystyle x_i^2$",
            r"$x_i^\aleph$",
        ] {
            let html = &render(tex, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-inline-pair"),
                "{tex} {html}"
            );
        }
    }
}
