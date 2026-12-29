//! amsmath cases scales the normal 8.4pt/3.6pt strut by 1.2.
//! Larger cells may extend either edge of this minimum independently.
use std::fmt::Write;

const OPEN: &str = r#"<mrow><mo>{</mo><mtable displaystyle="false" scriptlevel="0">"#;
const CELLS: [&str; 2] = [
    r#"<mtd style="text-align: left;justify-items: start;padding-right: 0;">"#,
    r#"<mtd style="text-align: left;justify-items: start;padding-right: 0;padding-left:1em;">"#,
];

// The input is math-core's canonical MathML. Keep nested scripts, tall
// atoms, custom spaces and changes of style on the intrinsic layout path.
fn ordinary(cell: &str) -> bool {
    !cell.is_empty()
        && cell.matches("<ms").count() <= 1
        && cell.split('<').skip(1).all(|node| {
            let Some((tag, text)) = node.split_once('>') else {
                return false;
            };
            match tag {
                "mn" => text.bytes().all(|b| b.is_ascii_digit() || b == b'.'),
                "mi" => text
                    .chars()
                    .all(|c| c.is_ascii_alphabetic() || matches!(c,'α'..='ω'|'Α'..='Ω')),
                "mo" | r#"mo lspace="0" rspace="0""# => matches!(
                    text,
                    "+" | "−" | "=" | "≤" | "≥" | "&lt;" | "&gt;" | "≠" | "±" | "∞"
                ),
                "msub" | "msup" | "/msub" | "/msup" | "/mi" | "/mn" | "/mo" => text.is_empty(),
                _ => false,
            }
        })
}

// Plain \text runs and ordinary function names sit inside the cases
// strut. Do not flatten a styled mtext or a function with a tall argument.
fn condition(cell: &str) -> bool {
    if let Some((label, tail)) = cell
        .strip_prefix("<mtext>")
        .and_then(|s| s.split_once("</mtext>"))
    {
        return !label.is_empty()
            && !label.contains(['<', '\n', '\r'])
            && (tail.is_empty() || ordinary(tail));
    }
    let Some((name, tail)) = cell
        .strip_prefix("<mrow><mrow><mspace/><mi>")
        .and_then(|s| s.split_once("</mi></mrow><mo lspace=\"0.1667em\">&ApplyFunction;</mo>"))
    else {
        return false;
    };
    matches!(
        name,
        "sin"
            | "cos"
            | "tan"
            | "cot"
            | "sec"
            | "csc"
            | "log"
            | "ln"
            | "exp"
            | "sinh"
            | "cosh"
            | "tanh"
    ) && tail.strip_suffix("</mrow>").is_some_and(ordinary)
}

// WebKit can include the largest radical's advance in a column even
// when it draws the smallest sign. Give only short, known radicands
// their measured advance. Keep the radical itself as native MathML.
fn root_atom(s: &str) -> Option<(u8, f32, &str)> {
    let (tag, body) = s.split_once('>')?;
    let (token, tail) = if tag == "<mi" || tag.starts_with("<mi class=\"rm-short-root") {
        body.split_once("</mi>")?
    } else if tag == "<mn" || tag.starts_with("<mn class=\"rm-short-root") {
        body.split_once("</mn>")?
    } else {
        return None;
    };
    let [c] = *token.as_bytes() else { return None };
    let width = if c.is_ascii_digit() {
        0.5
    } else {
        super::powers::advance(c)?
    };
    Some((c, width, tail))
}

