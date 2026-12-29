//! A tag adds an outer table to a display. Its central cells are still in
//! display style. Keep automatic numbers, \tag, labels and spacing columns
//! intact while applying precisely the same passes to each cell's contents.
use super::super::ams::Source;

const BLOCK: &str = r#"<math display="block">"#;
const END: &str = "</math>";
const TABLE: &str = r#"<mtable displaystyle="true" scriptlevel="0" style="width: 100%">"#;
const BODY: &str = r#" class="rm-display-body">"#;

// Percentage columns divide the space remaining *after* intrinsic minima.
// A CJK tag can be wider than the default gutter, shifting the equation.
// Bound its advance in hundredths of an em, including .24em clearance.
// Pass only a bounded integer-derived size to CSS, never the tag string.
fn tag_space(cell: &str) -> usize {
    let Some((_, content)) = cell.split_once('>') else {
        return 0;
    };
    let Some((label, _)) = content
        .strip_prefix("<mtext>")
        .and_then(|s| s.split_once('<'))
    else {
        return 0;
    };
    let mut width = 24;
    let mut entity = false;
    for c in label.chars() {
        if entity {
            entity = c != ';';
            continue;
        }
        entity = c == '&';
        width += match c {
            '(' | ')' | '.' | ',' | ':' | ' ' | '\u{a0}' => 36,
            '0'..='9' => 45,
            'a'..='z' if c != 'm' && c != 'w' => 58,
            _ => 100,
        };
        if width >= 6400 {
            return 6400;
        }
    }
    width
}

pub(in super::super) fn typeset(html: String, source: Option<&Source>) -> String {
    let render = |s| Source::size_matrix_fences(source, super::mark_operators(s));
    if !html
        .strip_prefix(BLOCK)
        .is_some_and(|s| s.starts_with(TABLE))
    {
        return render(html);
    }
    let mut from = 0;
    let mut depth = 0usize;
    let mut body = None;
    let mut gutter = 0;
    let mut out = String::with_capacity(html.len());
    for (at, _) in html.match_indices('<') {
        let tag = &html[at..];
        if tag.starts_with("<mtd") {
            depth += 1;
            if depth == 1
                && (tag.starts_with("<mtd>") || tag.starts_with(r#"<mtd style="text-align:"#))
            {
                body = tag.find('>').map(|i| at + i);
            } else if depth == 1 && tag.starts_with(r#"<mtd style="width: 50%;text-align: right;"#)
            {
                gutter = gutter.max(tag_space(tag));
            }
        } else if tag.starts_with("</mtd>") {
            depth = depth.saturating_sub(1);
            if depth == 0
                && let Some(open) = body.take()
            {
                let inner = &html[open + 1..at];
                // math-core can insert thin glue between a closing matrix
                // delimiter and a following \tag or \label. At the actual
                // cell boundary there is no adjacent atom to space against.
                let mut cell = format!("{BLOCK}{inner}{END}");
                const GLUE: &str = r#" rspace="0.1667em""#;
                if let Some((left, right)) = inner.rsplit_once(GLUE)
                    && left.ends_with("</mtable><mo")
                    && matches!(
                        right,
                        ">)</mo></mrow>" | ">]</mo></mrow>" | ">}</mo></mrow>"
                    )
                {
                    let gap = BLOCK.len() + left.len();
                    cell.replace_range(gap..gap + GLUE.len(), "");
                }
                let marked = render(cell);
                let Some(inner) = marked.strip_prefix(BLOCK).and_then(|s| s.strip_suffix(END))
                else {
                    return html;
                };
                out.push_str(&html[from..open]);
                out.push_str(BODY);
                out.push_str(inner);
                from = at;
            }
        }
    }
    if from == 0 || depth != 0 {
        return html;
    }
    out.push_str(&html[from..]);
    if gutter > 200 {
        out.insert_str(
            BLOCK.len() + TABLE.len() - 2,
            &format!(";--rm-tag-width:{}.{:02}em", gutter / 100, gutter % 100),
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::super::super::TaggingStrategy;
    use super::*;
    use crate::markup::{render, render_tagged};

    #[test]
    fn long_labels_reserve_both_gutters_without_repeating_the_tag() {
        let html = &render(r"$$x_n\tag{补题 3b}$$", false)[0].html;
        assert_eq!(html.matches("补题").count(), 1);
        assert!(
            html.contains(r#"width: 100%;--rm-tag-width:4.35em"#),
            "{html}"
        );
        let plain = &render_tagged(r"$$x_n$$", false, TaggingStrategy::All)[0].html;
        assert!(!plain.contains("--rm-tag-width"));
        assert_eq!(tag_space("<mtd><mtext>&amp;</mtext>"), 124);
        assert_eq!(
            tag_space(&format!("<mtd><mtext>{}</mtext>", "字".repeat(512))),
            6400
        );
    }

    #[test]
    fn tags_preserve_the_entire_display_body_including_matrix_skips() {
        for tex in [
            "x_n+y_j",
            r"x_{\text{avg}}",
            "a>b",
            r"\sqrt{x^2}",
            r"\limsup_{n\to\infty}x_n",
            r"\frac{1+\sqrt{b^2-4ac}}{2a}",
            r"\int_0^1 x\,dx",
            r"\iint_A f(x,y)",
            r"\begin{pmatrix}a&b\\[3pt]c&d\end{pmatrix}",
            r"\begin{bmatrix}a&b\\c&d\end{bmatrix}",
            r"\begin{Bmatrix}a&b\\c&d\end{Bmatrix}",
            r"\begin{matrix}1&2\\3&4\end{matrix}",
            r"\begin{pmatrix}x_n&b\\c&d\end{pmatrix}",
        ] {
            let text = format!("$${tex}$$");
            let plain = &render(&text, false)[0].html;
            let inner = plain
                .strip_prefix(BLOCK)
                .unwrap()
                .strip_suffix(END)
                .unwrap();
            let wanted = format!("<mtd{BODY}{inner}</mtd>");
            let auto = &render_tagged(&text, false, TaggingStrategy::All)[0].html;
            assert!(
                auto.contains(&wanted) && auto.contains("<mtext>(1)</mtext>"),
                "{tex}: {auto}"
            );
            let manual = &render(&format!(r"$${tex}\tag{{3b}}\label{{one}}$$"), false)[0].html;
            assert!(
                manual.contains(&wanted)
                    && manual.contains(r#"id="rm-eq-one"><mtext>(3b)</mtext>"#),
                "{tex}: {manual}"
            );
        }
    }

    #[test]
    fn only_outer_display_cells_receive_display_geometry() {
        let text = r"$$\begin{align}x_n&=y_j\\[2pt]z_n&=\frac{a_i}{x_j}\end{align}$$";
        let html = &render_tagged(text, false, TaggingStrategy::Ams)[0].html;
        assert_eq!(html.matches(BODY).count(), 4, "{html}");
        assert_eq!(html.matches("rm-single-index").count(), 3, "{html}");
        assert!(html.contains("--rm-skip:0.20000em"), "{html}");
        assert!(html.contains("<mtext>(1)</mtext>") && html.contains("<mtext>(2)</mtext>"));
        let untagged = &render(r"$$\begin{matrix}x_n&y_j\\z_n&2\end{matrix}$$", false)[0].html;
        assert!(!untagged.contains(BODY) && !untagged.contains("rm-single-index"));
    }
}
