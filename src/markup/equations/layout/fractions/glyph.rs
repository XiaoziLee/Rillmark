//! One 5pt character in a fraction's script. Distinguish italic letters
//! from upright Greek capitals, preserving the original MathML structure.
use super::super::variable::UPRIGHT;
use std::fmt::Write;

#[derive(Clone, Copy)]
pub(super) struct Glyph {
    pub(super) symbol: char,
    pub(super) width: f32,
    pub(super) height: f32,
    pub(super) depth: f32,
}

impl Glyph {
    pub(super) fn latin(code: u8) -> Self {
        let (width, height) = super::deep(code);
        Self {
            symbol: char::from(code),
            width,
            height,
            depth: if b"fgjpqyQ".contains(&code) {
                0.97221
            } else {
                0.
            },
        }
    }

    pub(super) fn read(src: &str) -> Option<(Self, &str)> {
        if let Some((code, tail)) = super::atom(src) {
            return Some((Self::latin(code), tail));
        }
        let (body, end, upright) = if let Some(s) = src.strip_prefix(UPRIGHT) {
            (s, "</mi></mrow>", true)
        } else {
            (src.strip_prefix("<mi>")?, "</mi>", false)
        };
        let symbol = body.chars().next()?;
        let tail = body[symbol.len_utf8()..].strip_prefix(end)?;
        if symbol.is_uppercase() != upright {
            return None;
        }
        // TeX Live 2026, 10pt article with amsmath. Measure width, height
        // and depth in points of \setbox0=\hbox{$\scriptscriptstyle\alpha$}.
        let (width, height, depth) = match symbol {
            'α' => (4.56659, 2.15277, 0.),
            'β' => (4.21011, 3.47221, 0.97221),
            'γ' => (4.08173, 2.15277, 0.97221),
            'δ' => (3.43230, 3.47221, 0.),
            'ϵ' => (3.06772, 2.15277, 0.),
            'ε' => (3.37328, 2.15277, 0.),
            'ζ' => (3.59810, 3.47221, 0.97221),
            'η' => (3.89818, 2.15277, 0.97221),
            'θ' => (3.55905, 3.47221, 0.),
            'ϑ' => (4.27667, 3.47221, 0.),
            'ι' => (2.74887, 2.15277, 0.),
            'κ' => (4.13779, 2.15277, 0.),
            'λ' => (4.20143, 3.47221, 0.),
            'μ' => (4.24889, 2.15277, 0.97221),
            'ν' => (3.91324, 2.15277, 0.),
            'ξ' => (3.42450, 3.47221, 0.97221),
            'π' => (4.33511, 2.15277, 0.),
            'ϖ' => (5.89764, 2.15277, 0.),
            'ρ' => (3.63023, 2.15277, 0.97221),
            'ϱ' => (3.63023, 2.15277, 0.97221),
            'σ' => (4.25523, 2.15277, 0.),
            'ς' => (3.25522, 2.15277, 0.48611),
            'τ' => (3.98788, 2.15277, 0.),
            'υ' => (4.13776, 2.15277, 0.),
            'ϕ' => (4.20837, 3.47221, 0.97221),
            'φ' => (4.59032, 2.15277, 0.97221),
            'χ' => (4.32297, 2.15277, 0.97221),
            'ψ' => (4.83223, 3.47221, 0.97221),
            'ω' => (4.61115, 2.15277, 0.),
            'Γ' => (4.15283, 3.39880, 0.),
            'Δ' => (5.48620, 3.39880, 0.),
            'Θ' => (5.13898, 3.39880, 0.),
            'Λ' => (4.55563, 3.39880, 0.),
            'Ξ' => (4.44450, 3.39880, 0.),
            'Π' => (4.90286, 3.39880, 0.),
            'Σ' => (4.79173, 3.39880, 0.),
            'Υ' => (5.13898, 3.39880, 0.),
            'Φ' => (4.79173, 3.39880, 0.),
            'Ψ' => (5.13898, 3.39880, 0.),
            'Ω' => (4.79173, 3.39880, 0.),
            _ => return None,
        };
        Some((
            Self {
                symbol,
                width,
                height,
                depth,
            },
            tail,
        ))
    }

    pub(super) fn write(self, out: &mut String) {
        let glyph = self.symbol;
        if glyph.is_ascii_digit() {
            write!(out, "<mn>{glyph}</mn>").unwrap();
        } else if !glyph.is_ascii() && glyph.is_uppercase() {
            write!(out, "{UPRIGHT}{glyph}</mi></mrow>").unwrap();
        } else {
            write!(out, "<mi>{glyph}</mi>").unwrap();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::render;

    #[test]
    fn optical_size_and_descenders_match_scriptscriptstyle() {
        for (src, width, height, depth) in [
            ("<mi>α</mi>", 4.56659, 2.15277, 0.),
            (
                r#"<mrow><mspace/><mi mathvariant="normal">Ω</mi></mrow>"#,
                4.79173,
                3.3988,
                0.,
            ),
        ] {
            let (glyph, rest) = Glyph::read(src).unwrap();
            assert_eq!(
                (glyph.width, glyph.height, glyph.depth, rest),
                (width, height, depth, "")
            );
            let mut html = String::new();
            glyph.write(&mut html);
            assert_eq!(html, src);
        }
        assert_eq!(Glyph::read("<mi>β</mi>").unwrap().0.depth, 0.97221);
        assert_eq!(Glyph::read("<mi>ς</mi>").unwrap().0.depth, 0.48611);
        for src in [
            "<mi>Γ</mi>",
            "<mi>αβ</mi>",
            r#"<mrow><mspace/><mi mathvariant="normal">α</mi></mrow>"#,
        ] {
            assert!(Glyph::read(src).is_none());
        }
    }

    #[test]
    fn cramped_and_upright_labels_retain_their_own_glyphs() {
        let h = &render(r"$\frac{x_\alpha^\beta}{y_\Gamma^\delta}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-pair").count(), 2, "{h}");
        assert_eq!(h.matches("<msubsup>").count(), 2);
        assert!(h.contains(r#"<mi mathvariant="normal">Γ</mi>"#));
        assert_eq!(
            h.matches("<mpadded").count(),
            h.matches("</mpadded>").count()
        );
        let brace = &render(r"$\left\{\frac{x^{n+\alpha}}{2}\right\}$", true)[0].html;
        assert!(
            brace.contains("rm-text-pair") && brace.contains("rm-frac-power"),
            "{brace}"
        );
    }
}
