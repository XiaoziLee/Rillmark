//! AMS inter-row prose. Keep all equations in the same alignment grid so
//! that the relation columns and equation counters remain continuous.
use super::{Rename, Row};

pub(super) struct Line {
    index: usize,
    short: bool,
}

// Only the usual construction between complete rows is lowered. Never
// synthesize a row break within a macro argument, comment or nested array.
pub(super) fn rewrite<'a>(
    text: &str,
    rest: &'a str,
    command: &str,
    row: &mut Row<'_>,
    edits: &mut Vec<Rename>,
) -> Option<(&'a str, Line)> {
    let start = text.len() - rest.len() - command.len() - 1;
    if !matches!(
        row.name,
        "align" | "align*" | "alignat" | "alignat*" | "gather" | "gather*"
    ) || !text.get(row.ended_at?..start)?.lines().all(|s| {
        let s = s.trim_start();
        s.is_empty() || s.starts_with('%')
    }) {
        return None;
    }
    let body = rest.trim_start().strip_prefix('{')?;
    // \notag leaves the real equation counter untouched. Delegate escaping
    // and text conversion (including TeX punctuation) to the normal parser.
    edits.push(Rename {
        original: start..text.len() - rest.len(),
        replacement: r"\notag\text",
    });
    let end = super::text::segments(text, body, true, edits)?;
    let tail = &body[end + 1..];
    if body[..end].trim().is_empty()
        || tail.trim_start().starts_with(r"\\")
        || tail.trim_start().starts_with(r"\end")
    {
        return None;
    }
    let after = text.len() - tail.len();
    edits.push(Rename {
        original: after..after,
        replacement: r"\\",
    });
    let line = Line {
        index: row.index,
        short: command == "shortintertext",
    };
    row.index += 1;
    row.ended_at = None;
    Some((tail, line))
}

pub(super) fn place(html: String, lines: &[Line]) -> String {
    if lines.is_empty() {
        return html;
    }
    let mut pending = lines.iter().peekable();
    let mut out = String::with_capacity(html.len());
    let mut start = 0;
    let mut depth = 0usize;
    let mut index = 0;
    for (at, _) in html.match_indices('<') {
        let rest = &html[at..];
        if rest.starts_with("<mtable") {
            depth += 1
        } else if rest.starts_with("</mtable>") {
            depth = depth.saturating_sub(1)
        } else if depth == 1 && rest.starts_with("<mtr") {
            let row = index;
            index += 1;
            let Some(line) = pending.next_if(|line| line.index == row) else {
                continue;
            };
            let Some((content, _)) = rest.split_once("</mtr>") else {
                return html;
            };
            let Some(rewritten) = place_row(content, line.short) else {
                return html;
            };
            out.push_str(&html[start..at]);
            out.push_str(&rewritten);
            start = at + content.len();
            if pending.peek().is_none() {
                break;
            }
        }
    }
    if pending.peek().is_some() {
        return html;
    }
    out.push_str(&html[start..]);
    out
}

