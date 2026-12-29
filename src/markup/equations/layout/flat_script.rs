//! A short, flat 7pt script shared by sums, products, powers and indices.
//! Read only the exact MathML written by math-core.
use super::super::scripts;
use std::fmt::Write;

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
    fn atom<'a>(&mut self, source: &'a str) -> Option<&'a str> {
        let (width, height, depth, rest) = if let Some(input) = source.strip_prefix("<mi>") {
            let letter = input.chars().next()?;
            let tail = input[letter.len_utf8()..].strip_prefix("</mi>")?;
            if letter == '∞' {
                (0.797224, 0.301389, 0., tail)
            } else if letter.is_ascii_alphabetic() {
                let (height, depth) = scripts::vertical(letter as u8);
                (
                    0.7 * scripts::advance(letter as u8),
                    0.7 * height,
                    0.7 * depth,
                    tail,
                )
            } else {
                return None;
            }
        } else if let Some(input) = source.strip_prefix(r#"<mo lspace="0" rspace="0">"#) {
            let (op, tail) = input.split_once("</mo>")?;
            let (width, height, depth) = match op {
                "=" => (0.613892, 0.268855, 0.),
                "+" => (0.613892, 0.433334, 0.083334),
                "−" => (0.625002, 0.433334, 0.083334),
                "&lt;" | "&gt;" => (0.625002, 0.402972, 0.052972),
                "≤" | "≥" => (0.625002, 0.479828, 0.129828),
                "∈" => (0.53889, 0.402972, 0.052972),
                "≠" => (0.613892, 0.48611, 0.13611),
                _ => return None,
            };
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
        write!(
            self.body,
            r#"<mpadded width="{:.5}em">{raw}</mpadded>"#,
            width / 0.7
        )
        .unwrap();
        self.width += width;
        self.height = self.height.max(height);
        self.depth = self.depth.max(depth);
        Some(rest)
    }

    // At 7pt text script size, TeX omits automatic thin, binary, and
    // relation glue. For a short flat row just add the optical advances.
    // Nested rows, explicit glue and unfamiliar tags keep native layout.
    pub(super) fn read<'a>(&mut self, source: &'a str) -> Option<&'a str> {
        let Some(mut row) = source.strip_prefix("<mrow>") else {
            return self.atom(source);
        };
        self.body.push_str("<mrow>");
        for _ in 0..6 {
            row = self.atom(row)?;
            if let Some(rest) = row.strip_prefix("</mrow>") {
                self.body.push_str("</mrow>");
                return Some(rest);
            }
        }
        None
    }
}
