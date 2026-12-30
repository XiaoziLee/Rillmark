//! Text-style \left and \right around inline fractions and intervals.
//! The sign size follows the farther edge relative to the math axis.
mod endpoint;
mod matrix;
pub(in crate::markup::equations) use matrix::measured_matrix;
mod power;
use super::super::flat_script::Script;
use super::Argument;
use endpoint::Endpoint;
use power::Power;
use std::fmt::Write;

#[derive(Clone, Copy)]
struct BoxSize {
    width: f32,
    above: f32,
    below: f32,
}

fn measure(arg: &Argument, cramped: bool) -> (f32, f32, f32) {
    // The top-level 7pt terms and the 5pt scripts have different
    // advances. One half point follows each 5pt script.
    let term = |piece: &super::Term| {
        let (mut w, mut h, mut d) = piece.metrics();
        match piece.script {
            None => (),
            Some(super::Script::Power(c)) => {
                h = h.max(super::power_extent(c, cramped));
                w += c.width() + 0.5;
            }
            Some(super::Script::Index(c)) => {
                (w, d) = super::subscript(piece.base, c, d);
                w += c.width() + 0.5;
            }
            Some(super::Script::Pair(low, high)) => {
                let metrics = super::pair::metrics(piece.base, w, low, high, cramped);
                w = metrics.width;
                h = h.max(metrics.height);
                d = d.max(metrics.depth);
            }
        }
        (w, h, d)
    };
    let (mut w, mut h, mut d) = term(&arg.first);
    if let Some((op, piece)) = &arg.second {
        let (right, up, down) = term(piece);
        w += right + if *op == '+' { 6.1389 } else { 6.25 };
        h = h.max(up).max(4.33334);
        d = d.max(down).max(0.83334);
    }
    (w, h, d)
}

fn fraction_size(top: &Argument, bottom: &Argument) -> BoxSize {
    let (left, h, d) = measure(top, false);
    let (right, b, tail) = measure(bottom, true);
    // Reserve one rule below the lower edge of the line. TeX Live
    // reports axis=163840sp and rule=26213sp at 10pt. TeX rounds the
    // half-rule upward, which matters for x_i^2 over y_j^2.
    let clearance = (163840. - 13107. - 26213.) / 65536.;
    let below = 3.44841_f32.max(b - clearance) + tail;
    let above = h + 3.93732_f32.max(3.09997 + d);
    let width = left.max(right) + 2.4;
    BoxSize {
        width,
        above,
        below,
    }
}

