//! Optical variants for \widetilde and italic advances under horizontal braces.
//! TeX includes each letter's italic correction in the accent's nucleus.
//! MathML engines disagree on this width. In ABC that also selects a narrower tilde.

use std::fmt::Write;

// TeX advance including the italic correction, in thousandths of em.
// Reproduce with 10pt \hbox{$\displaystyle AAA$} through ZZZ, divided by
// three. The stylesheet applies the difference from each engine's advance.
const CAPITALS: [u16; 26] = [
    750, 809, 786, 856, 796, 782, 786, 912, 518, 651, 921, 681, 1079, 912, 791, 781, 791, 767, 671,
    723, 792, 806, 1083, 907, 803, 754,
];

// The corresponding lowercase advances (aaa through zzz) select among
// all five variants, including the smallest one for narrow pairs.
const LOWER: [u16; 26] = [
    529, 429, 433, 520, 466, 597, 513, 576, 345, 469, 552, 318, 878, 600, 485, 503, 482, 479, 469,
    361, 572, 521, 743, 572, 526, 509,
];

const OVER: &str = r#"<mover accent="true"><mrow>"#;
const UNDER: &str = r#"<munder accentunder="true"><mrow>"#;

enum Row {
    Sum { width: usize },
    Letters { lower: bool, advance: usize },
}

// A rule follows the measured nucleus with no minimum width. Include
// the same italic correction as a short macron, even for a single W.
pub(super) fn line_base(before: &str, out: &mut String, under: bool) {
    let open = if under { UNDER } else { OVER };
    if emit_row(before, out, open, false).is_some() {
        return;
    }
    if let Some(head) = before.strip_suffix("</mi>")
        && let Some(c) = head.chars().next_back()
        && let Some(prefix) = head[..head.len() - c.len_utf8()].strip_suffix("<mi>")
        && prefix.ends_with(open.strip_suffix("<mrow>").unwrap())
    {
        out.push_str(prefix);
        super::macron::variable(out, "mi", c, "");
    } else {
        out.push_str(before);
    }
}

