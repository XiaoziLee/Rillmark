//! Optical sizes of simple sums and products. In amsmath with
//! 10pt type and a 7pt script, ∑ and ∏ share the same vertical metrics.
//! In display style both have 1pt of outer clearance in addition to the script's own box.

mod text;
use super::spacing::Spacing;
use std::fmt::Write;
pub(super) use text::inline;

const OPEN: &str = r#"<munderover><mo lspace="0""#;
const EQUALS: &str = r#"</mi><mo lspace="0" rspace="0">=</mo><mn>"#;

struct Bounds<'a> {
    symbol: char,
    gap: Spacing,
    low: &'a str,
    var: u8,
    upper: char,
    consumed: usize,
}

// Keep the native MathML structure for complex endpoints, commands
// that set spacing, multi-line limits, and operators of other sizes.
fn bounds(body: &str) -> Option<Bounds<'_>> {
    let (gap, contents) = Spacing::read(body.strip_prefix("<munderover>")?)?;
    let symbol = contents.chars().next()?;
    if !matches!(symbol, '∑' | '∏') {
        return None;
    }
    let lower = contents[symbol.len_utf8()..].strip_prefix("</mo>")?;
    let variable = lower.strip_prefix("<mrow><mi>")?;
    let var = *variable.as_bytes().first()?;
    if !var.is_ascii_alphabetic() {
        return None;
    }
    let number = variable[1..].strip_prefix(EQUALS)?;
    let digit = *number.as_bytes().first()?;
    if !digit.is_ascii_digit() {
        return None;
    }
    let high = number[1..].strip_prefix("</mn></mrow>")?;
    let low = &lower[..lower.len() - high.len()];
    let (upper, end) = if let Some(s) = high.strip_prefix("<mi>") {
        let c = s.chars().next()?;
        if !c.is_ascii_alphabetic() && c != '∞' {
            return None;
        }
        (c, s[c.len_utf8()..].strip_prefix("</mi>")?)
    } else {
        let s = high.strip_prefix("<mn>")?;
        let c = s.chars().next()?;
        if !c.is_ascii_digit() {
            return None;
        }
        (c, s[1..].strip_prefix("</mn>")?)
    };
    let tail = end.strip_prefix("</munderover>")?;
    Some(Bounds {
        symbol,
        gap,
        low,
        var,
        upper,
        consumed: body.len() - tail.len(),
    })
}

fn simple(before: &str, body: &str, out: &mut String) -> Option<usize> {
    let Bounds {
        symbol,
        gap,
        low,
        var,
        upper: letter,
        consumed,
    } = bounds(body)?;
    // Height and depth in the 7.99pt math-italic face used to
    // approximate TeX's wider optical 7pt design. For k, the lower
    // baseline is 5.5pt + 1.667pt + 4.861pt = 12.028pt.
    let (class, ascent, depth) = match var {
        b'k' => ("rm-series-k", ".6084", ".1252"),
        b'l' => ("rm-series-tall", ".6084", ".1252"),
        b'i' => ("rm-series-dot", ".5797", ".1252"),
        b'j' => ("rm-series-dot", ".5797", ".2955"),
        b'r' | b't' | b'x' => ("rm-series-base", ".5646", ".1252"),
        _ => return None,
    };
    let height = match letter {
        'm' | 'n' | 'r' | 'x' | '∞' => ".5024",
        'M' | 'N' | 'K' => ".7238",
        _ => return None,
    };
    let spacing = if gap.after { " rm-series-gap" } else { "" };
    out.push_str(before);
    write!(out, r#"<munderover class="rm-series{spacing}"><mo lspace="0" rspace="0">{symbol}</mo><mpadded class="{class}" height="{ascent}em" depth="{depth}em">{low}</mpadded><mpadded height="{height}em" depth="0"><mi>{letter}</mi></mpadded></munderover>"#).unwrap();
    Some(consumed)
}

pub(super) fn mark(html: String) -> String {
    if !html.starts_with(r#"<math display="block">"#) {
        return html;
    }
    let mut from = 0;
    let mut out = String::new();
    for (at, _) in html.match_indices(OPEN) {
        if let Some(consumed) = simple(&html[from..at], &html[at..], &mut out) {
            from = at + consumed;
        }
    }
    if from == 0 {
        return html;
    }
    out.push_str(&html[from..]);
    out
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn textstyle_series_keep_side_limits_and_reserve_one_thin_gap() {
        let text = r"$\sum_{i=1}^n$ 和 $\prod_{j=0}^5 x_j$";
        let html = &render(text, true)[0].html;
        assert_eq!(html.matches("rm-inline-series").count(), 2, "{html}");
        assert_eq!(html.matches("<munderover>").count(), 2);
        assert!(html.contains("rm-single-index"));
        let html = &render(r"$\sum_{i=1}^n$ $\sum_{i=1}^n x$", true)[0].html;
        assert!(html.contains(r#"width="2.40101em""#), "{html}");
        assert!(html.contains(r#"width="2.56767em""#), "{html}");
    }

    #[test]
    fn side_series_do_not_override_display_forced_spacing_or_compound_limits() {
        for s in [
            r"$$\sum_{i=1}^n$$",
            r"$\sum\limits_{i=1}^n$",
            r"$\sum_{i=1}^{n^2}$",
            r"$\sum_{i=1}^{n+\pi}$",
            r"$\sum_{i=1}^\alpha$",
            r"$\sum_{\alpha=1}^n$",
            r"$\frac{\sum_{i=1}^n i}{n}$",
        ] {
            let html = &render(s, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-inline-series"),
                "{s} {html}"
            );
        }
    }

    #[test]
    fn simple_lower_indices_leave_complex_bounds_and_source_intact() {
        for (var, kind) in [
            ('k', "k"),
            ('i', "dot"),
            ('j', "dot"),
            ('x', "base"),
            ('l', "tall"),
        ] {
            let text = format!(r"$$\sum_{{{var}=1}}^n\prod_{{{var}=0}}^N$$");
            let html = &render(&text, false)[0].html;
            assert_eq!(
                html.matches(&format!("rm-series-{kind}")).count(),
                2,
                "{html}"
            );
            assert_eq!(html.matches("rm-series-gap").count(), 1, "{html}");
            assert_eq!(html.matches(&format!("<mi>{var}</mi>")).count(), 2);
            assert_eq!(html.matches("</mpadded>").count(), 4);
            assert_eq!(html.matches("</munderover>").count(), 2);
        }
        for input in [
            r"$$\sum_{k=0}^{n-1}$$",
            r"$$\sum_{k=10}^{n}$$",
            r"$$\sum_{k\ge1}^{n}$$",
            r"$$\sum_{\substack{i=1\\j>i}}^n$$",
            r"$$\bigcup_{i=1}^n$$",
            r"$\displaystyle\sum_{k=1}^n$",
        ] {
            let html = &render(input, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-series"),
                "{html}"
            );
        }
    }
}