// Display fractions in a cases column retain ten-point arguments.
// For a single letter or a digit on each side the fixed numerator and
// denominator shifts already satisfy TeX's three-rule clearance.
fn display_case(src: &str, out: &mut String) -> Option<(f32, f32)> {
    let body = src
        .strip_prefix(r#"<mo lspace="0" rspace="0">−</mo>"#)
        .or_else(|| src.strip_prefix(r#"<mo lspace="0" rspace="0">+</mo>"#))
        .unwrap_or(src);
    let args = body.strip_prefix(r#"<mfrac displaystyle="true">"#)?;
    let (num, rest) = super::atom(args)?;
    let (den, tail) = super::atom(rest)?;
    if tail != "</mfrac>" {
        return None;
    }
    let metrics = |c: u8| {
        if c.is_ascii_digit() {
            return Some((0.5_f32, 0.64444, 0.));
        }
        let (height, depth) = super::scripts::vertical(c);
        Some((super::super::powers::advance(c)?, height, depth))
    };
    let (nw, nh, _) = metrics(num)?;
    let (dw, _, dd) = metrics(den)?;
    let width = nw.max(dw) + 0.24 + if body.len() == src.len() { 0. } else { 0.77778 };
    let above = nh + 0.676508;
    let below = dd + 0.685951;
    write!(out,r#"<mpadded width="{width:.5}em" height="{above:.5}em" depth="{below:.5}em"><mrow>{src}</mrow></mpadded>"#).unwrap();
    Some((above * 10., below * 10.))
}

// Measure a complete, possibly signed fraction in a cases column. Reuse
// the same seven-point arguments and cramped denominator as matrices.
// The caller owns the row strut. A unary sign contributes one symbol.
pub(in super::super) fn case_fraction(src: &str, out: &mut String) -> Option<(f32, f32)> {
    if src.contains(r#"<mfrac displaystyle="true">"#) {
        return display_case(src, out);
    }
    let (cell, tail) = Endpoint::read(src)?;
    if !tail.is_empty() || !cell.ratio() {
        return None;
    }
    let size = cell.size();
    let width = size.width + if cell.unsigned() { 0. } else { 7.7778 };
    let above = size.above.max(10.08);
    let below = size.below.max(4.32);
    write!(
        out,
        r#"<mpadded width="{:.5}em" height="{:.5}em" depth="{:.5}em"><mrow>"#,
        width / 10.,
        above / 10.,
        below / 10.
    )
    .unwrap();
    cell.write(out);
    out.push_str("</mrow></mpadded>");
    Some((above, below))
}

#[derive(Clone, Copy, PartialOrd, Ord, Eq, PartialEq)]
enum SignSize {
    Short,
    Tall,
    Large,
}

impl BoxSize {
    // The default \delimiterfactor=901 compares both edges of the
    // expression with the 2.5pt axis. A descending j can be decisive.
    fn requested(self) -> f32 {
        1.802 * (self.above - 2.5).max(self.below + 2.5)
    }

    fn signs(self) -> SignSize {
        let requested = self.requested();
        if requested > 18. {
            SignSize::Large
        } else if requested > 12. {
            SignSize::Tall
        } else {
            SignSize::Short
        }
    }
}

impl SignSize {
    fn depth(self) -> f32 {
        match self {
            Self::Short => 3.50006,
            Self::Tall => 6.50009,
            Self::Large => 9.50012,
        }
    }
}

// 100,000ths of a text em. Use the same advances for the CSS paint
// slots and the compound width when an outer power is attached.
fn sign_width(c: char, size: Option<SignSize>) -> u32 {
    let (natural, short, tall, large) = match c {
        '(' | ')' => (38889, 45833, 59722, 73611),
        '[' | ']' => (27778, 41667, 47222, 52778),
        '{' | '}' => (50000, 58333, 66667, 75000),
        '⟨' | '⟩' => (38889, 47222, 61111, 75000),
        '|' => (27778, 33333, 33333, 33333),
        '‖' => (50000, 55556, 55556, 55556),
        _ => unreachable!("validated delimiter"),
    };
    match size {
        None => natural,
        Some(SignSize::Short) => short,
        Some(SignSize::Tall) => tall,
        Some(SignSize::Large) => large,
    }
}

fn sign(out: &mut String, c: char, size: Option<SignSize>) {
    let advance = sign_width(c, size);
    let Some(optical) = size else {
        // Blink otherwise reserves the largest possible stretch
        // variant for a single letter or even a two-digit interval.
        // The double bar is .398em in Latin Modern. Centre it in
        // TeX's .5em slot, even at natural height.
        let left = if c == '‖' { ".051em" } else { "0" };
        write!(out,r#"<mpadded width=".{advance:05}em" height=".75em" depth=".25em" lspace="{left}"><mo stretchy="false" lspace="0" rspace="0">{c}</mo></mpadded>"#).unwrap();
        return;
    };
    // Latin Modern Math variants v2, v4 and v6 match cmex10's 12pt,
    // 18pt and 24pt drawings. Select just below each height to avoid
    // round-up into the next size. Do not scale these curved outlines.
    let (h, d, size) = match optical {
        SignSize::Short => (".85", ".35", "1.18"),
        SignSize::Tall => ("1.15", ".65", "1.78"),
        SignSize::Large => ("1.45", ".95", "2.38"),
    };
    if !matches!(c, '|' | '‖') {
        // A zero-advance strut keeps WebKit from shifting the selected
        // variant towards the numerator when an exponent increases its
        // ascent. Give the mo a local stretch target on the math axis.
        write!(out,r#"<mpadded width=".{advance:05}em" height="{h}em" depth="{d}em"><mo lspace="0" rspace="0" minsize="{size}em" maxsize="{size}em">{c}</mo><mspace width="0" height="{h}em" depth="{d}em"/></mpadded>"#).unwrap();
        return;
    }
    // The Latin Modern Math outlines have a 1em vertical extent and
    // .278/.398em advances. Centre them in TeX's 1/3 and 5/9 em slots.
    let left = if c == '|' { ".02767" } else { ".07878" };
    write!(out,r#"<mpadded width=".{advance:05}em" height="{h}em" depth="{d}em" lspace="{left}em"><mo stretchy="false" lspace="0" rspace="0">{c}</mo></mpadded>"#).unwrap();
}

pub(in super::super) fn mark(prefix: &str, row: &str, out: &mut String) -> Option<usize> {
    let powered = row.strip_prefix("<msup>");
    let body = powered.unwrap_or(row).strip_prefix("<mrow><mo>")?;
    let c = body.chars().next()?;
    if !matches!(c, '(' | '[' | '{' | '⟨' | '|' | '‖') {
        return None;
    }
    let inner = body[c.len_utf8()..].strip_prefix("</mo>")?;
    let (first, rest) = Endpoint::read(inner)?;
    let (separator, rest) = if let Some(tail) = rest.strip_prefix("<mo>,</mo>") {
        (Some(','), tail)
    } else if let Some(tail) = rest.strip_prefix("<mo>+</mo>") {
        (Some('+'), tail)
    } else if let Some(tail) = rest.strip_prefix("<mo>−</mo>") {
        (Some('−'), tail)
    } else {
        (None, rest)
    };
    let (second, rest) = if let Some(sep) = separator {
        let (second, rest) = Endpoint::read(rest)?;
        if sep != ',' && (!second.unsigned() || !first.unsigned() && !second.ratio()) {
            return None;
        }
        (Some(second), rest)
    } else {
        if first.ratio() && !first.unsigned() {
            return None;
        }
        (None, rest)
    };
    let end = rest.strip_prefix("<mo>")?;
    let right = end.chars().next()?;
    let tail = end[right.len_utf8()..].strip_prefix("</mo></mrow>")?;
    match (c, right) {
        ('(' | '[', ')' | ']') => (),
        ('{', '}') | ('⟨', '⟩') | ('|', '|') | ('‖', '‖') if separator != Some(',') => (),
        _ => return None,
    }
    // Both endpoints share the height of the larger fraction. Plain
    // digits and variables do not need an extended sign.
    let size = first.signs().max(second.as_ref().and_then(Endpoint::signs));
    let kind = match (c == right, size) {
        (true, None) => "rm-text-bars rm-bars-natural",
        (true, Some(SignSize::Large)) => "rm-text-bars rm-bars-large",
        (true, Some(SignSize::Tall)) => "rm-text-bars rm-bars-tall",
        (true, _) => "rm-text-bars",
        (false, Some(SignSize::Large)) => "rm-text-pair rm-pair-large",
        (false, Some(SignSize::Tall)) => "rm-text-pair rm-pair-tall",
        (false, _) => "rm-text-pair",
    };
    // A power on an entire interval is ambiguous. Keep its native
    // layout, and only act on compact, flat scripts.
    let (power, tail) = if powered.is_some() {
        if separator == Some(',') || !first.unsigned() {
            return None;
        }
        let mut upper = Script::default();
        let rest = upper.read(tail)?;
        let tail = rest.strip_prefix("</msup>")?;
        (
            Some(Power::new(upper, size, c, right, &first, second.as_ref())),
            tail,
        )
    } else {
        (None, tail)
    };
    out.push_str(prefix);
    if let Some(power) = &power {
        power.start(out);
    }
    write!(out, r#"<mrow class="{kind}">"#).unwrap();
    sign(out, c, size);
    first.write(out);
    if let (Some(second), Some(sep)) = (second, separator) {
        // A TeX punctuation atom contributes 3mu after the comma.
        // A binary operator adds 4mu on each side in text style.
        if sep == ',' {
            out.push_str(r#"<mo lspace="0" rspace=".166667em">,</mo>"#);
        } else {
            write!(
                out,
                r#"<mo lspace=".222222em" rspace=".222222em">{sep}</mo>"#
            )
            .unwrap();
        }
        second.write(out);
    }
    sign(out, right, size);
    out.push_str("</mrow>");
    if let Some(power) = power {
        power.end(out);
    }
    Some(row.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn inline_bar_sizes_follow_the_farthest_edge_of_plain_fractions() {
        for (expr, tall) in [
            ("12", false),
            ("ab", false),
            ("xy", true),
            ("yx", false),
            ("fx", true),
            ("jx", false),
            ("{1+x}{1-x}", true),
        ] {
            for (l, r) in [("|", "|"), (r"\lvert", r"\rvert"), (r"\lVert", r"\rVert")] {
                let src = format!(r"$\left{l}\frac {expr}\right{r}$");
                let html = &render(&src, true)[0].html;
                assert!(html.contains("rm-text-bars"), "{src} {html}");
                assert_eq!(
                    html.matches("rm-bars-tall").count(),
                    usize::from(tall),
                    "{src} {html}"
                );
                assert_eq!(html.matches(r#"stretchy="false""#).count(), 2);
            }
        }
    }

    #[test]
    fn optical_pairs_are_matched_and_sized_without_scaling_the_fraction() {
        for (l, r) in [
            ("(", ")"),
            ("[", "]"),
            (r"\{", r"\}"),
            (r"\langle", r"\rangle"),
        ] {
            for (expr, size) in [("12", "1.18"), ("xy", "1.78"), ("{1+x}{1-x}", "1.78")] {
                let src = format!(r"$\left{l}\frac {expr}\right{r}$");
                let html = &render(&src, true)[0].html;
                assert_eq!(html.matches("rm-text-pair").count(), 1, "{src} {html}");
                assert_eq!(html.matches(&format!("minsize=\"{size}em\"")).count(), 2);
                let (h, d) = if size == "1.78" {
                    ("1.15", ".65")
                } else {
                    (".85", ".35")
                };
                let strut = format!(r#"<mspace width="0" height="{h}em" depth="{d}em"/>"#);
                assert_eq!(html.matches(&strut).count(), 2, "{src} {html}");
                assert_eq!(html.matches("<mfrac>").count(), 1);
            }
        }
    }

    #[test]
    fn mixed_intervals_preserve_both_ends_and_size_from_the_larger_fraction() {
        for (expr, left, right, tall) in [
            (r"\left[0,1\right)", '[', ')', false),
            (r"\left(-\infty,\frac12\right]", '(', ']', false),
            (r"\left(\frac12\right]", '(', ']', false),
            (r"\left[\frac12,1\right)", '[', ')', false),
            (r"\left(0,\frac xy\right]", '(', ']', true),
            (r"\left[\frac xy,\frac ab\right)", '[', ')', true),
        ] {
            let html = &render(&format!(r"${expr}$"), true)[0].html;
            assert_eq!(html.matches("rm-text-pair").count(), 1, "{html}");
            assert_eq!(
                html.matches("rm-pair-tall").count(),
                usize::from(tall),
                "{html}"
            );
            assert!(
                html.contains(&format!(">{left}</mo>")) && html.contains(&format!(">{right}</mo>")),
                "{html}"
            );
            assert_eq!(
                html.matches("</mfrac>").count(),
                expr.matches(r"\frac").count()
            );
            assert_eq!(html.matches(">,</mo>").count(), expr.matches(',').count());
        }
    }

    #[test]
    fn powered_fraction_sizes_use_the_actual_numerator_and_denominator_lifts() {
        for (expr, tall, count) in [
            (r"\left(\frac{x^2}{2}\right)", true, 1),
            (r"\left(\frac{1}{x^2}\right)", false, 1),
            (r"\left\{\frac{x^n}{2}\right\}", false, 1),
            (r"\left|\frac{x^2}{y}\right|", true, 1),
            (r"\left\lVert\frac{a^2}{b^2}\right\rVert", true, 2),
            (r"\left[\frac{x^2+y^2}{a^2+b^2}\right]", true, 4),
            (r"\left(0,\frac{1}{x^2}\right]", false, 1),
        ] {
            let html = &render(&format!(r"${expr}$"), true)[0].html;
            assert!(
                html.contains("rm-text-pair") || html.contains("rm-text-bars"),
                "{expr} {html}"
            );
            assert_eq!(html.contains("-tall"), tall, "{expr} {html}");
            assert_eq!(
                html.matches("rm-frac-power").count(),
                count,
                "{expr} {html}"
            );
            assert_eq!(html.matches("<msup>").count(), count, "{expr} {html}");
        }
    }

    #[test]
    fn spaced_binary_signs_are_distinct_from_unary_and_interval_punctuation() {
        for expr in [
            r"\left(1+2\right)",
            r"\left(x-y\right)",
            r"\left(1+\frac1n\right)",
            r"\left(\frac12+x\right)",
            r"\left|\frac12+x\right|",
            r"\left(\frac12-\frac13\right)",
            r"\left(\frac{x+1}{x-1}-y\right)",
            r"\left[1-\frac{x^2}{2}\right]",
        ] {
            let html = &render(&format!(r"${expr}$"), true)[0].html;
            assert_eq!(
                html.matches(r#"lspace=".222222em" rspace=".222222em""#)
                    .count(),
                1,
                "{expr} {html}"
            );
            assert_eq!(
                html.matches("<mfrac>").count(),
                expr.matches(r"\frac").count()
            );
            assert!(html.contains("rm-text-pair") || html.contains("rm-text-bars"));
        }
        for src in [
            r"$\left(1+2+3\right)$",
            r"$\left(1+2+\frac12\right)$",
            r"$\left(\frac12+\,-x\right)$",
            r"$\left(-\frac12,+\infty\right]$",
            r"$$\left(1+\frac1n\right)$$",
        ] {
            assert!(!render(src, true)[0].html.contains(".222222em"), "{src}");
        }
    }

    #[test]
    fn an_outer_exponent_follows_the_actual_top_of_the_delimited_fraction() {
        for (expr, width, height) in [
            (r"\left(x+1\right)^n", 36.15855, 8.04169),
            (r"\left[x+1\right]^2", 32.97913, 9.53891),
            (r"\left(\frac12\right)^2", 20.03897, 10.53896),
            (r"\left(\frac{x}{y}\right)^2", 23.36531, 13.53899),
            (r"\left(\frac{a^n}{n}\right)^2", 25.29448, 11.14679),
            (r"\left(1+\frac1n\right)^n", 39.17552, 9.04173),
            (r"\left(\frac ab+\frac ba\right)^2", 39.35027, 10.83733),
            (r"\left\lVert\frac xy\right\rVert^2", 22.532, 13.539),
        ] {
            let html = &render(&format!(r"${expr}$"), true)[0].html;
            let body = html
                .split_once(r#"class="rm-fence-power""#)
                .unwrap_or_else(|| panic!("{expr} {html}"))
                .1;
            for (name, pt) in [("width", width), ("height", height)] {
                let measured = body
                    .split_once(&format!("{name}=\""))
                    .unwrap()
                    .1
                    .split_once("em\"")
                    .unwrap()
                    .0
                    .parse::<f64>()
                    .unwrap()
                    * 10.;
                assert!(
                    (measured - pt).abs() < 0.001,
                    "{expr} {name} {measured} {pt}"
                );
            }
        }
        for src in [
            r"$\left(\frac12\right)^{x^2}$",
            r"$\left(\frac12\right)^{x+\aleph}$",
            r"$\left(\frac12,1\right]^2$",
            r"$x^{\left(\frac12\right)^2}$",
            r"$$\left(\frac12\right)^2$$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-fence-power"),
                "{src} {html}"
            );
            assert_eq!(html.matches("<mfrac>").count(), 1);
        }
    }

    #[test]
    fn fraction_indices_contribute_their_shift_and_descenders_to_each_sign() {
        for (expr, tall, count) in [
            (r"\left(\frac{x_i}{1}\right)", false, 1),
            (r"\left(\frac{x_{ij}}{1}\right)", false, 1),
            (r"\left(\frac{1}{x_{i+1}}\right)", true, 1),
            (r"\left(\frac{1}{x_i}\right)", true, 1),
            (r"\left(\frac{x_1+x_2}{2}\right)", false, 2),
            (r"\left|\frac{x_i}{x_j}\right|", true, 2),
            (r"\left(\frac{x_i}{y_j}\right)^2", true, 2),
        ] {
            let html = &render(&format!(r"${expr}$"), true)[0].html;
            assert!(
                html.contains("rm-text-pair") || html.contains("rm-text-bars"),
                "{expr} {html}"
            );
            assert_eq!(html.contains("-tall"), tall, "{expr} {html}");
            assert_eq!(
                html.matches("rm-frac-index").count(),
                count,
                "{expr} {html}"
            );
            assert_eq!(html.matches("<msub>").count(), count, "{expr} {html}");
        }
        for src in [
            r"$\left(\frac{x_{ijk}}{1}\right)$",
            r"$\left(\frac{1}{x_{i+1+j}}\right)$",
            r"$$\left(\frac{x_i}{1}\right)$$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-text-pair"),
                "{src} {html}"
            );
        }
    }

    #[test]
    fn double_scripts_can_reach_past_the_sign_or_select_a_larger_sign() {
        for (expr, kind, count) in [
            (r"\left(\frac{x_i^2}{y_j^2}\right)", "rm-pair-tall", 2),
            (r"\left(\frac{x_j^j}{x_j^j}\right)", "rm-pair-large", 2),
            (
                r"\left\lVert\frac{x_j^j}{x_j^j}\right\rVert",
                "rm-bars-large",
                2,
            ),
            (r"\left|\frac{1}{x_i^2}\right|", "rm-bars-tall", 1),
            (r"\left[\frac{x_i^2}{x_i}\right]", "rm-pair-tall", 1),
            (
                r"\left(\frac{x_i^2-y_i^2}{x_j^2+y_j^2}\right)",
                "rm-pair-tall",
                4,
            ),
        ] {
            let html = &render(&format!(r"${expr}$"), true)[0].html;
            assert!(html.contains(kind), "{expr} {html}");
            assert_eq!(html.matches("rm-frac-pair").count(), count);
            assert_eq!(html.matches("<msubsup>").count(), count);
        }
        let html = &render(r"$\left(\frac{x_i^2}{y_j^2}\right)^2$", true)[0].html;
        assert!(html.contains(r#"depth="0.69867em""#), "{html}");
        for src in [
            r"$\left(\frac{x_i^{n+1}}{y_j^2}\right)$",
            r"$\left(\frac{1}{x_{i+1}^2}\right)$",
            r"$$\left(\frac{x_i^2}{y_j^2}\right)$$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-text-pair"),
                "{src} {html}"
            );
        }
    }

    #[test]
    fn an_inner_power_selects_the_first_sign_that_meets_the_axis_clearance() {
        for (expr, size) in [
            (r"\left(x^n\right)", false),
            (r"\left(x^2\right)", true),
            (r"\left(x^2+y^2\right)", true),
            (r"\left(x^{i+j}\right)", true),
            (r"\left(x^{mn}\right)", false),
            (r"\left(x^m+y^n\right)^2", false),
            (r"\left(x_i+y^2\right)", true),
            (r"\left(-x^2\right)", true),
            (r"\left[x^2,y^2\right]", true),
        ] {
            let h = &render(&format!("${expr}$"), true)[0].html;
            assert!(
                h.contains("rm-text-pair") && h.contains("rm-inline-power"),
                "{h}"
            );
            assert_eq!(
                h.matches("minsize=\"1.18em\"").count(),
                2 * usize::from(size),
                "{h}"
            );
            assert_eq!(
                expr.matches('^').count(),
                h.matches("<msup>").count(),
                "{h}"
            );
        }
        for expr in [
            r"$\left(x^{i+j^2}\right)$",
            r"$\left(x^2_{i^j}\right)$",
            r"$\left(x^\aleph\right)$",
            r"$$\left(x^2\right)$$",
        ] {
            let h = &render(expr, true)[0].html;
            assert!(h.contains("<math") && !h.contains("rm-text-pair"), "{h}");
        }
    }

    #[test]
    fn multi_token_outer_powers_share_the_measured_script_advances() {
        for (tex, width, height) in [
            (r"\left(x+1\right)^{n+1}", 46.2836, 9.53891),
            (r"\left(x+1\right)^{2n-1}", 50.38083, 9.53891),
            (r"\left(1+\frac1n\right)^{n+1}", 49.30057, 10.53896),
            (r"\left(\frac12\right)^{12}", 24.0251, 10.53896),
            (r"\left(\frac12\right)^{x+y}", 31.03323, 10.36119),
            (r"\left(\frac12\right)^{-1}", 26.28899, 10.53896),
            (r"\left(\frac{x_i}{y_j}\right)^{n+1}", 37.70427, 13.53899),
        ] {
            let h = &render(&format!("${tex}$"), true)[0].html;
            let attr = h
                .split_once(r#"class="rm-fence-power""#)
                .unwrap_or_else(|| panic!("{tex} {h}"))
                .1
                .split_once('>')
                .unwrap()
                .0;
            for (key, pt) in [("width", width), ("height", height)] {
                let actual = attr
                    .split_once(&format!("{key}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f64>()
                    .unwrap();
                assert!((10. * actual - pt).abs() < 0.002, "{tex} {h}");
            }
            assert_eq!(
                h.matches("<mpadded").count(),
                h.matches("</mpadded>").count(),
                "{tex} {h}"
            );
        }
    }

    #[test]
    fn natural_height_sums_and_powers_do_not_resize_the_signs() {
        for src in [
            r"$\left(x+y\right)$",
            r"$\left(x-1\right)^2$",
            r"$\left\lVert x-y\right\rVert^n$",
            r"$\left[x+1\right]^m$",
        ] {
            let h = &render(src, true)[0].html;
            assert_eq!(h.matches(r#"stretchy="false""#).count(), 2, "{h}");
            assert_eq!(h.matches(r#"lspace=".222222em""#).count(), 1, "{h}");
            assert!(!h.contains("minsize"), "{h}");
            assert_eq!(h.contains("rm-fence-power"), src.contains('^'), "{h}");
        }
        for src in [
            r"$\left(x+1\right)^{n+1+x+y}$",
            r"$\left(x+\sqrt y\right)^2$",
            r"$\bigl(x+y\bigr)^2$",
            r"$\left(x,y\right)^2$",
            r"$$\left(x+y\right)^2$$",
        ] {
            let h = &render(src, true)[0].html;
            assert!(
                h.contains("<math") && !h.contains("rm-fence-power"),
                "{src} {h}"
            );
        }
    }

    #[test]
    fn indexed_terms_keep_their_descent_without_oversizing_the_delimiters() {
        for (s, count, depth) in [
            (r"$\left(x_i\right)^2$", 1, "0.25000"),
            (r"$\left(y_j\right)^2$", 1, "0.28611"),
            (r"$\left\lVert x_i-y_j\right\rVert^2$", 2, "0.28611"),
            (r"$\left(x_i+\frac12\right)^2$", 1, "0.35001"),
        ] {
            let h = &render(s, true)[0].html;
            assert!(h.contains("rm-fence-power"), "{s} {h}");
            assert_eq!(h.matches("rm-single-index").count(), count, "{h}");
            assert!(
                h.contains(&format!("depth=\"{depth}em\"><msup>")),
                "{s} {h}"
            );
            assert_eq!(h.matches("<msub>").count(), count, "{h}");
        }
        let h = &render(r"$\left(x_i\right)$", true)[0].html;
        assert!(
            h.contains("rm-text-pair") && h.contains("rm-single-index"),
            "{h}"
        );
        assert_eq!(h.matches("stretchy=\"false\"").count(), 2);
        for s in [r"$\left(x_{ij}\right)$", r"$\left(x_{i+1}\right)$"] {
            let h = &render(s, true)[0].html;
            assert!(
                h.contains("rm-text-pair") && h.contains("rm-flat-index"),
                "{h}"
            );
            assert_eq!(h.matches("stretchy=\"false\"").count(), 2);
        }
        for s in [
            r"$\left(x_{i^j}\right)$",
            r"$\left(x_i^{2^n}\right)$",
            r"$\left(x_\aleph\right)$",
            r"$$\left(x_i\right)$$",
        ] {
            let h = &render(s, true)[0].html;
            assert!(
                h.contains("<math") && !h.contains("rm-text-pair"),
                "{s} {h}"
            );
        }
    }

    #[test]
    fn tall_script_pairs_can_change_the_fence_or_overhang_its_ink() {
        // TeX Live 2026, 10pt article. A 12pt sign has depth 3.50006pt.
        // x_j^2 extends below it but the threshold for 18pt is not
        // crossed until a high exponent forces the next size.
        for (tex, kind, depth) in [
            (r"\left(y_0^n\right)", "stretchy=\"false\"", 2.5),
            (r"\left(x_i^2\right)", "minsize=\"1.18em\"", 3.50006),
            (r"\left(x^2_i\right)", "minsize=\"1.18em\"", 3.50006),
            (r"\left(x_j^2\right)", "minsize=\"1.18em\"", 3.96402),
            (r"\left(a_j^j\right)", "rm-pair-tall", 6.50009),
        ] {
            let h = &render(&format!("${tex}^2$"), true)[0].html;
            assert!(
                h.contains("rm-inline-pair") && h.contains("rm-fence-power") && h.contains(kind),
                "{tex} {h}"
            );
            let got = h
                .split_once("depth=\"")
                .unwrap()
                .1
                .split_once("em")
                .unwrap()
                .0
                .parse::<f32>()
                .unwrap();
            assert!((10. * got - depth).abs() < 0.002, "{tex} {h}");
        }
        for tex in [
            r"\left(x_i^2,y_j^2\right)^2",
            r"\left(x_i^{n^2}\right)^2",
            r"\left(x_\aleph^2\right)^2",
        ] {
            let h = &render(&format!("${tex}$"), true)[0].html;
            assert!(
                !h.contains("rm-fence-power") && h.contains("<msubsup>"),
                "{tex} {h}"
            );
        }
    }

    #[test]
    fn a_single_ordinary_operand_keeps_the_natural_sign_after_a_large_operator() {
        for expr in [
            r"\sum_{i=1}^n\left(x\right)",
            r"2\prod_{k=1}^n\left[\infty\right]",
            r"\int_0^1\left\{-1\right\}",
            r"\left\langle a\right\rangle",
            r"\left|x\right|",
            r"\left\lVert x\right\rVert",
        ] {
            let html = &render(&format!(r"${expr}$"), true)[0].html;
            assert!(
                html.contains("rm-text-pair") || html.contains("rm-bars-natural"),
                "{expr} {html}"
            );
            assert_eq!(
                html.matches(r#"height=".75em" depth=".25em""#).count(),
                2,
                "{expr} {html}"
            );
        }
        for src in [
            r"$\left(x_{i+\aleph}\right)$",
            r"$\left(x\right.$",
            r"$\left(\sqrt x\right)$",
            r"$\left(\frac{a+b+c}{x}\right)$",
            r"$$\left(x\right)$$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-text-pair"),
                "{src} {html}"
            );
        }
    }

    #[test]
    fn no_optical_pair_for_unmatched_faces_explicit_sizes_script_and_display_contexts() {
        for src in [
            r"$\left\{\frac12\right]$",
            r"$\left(\frac12,a,b\right]$",
            r"$\left[0,\frac{1}{a+b+c}\right)$",
            r"$\left[\frac12\right.$",
            r"$\left(\frac12+x+y\right)$",
            r"$\left(\dfrac12\right)$",
            r"$x^{\left(\frac12\right)}$",
            r"$\left\{\frac{x^{n+\aleph}}{2}\right\}$",
            r"$\big(\frac12\big)$",
            r"$$\left(\frac12\right)$$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-text-pair"),
                "{src} {html}"
            );
        }
    }

    #[test]
    fn explicit_unpaired_nested_and_resized_bars_keep_native_layout() {
        for src in [
            r"$|\frac12|$",
            r"$\left|\frac12\right.$",
            r"$\left|\frac12\right\Vert$",
            r"$\left|\frac{x^{123}}{y}\right|$",
            r"$x^{\left|\frac12\right|}$",
            r"$\left|\dfrac12\right|$",
            r"$$\left|\frac12\right|$$",
            r"$\left|\frac12+x+y\right|$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-text-bars"),
                "{src} {html}"
            );
        }
    }
}
