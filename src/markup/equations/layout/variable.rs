//! Single full-sized variable at the start of a script attachment.
use super::{indices, powers};
use std::fmt;

pub(super) const UPRIGHT: &str = r#"<mrow><mspace/><mi mathvariant="normal">"#;

pub(super) struct Variable {
    glyph: char,
    upright: bool,
    pub(super) lower: u16,
    pub(super) upper: f32,
    pub(super) top: u32,
    pub(super) depth: f32,
}

impl Variable {
    pub(super) fn read(input: &str) -> Option<(Self, &str)> {
        // The converter wraps \Gamma and its peers in a row, just like
        // \mathrm. Only admit individual glyphs with known metrics.
        let (body, upright) = if let Some(s) = input.strip_prefix("<mi>") {
            (s, false)
        } else {
            (input.strip_prefix(UPRIGHT)?, true)
        };
        let glyph = body.chars().next()?;
        let end = if upright { "</mi></mrow>" } else { "</mi>" };
        let tail = body[glyph.len_utf8()..].strip_prefix(end)?;
        if !upright && glyph.is_ascii_alphabetic() {
            let c = glyph as u8;
            // cmmi10 puts the dot slightly lower than cmmi7.
            let top = match c {
                b'A'..=b'Z' => 68333,
                b'b' | b'd' | b'f' | b'h' | b'k' | b'l' => 69444,
                b'i' | b'j' => 65953,
                b't' => 61508,
                _ => 43055,
            };
            return Some((
                Self {
                    glyph,
                    upright,
                    lower: indices::advance(c)?,
                    upper: powers::advance(c)?,
                    top,
                    depth: if b"fgjpqyQ".contains(&c) { 0.19444 } else { 0. },
                },
                tail,
            ));
        }
        if upright != glyph.is_uppercase() {
            return None;
        }
        // TeX Live 2026, 10pt article. Measure \hbox{$\beta_0$} and
        // \hbox{$\beta^0$}, subtracting 4.48613pt for the digit and space.
        // Advances in 1/10000 em, natural height and depth in 1/100000 em.
        let (lower, upper, top, depth): (u16, u16, u32, u16) = match glyph {
            'α' => (6397, 6434, 43055, 0),
            'β' => (5656, 6184, 69444, 19444),
            'γ' => (5177, 5733, 43055, 19444),
            'δ' => (4444, 4823, 69444, 0),
            'ϵ' => (4059, 4059, 43055, 0),
            'ε' => (4663, 4663, 43055, 0),
            'ζ' => (4375, 5113, 69444, 19444),
            'η' => (4965, 5324, 43055, 19444),
            'θ' => (4694, 4972, 69444, 0),
            'ϑ' => (5914, 5914, 69444, 0),
            'ι' => (3539, 3539, 43055, 0),
            'κ' => (5762, 5762, 43055, 0),
            'λ' => (5833, 5833, 69444, 0),
            'μ' => (6025, 6025, 43055, 19444),
            'ν' => (4940, 5576, 43055, 0),
            'ξ' => (4375, 4835, 69444, 19444),
            'π' => (5700, 6059, 43055, 0),
            'ϖ' => (8281, 8559, 43055, 0),
            'ρ' => (5170, 5170, 43055, 19444),
            'ϱ' => (5170, 5170, 43055, 19444),
            'σ' => (5714, 6073, 43055, 0),
            'ς' => (3628, 4427, 43055, 9722),
            'τ' => (4372, 5503, 43055, 0),
            'υ' => (5403, 5762, 43055, 0),
            'ϕ' => (5958, 5958, 69444, 19444),
            'φ' => (6542, 6542, 43055, 19444),
            'χ' => (6257, 6257, 43055, 19444),
            'ψ' => (6514, 6873, 69444, 19444),
            'ω' => (6225, 6583, 43055, 0),
            'Γ' => (6250, 6250, 68333, 0),
            'Δ' => (8333, 8333, 68333, 0),
            'Θ' => (7778, 7778, 68333, 0),
            'Λ' => (6944, 6944, 68333, 0),
            'Ξ' => (6667, 6667, 68333, 0),
            'Π' => (7500, 7500, 68333, 0),
            'Σ' => (7222, 7222, 68333, 0),
            'Υ' => (7778, 7778, 68333, 0),
            'Φ' => (7222, 7222, 68333, 0),
            'Ψ' => (7778, 7778, 68333, 0),
            'Ω' => (7222, 7222, 68333, 0),
            _ => return None,
        };
        Some((
            Self {
                glyph,
                upright,
                lower,
                upper: f32::from(upper) / 10000.,
                top,
                depth: f32::from(depth) / 100000.,
            },
            tail,
        ))
    }
}

impl fmt::Display for Variable {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.upright {
            write!(f, "{UPRIGHT}{}</mi></mrow>", self.glyph)
        } else {
            write!(f, "<mi>{}</mi>", self.glyph)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::render;

    #[test]
    fn script_origins_follow_the_italic_correction_and_keep_descenders() {
        for (tex, class, width, depth) in [
            (r"$\beta_k$", "rm-single-index", "1.0576", ".19444"),
            (r"$\lambda_\pm$", "rm-flat-index", "1.25830", "0.23333"),
            (r"$\alpha_i^2$", "rm-inline-pair", "1.09201", "0.26029"),
            (r"$\alpha^2$", "rm-inline-power", "1.09201", "0.00000"),
        ] {
            let h = &render(tex, true)[0].html;
            assert!(
                h.contains(class)
                    && h.contains(&format!(r#"width="{width}em""#))
                    && h.contains(&format!(r#"depth="{depth}em""#)),
                "{tex} {h}"
            );
        }
        let (beta, tail) = Variable::read("<mi>β</mi>next").unwrap();
        assert_eq!((beta.lower, beta.upper, tail), (5656, 0.6184, "next"));
        let display = &render(r"$$\Gamma_i+\Delta^2+\Omega_i^2$$", true)[0].html;
        for class in ["rm-single-index", "rm-display-power", "rm-display-pair"] {
            assert!(display.contains(class), "{display}");
        }
        assert_eq!(display.matches(UPRIGHT).count(), 3);
    }

    #[test]
    fn unrelated_rows_and_styled_variables_are_left_intact() {
        for source in [
            "<mi>αβ</mi>",
            "<mi>𝐗</mi>",
            "<mi>Γ</mi>",
            "<mi>中</mi>",
            r#"<mrow><mspace/><mi mathvariant="normal">a</mi></mrow>"#,
            r#"<mrow><mspace/><mi mathvariant="normal">Ω</mi><mi>x</mi></mrow>"#,
        ] {
            assert!(Variable::read(source).is_none(), "{source}");
        }
    }
}
