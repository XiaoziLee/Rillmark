//! Text-style square roots enclosing one or two terms with scripts.
//! Preserve the browser's native radical, rule and baseline.
use super::{indices::Index, pair::Pair};
use std::fmt::Write;

enum Term {
    Script(Pair),
    Lower(Index),
    Digit(u8),
}

impl Term {
    fn read(input: &str) -> Option<(Self, &str)> {
        if let Some(tail) = input.strip_prefix("<mn>") {
            let digit = *tail.as_bytes().first()?;
            if !digit.is_ascii_digit() {
                return None;
            }
            return Some((Self::Digit(digit), tail[1..].strip_prefix("</mn>")?));
        }
        if let Some((index, tail)) = Index::read(input) {
            return Some((Self::Lower(index), tail));
        }
        let (pair, tail) = Pair::read_style(input, super::flat_script::Style::Cramped)?;
        Some((Self::Script(pair), tail))
    }

    fn extents(&self) -> (f32, f32) {
        match self {
            Self::Digit(_) => (0.644444, 0.),
            Self::Lower(index) => (index.top() as f32 / 100000., index.depth() / 10.),
            Self::Script(pair) => {
                let (_, h, d) = pair.metrics();
                (h, d)
            }
        }
    }

    fn write(&self, out: &mut String) {
        match self {
            Self::Digit(c) => write!(out, "<mn>{}</mn>", char::from(*c)).unwrap(),
            Self::Lower(index) => index.write(out),
            Self::Script(pair) => pair.write(out),
        }
    }
}

