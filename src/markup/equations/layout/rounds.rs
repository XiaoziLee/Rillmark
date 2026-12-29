//! Optical sizes for direct display binomials and delimiter pairs around
//! simple fractions and integrals. A tall script, nested fraction, explicit delimiter or
//! unknown face keeps the converter's native stretching behavior.

const LEFT: &str = r#"<mrow><mo class="rm-round">(</mo>"#;
const RIGHT: &str = r#"</mfrac><mo class="rm-round">)</mo></mrow>"#;

fn atom(s: &str) -> Option<&str> {
    if let Some(s) = s.strip_prefix("<mn>") {
        let count = s.bytes().take_while(u8::is_ascii_digit).count();
        if count > 0 {
            return s[count..].strip_prefix("</mn>");
        }
    }
    let s = s.strip_prefix("<mi>")?;
    if !s.as_bytes().first()?.is_ascii_alphabetic() {
        return None;
    }
    s[1..].strip_prefix("</mi>")
}

fn flat(s: &str) -> Option<&str> {
    if let Some(s) = s.strip_prefix("<mrow>") {
        let mut s = atom(s)?;
        while let Some(next) = s
            .strip_prefix("<mo>+</mo>")
            .or_else(|| s.strip_prefix("<mo>−</mo>"))
        {
            s = atom(next)?;
        }
        s.strip_prefix("</mrow>")
    } else {
        atom(s)
    }
}

// The next optical size is needed for a tall numerator or a low descender.
fn short_fraction(top: &str, bottom: &str) -> bool {
    let low = top
        .strip_prefix("<mi>")
        .and_then(|s| s.chars().next())
        .is_some_and(|c| "acegmnopqrsuvwxyz".contains(c));
    let deep = bottom
        .strip_prefix("<mi>")
        .is_some_and(|s| s.starts_with(['g', 'j', 'p', 'q', 'y']));
    low && !deep
}

// A single ordinary term before a fraction does not change the
// fraction's vertical extent. Require the matching right delimiter.
fn shifted_fraction(start: &str) -> Option<&str> {
    let after = atom(start)?;
    let frac = after
        .strip_prefix("<mo>+</mo>")
        .or_else(|| after.strip_prefix("<mo>−</mo>"))?;
    let num = frac.strip_prefix("<mfrac>")?;
    let den = atom(num)?;
    let tail = atom(den)?;
    (tail.starts_with(RIGHT) || tail.starts_with("</mfrac><mo>)</mo></mrow>")).then_some(frac)
}

pub(super) fn before_shifted_fraction(body: &str) -> bool {
    body.strip_prefix("(</mo>")
        .and_then(shifted_fraction)
        .is_some()
}

fn round_pair(row: &str) -> Option<(usize, usize, &'static str)> {
    let inner = row.strip_prefix(LEFT)?;
    let frac = if inner.starts_with("<mfrac") {
        inner
    } else {
        shifted_fraction(inner)?
    };
    let (attributes, top) = frac.strip_prefix("<mfrac")?.split_once('>')?;
    let bottom = flat(top)?;
    let right = flat(bottom)?;
    if !right.starts_with(RIGHT) {
        return None;
    }
    let sizing = match attributes {
        r#" linethickness="0" displaystyle="false""# => r#" minsize="1.15em" maxsize="1.15em""#,
        r#" linethickness="0""# | r#" linethickness="0" displaystyle="true""# => {
            r#" minsize="2.1em""#
        }
        "" | r#" displaystyle="true""#
            if !top.starts_with("<mrow>") && !bottom.starts_with("<mrow>") =>
        {
            if short_fraction(top, bottom) && frac.len() < inner.len() {
                // At high zoom Gecko can switch to the narrow pieces of
                // an assembled parenthesis unless the minimum is fixed.
                r#" minsize="1.79em" maxsize="1.79em""#
            } else if short_fraction(top, bottom) {
                r#" maxsize="1.79em""#
            } else {
                r#" minsize="2.1em""#
            }
        }
        _ => return None,
    };
    Some((
        r#"<mrow><mo class="rm-round""#.len(),
        row.len() - right.len() + r#"</mfrac><mo class="rm-round""#.len(),
        sizing,
    ))
}