// An ordinary centered mtd would widen the left-hand side of every equation.
// Render in the table's left spacer with zero intrinsic advance instead.
// The text contributes its actual height and uses the full paragraph width.
fn place_row(row: &str, short: bool) -> Option<String> {
    let (opening, body) = row.strip_prefix("<mtr")?.split_once('>')?;
    let body = body.strip_prefix(r#"<mtd style="width: 50%"></mtd>"#)?;
    let (cell, body) = body.split_once('>')?;
    let (content, cells) = body.split_once("</mtd>")?;
    if !cell.starts_with("<mtd ") || cells.contains("<mtext") || cells.contains("<mtable") {
        return None;
    }
    let text = prose(content)?;
    let class = if short {
        "rm-intertext rm-short"
    } else {
        "rm-intertext"
    };
    // In HTML, mtext is a MathML integration point. The inner span
    // supplies a real wrapping text box in WebKit, where an unadorned
    // token is measured as a single line even with white-space:normal.

    Some(format!(
        r#"<mtr class="{class}"{opening}><mtd style="width: 50%;text-align: left;justify-items: start"><mpadded width="0"><mtext><span>{text}</span></mtext></mpadded></mtd>{cell}></mtd>{cells}"#
    ))
}

// Slice only generated, already escaped MathML. Do not decode the source,
// split on HTML attributes or copy text from an unvalidated row.
fn prose(mut rest: &str) -> Option<String> {
    let mut result = String::with_capacity(rest.len());
    const MATH: &str = r#"<mrow displaystyle="false" scriptlevel="0">"#;
    while !rest.is_empty() {
        if let Some(s) = rest.strip_prefix("<mtext>") {
            let (text, tail) = s.split_once("</mtext>")?;
            if text.contains('<') {
                return None;
            }
            result.push_str(&text.replace('\u{a0}', " "));
            rest = tail;
        } else if let Some(s) = rest.strip_prefix(MATH) {
            let mut depth = 1usize;
            let end = s.match_indices('<').find_map(|(i, _)| {
                let tag = &s[i..];
                if tag.starts_with("<mrow") {
                    depth += 1
                } else if tag.starts_with("</mrow>") {
                    depth -= 1
                }
                (depth == 0).then_some(i)
            })?;
            result.push_str(r#"<math display="inline">"#);
            result.push_str(&s[..end]);
            result.push_str("</math>");
            rest = &s[end + "</mrow>".len()..];
        } else {
            // An island directly against a brace leaves an empty \text{}.
            rest = rest.strip_prefix("<mrow></mrow>")?;
        }
    }
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::super::expand;
    use crate::markup::render_tagged;
    use math_core::TaggingStrategy;

    #[test]
    fn aligned_intertext_keeps_labels_across_both_prose_heights() {
        let text = r"$$\begin{align}
u&=v \label{u}\\
\intertext{since the first identity holds,}
w&=x \label{w}\\
\shortintertext{且}
y&=z \label{y}
\end{align}$$

$$\begin{gather}
a=b\\
\intertext{所以}
c=d \label{d}
\end{gather}$$

见 $\eqref{w}$ 和 $\eqref{d}$";
        let result = render_tagged(text, true, TaggingStrategy::Ams);
        let html = &result[0].html;
        assert_eq!(html.matches("rm-intertext").count(), 2, "{html}");
        assert!(
            html.contains("<mtext><span>since the first identity holds,</span></mtext>")
                && html.contains("rm-short")
                && html.contains("<mtext><span>且</span></mtext>"),
            "{html}"
        );
        for n in ["(1)", "(2)", "(3)"] {
            assert_eq!(html.matches(n).count(), 1, "{html}")
        }
        let gather = &result[1].html;
        assert!(
            gather.contains("rm-intertext") && gather.contains("(4)") && gather.contains("(5)"),
            "{gather}"
        );
        let refs = &result[2].html;
        assert!(
            refs.contains(r##"data-equation="#rm-eq-w">(2)"##)
                && refs.contains(r##"data-equation="#rm-eq-d">(5)"##),
            "{refs}"
        );
    }

    #[test]
    fn math_inside_prose_is_inline_without_stealing_row_labels() {
        for (comment, want) in [
            (r"若 $x^2>0$，则 $\frac{a}{b}=\sqrt{y+1}$。", 2),
            (r"$a_{i+1}$ 与 $\alpha$", 2),
            (r"\$2 \& $\sum_{i=1}^n x_i$", 1),
            (r"$u=v$", 1),
            (r"<img> $x<y$!", 1),
        ] {
            let source = format!(
                r"$$\begin{{align}}a&=1\\\intertext{{{comment}}}b&=2\label{{next}}\end{{align}}$$"
            );
            let html = &render_tagged(&source, true, TaggingStrategy::Ams)[0].html;
            assert!(
                html.contains("rm-intertext")
                    && html.contains("(1)")
                    && html.contains("(2)")
                    && !html.contains("(3)"),
                "{html}"
            );
            assert_eq!(
                html.matches(r#"<math display="inline">"#).count(),
                want,
                "{html}"
            );
            assert!(!html.contains("<img"), "{html}");
        }
    }

    #[test]
    fn prose_does_not_shift_nested_matrices_or_promote_markup() {
        let text = r"$$\begin{alignat*}{2}
A&=\begin{pmatrix}1&2\\3&4\end{pmatrix}&\quad a&=1\\[4pt] % a comment
\intertext{A \& B: <img> 99\%}
B&=2&b&=3\\[2pt]c&=d\end{alignat*}$$";
        let html = &render_tagged(text, true, TaggingStrategy::Ams)[0].html;
        assert!(
            html.contains("rm-alignat") && html.contains("rm-intertext"),
            "{html}"
        );
        assert!(
            html.contains("--rm-skip:0.40000em") && html.contains("--rm-skip:0.20000em"),
            "{html}"
        );
        assert!(html.contains("A &amp; B: &lt;img&gt; 99%"), "{html}");
        assert!(!html.contains("<img") && !html.contains("(1)"), "{html}");
    }

    #[test]
    fn malformed_or_nested_intertext_is_not_promoted_and_errors_retain_their_span() {
        for text in [
            r"\begin{align}\intertext{first}a&=b\end{align}",
            r"\begin{align}a&=b\\\intertext{end}\end{align}",
            r"\begin{align}a&=b\\x\intertext{extra}y&=x\end{align}",
            r"\begin{align}a&=b\\\intertext{ }x&=y\end{align}",
            r"\begin{align}a&=b\\\intertext{a $b}x&=y\end{align}",
            r"\begin{align}a&=b\\\intertext{\label{x}}x&=y\end{align}",
            r"\begin{align}a&=b\\\intertext{unfinished x&=y\end{align}",
            r"\begin{matrix}a\\\intertext{x}b\end{matrix}",
        ] {
            let mut source = text.to_owned();
            assert!(expand(&mut source, true).is_none(), "{source}");
            assert_eq!(source, text);
        }
        let mut source = r"\begin{align}a&=b\\\intertext{因此}\bad&=b\end{align}".to_owned();
        let original = expand(&mut source, true).unwrap();
        let pos = source.find(r"\bad").unwrap();
        let (raw, range) = original.span(pos..pos + 4).unwrap();
        assert_eq!(&raw[range], r"\bad");
    }
}
