//! A short, flat 7pt script shared by sums, products, powers and indices.
//! Read only the exact MathML written by math-core.
mod greek;
use super::{super::scripts, variable::UPRIGHT};
use std::fmt::Write;

// Inline fraction arguments use the same optical size as a 7pt script,
// but their layout routines take TeX points, not fractions of a 10pt em.
pub(super) fn greek_points(letter: char) -> Option<(f32, f32, f32)> {
    let (w, h, d) = greek::metrics(letter)?;
    Some((w * 10., h * 10., d * 10.))
}

// TeX's sup1, sup2 and sup3 shifts for a 10pt base. Latin Modern Math
// uses a single non-cramped shift for both text and display equations.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Style {
    Display,
    Text,
    Cramped,
}
impl Style {
    pub(super) fn rise(self) -> f32 {
        match self {
            Self::Display => 0.412892,
            Self::Text => 0.362892,
            Self::Cramped => 0.288888,
        }
    }
    pub(super) fn native_rise(self) -> f32 {
        if self == Self::Cramped { 0.289 } else { 0.363 }
    }
}

#[derive(Default)]
pub(super) struct Script {
    pub(super) body: String,
    pub(super) width: f32,
    pub(super) height: f32,
    pub(super) depth: f32,
}

impl Script {
    // The single-letter/digit paths do not allocate a script buffer.
    pub(super) fn compound(source: &str) -> Option<(Self, &str)> {
        if !source.starts_with("<mrow>")
            && !source.starts_with("<mo>")
            && !source.starts_with("<mo ")
            && !source
                .strip_prefix("<mi>")
                .is_some_and(|s| s.as_bytes().first().is_some_and(|c| !c.is_ascii()))
            && !source
                .strip_prefix("<mn>")
                .is_some_and(|s| s.as_bytes().get(1).is_some_and(u8::is_ascii_digit))
        {
            return None;
        }
        let mut script = Self::default();
        let tail = script.read(source)?;
        Some((script, tail))
    }

