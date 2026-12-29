//! Plain text-style powers. TeX uses the full advance (including italic
//! correction) before a superscript and the same 3.629 pt lift above x,
//! b and T. Native MathML often raises a tall base's exponent further.
use super::super::scripts;
use super::flat_script::Script;
use std::fmt::Write;

// 10pt cmmi10, including italic correction, in 1/10000 em.
// In TeX Live 2026 use \setbox0=\hbox{$\textstyle a^2$} for a-z,A-Z.
// Subtract the 3.98613 pt digit and 0.5 pt of terminal script space.
const BASE: [u16; 52] = [
    5286, 4292, 4328, 5205, 4656, 5972, 5128, 5762, 3445, 4690, 5521, 3181, 8780, 6002, 4847, 5031,
    4823, 4789, 4687, 3611, 5725, 5206, 7428, 5715, 5262, 5090, 7500, 8087, 7862, 8557, 7958, 7819,
    7862, 9125, 5181, 6507, 9208, 6806, 10792, 9125, 7906, 7809, 7906, 7670, 6708, 7233, 7918,
    8056, 10833, 9069, 8028, 7542,
];

pub(super) fn advance(c: u8) -> Option<f32> {
    let i = match c {
        b'a'..=b'z' => c - b'a',
        b'A'..=b'Z' => c - b'A' + 26,
        _ => return None,
    };
    Some(f32::from(BASE[usize::from(i)]) / 10000.)
}

// A plain power and a power enclosed by delimiters require the same
// baseline. Share their metrics before selecting a delimiter size.
enum Superscript {
    Single(char),
    Flat(String),
}

pub(super) struct Power {
    glyph: char,
    base: f32,
    upper: Superscript,
    pub(super) width: f32,
    pub(super) height: f32,
    pub(super) depth: f32,
}
impl Power {
    pub(super) fn read(tag: &str) -> Option<(Self, &str)> {
        let head = tag.strip_prefix("<msup><mi>")?;
        let c = *head.as_bytes().first()?;
        let base = advance(c)?;
        let body = head[1..].strip_prefix("</mi>")?;
        let (upper, tail, width, height) = if let Some((script, rest)) = Script::compound(body) {
            (
                Superscript::Flat(script.body),
                rest,
                script.width,
                script.height,
            )
        } else if let Some(s) = body.strip_prefix("<mn>") {
            if !s.as_bytes().first()?.is_ascii_digit() {
                return None;
            }
            (
                Superscript::Single(char::from(s.as_bytes()[0])),
                s[1..].strip_prefix("</mn>")?,
                0.398613_f32,
                0.451111_f32,
            )
        } else {
            let s = body.strip_prefix("<mi>")?;
            let exponent = *s.as_bytes().first()?;
            if !exponent.is_ascii_alphabetic() {
                return None;
            }
            (
                Superscript::Single(char::from(exponent)),
                s[1..].strip_prefix("</mi>")?,
                scripts::advance(exponent) * 0.7,
                scripts::vertical(exponent).0 * 0.7,
            )
        };
        let tail = tail.strip_prefix("</msup>")?;
        let (h, depth) = scripts::vertical(c);
        let height = h.max(height + 0.36289);
        let width = base + width + 0.05;
        Some((
            Self {
                glyph: char::from(c),
                base,
                upper,
                width,
                height,
                depth,
            },
            tail,
        ))
    }
    pub(super) fn write(&self, out: &mut String) {
        let Self {
            glyph,
            base,
            upper,
            width,
            height,
            depth,
        } = self;
        let extra = if matches!(upper, Superscript::Flat(_)) {
            " rm-flat-power"
        } else {
            ""
        };
        // Hide the ascender from the browser's script-positioning algorithm
        // only. Restore the actual outer dimensions in the enclosing box.
        write!(out,r#"<mpadded class="rm-inline-power{extra}" width="{width:.5}em" height="{height:.5}em" depth="{depth:.5}em"><msup><mpadded width="{base:.4}em" height=".43055em"><mi>{glyph}</mi></mpadded><mpadded depth="0">"#).unwrap();
        match upper {
            Superscript::Single(c) => {
                let tag = if c.is_ascii_digit() { "mn" } else { "mi" };
                write!(out, "<{tag}>{c}</{tag}>").unwrap();
            }
            Superscript::Flat(body) => out.push_str(body),
        }
        out.push_str("</mpadded></msup></mpadded>");
    }
}
pub(super) fn mark(before: &str, tag: &str, out: &mut String) -> Option<usize> {
    let (power, tail) = Power::read(tag)?;
    out.push_str(before);
    power.write(out);
    Some(tag.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn inline_powers_keep_italic_advance_and_a_level_baseline() {
        let html = &render("$x^2+b^2+T^2+f^2+x^n+A^T$", true)[0].html;
        assert_eq!(html.matches("rm-inline-power").count(), 6, "{html}");
        assert_eq!(html.matches(r#"height="0.81400em""#).count(), 4, "{html}");
        for advance in ["0.5715", "0.4292", "0.7233", "0.5972"] {
            assert!(html.contains(&format!(r#"width="{advance}em""#)), "{html}");
        }
        assert!(html.contains(r#"depth="0.19444em""#));
        assert_eq!(html.matches("<msup>").count(), 6);
    }

    #[test]
    fn flat_exponents_reserve_one_script_space_and_select_the_tallest_glyph() {
        for (tex, width, height) in [
            ("x^{12}", 14.18753, 8.14003),
            ("x^{n+1}", 21.28365, 8.14003),
            ("x^{ijk}", 17.17828, 8.49002),
            ("f^{2n}", 15.40172, 8.14003),
            ("G^{N+1}", 25.57227, 8.41226),
            ("Q^{mn}", 20.44499, 6.83331),
        ] {
            let h = &render(&format!("${tex}$"), true)[0].html;
            assert!(h.contains("rm-flat-power"), "{tex} {h}");
            for (name, pt) in [("width", width), ("height", height)] {
                let value = h
                    .split_once(&format!("{name}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f32>()
                    .unwrap();
                assert!((value * 10. - pt).abs() < 0.002, "{tex} {h}");
            }
            assert_eq!(h.matches("<msup>").count(), 1);
            assert_eq!(
                h.matches("<mpadded").count(),
                h.matches("</mpadded>").count()
            );
            if tex == "x^{12}" {
                assert!(h.contains("<mn>12</mn>"));
            }
        }
    }

    #[test]
    fn no_plain_power_metrics_in_script_fraction_root_display_or_symbol() {
        for s in [
            r"$$x^2$$",
            r"$\frac{x^2}{2}$",
            r"$\sqrt{x^2}$",
            r"$e^{x^2}$",
            r"$x_i^2$",
            r"$x^{1234567}$",
            r"$x^{i+1+k+n}$",
            r"$x^{i\,k}$",
            r"$x^\theta$",
            r"$\alpha^2$",
            r"$x^{n+\alpha}$",
            r"$\frac{x^{n+1}}{2}$",
            r"$$x^{n+1}$$",
            r"$\displaystyle x^2$",
        ] {
            let html = &render(s, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-inline-power"),
                "{s} {html}"
            );
        }
    }
}
