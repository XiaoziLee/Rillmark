//! Combined scripts in a text-style fraction. All measurements here are
//! in TeX points for a 10pt document with 7pt arguments and 5pt scripts.
use super::{Glyph, lower_advance};
use std::fmt::{Display, Write};

// Match the TeX Live 2026 script boxes checked below. Two scripts
// need at least four rule thicknesses of clearance. When the upper script
// would sit below .8 times the x-height, raise the whole pair. In the
// 7pt face the rule is .33998pt and x-height is 3.01389pt.
fn shifts(low: Glyph, high: Glyph, denom: bool) -> (f32, f32) {
    let mut rise = if denom { 1.99998 } else { 3.01779 };
    let mut drop = 1.99998;
    let bottom = rise - high.depth;
    let gap = bottom + drop - low.height;
    let missing = 4.0 * 0.33998 - gap;
    if missing > 0.0 {
        let raise = (0.8 * 3.01389 - bottom).max(0.0);
        drop += missing - raise;
        rise += raise;
    }
    (rise, drop)
}

fn token(c: u8, out: &mut String) {
    let tag = if c.is_ascii_digit() { "mn" } else { "mi" };
    let glyph = char::from(c);
    write!(out, "<{tag}>{glyph}</{tag}>").unwrap();
}

pub(super) struct Metrics {
    pub(super) width: f32,
    pub(super) height: f32,
    pub(super) depth: f32,
    rise: f32,
    drop: f32,
}

pub(super) fn metrics(base: u8, advance: f32, low: Glyph, high: Glyph, denom: bool) -> Metrics {
    let (rise, drop) = shifts(low, high, denom);
    let x = lower_advance(base);
    let (upper_width, upper_height) = (high.width, high.height);
    // Only the exponent gets the base's italic correction. Either
    // script can determine the right edge of the argument.
    let width = (x + low.width).max(advance + upper_width) + 0.5;
    Metrics {
        width,
        height: rise + upper_height,
        depth: drop + low.depth,
        rise,
        drop,
    }
}

pub(super) fn write(
    base: u8,
    advance: f32,
    low: Glyph,
    high: Glyph,
    denom: bool,
    out: &mut String,
) {
    let x = lower_advance(base);
    paint(
        metrics(base, advance, low, high, denom),
        (x, advance),
        (low, high),
        denom,
        out,
        |o| token(base, o),
    );
}

// Both scripts start at the end of a fixed sign. The sign may be
// taller or deeper than the scripts, especially below the fraction bar.
pub(super) fn fixed_metrics(
    (advance, h, d): (f32, f32, f32),
    low: Glyph,
    high: Glyph,
    denom: bool,
) -> Metrics {
    let (rise, drop) = shifts(low, high, denom);
    Metrics {
        width: advance + low.width.max(high.width) + 0.5,
        height: h.max(rise + high.height),
        depth: d.max(drop + low.depth),
        rise,
        drop,
    }
}

pub(super) fn fixed(
    metrics: (f32, f32, f32),
    glyph: impl Display,
    low: Glyph,
    high: Glyph,
    denom: bool,
    out: &mut String,
) {
    let advance = metrics.0;
    let m = fixed_metrics(metrics, low, high, denom);
    paint(m, (advance, advance), (low, high), denom, out, |o| {
        write!(o, "{glyph}").unwrap()
    });
}

fn paint(
    m: Metrics,
    (x, advance): (f32, f32),
    (low, high): (Glyph, Glyph),
    denom: bool,
    out: &mut String,
    base: impl FnOnce(&mut String),
) {
    let Metrics {
        width,
        height,
        depth,
        rise,
        drop,
    } = m;
    let (width, height, depth) = (width / 7., height / 7., depth / 7.);
    let italic = (advance - x).max(0.0) / 5.0;
    let x = x / 7.;
    let lower = (1.729 - drop) / 5.0;
    let upper = (rise - if denom { 2.023 } else { 2.541 }) / 5.;
    write!(out,r#"<mpadded class="rm-frac-pair" width="{width:.5}em" height="{height:.5}em" depth="{depth:.5}em"><msubsup>"#).unwrap();
    write!(
        out,
        r#"<mpadded width="{x:.5}em" height=".43055em" depth="0">"#
    )
    .unwrap();
    base(out);
    write!(
        out,
        r#"</mpadded><mpadded height=".25em" depth="0" voffset="{lower:.5}em">"#
    )
    .unwrap();
    low.write(out);
    write!(
        out,
        r#"</mpadded><mpadded height=".25em" depth="0" lspace="{italic:.5}em" voffset="{upper:.5}em">"#
    )
    .unwrap();
    high.write(out);
    out.push_str("</mpadded></msubsup></mpadded>");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::render;

    #[test]
    fn script_pairs_use_measured_gaps_in_normal_and_cramped_style() {
        // TeX Live 2026, \tracingoutput=1, \showboxdepth=100.
        // Read the script vbox drop and subtract it from the top total,
        // then remove the exponent's own height to obtain its lift.
        for (sub, sup, cramped, h, d) in [
            (b'i', b'2', false, 3.01779, 1.99998),
            (b'i', b'2', true, 2.41111, 2.28116),
            (b'n', b'2', true, 1.99998, 1.99998),
            (b'i', b'j', false, 3.38332, 2.28116),
        ] {
            let (rise, drop) = shifts(Glyph::latin(sub), Glyph::latin(sup), cramped);
            assert!((rise - h).abs() < 0.0001 && (drop - d).abs() < 0.0001);
        }
    }

    #[test]
    fn mixed_fraction_keeps_pairs_as_msubsup_and_reserves_italic_space() {
        let html = &render(r"$\frac{x_i^2}{y_j}$，$\frac{T_i^2}{x_n^2}$", true)[0].html;
        assert_eq!(html.matches("<msubsup>").count(), 3, "{html}");
        assert_eq!(html.matches("rm-frac-pair").count(), 3);
        assert_eq!(html.matches("rm-frac-index").count(), 1);
        assert!(html.contains(r#"lspace="0.215"#), "{html}");
    }
}