const ANGLE: &str = "<mrow><mo>⟨</mo>";
const BAR: &str = "<mrow><mo>|</mo>";

// A display integral spans 2.222 em. Browsers can choose a 2.1 em
// delimiter, which leaves its tips outside. Only consume plain terms,
// fixed parentheses and thin spaces. Never cap an arbitrary formula.
fn after_integral(s: &str) -> Option<&str> {
    let mut rest = s.strip_prefix(r#"<mo lspace="0">∫</mo>"#)?;
    while let Some(next) = atom(rest)
        .or_else(|| rest.strip_prefix(r#"<mi class="rm-kern-f">f</mi>"#))
        .or_else(|| rest.strip_prefix(r#"<mo stretchy="false">(</mo>"#))
        .or_else(|| rest.strip_prefix(r#"<mo stretchy="false">)</mo>"#))
        .or_else(|| rest.strip_prefix(r#"<mspace width="0.16666667em"/>"#))
    {
        rest = next;
    }
    Some(rest)
}

fn pair(row: &str) -> Option<(usize, usize, &'static str)> {
    if row.starts_with(LEFT) {
        return round_pair(row);
    }
    let (angle, body, close) = if let Some(s) = row.strip_prefix(ANGLE) {
        (true, s, "<mo>⟩</mo></mrow>")
    } else {
        (false, row.strip_prefix(BAR)?, "<mo>|</mo></mrow>")
    };
    let (short, mut right) = if let Some(top) = body.strip_prefix("<mfrac>") {
        let bottom = atom(top)?;
        (
            short_fraction(top, bottom),
            atom(bottom)?.strip_prefix("</mfrac>")?,
        )
    } else {
        (false, after_integral(body)?)
    };
    if angle && let Some(rhs) = right.strip_prefix("<mo>,</mo>") {
        right = atom(rhs)?;
    }
    if !right.starts_with(close) {
        return None;
    }
    let sizing = match (angle, short) {
        (true, true) => r#" class="rm-inner" minsize="1.79em" maxsize="1.79em""#,
        (true, false) => r#" class="rm-inner" minsize="2.39em" maxsize="2.39em""#,
        (false, true) => r#" class="rm-absolute" minsize="1.8em" maxsize="1.8em""#,
        (false, false) => r#" class="rm-absolute" minsize="2.49em" maxsize="2.49em""#,
    };
    Some((
        "<mrow><mo".len(),
        row.len() - right.len() + "<mo".len(),
        sizing,
    ))
}

pub(super) fn size(html: String) -> String {
    if !html.starts_with(r#"<math display="block">"#)
        || !(html.contains(LEFT) || html.contains(ANGLE) || html.contains(BAR))
    {
        return html;
    }
    let mut depth = 0usize;
    let mut out = String::new();
    let mut start = 0;
    for (at, _) in html.match_indices('<') {
        let tag = &html[at..];
        if tag.starts_with("</") {
            depth = depth.saturating_sub(1);
            continue;
        }
        if tag
            .split_once('>')
            .is_some_and(|(open, _)| open.ends_with('/'))
        {
            continue;
        }
        // A base of a power still has display size. Never descend into
        // scripts, denominator cells or explicitly compact style changes.
        // A named function's operand has an extra mrow. Only follow
        // the base of a power, never its exponent, across that row.
        const APPLY: &str = "&ApplyFunction;</mo>";
        let prefix = &html[..at];
        let power = prefix.strip_suffix("<msup>");
        let display = match depth {
            1 => true,
            2 => power.is_some() || prefix.ends_with(APPLY),
            3 => power.is_some_and(|s| s.ends_with(APPLY)),
            _ => false,
        };
        if display && let Some((left, right, attrs)) = pair(tag) {
            let a = at + left;
            let b = at + right;
            out.push_str(&html[start..a]);
            out.push_str(attrs);
            out.push_str(&html[a..b]);
            out.push_str(attrs);
            start = b;
        }
        depth += 1;
    }
    if start == 0 {
        return html;
    }
    out.push_str(&html[start..]);
    out
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn shifted_display_fractions_reach_the_base_inside_a_limit() {
        for (source, size) in [
            (r"\lim_{n\to\infty}\left(1+\frac1n\right)^n=e", "2.1em"),
            (r"\left(1-\frac rn\right)^n", "1.79em"),
            (r"\left(x+\frac yz\right)", "1.79em"),
        ] {
            let html = &render(&format!("$${source}$$"), false)[0].html;
            assert_eq!(
                html.matches(&format!("minsize=\"{size}\"")).count(),
                2,
                "{html}"
            );
            if size == "1.79em" {
                assert_eq!(html.matches(r#"maxsize="1.79em""#).count(), 2, "{html}");
            }
        }
        for source in [
            r"$\left(1+\frac1n\right)^n$",
            r"$$x^{\left(1+\frac1n\right)}$$",
            r"$$\left(1+\frac{1}{n^2}\right)^n$$",
            r"$$\left(1+\frac{1}{n}\right]$$",
            r"$$\left(\frac{1}{x}+\frac{1}{n}\right)$$",
        ] {
            let html = &render(source, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("2.1em") && !html.contains("1.79em"),
                "{html}"
            );
        }
    }

    #[test]
    fn matched_angles_and_bars_follow_short_fractions_and_integrals() {
        for (source, class, size) in [
            (r"\left\langle\frac ab,y\right\rangle", "rm-inner", "1.79em"),
            (r"\left\langle\frac xy,y\right\rangle", "rm-inner", "2.39em"),
            (
                r"\left\langle\int f(x)\,dx,y\right\rangle",
                "rm-inner",
                "2.39em",
            ),
            (r"\left|\frac ab\right|", "rm-absolute", "1.8em"),
            (r"\left|\frac 12\right|", "rm-absolute", "2.49em"),
            (r"\left|\int x\,dx\right|", "rm-absolute", "2.49em"),
        ] {
            let html = &render(&format!("$${source}$$"), false)[0].html;
            assert_eq!(html.matches(class).count(), 2, "{html}");
            assert_eq!(
                html.matches(&format!(r#"minsize="{size}""#)).count(),
                2,
                "{html}"
            );
        }
        for source in [
            r"$\left|\frac ab\right|$",
            r"$$\left\langle\frac ab\right|$$",
            r"$$\left\langle\frac ab,\sqrt{x}\right\rangle$$",
            r"$$\left\langle\frac ab,y^2\right\rangle$$",
            r"$$\left|\int_0^1 x\,dx\right|$$",
            r"$$\left|\frac x{\frac ab}\right|$$",
            r"$$x^{\left|\frac ab\right|}$$",
            r"$$\Bigl\langle\frac ab\Bigr\rangle$$",
        ] {
            let html = &render(source, true)[0].html;
            assert!(
                html.contains("<math")
                    && !html.contains("rm-inner")
                    && !html.contains("rm-absolute"),
                "{html}"
            );
        }
    }
    #[test]
    fn display_pairs_share_the_same_optical_size_and_leave_scripts_native() {
        let text = r"$$\left(\frac ab\right)^2+\binom{m}{k}+\tbinom{n}{k}+\binom{n+1}{k-1}$$";
        let html = &render(text, false)[0].html;
        for (key, n) in [
            (r#"maxsize="1.79em""#, 2),
            (r#"minsize="2.1em""#, 4),
            (r#"maxsize="1.15em""#, 2),
        ] {
            assert_eq!(html.matches(key).count(), n, "{html}");
        }
        for source in [
            r"$\binom{n}{k}$",
            r"$$x^{\binom{n}{k}}$$",
            r"$$\binom{n^2}{k}$$",
            r"$$\left(\frac{\frac{a}{b}}c\right)$$",
            r"$$\left(\frac{x}{β}\right)$$",
        ] {
            let html = &render(source, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("1.79em") && !html.contains("2.1em"),
                "{html}"
            );
        }
    }
}
