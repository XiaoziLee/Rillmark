//! Side limits in text style. TeX uses the wider of the two scripts plus
//! 0.5pt, even when one of them is absent. Do not insert an empty second
//! child: keep the original munder/mover structure for accessibility.
use super::super::flat_script::Script;
use super::Spacing;
use std::fmt::Write;

pub(in super::super) fn inline(before: &str, body: &str, out: &mut String) -> Option<usize> {
    let (tag, source) = if let Some(src) = body.strip_prefix("<munderover>") {
        ("munderover", src)
    } else if let Some(src) = body.strip_prefix("<munder>") {
        ("munder", src)
    } else {
        ("mover", body.strip_prefix("<mover>")?)
    };
    let (gap, contents) = Spacing::read(source)?;
    let symbol = contents.chars().next()?;
    let symbol_width = match symbol {
        '∑' => 1.05556,
        '∏' => 0.94445,
        _ => return None,
    };
    let mut rest = contents[symbol.len_utf8()..].strip_prefix("</mo>")?;
    let mut low = Script::default();
    let mut high = Script::default();
    if tag != "mover" {
        rest = low.read(rest)?;
    }
    if tag != "munder" {
        rest = high.read(rest)?;
    }
    let tail = rest
        .strip_prefix("</")?
        .strip_prefix(tag)?
        .strip_prefix('>')?;

    // In \sum_{i=1}^n the lower baseline drops 3pt and the upper rises
    // 5.0278pt, as in the corresponding one-sided formulas. On an edge
    // without a script keep the sign's own height or depth.
    let inset = gap.inset();
    let width = symbol_width + low.width.max(high.width) + 0.05 + gap.width();
    let height = if tag == "munder" {
        0.750006
    } else {
        0.502786 + high.height
    };
    let depth = if tag == "mover" {
        0.250006
    } else {
        0.300005 + low.depth
    };
    gap.write_prefix(before, out);
    write!(out,r#"<mpadded class="rm-inline-series"{inset} width="{width:.5}em" height="{height:.5}em" depth="{depth:.5}em"><{tag}><mo lspace="0" rspace="0">{symbol}</mo>"#).unwrap();
    // Latin Modern lowers the subscript 4.5pt. Move its ink back by
    // 1.5pt, clearing the native box so it cannot separate scripts again.
    if tag != "mover" {
        write!(
            out,
            r#"<mpadded height=".25em" depth="0" voffset=".214286em">{}</mpadded>"#,
            low.body
        )
        .unwrap();
    }
    if tag != "munder" {
        write!(
            out,
            r#"<mpadded depth="0" voffset=".00397em">{}</mpadded>"#,
            high.body
        )
        .unwrap();
    }
    write!(out, "</{tag}></mpadded>").unwrap();
    Some(body.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn keep_one_sided_limits_and_the_correct_script_width() {
        for (source, tag, width, height, depth) in [
            (r"\sum_k", "munder", 15.47575, 7.50006, 3.00005),
            (r"\sum_j", "munder", 14.76915, 7.50006, 4.36115),
            (r"\sum_{i=1}", "munder", 24.00992, 7.50006, 3.00005),
            (r"\sum^n", "mover", 15.99892, 8.04175, 2.50006),
            (r"\sum^\infty", "mover", 19.02783, 8.04175, 2.50006),
            (r"\sum_k^n", "munderover", 15.99892, 8.04175, 3.00005),
            (r"\sum_j^i", "munderover", 14.76915, 9.65979, 4.36115),
        ] {
            let html = &render(&format!("${source}$"), true)[0].html;
            let shape = html
                .split_once(r#"class="rm-inline-series""#)
                .unwrap_or_else(|| panic!("{html}"))
                .1
                .split_once('>')
                .unwrap()
                .0;
            assert!(html.contains(&format!("<{tag}>")), "{html}");
            for (key, expected) in [("width", width), ("height", height), ("depth", depth)] {
                let value = shape
                    .split_once(&format!("{key}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f64>()
                    .unwrap();
                assert!((value * 10. - expected).abs() < 0.001, "{html}");
            }
        }
    }

    #[test]
    fn leave_stacked_forced_nested_and_unrelated_operators_as_authored() {
        for src in [
            r"$$\sum_i$$",
            r"$\sum\limits_i$",
            r"$\sum\nolimits^n$",
            r"$\sum_\aleph$",
            r"$\lim_i$",
            r"$\bigcup_j$",
            r"$x^{\sum_i}$",
            r"$\frac{\prod_i}{n}$",
            r"$\sum_{\substack{i=1\\j>i}}$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-inline-series"),
                "{src} {html}"
            );
        }
    }
    #[test]
    fn flat_rows_measure_each_script_independently() {
        for (source, expected) in [
            (r"\sum_{k=0}^{n-1}", 26.23506),
            (r"\sum_{k=1}^{n+1}", 26.12396),
            (r"\sum_{i=10}^n x_i", 38.70723),
            (r"\prod_{i=0}^{2n-1} x_i", 39.82126),
            (r"\sum_{i=0}^{n+100}x", 41.47812),
            (r"\sum_{k=i+1}^{n}x_k", 46.87106),
        ] {
            let html = &render(&format!("${source}$"), true)[0].html;
            let attr = html
                .split_once(r#"class="rm-inline-series""#)
                .unwrap_or_else(|| panic!("{html}"))
                .1
                .split_once("width=\"")
                .unwrap()
                .1
                .split_once("em")
                .unwrap()
                .0;
            let extra = if source.ends_with("x_i") {
                9.044
            } else if source.ends_with("x_k") {
                10.635
            } else if source.ends_with('x') {
                5.71527
            } else {
                0.
            };
            assert!(
                (attr.parse::<f64>().unwrap() * 10. + extra - expected).abs() < 0.002,
                "{html}"
            );
            assert_eq!(
                html.matches("<mpadded").count(),
                html.matches("</mpadded>").count()
            );
        }
    }

    #[test]
    fn unmeasured_or_nested_bounds_keep_their_unmodified_mathml() {
        for source in [
            r"\sum_{i=0}^{n^2}",
            r"\sum_{i=1}^{n+1+2+3+4}",
            r"\sum_{i=0}^{1000000}",
            r"\sum_{k=1}^{n\,m}",
            r"\sum_{k=0}^{\frac n2}",
            r"\prod_{i\in\aleph}^n",
            r"\sum_{i=0}^{n\aleph}",
        ] {
            let html = &render(&format!("${source}$"), true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-inline-series"),
                "{source} {html}"
            );
        }
    }
}
