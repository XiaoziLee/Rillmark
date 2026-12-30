//! One side of an interval, or the sole fraction enclosed by a pair.
//! Only canonical MathML atoms and a single explicit unary sign are
//! accepted. All other expressions keep their native operator spacing.
use super::super::super::{indices::Index, pair::Pair, powers};
use super::super::{Argument, atom, scripts};
use super::{BoxSize, SignSize};
use std::fmt::Write;

enum Value<'a> {
    Ratio {
        top: Argument<'a>,
        bottom: Argument<'a>,
        size: BoxSize,
    },
    Index(Index),
    Pair(Pair),
    Power(powers::Power),
    Digit(u8),
    Letter {
        glyph: u8,
        width: f32,
    },
    Infinity,
}

pub(super) struct Endpoint<'a> {
    unary: Option<char>,
    value: Value<'a>,
}

impl<'a> Endpoint<'a> {
    pub(super) fn read(s: &'a str) -> Option<(Self, &'a str)> {
        let (unary, body) =
            if let Some(tail) = s.strip_prefix(r#"<mo lspace="0" rspace="0">−</mo>"#) {
                (Some('−'), tail)
            } else if let Some(tail) = s.strip_prefix(r#"<mo lspace="0" rspace="0">+</mo>"#) {
                (Some('+'), tail)
            } else {
                (None, s)
            };
        let (value, tail) = if let Some(frac) = body.strip_prefix("<mfrac>") {
            let (top, rest) = Argument::read(frac)?;
            let (bottom, rest) = Argument::read(rest)?;
            let tail = rest.strip_prefix("</mfrac>")?;
            let size = super::fraction_size(&top, &bottom);
            (Value::Ratio { top, bottom, size }, tail)
        } else if let Some((pair, tail)) = Pair::read(body) {
            (Value::Pair(pair), tail)
        } else if let Some((power, tail)) = powers::Power::read(body) {
            (Value::Power(power), tail)
        } else if let Some((index, tail)) = Index::read(body) {
            (Value::Index(index), tail)
        } else if let Some(tail) = body.strip_prefix("<mi>∞</mi>") {
            (Value::Infinity, tail)
        } else {
            let (glyph, tail) = atom(body)?;
            let atom = if glyph.is_ascii_digit() {
                Value::Digit(glyph)
            } else {
                Value::Letter {
                    glyph,
                    width: powers::advance(glyph)?,
                }
            };
            (atom, tail)
        };
        Some((Self { unary, value }, tail))
    }

    pub(super) fn ratio(&self) -> bool {
        matches!(self.value, Value::Ratio { .. })
    }

    pub(super) fn unsigned(&self) -> bool {
        self.unary.is_none()
    }

    pub(super) fn signs(&self) -> Option<SignSize> {
        match self.value {
            Value::Ratio { size, .. } => Some(size.signs()),
            // With TeX's delimiterfactor=901 a plain x^n fits the
            // 10pt natural sign; x^2 just crosses the 12pt threshold.
            Value::Power(_) | Value::Pair(_) => {
                let size = self.size();
                (size.requested() > 10.).then(|| size.signs())
            }
            _ => None,
        }
    }

    pub(super) fn size(&self) -> BoxSize {
        // Ordinary digits, letters and signs are shorter than the
        // smallest fence that surrounds a fraction.
        let width = match &self.value {
            Value::Ratio { size, .. } => return *size,
            Value::Index(label) => {
                return BoxSize {
                    width: label.width(),
                    above: 0.,
                    below: label.depth(),
                };
            }
            Value::Pair(pair) => {
                let (width, above, below) = pair.metrics();
                return BoxSize {
                    width: 10. * width,
                    above: 10. * above,
                    below: 10. * below,
                };
            }
            Value::Power(power) => {
                return BoxSize {
                    width: 10. * power.width,
                    above: 10. * power.height,
                    below: 10. * power.depth,
                };
            }
            Value::Digit(_) => 5.,
            Value::Letter { width, .. } => 10. * width,
            Value::Infinity => 10.,
        };
        BoxSize {
            width,
            above: 0.,
            below: 0.,
        }
    }

    pub(super) fn write(&self, out: &mut String) {
        if let Some(sign) = self.unary {
            write!(out, r#"<mo lspace="0" rspace="0">{sign}</mo>"#).unwrap();
        }
        match &self.value {
            Value::Ratio { top, bottom, .. } => {
                out.push_str("<mfrac>");
                top.write(false, out);
                bottom.write(true, out);
                out.push_str("</mfrac>");
            }
            Value::Index(label) => label.write(out),
            Value::Pair(pair) => pair.write(out),
            Value::Power(power) => power.write(out),
            Value::Infinity => out.push_str("<mi>∞</mi>"),
            Value::Digit(c) => write!(out, "<mn>{}</mn>", char::from(*c)).unwrap(),
            Value::Letter { glyph: c, width } => {
                let (h, d) = scripts::vertical(*c);
                write!(out,r#"<mpadded width="{width:.4}em" height="{h:.5}em" depth="{d:.5}em"><mi>{}</mi></mpadded>"#,char::from(*c)).unwrap();
            }
        }
    }
}
