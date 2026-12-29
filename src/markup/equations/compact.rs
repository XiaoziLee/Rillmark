//! An unadorned smallmatrix has script-size cells. Match complete grids
//! emitted by math-core, never a TeX substring or a nested script.
use super::scripts;
use std::fmt::Write;
mod letters;
const SPACE: &str = r#"<mspace width="0.16666667em"/>"#;
const FIRST: &str = r#"<mtd style="padding: 0.1em 0;">"#;
const NEXT: &str = r#"<mtd style="padding: 0.1em 0 0 0.4em;">"#;

pub(super) fn typeset(html: String) -> String {
    if !html.contains(FIRST) {
        return html;
    }
    fit(&html).unwrap_or(html)
}

fn fence(out: &mut String, glyph: &str, total: f32) {
    // TeX uses \delimiterfactor=901. Only the three smallest variants
    // can be requested by these single-symbol two-row grids.
    let request = total * 0.901;
    if request > 1.0 {
        letters::fence(out, glyph, request > 1.2);
        return;
    }
    // The double bar from the symbols face occupies .5em in TeX.
    // In Gecko the operator's lspace/rspace can round up independently
    // at 16px. Give the pair of strokes its true advance in one box.
    if glyph == "‖" {
        out.push_str(r#"<mpadded width=".5em" lspace=".05em">"#)
    }
    out.push_str(r#"<mo stretchy="false">"#);
    out.push_str(glyph);
    out.push_str("</mo>");
    if glyph == "‖" {
        out.push_str("</mpadded>")
    }
}

fn fit(html: &str) -> Option<String> {
    let body = html
        .strip_prefix("<math>")
        .or_else(|| html.strip_prefix(r#"<math display="block">"#))?;
    let body = if body.starts_with("<mtable ") {
        body.split_once(r#"<mtd class="rm-display-body">"#)?.1
    } else {
        body
    };
    let start = html.len() - body.len();
    let (body, pair) = if let Some(s) = body.strip_prefix("<mrow><mo>") {
        let (glyph, body) = s.split_once("</mo>")?;
        let close = match glyph {
            "(" => ")",
            "[" => "]",
            "{" => "}",
            "|" => "|",
            "‖" => "‖",
            _ => return None,
        };
        (body, Some((glyph, close)))
    } else {
        (body, None)
    };
    let table = body.strip_prefix("<mrow>")?.strip_prefix(SPACE)?;
    let (header, rest) = table.split_once('>')?;
    if !matches!(
        header.strip_suffix(r#" displaystyle="false" scriptlevel="1""#)?,
        "<mtable" | r#"<mtable data-columns="left""# | r#"<mtable data-columns="right""#
    ) {
        return None;
    }
    let (first, rest) = Row::read(rest)?;
    let (second, rest) = Row::read(rest)?;
    if first.cells.len() != second.cells.len() {
        return None;
    }
    let mut tail = rest
        .strip_prefix("</mtable>")?
        .strip_prefix(SPACE)?
        .strip_prefix("</mrow>")?;
    if let Some((_, close)) = pair {
        // A trailing \label may leave this exact thin space on the closing
        // delimiter. It has no following operand in the equation body.
        tail = tail
            .strip_prefix("<mo>")
            .or_else(|| tail.strip_prefix(r#"<mo rspace="0.1667em">"#))?
            .strip_prefix(close)?
            .strip_prefix("</mo></mrow>")?;
    }
    if tail != "</math>" && (!tail.starts_with("</mtd>") || tail.contains("rm-display-body")) {
        return None;
    }

    // mathtools uses \baselineskip=6pt and \lineskiplimit=\lineskip=1.5pt.
    // Compute the minimum clearance between the deepest descender above
    // and the tallest ascender below, in 7pt script em.
    let letters = first.letters || second.letters;
    let (glue, total) = if letters {
        let occupied = first.depth + second.height;
        let skip = (6.0 / 7.0 - occupied).max(1.5 / 7.0);
        (skip, 0.7 * (first.height + occupied + skip + second.depth))
    } else {
        (0.211, 1.05222)
    };
    let mut out = String::with_capacity(html.len());
    out.push_str(&html[..start]);
    if let Some((left, _)) = pair {
        out.push_str("<mrow>");
        fence(&mut out, left, total);
    }
    out.push_str("<mrow>");
    out.push_str(SPACE);
    // Lift the script axis from .175em to the surrounding text axis at .25em.
    if letters {
        write!(out,r#"<mpadded class="rm-small-letters" height="{:.5}em" depth="{:.5}em" voffset=".075em">"#,total/2.0+0.25,total/2.0-0.25).ok()?;
    } else {
        out.push_str(r#"<mpadded class="rm-small-digits" height=".77611em" depth=".27611em" voffset=".075em">"#);
    }
    out.push_str(header);
    out.push('>');
    first.write(&mut out, 0.0, letters);
    second.write(&mut out, glue, letters);
    out.push_str("</mtable></mpadded>");
    out.push_str(SPACE);
    out.push_str("</mrow>");
    if let Some((_, right)) = pair {
        fence(&mut out, right, total);
        out.push_str("</mrow>");
    }
    out.push_str(tail);
    Some(out)
}

#[derive(Default)]
struct Row<'a> {
    cells: Vec<&'a str>,
    letters: bool,
    height: f32,
    depth: f32,
}
impl<'a> Row<'a> {
    fn read(rest: &'a str) -> Option<(Self, &'a str)> {
        let mut row = Self::default();
        let mut rest = rest.strip_prefix("<mtr>")?;
        while let Some(cell) = rest.strip_prefix(if row.cells.is_empty() { FIRST } else { NEXT }) {
            let (value, tail, h, d) = if let Some(s) = cell.strip_prefix("<mi>") {
                let (letter, tail) = s.split_once("</mi></mtd>")?;
                if letter.len() != 1 || !letter.as_bytes()[0].is_ascii_alphabetic() {
                    return None;
                }
                let (h, d) = scripts::vertical(letter.as_bytes()[0]);
                row.letters = true;
                (letter, tail, h, d)
            } else {
                let (digits, tail) = cell.strip_prefix("<mn>")?.split_once("</mn></mtd>")?;
                if digits.is_empty() || !digits.bytes().all(|c| c.is_ascii_digit()) {
                    return None;
                }
                (digits, tail, 0.64444, 0.0)
            };
            row.cells.push(value);
            row.height = row.height.max(h);
            row.depth = row.depth.max(d);
            rest = tail;
        }
        (!row.cells.is_empty()).then_some((row, rest.strip_prefix("</mtr>")?))
    }

    fn write(&self, out: &mut String, glue: f32, mixed: bool) {
        out.push_str("<mtr>");
        for (index, value) in self.cells.iter().enumerate() {
            // Keep the zero strut on the cell, never on the actual glyphs.
            let indent = if index == 0 {
                "0"
            } else if mixed {
                ".3967em"
            } else {
                ".4em"
            };
            write!(
                out,
                r#"<mtd style="line-height:0;padding:{glue:.5}em 0 0 {indent}">"#
            )
            .unwrap();
            let first = value.as_bytes()[0];
            if mixed {
                // Give every cell the row's full height and depth. Otherwise
                // Gecko can drop a descender from a later column.
                let width = if first.is_ascii_alphabetic() {
                    scripts::advance(first)
                } else {
                    0.56945 * value.len() as f32
                };
                write!(
                    out,
                    r#"<mpadded width="{width:.5}em" height="{:.5}em" depth="{:.5}em""#,
                    self.height, self.depth
                )
                .unwrap();
                if first.is_ascii_alphabetic() {
                    out.push_str(r#" lspace=".042em""#)
                }
                out.push('>');
            } else {
                out.push_str(r#"<mpadded height=".646em" depth="0em">"#)
            }
            if first.is_ascii_alphabetic() {
                write!(out, r#"<mi style="line-height:normal">{value}</mi>"#).unwrap()
            } else {
                write!(
                    out,
                    r#"<mn style="letter-spacing:.069em;line-height:normal">{value}</mn>"#
                )
                .unwrap()
            }
            out.push_str("</mpadded></mtd>");
        }
        out.push_str("</mtr>");
    }
}

#[cfg(test)]
mod tests {
    use crate::markup::{render, render_tagged};
    use math_core::TaggingStrategy;

    #[test]
    fn two_digit_rows_use_script_metrics_and_natural_fences_with_or_without_numbering() {
        for kind in ["", "p", "b", "B", "v", "V"] {
            let name = format!("{kind}smallmatrix*");
            let body = format!(r"\begin{{{name}}}[r]1&22\\333&4\end{{{name}}}");
            for marker in ["$", "$$"] {
                let md = format!("{marker}{body}{marker}");
                let html = &render_tagged(&md, true, TaggingStrategy::All)[0].html;
                assert_eq!(html.matches("rm-small-digits").count(), 1, "{md} {html}");
                assert_eq!(
                    html.matches(r#"stretchy="false""#).count(),
                    if kind.is_empty() { 0 } else { 2 }
                );
                assert_eq!(html.matches(r#"<mpadded height=".646em""#).count(), 4);
                assert_eq!(html.matches("line-height:normal").count(), 4);
                assert_eq!(
                    html.matches(r#"<mpadded width=".5em""#).count(),
                    if kind == "V" { 2 } else { 0 }
                );
                assert!(html.contains(r#"data-columns="right""#));
                assert_eq!(html.contains("(1)"), marker == "$$");
            }
        }
    }
    #[test]
    fn taller_grids_nested_scripts_and_non_digits_never_use_digit_boxes() {
        for expr in [
            r"\begin{smallmatrix}a\\y\end{smallmatrix}",
            r"\begin{smallmatrix}1\\2\\3\end{smallmatrix}",
            r"\begin{psmallmatrix}1\\[2pt]2\end{psmallmatrix}",
            r"\begin{bsmallmatrix}1\\\frac{2}{3}\end{bsmallmatrix}",
            r"\begin{smallmatrix}1\\-2\end{smallmatrix}",
            r"x^{\begin{smallmatrix}1\\2\end{smallmatrix}}",
            r"\begin{pmatrix}1\\2\end{pmatrix}",
            r"\left(\begin{smallmatrix}1\\2\end{smallmatrix}\right]",
        ] {
            let md = format!("$${expr}$$");
            let html = &render(&md, true)[0].html;
            assert!(
                html.contains("<mtable") && !html.contains("rm-small-digits"),
                "{md} {html}"
            );
        }
    }
    #[test]
    fn script_letters_set_the_highest_and_deepest_cell_of_each_row() {
        for (body, expected) in [
            (r"a&b\\c&d", "11.222"),
            (r"x&y\\y&x", "10.375"),
            (r"f&g\\j&f", "13.944"),
            (r"A&B\\C&D", "11.067"),
            (r"x&0\\1&y", "11.883"),
            (r"p&q\\a&b", "10.736"),
        ] {
            let md =
                format!(r"$$\begin{{psmallmatrix*}}[r]{body}\end{{psmallmatrix*}}\label{{m}}$$");
            let html = &render_tagged(&md, true, TaggingStrategy::All)[0].html;
            let dims = html
                .split_once(r#"class="rm-small-letters" height=""#)
                .unwrap_or_else(|| panic!("{body}: {html}"))
                .1;
            let (ht, dp) = dims.split_once(r#"em" depth=""#).unwrap();
            let total = 10.0
                * (ht.parse::<f32>().unwrap()
                    + dp.split_once("em").unwrap().0.parse::<f32>().unwrap());
            assert!(
                (total - expected.parse::<f32>().unwrap()).abs() < 0.001,
                "{body} {total}"
            );
            assert!(
                html.contains("rm-eq-m") && html.contains(r#"data-columns="right""#),
                "{html}"
            );
            assert_eq!(html.matches("line-height:normal").count(), 4);
        }
    }
    #[test]
    fn symbols_nested_content_and_explicit_gaps_do_not_borrow_latin_metrics() {
        for expr in [
            r"\begin{psmallmatrix}a\\[2pt]b\end{psmallmatrix}",
            r"\begin{smallmatrix}a\\b\\c\end{smallmatrix}",
            r"\begin{smallmatrix}a\\\alpha\end{smallmatrix}",
            r"\begin{smallmatrix}x^2\\y\end{smallmatrix}",
            r"\begin{smallmatrix}\frac{a}{b}\\x\end{smallmatrix}",
            r"x^{\begin{smallmatrix}p\\q\end{smallmatrix}}",
        ] {
            let md = format!("$${expr}$$");
            let html = &render(&md, true)[0].html;
            assert!(
                html.contains("<mtable") && !html.contains("rm-small-letters"),
                "{html}"
            );
        }
    }
}
