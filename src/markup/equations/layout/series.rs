//! Optical sizes of simple sums and products. In amsmath with
//! 10pt type and a 7pt script, ∑ and ∏ share the same vertical metrics.
//! In display style both have 1pt of outer clearance in addition to the script's own box.

mod text;
use super::{flat_script::Script, spacing::Spacing};
use std::fmt::Write;
pub(super) use text::inline;

const EQUALS: &str = r#"</mi><mo lspace="0" rspace="0">=</mo>"#;

fn lower_class(lower: &str) -> Option<&'static str> {
    let variable = lower.strip_prefix("<mrow><mi>")?;
    let class = match *variable.as_bytes().first()? {
        b'k' => "rm-series-k",
        b'l' => "rm-series-tall",
        b'i' | b'j' => "rm-series-dot",
        b'r' | b't' | b'x' => "rm-series-base",
        _ => return None,
    };
    let number = variable[1..].strip_prefix(EQUALS)?;
    let number = number
        .strip_prefix(r#"<mo lspace="0" rspace="0">−</mo>"#)
        .unwrap_or(number);
    let digits = number.strip_prefix("<mn>")?;
    let n = digits
        .bytes()
        .take(7)
        .take_while(u8::is_ascii_digit)
        .count();
    if !(1..=6).contains(&n) || !digits[n..].starts_with("</mn></mrow>") {
        return None;
    }
    Some(class)
}

// The limit face is .799em in typeset.css. Its advances follow TeX's
// wider 7pt optical design. Accept only short, flat scripts with an
// integer starting index. Nested expressions retain native MathML.
fn stacked(before: &str, body: &str, out: &mut String) -> Option<usize> {
    const EM: f32 = 0.799;
    let (tag, raw) = if let Some(raw) = body.strip_prefix("<munderover>") {
        ("munderover", raw)
    } else if let Some(raw) = body.strip_prefix("<munder>") {
        ("munder", raw)
    } else {
        ("mover", body.strip_prefix("<mover>")?)
    };
    let (gap, contents) = Spacing::read(raw)?;
    let symbol = contents.chars().next()?;
    if !matches!(symbol, '∑' | '∏') {
        return None;
    }
    let mut rest = contents[symbol.len_utf8()..].strip_prefix("</mo>")?;
    // Preserve one-sided markup while the user types. A missing limit
    // must not reserve space for a phantom row on the opposite side.
    let mut low = Script::default();
    let class = if tag != "mover" {
        let class = lower_class(rest)?;
        rest = low.read_at(rest, EM)?;
        Some(class)
    } else {
        None
    };
    let mut upper = Script::default();
    if tag != "munder" {
        rest = upper.read_at(rest, EM)?;
    }
    let tail = rest
        .strip_prefix("</")?
        .strip_prefix(tag)?
        .strip_prefix('>')?;
    // TeX reserves 1pt beyond each limit. An upper descender deeper
    // than 2pt - 1.111pt lifts that line to keep the gap above the sign.
    let lift = (upper.depth - 0.088889).max(0.);
    let spacing = if gap.after { " rm-series-gap" } else { "" };
    let inset = if gap.before { " rm-series-inset" } else { "" };
    gap.write_prefix(before, out);
    write!(
        out,
        r#"<{tag} class="rm-series{spacing}{inset}"><mo lspace="0" rspace="0">{symbol}</mo>"#
    )
    .unwrap();
    if let Some(class) = class {
        write!(
            out,
            r#"<mpadded class="{class}" height="{:.5}em" depth="{:.5}em">{}</mpadded>"#,
            low.height / EM,
            (low.depth + 0.1) / EM,
            low.body
        )
        .unwrap();
    }
    if tag != "munder" {
        write!(
            out,
            r#"<mpadded height="{:.5}em" depth="0" voffset="{:.5}em">{}</mpadded>"#,
            (upper.height + 0.1 + lift) / EM,
            lift / EM,
            upper.body
        )
        .unwrap();
    }
    write!(out, "</{tag}>").unwrap();
    Some(body.len() - tail.len())
}

pub(super) fn mark(html: String) -> String {
    if !html.starts_with(r#"<math display="block">"#) || !html.contains(['∑', '∏']) {
        return html;
    }
    let mut from = 0;
    let mut out = String::new();
    for (at, _) in html.match_indices("<m") {
        if at < from {
            continue;
        }
        if let Some(consumed) = stacked(&html[from..at], &html[at..], &mut out) {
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
            r"$\sum_{i=1}^{n+\aleph}$",
            r"$\sum_{i=1}^\aleph$",
            r"$\sum_{\aleph=1}^n$",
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
    fn one_sided_display_limits_keep_only_the_requested_script() {
        for (source, tag, body) in [
            (r"$$\sum_{k=10}$$", "munder", "<mn>10</mn>"),
            (r"$$\prod_{j=-1}$$", "munder", "<mi>j</mi>"),
            (r"$$\sum^{n-1}$$", "mover", "<mi>n</mi>"),
            (r"$$\prod^{100}$$", "mover", "<mn>100</mn>"),
        ] {
            let html = &render(source, true)[0].html;
            assert!(
                html.contains(&format!("<{tag} class=\"rm-series\"")),
                "{html}"
            );
            assert!(html.contains(body));
            assert_eq!(html.matches("depth=").count(), 1);
            assert!(!html.contains("munderover"));
        }
        for input in [
            r"$\sum^{10}$",
            r"$$\sum_{i\ge 0}$$",
            r"$$\sum^{n^2}$$",
            r"$$\overline{\sum}$$",
        ] {
            let html = &render(input, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-series"),
                "{html}"
            );
        }
    }

    #[test]
    fn display_bounds_keep_numeric_runs_signs_and_their_own_gaps() {
        let text = r"$$\sum_{i=10}^{100} x_i+\prod_{j=-2}^{n-1}+\sum_{k=1}^{n-j}$$";
        let html = &render(text, true)[0].html;
        assert_eq!(
            html.matches(r#"<munderover class="rm-series"#).count(),
            3,
            "{html}"
        );
        assert_eq!(html.matches("rm-series-gap").count(), 2);
        assert_eq!(html.matches("rm-series-inset").count(), 1);
        for n in ["10", "100", "2"] {
            assert_eq!(html.matches(&format!("<mn>{n}</mn>")).count(), 1);
        }
        assert_eq!(html.matches("−</mo>").count(), 3);
        assert_eq!(html.matches(r#"voffset="0.00000em""#).count(), 2, "{html}");
        assert!(html.contains(r#"voffset="0.059"#));
        for text in [
            r"$$\sum_{i=m}^{10}$$",
            r"$$\prod_{k=2}^{m^2}$$",
            r"$$\sum_{i=1}^{n\, +1}$$",
            r"$$\sum_{i=1}^{\frac{1}{2}}$$",
            r"$$\sum_{k=1}^{1000000}$$",
        ] {
            let html = &render(text, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-series"),
                "{text} {html}"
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
            assert_eq!(html.matches("</mpadded>").count(), 12);
            assert_eq!(html.matches("</munderover>").count(), 2);
        }
        for input in [
            r"$$\sum_{k=0}^{n^2}$$",
            r"$$\sum_{k=1000000}^{n}$$",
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
