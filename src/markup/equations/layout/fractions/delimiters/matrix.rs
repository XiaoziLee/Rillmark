//! AMS matrices use text style inside cells, even in a display. In a
//! 10pt article the default strut is 8.4pt above and 3.6pt below the
//! baseline. Only the larger edge of a tall cell should grow the row.
use super::{Endpoint, SignSize, sign};
use std::fmt::Write;

const BLOCK: &str = r#"<math display="block">"#;
const TABLE: &str = r#"<mtable displaystyle="false" scriptlevel="0">"#;
const GRID: &str = r#"<mtable displaystyle="false" scriptlevel="0" class="rm-cell-grid">"#;

// Reuse the interval parser for a single complete text-style atom. The
// measured width includes both 1.2pt null delimiters of a fraction.
fn row<'a>(
    mut rest: &'a str,
    out: &mut String,
    has_fraction: &mut bool,
) -> Option<(&'a str, usize, f32)> {
    let mut columns = 0;
    let (mut top, mut bottom) = (8.4_f32, 3.6_f32);
    out.push_str("<mtr>");
    while let Some(source) = rest.strip_prefix("<mtd>") {
        let (cell, tail) = Endpoint::read(source)?;
        rest = tail.strip_prefix("</mtd>")?;
        if !cell.unsigned() {
            return None;
        }
        *has_fraction |= cell.ratio();
        let size = cell.size();
        let above = size.above.max(8.4);
        let below = size.below.max(3.6);
        top = top.max(above);
        bottom = bottom.max(below);
        write!(
            out,
            r#"<mtd><mpadded width="{:.5}em" height="{:.5}em" depth="{:.5}em">"#,
            size.width / 10.,
            above / 10.,
            below / 10.
        )
        .unwrap();
        cell.write(out);
        out.push_str("</mpadded></mtd>");
        columns += 1;
    }
    out.push_str("</mtr>");
    Some((rest.strip_prefix("</mtr>")?, columns, top + bottom))
}

pub(in crate::markup::equations) fn measured_matrix(html: &str) -> Option<String> {
    let body = html.strip_prefix(BLOCK)?.strip_suffix("</math>")?;
    if !body.contains(TABLE) || !body.contains("<mfrac>") {
        return None;
    }
    // Keep alignment grids and any material outside a simple matrix
    // untouched. Accept a single ordinary variable followed by equals.
    let (prefix, expr) = if let Some(name) = body.strip_prefix("<mi>") {
        let letter = *name.as_bytes().first()?;
        if !letter.is_ascii_alphabetic() {
            return None;
        }
        let expression = name[1..].strip_prefix("</mi><mo>=</mo>")?;
        (&body[..body.len() - expression.len()], expression)
    } else {
        ("", body)
    };
    let mut out = String::with_capacity(html.len());
    out.push_str(BLOCK);
    out.push_str(prefix);
    let (mut rows, close) = if let Some(left) = expr.strip_prefix("<mrow><mo>") {
        let c = left.chars().next()?;
        let right = match c {
            '(' => ')',
            '[' => ']',
            '{' => '}',
            _ => return None,
        };
        let body = left[1..].strip_prefix("</mo>")?.strip_prefix(TABLE)?;
        let closing = body
            .strip_suffix("</mo></mrow>")?
            .strip_suffix(right)?
            .strip_suffix("<mo>")?;
        out.push_str(r#"<mrow class="rm-text-pair">"#);
        sign(&mut out, c, Some(SignSize::Large));
        (closing, Some(right))
    } else {
        (expr.strip_prefix(TABLE)?, None)
    };
    out.push_str(GRID);
    let (mut count, mut columns, mut total, mut has_fraction) = (0, 0, 0., false);
    while let Some(cells) = rows.strip_prefix("<mtr>") {
        let (rest, n, height) = row(cells, &mut out, &mut has_fraction)?;
        if n == 0 || columns != 0 && n != columns {
            return None;
        }
        columns = n;
        rows = rest;
        count += 1;
        total += height;
    }
    if !has_fraction || rows != "</mtable>" {
        return None;
    }
    out.push_str("</mtable>");
    if let Some(right) = close {
        // A taller row stack needs a different optical delimiter, and
        // explicit skips are sized separately in the AMS pass.
        if count != 2 || total * 0.901 > 24. {
            return None;
        }
        sign(&mut out, right, Some(SignSize::Large));
        out.push_str("</mrow>");
    }
    out.push_str("</math>");
    Some(out)
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn text_fractions_grow_only_the_tall_edge_of_matrix_rows() {
        for env in ["matrix", "pmatrix", "bmatrix", "Bmatrix"] {
            let input =
                format!(r"$$\begin{{{env}}}\frac12&\frac13\\\frac14&\frac15\end{{{env}}}$$");
            let html = &render(&input, false)[0].html;
            assert_eq!(html.matches("rm-cell-grid").count(), 1, "{html}");
            assert_eq!(
                html.matches(r#"width="0.63861em" height="0.84484em" depth="0.36000em""#)
                    .count(),
                4,
                "{html}"
            );
            assert_eq!(html.matches("<mfrac>").count(), 4);
            assert_eq!(
                html.matches(r#"minsize="2.38em""#).count(),
                if env == "matrix" { 0 } else { 2 }
            );
            assert_eq!(
                html.matches("<mpadded").count(),
                html.matches("</mpadded>").count()
            );
        }
        let h = &render(
            r"$$A=\begin{pmatrix}\frac1x&0\\0&\frac1y\end{pmatrix}$$",
            false,
        )[0]
        .html;
        assert!(
            h.contains("rm-cell-grid") && h.contains("<mo>=</mo>"),
            "{h}"
        );
        assert_eq!(h.matches(r#"depth="0.48095em""#).count(), 1, "{h}");
    }

    #[test]
    fn preserve_explicit_spacing_sizes_nested_layouts_and_unknown_cells() {
        for input in [
            r"$$\begin{pmatrix}\frac12&2\\[4pt]0&1\end{pmatrix}$$",
            r"$$\begin{bmatrix*}[r]\frac12&2\\0&1\end{bmatrix*}$$",
            r"$$\begin{matrix}\dfrac12&2\\0&1\end{matrix}$$",
            r"$$\begin{pmatrix}\frac12&2\\0&\sqrt{x}\end{pmatrix}$$",
            r"$$\begin{pmatrix}\frac12&2\\0&1\\3&4\end{pmatrix}$$",
            r"$$\begin{cases}\frac12&x>0\\0&x<0\end{cases}$$",
            r"$$\sqrt{\begin{matrix}\frac12\\0\end{matrix}}$$",
            r"$\begin{matrix}\frac12\\1\end{matrix}$",
        ] {
            let h = &render(input, true)[0].html;
            assert!(
                h.contains("<mtable") && !h.contains("rm-cell-grid"),
                "{input} {h}"
            );
        }
    }
}