    // TeX Live 2026, article 10pt with amsmath, \scriptstyle in a plain
    // \hbox. Outer dimensions are measured in units of 10pt, offsets
    // inside the script in units of 7pt.
    fn atom<'a>(&mut self, source: &'a str, em: f32) -> Option<&'a str> {
        let mut operator = None;
        let (width, height, depth, rest) = if let Some(input) = source.strip_prefix(UPRIGHT) {
            let letter = input.chars().next().filter(|c| c.is_uppercase())?;
            let tail = input[letter.len_utf8()..].strip_prefix("</mi></mrow>")?;
            let (w, h, d) = greek::metrics(letter)?;
            (w, h, d, tail)
        } else if let Some(input) = source.strip_prefix("<mi>") {
            let letter = input.chars().next()?;
            let tail = input[letter.len_utf8()..].strip_prefix("</mi>")?;
            let (width, height, depth) = if letter == '∞' {
                (0.797224, 0.301389, 0.)
            } else if letter == '⊤' {
                (0.625002, 0.486110, 0.)
            } else if letter.is_ascii_alphabetic() {
                let (height, depth) = scripts::vertical(letter as u8);
                (
                    0.7 * scripts::advance(letter as u8),
                    0.7 * height,
                    0.7 * depth,
                )
            } else if letter.is_lowercase() {
                greek::metrics(letter)?
            } else {
                return None;
            };
            // cmmi7.tfm, KRN O 73. Apply the pair kern to the current
            // advance so the comma and every following index move with it.
            let kern = if tail.starts_with(r#"<mo rspace="0">,</mo>"#) {
                match letter {
                    'V' | 'W' | 'Y' => 0.129166,
                    'F' | 'J' | 'P' | 'U' => 0.086111,
                    c if "fjrCHKMNSTXZδνστ".contains(c) => 0.043056,
                    _ => 0.,
                }
            } else {
                0.
            };
            (width - kern, height, depth, tail)
        } else if let Some(input) = source
            .strip_prefix(r#"<mo lspace="0" rspace="0">"#)
            .or_else(|| source.strip_prefix(r#"<mo rspace="0">"#))
            .or_else(|| source.strip_prefix(r#"<mo stretchy="false">"#))
            .or_else(|| source.strip_prefix(r#"<mo stretchy="false" lspace="0" rspace="0">"#))
            .or_else(|| source.strip_prefix("<mo>"))
        {
            let (op, tail) = input.split_once("</mo>")?;
            // The operator dictionary adds infix space to a lone sign in
            // WebKit. Script style does not use it, even for x_{i\pm1}.
            // These are 7pt cmsy7 / cmr7 box advances, not text widths.
            let (width, height, depth) = match op {
                "→" | "←" | "↔" | "↦" => (0.797224, 0.268855, 0.),
                "↑" | "↓" => (0.409723, 0.486110, 0.136110),
                // Ordered indices and derivative orders have no extra
                // punctuation glue in script style. Keep fixed fences
                // distinct from \left and \right inside an expression.
                "," => (0.237500, 0.080556, 0.136110),
                ";" => (0.226390, 0.301389, 0.136110),
                ":" => (0.226390, 0.301389, 0.),
                "(" | ")" if source.starts_with(r#"<mo stretchy="false">"#) => {
                    (0.312502, 0.525, 0.175)
                }
                "[" | "]" if source.starts_with(r#"<mo stretchy="false">"#) => {
                    (0.22639, 0.525, 0.175)
                }
                // TeX sets repeated primes as separate cmsy7 characters.
                // math-core retains one Unicode operator for up to four.
                "′" => (0.230556, 0.388890, 0.),
                "″" => (0.461111, 0.388890, 0.),
                "‴" => (0.691667, 0.388890, 0.),
                "⁗" => (0.922223, 0.388890, 0.),
                "=" => (0.613892, 0.268855, 0.),
                "+" => (0.613892, 0.433334, 0.083334),
                "−" | "±" | "∓" | "×" | "⊕" | "⊗" => (0.625002, 0.433334, 0.083334),
                "∗" | "⋆" | "∘" | "∙" | "⋄" => (0.409723, 0.325694, 0.),
                "⋅" => (0.2375, 0.325694, 0.),
                "†" => (0.366667, 0.486110, 0.136110),
                "⟂" => (0.625002, 0.486110, 0.),
                "∥" => (0.409723, 0.525, 0.175),
                "&lt;" | "&gt;" => (0.625002, 0.402972, 0.052972),
                "≤" | "≥" => (0.625002, 0.479828, 0.129828),
                "∈" => (0.53889, 0.402972, 0.052972),
                "≠" => (0.613892, 0.48611, 0.13611),
                _ => return None,
            };
            operator = Some(op);
            (width, height, depth, tail)
        } else {
            let input = source.strip_prefix("<mn>")?;
            let (digits, tail) = input.split_once("</mn>")?;
            if !(1..=6).contains(&digits.len()) || !digits.bytes().all(|n| n.is_ascii_digit()) {
                return None;
            }
            (0.398613 * digits.len() as f32, 0.451111, 0., tail)
        };
        let raw = &source[..source.len() - rest.len()];
        if matches!(operator, Some("′" | "″" | "‴" | "⁗")) {
            // Latin Modern places a prime above its own baseline already.
            // Compensate inside the script without lifting the whole pair.
            write!(self.body, r#"<mpadded class="rm-prime" width="{:.5}em" height="{:.5}em" depth="0" voffset="-.60em">"#, width / em, height / em).unwrap();
        } else {
            write!(self.body, r#"<mpadded width="{:.5}em">"#, width / em).unwrap();
        }
        if let Some(op) = operator
            && source.starts_with(r#"<mo stretchy="false""#)
        {
            write!(
                self.body,
                r#"<mo stretchy="false" lspace="0" rspace="0">{op}</mo>"#
            )
            .unwrap();
        } else if let Some(op) = operator {
            write!(self.body, r#"<mo lspace="0" rspace="0">{op}</mo>"#).unwrap();
        } else {
            self.body.push_str(raw);
        }
        self.body.push_str("</mpadded>");
        self.width += width;
        self.height = self.height.max(height);
        self.depth = self.depth.max(depth);
        Some(rest)
    }

    // At 7pt text script size, TeX omits automatic thin, binary, and
    // relation glue. For a short flat row just add the optical advances.
    // Nested rows, explicit glue and unfamiliar tags keep native layout.
    pub(super) fn read<'a>(&mut self, source: &'a str) -> Option<&'a str> {
        self.read_at(source, 0.7)
    }

    // The display limit face can use a different optical size. Preserve
    // the advances in text ems, and express each width in its own font.
    pub(super) fn read_at<'a>(&mut self, source: &'a str, em: f32) -> Option<&'a str> {
        if source.starts_with(UPRIGHT) {
            return self.atom(source, em);
        }
        let Some(mut row) = source.strip_prefix("<mrow>") else {
            return self.atom(source, em);
        };
        self.body.push_str("<mrow>");
        for _ in 0..6 {
            row = self.atom(row, em)?;
            if let Some(rest) = row.strip_prefix("</mrow>") {
                self.body.push_str("</mrow>");
                return Some(rest);
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn compact_punctuation_and_fixed_fences_keep_original_script_structure() {
        for (tex, class, width, depth) in [
            ("A_{i,j}", "rm-flat-index", 16.91786, 2.86108),
            ("x_{(i)}", "rm-flat-index", 15.29459, 3.55557),
            ("f^{(n)}", "rm-inline-power", 17.66562, 1.94444),
            ("x^{[n]}", "rm-inline-power", 15.6864, 0.),
            (r"\sum_{i,j}", "rm-inline-series", 19.97343, 4.36115),
            ("x_{i,j}^{(k)}", "rm-inline-pair", 16.88547, 4.14851),
        ] {
            let h = &render(&format!("\\({tex}\\)"), true)[0].html;
            assert!(h.contains(class), "{tex} {h}");
            for (name, want) in [("width", width), ("depth", depth)] {
                let got = h
                    .split_once(&format!("{name}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f32>()
                    .unwrap();
                assert!((10. * got - want).abs() < 0.002, "{tex} {name} {got} {h}");
            }
            if tex.contains(['(', '[']) {
                assert_eq!(h.matches("stretchy=\"false\"").count(), 2, "{h}");
            }
        }
        for tex in [
            r"x_{i,\,j}",
            r"x^{\left(n\right)}",
            r"x_{i,j,k,l}",
            r"x_{i,\frac12}",
        ] {
            let h = &render(&format!("${tex}$"), true)[0].html;
            assert!(
                !h.contains("rm-inline-power") && !h.contains("rm-flat-index"),
                "{tex} {h}"
            );
        }
    }
}