fn root(cell: &str, table: &mut String) -> Option<()> {
    let arg = cell.strip_prefix("<msqrt>")?.strip_suffix("</msqrt>")?;
    let width = if let Some((_, w, "")) = root_atom(arg) {
        if !arg.contains("rm-short-root") {
            return None;
        }
        w
    } else {
        let (row, body) = arg.strip_suffix("</mrow>")?.split_once('>')?;
        if let Some(value) = body.strip_prefix(r#"<mo lspace="0" rspace="0">−</mo>"#) {
            let (c, w, "") = root_atom(value)? else {
                return None;
            };
            if row != "<mrow" || !b"acemnorsuvwxz".contains(&c) {
                return None;
            }
            0.77778 + w
        } else {
            let (left, rest) = if let Some(power) = body.strip_prefix("<msup>") {
                let (c, w, tail) = root_atom(power)?;
                if row != "<mrow" || !b"acemnorsuvwxz".contains(&c) {
                    return None;
                }
                (w + 0.448613, tail.strip_prefix("<mn>2</mn></msup>")?)
            } else {
                if !row.starts_with("<mrow class=\"rm-short-pair") {
                    return None;
                }
                let (_, w, tail) = root_atom(body)?;
                (w, tail)
            };
            let rhs = rest
                .strip_prefix("<mo>+</mo>")
                .or_else(|| rest.strip_prefix("<mo>−</mo>"))?;
            let (c, right, "") = root_atom(rhs)? else {
                return None;
            };
            if body.starts_with("<msup>") && !c.is_ascii_digit() {
                return None;
            }
            left + 1.22222 + right
        }
    };
    // 8.33336pt radical sign. The binop above includes two 4mu gaps.
    write!(table,r#"<mpadded class="rm-case-root" width="{:.5}em" height="1.008em" depth=".432em">{cell}</mpadded>"#,0.833336+width).unwrap();
    Some(())
}

pub(in crate::markup::equations) fn measure(html: &str) -> Option<String> {
    let body = html.strip_prefix(r#"<math display="block">"#)?;
    let (prefix, rows) = body.split_once(OPEN)?;
    if !prefix.is_empty() && (!prefix.ends_with("<mo>=</mo>") || prefix.contains("<mtable")) {
        return None;
    }
    let mut rest = rows.strip_suffix("</mtable><mo>\u{2063}</mo></mrow></math>")?;
    let n = rest.matches("<mtr>").count();
    if !(1..=32).contains(&n) {
        return None;
    }
    // Read the complete grid before choosing the brace. A single
    // unsupported cell leaves the original MathML intact.
    let mut table = String::with_capacity(rest.len());
    let mut mixed = false;
    let mut total = 0_f32;
    for _ in 0..n {
        rest = rest.strip_prefix("<mtr>")?;
        table.push_str("<mtr>");
        let (mut top, mut bottom) = (10.08_f32, 4.32_f32);
        for head in CELLS {
            let (cell, next) = rest.strip_prefix(head)?.split_once("</mtd>")?;
            table.push_str(head);
            let simple = ordinary(cell);
            mixed |= !simple;
            if simple || condition(cell) {
                write!(
                    table,
                    r#"<mpadded height="1.008em" depth=".432em"><mrow>{cell}</mrow></mpadded>"#
                )
                .unwrap();
            } else if cell.starts_with("<msqrt>") {
                root(cell, &mut table)?;
            } else {
                let (h, d) = super::fractions::delimiters::case_fraction(cell, &mut table)?;
                top = top.max(h);
                bottom = bottom.max(d);
            }
            table.push_str("</mtd>");
            rest = next;
        }
        rest = rest.strip_prefix("</mtr>")?;
        table.push_str("</mtr>");
        total += top + bottom;
    }
    if !rest.is_empty() {
        return None;
    }
    // TeX compares 90.1% of the stack to the stack minus 5pt. Round
    // up to the next 6pt brace step around the 2.5pt math axis.
    let span = ((0.901 * total).max(total - 5.) / 6.).ceil() as usize * 60;
    let width = match span {
        180 => 0.66667,
        240 => 0.75,
        300 => 0.80556,
        _ => 0.88889,
    };
    let height = (span / 2 + 25) as f64 / 100.;
    let depth = (span / 2 - 25) as f64 / 100.;
    let target = (span - 2) as f64 / 100.;
    let class = if mixed {
        "rm-mixed-cases"
    } else if n == 3 {
        "rm-three-cases"
    } else {
        "rm-cases"
    };
    Some(format!(
        r#"<math display="block">{prefix}<mrow class="{class}"><mpadded width="{width}em" height="{height}em" depth="{depth}em"><mo lspace="0" rspace="0" minsize="{target}em" maxsize="{target}em">{{</mo><mspace width="0" height="{height}em" depth="{depth}em"/></mpadded><mtable displaystyle="false" scriptlevel="0">{table}</mtable><mpadded width=".12em"><mo>{}</mo></mpadded></mrow></math>"#,
        '\u{2063}'
    ))
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn three_branches_use_the_cases_strut_without_changing_their_content() {
        for prefix in ["", "f(x)="] {
            let input = format!(r"$${prefix}\begin{{cases}}1&x>0\\x^2&x=0\\-1&x<0\end{{cases}}$$");
            let html = &render(&input, false)[0].html;
            assert_eq!(html.matches("rm-three-cases").count(), 1, "{html}");
            assert_eq!(
                html.matches(r#"height="1.008em" depth=".432em""#).count(),
                6
            );
            assert!(html.contains("<msup><mi>x</mi><mn>2</mn></msup>"));
        }
    }
    #[test]
    fn compact_and_long_cases_follow_the_tex_brace_steps() {
        for (n, target) in [
            (1, "1.78"),
            (2, "2.98"),
            (4, "5.38"),
            (5, "7.18"),
            (6, "8.38"),
            (7, "9.58"),
            (8, "11.38"),
        ] {
            let rows = vec!["x&x=1"; n].join(r"\\");
            let source = format!(r"$$f(x)=\begin{{cases}}{rows}\end{{cases}}$$");
            let html = &render(&source, false)[0].html;
            assert!(html.contains(&format!(r#"minsize="{target}em""#)), "{html}");
            assert_eq!(
                html.matches(r#"height="1.008em" depth=".432em""#).count(),
                2 * n
            );
        }
        for body in [r"1&a\\[4pt]2&b", r"1&a\\\sqrt{b}&c", r"\frac12&a\\2&b"] {
            let source = format!(r"$$\begin{{cases}}{body}\end{{cases}}$$");
            assert!(!render(&source, false)[0].html.contains("rm-cases"));
        }
    }
    #[test]
    fn signed_fractions_keep_the_rule_and_only_expand_the_required_edge() {
        let source = r"$$f(x)=\begin{cases}\frac{x^2}{1+x}&x<0\\-\frac{1}{y}&x\ge0\end{cases}$$";
        let html = &render(source, false)[0].html;
        assert!(html.contains("rm-mixed-cases"), "{html}");
        assert!(
            html.contains(r#"height="1.01773em" depth="0.43200em""#),
            "{html}"
        );
        assert!(
            html.contains(r#"height="1.00800em" depth="0.48095em""#),
            "{html}"
        );
        assert!(html.contains("−</mo><mfrac>"), "{html}");
        assert_eq!(html.matches("<mfrac>").count(), 2);
        for body in [
            r"\frac12&a\\[4pt]2&b",
            r"\frac{1}{\frac12}&a\\2&b",
            r"\frac12&a\\x^{y^2}&b",
            r"\frac12&a\\2&b&c",
        ] {
            let source = format!(r"$$\begin{{cases}}{body}\end{{cases}}$$");
            let html = &render(&source, false)[0].html;
            assert!(!html.contains("rm-mixed-cases"), "{html}");
        }
    }

    #[test]
    fn display_fractions_choose_the_brace_from_both_columns() {
        for (body, target) in [
            (r"\dfrac12&x=0", "2.38"),
            (r"\dfrac{x}{2}&x>0\\0&x\le0", "2.98"),
            (r"\dfrac{1}{2}&x>0\\0&x\le0", "3.58"),
            (r"1&\dfrac12\\0&x=0\\-1&x<0", "4.78"),
            (r"\dfrac{1}{x}&x>0\\0&x=0\\-\dfrac{1}{x}&x<0", "5.38"),
        ] {
            let source = format!(r"$$\begin{{cases}}{body}\end{{cases}}$$");
            let html = &render(&source, false)[0].html;
            assert!(html.contains(&format!(r#"minsize="{target}em""#)), "{html}");
            assert!(html.contains(r#"<mfrac displaystyle="true">"#), "{html}");
        }
        let html = &render(
            r"$$\begin{cases}\dfrac{1}{\sqrt x}&a\\2&b\end{cases}$$",
            false,
        )[0]
        .html;
        assert!(
            html.contains("<msqrt>") && !html.contains("rm-mixed-cases"),
            "{html}"
        );
    }
    #[test]
    fn text_conditions_and_trigonometric_branches_preserve_the_strut() {
        for body in [
            r"x&\text{当 }x>0\\0&\text{其他情况}",
            r"\sin x&x<0\\\cos x&x\ge0",
        ] {
            let source = format!(r"$$f(x)=\begin{{cases}}{body}\end{{cases}}$$");
            let html = &render(&source, false)[0].html;
            assert!(html.contains("rm-mixed-cases"), "{html}");
            assert_eq!(
                html.matches(r#"height="1.008em" depth=".432em""#).count(),
                4
            );
        }
        assert!(!super::condition(
            "<mtext>if</mtext><mfrac><mn>1</mn><mn>2</mn></mfrac>"
        ));
        assert!(!super::condition("<mtext><mspace height=\"2em\"/></mtext>"));
    }
    #[test]
    fn small_radicals_keep_the_short_sign_and_their_native_mathml() {
        for (arg, width) in [
            ("x", "1.40484"),
            ("x+1", "3.12706"),
            ("-x", "2.18262"),
            ("x^2+1", "3.57567"),
        ] {
            let source = format!(r"$$\begin{{cases}}\sqrt{{{arg}}}&x>0\\0&x\le0\end{{cases}}$$");
            let html = &render(&source, false)[0].html;
            assert!(
                html.contains(&format!(r#"class="rm-case-root" width="{width}em""#)),
                "{html}"
            );
            assert_eq!(html.matches("<msqrt>").count(), 1);
        }
        for arg in [r"\sqrt x", r"\frac12", r"x^{y^2}", "x^2+y^2", "x_1"] {
            let source = format!(r"$$\begin{{cases}}\sqrt{{{arg}}}&x>0\\0&x\le0\end{{cases}}$$");
            assert!(!render(&source, false)[0].html.contains("rm-mixed-cases"));
        }
    }

    #[test]
    fn other_grids_and_tall_or_resized_branches_keep_native_metrics() {
        for body in [
            r"1&a\\2&b",
            r"1&a\\2&b\\3&c\\4&d",
            r"1&a\\[4pt]2&b\\3&c",
            r"\frac12&a\\2&b\\3&c",
            r"\sqrt{x}&a\\2&b\\3&c",
            r"x^{y^2}&a\\2&b\\3&c",
        ] {
            let input = format!(r"$$\begin{{cases}}{body}\end{{cases}}$$");
            let html = &render(&input, false)[0].html;
            assert!(!html.contains("rm-three-cases"), "{html}");
        }
        let html = &render(r"$\begin{cases}1&a\\2&b\\3&c\end{cases}$", true)[0].html;
        assert!(!html.contains("rm-three-cases"), "{html}");
    }
}