pub(super) fn mark(before: &str, tag: &str, out: &mut String) -> Option<usize> {
    let head = tag.strip_prefix("<msqrt>")?;
    let row = head.strip_prefix("<mrow>");
    let (first, tail) = Term::read(row.unwrap_or(head))?;
    let (mut h, mut d) = first.extents();
    let (second, tail) = if row.is_some() {
        let (sign, rest) = tail.strip_prefix("<mo>")?.split_once("</mo>")?;
        if !matches!(sign, "+" | "−") {
            return None;
        }
        let (next, rest) = Term::read(rest)?;
        if matches!((&first, &next), (Term::Digit(_), Term::Digit(_))) {
            return None;
        }
        let (other_h, other_d) = next.extents();
        // In TeX the minus has the same box as a plus. Both signs can
        // be taller than either indexed letter (e.g. x_i minus x_j).
        h = h.max(other_h).max(0.583333);
        d = d.max(other_d);
        (Some((sign, next)), rest.strip_prefix("</mrow>")?)
    } else {
        if matches!(first, Term::Digit(_)) {
            return None;
        }
        (None, tail)
    };
    let tail = tail.strip_prefix("</msqrt>")?;

    // TeX Live 2026: allow .5pt of clearance and .4pt of rule, then
    // split the remaining height of the 10, 12 or 18pt sign equally.
    // Latin Modern already reserves .129em above the argument box.
    let wanted = h + d + 0.09;
    let (size, extra) = if wanted <= 1. {
        (1., " rm-small-sign")
    } else if wanted <= 1.2 {
        (1.2, "")
    } else {
        (1.8, "")
    };
    let above = h + (size - wanted) / 2. + 0.13;
    let height = above - 0.129;
    // Preserve line height by selecting the correct sign even if an
    // engine rounds to device pixels. Only the sizing strut is shorter,
    // not the actual, baseline-aligned content.
    let depth = if wanted <= 1. {
        0.91 - above
    } else {
        d.min(size - above - 0.09)
    };
    out.push_str(before);
    write!(out, r#"<msqrt class="rm-scripted-root{extra}""#).unwrap();
    if wanted <= 1. {
        write!(out, r#" style="--rm-root-top:{above:.5}em""#).unwrap();
    }
    write!(
        out,
        r#"><mpadded height="{height:.5}em" depth="{depth:.5}em">"#
    )
    .unwrap();
    if second.is_some() {
        out.push_str("<mrow>");
    }
    first.write(out);
    if let Some((sign, last)) = second {
        write!(
            out,
            r#"<mo lspace=".222222em" rspace=".222222em">{sign}</mo>"#
        )
        .unwrap();
        last.write(out);
        out.push_str("</mrow>");
    }
    out.push_str("</mpadded></msqrt>");
    Some(tag.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn indexed_terms_compare_signs_base_and_descenders_under_the_rule() {
        for (tex, above, small) in [
            ("x_i", 7.25273, true),
            ("x_{i+1}", 6.83606, true),
            ("x_j", 6.57217, true),
            ("f_i", 8.34995, true),
            ("x_i+x_j", 7.33607, true),
            ("x_i-x_j", 7.33607, true),
            ("1+x_{ij}", 8.6417, false),
            ("b_{ij}", 8.8917, false),
            ("x_i^2+x_i", 9.43407, false),
        ] {
            let html = &render(&format!(r"$\sqrt{{{tex}}}$"), true)[0].html;
            assert!(html.contains("rm-scripted-root"), "{tex} {html}");
            assert_eq!(html.contains("rm-small-sign"), small, "{tex} {html}");
            let got = html
                .split_once("height=\"")
                .unwrap()
                .1
                .split_once("em")
                .unwrap()
                .0
                .parse::<f32>()
                .unwrap();
            assert!((10. * got + 1.29 - above).abs() < 0.002, "{tex} {html}");
            assert_eq!(
                html.matches("<msub>").count() + html.matches("<msubsup>").count(),
                tex.matches('_').count()
            );
        }
        for tex in [
            r"$\sqrt{x_i+y_j+1}$",
            r"$\sqrt{x_{\aleph}}$",
            r"$\sqrt{x_i\,y_j}$",
            r"$$\sqrt{x_i}$$",
            r"$\sqrt[3]{x_i}$",
        ] {
            let h = &render(tex, true)[0].html;
            assert!(
                h.contains("<math") && !h.contains("rm-scripted-root"),
                "{tex} {h}"
            );
        }
    }

    #[test]
    fn paired_radicands_use_cramped_clearance_before_selecting_a_sign() {
        for (tex, above, small) in [
            ("x_i^2", 9.43407, false),
            ("y_i^2", 9.43407, false),
            ("x_n^n", 7.56525, true),
            ("i_n^n", 7.91148, true),
            ("t_n^n", 7.68925, true),
            ("x_j^2", 11.75356, false),
            ("x_i^k", 9.60907, false),
            ("x_i^j", 13.17506, false),
            ("x_i^2+y_i^2", 9.43407, false),
            ("x_{i+1}^2", 12.01743, false),
            ("1+x_n^n", 7.83609, true),
            ("x_i^2+1", 9.43407, false),
        ] {
            let html = &render(&format!(r"$\sqrt{{{tex}}}$"), true)[0].html;
            assert!(html.contains("rm-scripted-root"), "{tex} {html}");
            assert_eq!(html.contains("rm-small-sign"), small);
            let got = html
                .split_once("height=\"")
                .unwrap()
                .1
                .split_once("em")
                .unwrap()
                .0
                .parse::<f32>()
                .unwrap();
            assert!((got * 10. + 1.29 - above).abs() < 0.002, "{tex} {html}");
            assert_eq!(html.matches("<msubsup>").count(), tex.matches('^').count());
        }
        for tex in [
            r"$\sqrt{x_i^2+x_j^2+1}$",
            r"$\sqrt{2+1}$",
            r"$\sqrt{x_i^2\times y_i^2}$",
            r"$\sqrt{\frac{x_i^2}{y}}$",
            r"$\sqrt{x_{i+\aleph}^2}$",
            r"$$\sqrt{x_i^2}$$",
            r"$\sqrt[3]{x_i^2}$",
        ] {
            let html = &render(tex, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-scripted-root"),
                "{tex} {html}"
            );
        }
    }
}