// TeX includes the same italic advances in a brace as in a wide accent.
// Restrict this path to sums. Short single letters retain the brace minimum.
pub(super) fn brace_row(before: &str, out: &mut String, under: bool) {
    let open = if under { UNDER } else { OVER };
    if let Some(Row::Sum { width }) = emit_row(before, out, open, true) {
        // Gecko's native brace rounds up to the next glyph assembly.
        // Pass a numeric CSS width for its replacement ink. Other engines
        // can derive the painted span directly from the base's actual box.
        write!(
            out,
            r#"<mrow class="rm-brace" style="--rm-span:{}.{:03}em">"#,
            width / 1000,
            width % 1000
        )
        .unwrap();
    } else {
        out.push_str(before);
        out.push_str(r#"<mrow class="rm-brace">"#);
    }
}

// An annotation like k=3 has fixed Computer Modern script metrics.
// Only recognize that entire flat label, preserving the native spacing
// of nested fractions, comma-separated conditions and arbitrary text.
pub(super) fn count_label(after: &str, under: bool) -> Option<(&'static str, &'static str)> {
    let close = if under { "</munder>" } else { "</mover>" };
    let label = after.strip_prefix(close)?.strip_prefix("<mrow><mi>")?;
    let letter = *label.as_bytes().first()?;
    if !letter.is_ascii_lowercase() {
        return None;
    }
    let value = label[1..].strip_prefix(r#"</mi><mo lspace="0" rspace="0">=</mo><mn>"#)?;
    let digits = value.bytes().take(5).take_while(u8::is_ascii_digit).count();
    if !(1..=4).contains(&digits)
        || !value[digits..]
            .strip_prefix("</mn></mrow>")?
            .starts_with(close)
    {
        return None;
    }
    let tag = if letter == b'f' {
        // Blink measures only f's ink above the baseline. Preserve the
        // Computer Modern descender in the script's own em units.
        if under {
            r#"<mrow class="rm-count-below"><mspace width="0" depth=".1944em"></mspace>"#
        } else {
            r#"<mrow class="rm-count-tail"><mspace width="0" depth=".1944em"></mspace>"#
        }
    } else if under {
        r#"<mrow class="rm-count-below">"#
    } else if b"gjpqy".contains(&letter) {
        r#"<mrow class="rm-count-tail">"#
    } else if b"bdhikl".contains(&letter) {
        r#"<mrow class="rm-count-tall">"#
    } else {
        r#"<mrow class="rm-count-above">"#
    };
    Some((close, tag))
}

fn emit_row(before: &str, out: &mut String, open: &str, sums_only: bool) -> Option<Row> {
    // Match a bounded, flat run of letters or single-variable terms
    // separated by + or −. Never rewrite nested accents, text or scripts.
    let before = before.strip_suffix("</mrow>")?;
    let from = before.ceil_char_boundary(before.len().saturating_sub(open.len() + 32 * 22));
    let (prefix, letters) = before[from..].rsplit_once(open)?;
    let sum = letters.contains("<mo>");
    if sums_only && !sum {
        return None;
    }
    let lower = !sum
        && letters
            .as_bytes()
            .get(4)
            .is_some_and(u8::is_ascii_lowercase);
    let mut rest = letters;
    let mut advance = 0;
    let mut terms = [("", '\0'); 32];
    let mut size = 0;
    while !rest.is_empty() {
        let op = if !sum || size == 0 {
            ""
        } else if rest.starts_with("<mo>+</mo>") {
            "<mo>+</mo>"
        } else {
            "<mo>−</mo>"
        };
        rest = rest.strip_prefix(op)?;
        let digit = sum && rest.starts_with("<mn>");
        rest = rest.strip_prefix(if digit { "<mn>" } else { "<mi>" })?;
        let c = *rest.as_bytes().first()?;
        match (c, digit) {
            (b'A'..=b'Z', false) if !lower => advance += usize::from(CAPITALS[(c - b'A') as usize]),
            (b'a'..=b'z', false) if lower || sum => {
                advance += usize::from(LOWER[(c - b'a') as usize])
            }
            (b'0'..=b'9', true) => advance += 500,
            _ => return None,
        };
        rest = rest[1..].strip_prefix(if digit { "</mn>" } else { "</mi>" })?;
        *terms.get_mut(size)? = (op, char::from(c));
        size += 1;
    }
    if size < 2 || (sum && size < 3) {
        return None;
    }
    out.push_str(&before[..from + prefix.len() + open.len()]);
    for &(op, c) in &terms[..size] {
        out.push_str(op);
        if c.is_ascii_digit() {
            write!(out, "<mn>{c}</mn>").unwrap();
        } else if matches!(c, 'A' | 'G' | 'L' | 'Q')
            || (c.is_ascii_lowercase() && !"fgijklpqrvwyz".contains(c))
        {
            write!(out, "<mi>{c}</mi>").unwrap();
        } else {
            write!(out, r#"<mi class="rm-kern-{c}">{c}</mi>"#).unwrap();
        }
    }
    if sum {
        // cmr10 plus and cmsy10 minus have the same vertical metrics.
        // MathML uses the much thinner ink bounds of the minus glyph.
        // Dotted letters are 6.595pt high at 10pt. Do not let Gecko
        // use the height of a dotless base for the entire sum.
        let height = if letters.contains("<mi>i</mi>") || letters.contains("<mi>j</mi>") {
            ".6595em"
        } else {
            ".5833em"
        };
        let depth = if letters.contains("<mi>f</mi>") {
            ".1944em"
        } else {
            ".0833em"
        };
        write!(
            out,
            r#"<mspace width="0" height="{height}" depth="{depth}"></mspace></mrow>"#
        )
        .unwrap();
        // A binary + or − is 7/9 em, with 4mu (2/9 em) on either side.
        let width = advance + (11000 * (size - 1) + 4) / 9;
        return Some(Row::Sum { width });
    }
    if lower {
        if letters.contains("<mi>f</mi>") {
            out.push_str(r#"<mspace width="0" depth=".1944em"></mspace>"#);
        }
        if letters.contains("<mi>i</mi>") || letters.contains("<mi>j</mi>") {
            out.push_str(r#"<mspace width="0" height=".6595em"></mspace>"#);
        }
    }
    out.push_str("</mrow>");
    Some(Row::Letters { lower, advance })
}

pub(super) fn flat_row(before: &str, out: &mut String) -> Option<&'static str> {
    let Row::Letters { lower, advance } = emit_row(before, out, OVER, false)? else {
        return Some(r#"<mrow class="rm-wide rm-wave rm-sum-wave"><mo>˜</mo>"#);
    };
    Some(match advance {
        ..1000 => r#"<mrow class="rm-wide rm-wave rm-tilde-small rm-tilde-thin"><mo>˜</mo>"#,
        1000..1445 => r#"<mrow class="rm-wide rm-wave rm-tilde-small rm-tilde-narrow"><mo>˜</mo>"#,
        1445..2000 => r#"<mrow class="rm-wide rm-wave rm-tilde-small"><mo>˜</mo>"#,
        2000..2333 => r#"<mrow class="rm-wide rm-wave rm-tilde-medium"><mo>˜</mo>"#,
        _ if lower => r#"<mrow class="rm-wide rm-wave rm-tilde-large rm-lower-wave"><mo>˜</mo>"#,
        _ => r#"<mrow class="rm-wide rm-wave rm-tilde-large"><mo>˜</mo>"#,
    })
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn count_letter_f_keeps_its_tail_on_both_sides_of_a_sum() {
        let html = &render(
            r"$$\overbrace{x+y+z}^{f=1}+\underbrace{x+y+z}_{f=2}$$",
            false,
        )[0]
        .html;
        assert_eq!(
            html.matches(r#"depth=".1944em"></mspace><mi>f</mi>"#)
                .count(),
            2,
            "{html}"
        );
        assert!(html.contains("rm-count-below") && html.contains("rm-count-tail"));
    }

    #[test]
    fn brace_count_labels_keep_their_symbols_and_respect_descenders() {
        let cases = r"\overbrace{a+b+c}^{n=3}+\overbrace{a+b+c}^{p=4}+\overbrace{a+b+c}^{k=2}+\underbrace{x+y+z}_{k=10}";
        let controls = r"\overbrace{x}^{k=n}+\underbrace{x}_{k=3,4}+\overbrace{x}^{k=12345}+\overbrace{x}^{k=2^3}+\underbrace{x}_{n=1+i}";
        let html = &render(&format!("$$ {cases}+{controls} $$"), false)[0].html;
        assert_eq!(html.matches("rm-count-").count(), 4, "{html}");
        for kind in ["above", "tail", "tall", "below"] {
            assert_eq!(html.matches(&format!("rm-count-{kind}")).count(), 1);
        }
        assert!(html.contains(r#"<mi>k</mi><mo lspace="0" rspace="0">=</mo><mn>10</mn>"#));
        assert_eq!(html.matches("rm-brace").count(), 9);
        assert_eq!(
            html.matches("</mrow>").count(),
            html.matches("<mrow").count()
        );
    }

    #[test]
    fn brace_advances_only_apply_to_plain_sums_and_leave_labels_intact() {
        let input = r"\overbrace{x+y-z}^{n=3}=\underbrace{d+e+f}_{k=3}";
        let control =
            r"\overbrace{xy}+\underbrace{f+g}+\overbrace{y+z+f_i}+\underbrace{\frac{1}{2}+y+z}";
        for (delimiter, inline) in [("$$", false), ("$", true)] {
            let html = &render(&format!("{delimiter}{input}+{control}{delimiter}"), inline)[0].html;
            assert_eq!(html.matches("rm-brace").count(), 6, "{html}");
            assert_eq!(html.matches("--rm-span:").count(), 2);
            assert!(html.contains("--rm-span:4.051em"));
            assert!(html.contains("--rm-span:4.027em"));
            assert_eq!(html.matches("rm-kern-").count(), 3, "{html}");
            assert_eq!(html.matches(r#"depth=".1944em""#).count(), 1, "{html}");
            assert!(
                html.contains(
                    r#"<mi class="rm-kern-y">y</mi><mo>−</mo><mi class="rm-kern-z">z</mi>"#
                )
            );
            assert!(html.contains(r#"<mi>k</mi><mo lspace="0" rspace="0">=</mo><mn>3</mn>"#));
            assert!(!html.contains("rm-wave"));
        }
    }

    #[test]
    fn lowercase_accents_choose_all_five_optical_widths_without_touching_scripts() {
        let sample =
            r"\widetilde{ii}+\widetilde{abc}+\widetilde{pqr}+\widetilde{aaaa}+\widetilde{abcde}";
        let complex =
            r"\widecheck{abc}+\utilde{xy}+\widetilde{xy_z}+\widetilde{x+y}+\widetilde{\text{abc}}";
        for (delimiter, inline) in [("$$", false), ("$", true)] {
            let html =
                &render(&format!("{delimiter}{sample}+{complex}{delimiter}"), inline)[0].html;
            assert_eq!(html.matches("rm-tilde-small").count(), 3, "{html}");
            for class in [
                "rm-tilde-thin",
                "rm-tilde-narrow",
                "rm-tilde-medium",
                "rm-tilde-large",
            ] {
                assert_eq!(html.matches(class).count(), 1, "{html}");
            }
        }
    }

    #[test]
    fn short_capitals_use_the_one_em_variant() {
        let html = &render(
            r"$$\widetilde{II}+\widetilde{IJ}+\widetilde{XY}+\widetilde{A}$$",
            false,
        )[0]
        .html;
        assert_eq!(html.matches("rm-tilde-narrow").count(), 2);
        assert_eq!(html.matches("rm-kern-I").count(), 3);
    }

    #[test]
    fn long_waves_preserve_operators_and_reserve_the_minus_metrics() {
        let sample = r"\widetilde{x-y-z}+\widetilde{a+b+c}+\widetilde{1-f+2}+\widetilde{X+Y-Z}";
        let control = r"\widetilde{a+b}+\widetilde{x=y+z}+\widetilde{a+b+c_i}+\utilde{x+y+z}+\widecheck{x-y-z}";
        for (delimiter, inline) in [("$$", false), ("$", true)] {
            let html =
                &render(&format!("{delimiter}{sample}+{control}{delimiter}"), inline)[0].html;
            assert_eq!(html.matches("rm-sum-wave").count(), 4, "{html}");
            assert_eq!(html.matches("rm-kern-").count(), 6);
            assert_eq!(html.matches("<mo>−</mo>").count(), 6);
            assert_eq!(html.matches(r#"height=".5833em""#).count(), 4);
            assert_eq!(html.matches(r#"depth=".1944em""#).count(), 1);
        }
    }

    #[test]
    fn capital_advances_are_confined_to_plain_upper_accents() {
        let sample = r"\widetilde{AB}+\widetilde{ABC}+\widetilde{MW}+\widetilde{XY}";
        let control = r"\widetilde{A}+\widetilde{Bc}+\widetilde{X_i}+\widetilde{\text{ABC}}+\widecheck{ABC}+\utilde{ABC}+ABC";
        for (delimiter, inline) in [("$$", false), ("$", true)] {
            let html =
                &render(&format!("{delimiter}{sample}+{control}{delimiter}"), inline)[0].html;
            assert_eq!(html.matches("rm-kern-").count(), 7, "{html}");
            assert_eq!(html.matches("rm-tilde-small").count(), 2);
            assert_eq!(html.matches("rm-tilde-medium").count(), 1);
            assert_eq!(html.matches("rm-tilde-large").count(), 1);
        }
    }
}
