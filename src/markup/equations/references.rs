//! math-core resolves \eqref, including forward references and custom tags.
//! Expand \ref through the same parser so labels and macro arguments can be
//! used together. Paired zero width skips mark exactly which generated
//! anchors need their outer parentheses removed, even for repeated labels.
//! Preserve standalone \ref entries' existing \eqref form in archive indices.
pub(super) const EXPANSION: &str = r"{\hspace{0pt}\mkern0mu\eqref{#1}\mkern0mu\hspace{0pt}}";

pub(super) fn plain_links(html: String) -> String {
    const OPEN: &str = r#"<mspace width="0" style="width:0"/><mspace width="0"/>"#;
    const CLOSE: &str = r#"<mspace width="0"/><mspace width="0" style="width:0"/>"#;
    const LINK: &str = r##"<mtext><a data-equation="#rm-eq-"##;
    if !html.contains(OPEN) {
        return html;
    }
    let mut pieces = html.split(OPEN);
    let mut out = String::with_capacity(html.len());
    out.push_str(pieces.next().unwrap_or_default());
    for piece in pieces {
        if let Some(anchor) = piece.strip_prefix(LINK)
            && let Some((label, body)) = anchor.split_once("\">(")
            && !label.contains(['<', '>', '"'])
            && let Some((number, rest)) = body.split_once(")</a></mtext>")
            && !number.contains(['<', '>'])
            && let Some(tail) = rest.strip_prefix(CLOSE)
        {
            out.push_str(LINK);
            out.push_str(label);
            out.push_str("\">");
            out.push_str(number);
            out.push_str("</a></mtext>");
            out.push_str(tail);
        } else {
            out.push_str(OPEN);
            out.push_str(piece);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::super::{MathOutput, MathWindow, TaggingStrategy};
    use crate::markup::render;

    #[test]
    fn grouped_and_repeated_references_remove_only_their_own_outer_parentheses() {
        let md = r"前向 $\text{见}\ref{x}+\eqref{x}+\ref{x}+\ref{unknown}$

$$x\tag{(A)}\label{x}$$

后向 $\eqref{x}+\ref{x}$";
        let blocks = render(md, true);
        let first = &blocks[0].html;
        assert_eq!(
            first
                .matches(r##"data-equation="#rm-eq-x">(A)</a>"##)
                .count(),
            2,
            "{first}"
        );
        assert_eq!(
            first
                .matches(r##"data-equation="#rm-eq-x">((A))</a>"##)
                .count(),
            1,
            "{first}"
        );
        assert!(
            first.contains(r##"data-equation="#rm-eq-unknown">??</a>"##),
            "{first}"
        );
        assert!(!first.contains("href="));
        assert!(!first.contains("<mspace"), "{first}");
        let last = &blocks[2].html;
        assert!(
            last.contains(">((A))</a>") && last.contains(">(A)</a>"),
            "{last}"
        );
    }

    #[test]
    fn mixed_references_share_the_window_label_context_and_macro_order() {
        let window = MathWindow {
            before: vec![(r"\newcommand{\citeeq}[1]{\ref{#1}}".into(), true)],
            runs: vec![r"$\citeeq{x}+\eqref{x}+\citeeq{y}$".into()],
            after: vec![
                (r"x\tag{甲}\label{x}".into(), true),
                (r"y\tag{B}\label{y}".into(), true),
            ],
            ..Default::default()
        };
        let MathOutput::Groups(groups) = window.render(true, TaggingStrategy::None) else {
            panic!()
        };
        let html = &groups[0][0].html;
        assert!(
            html.contains(">甲</a>") && html.contains(">(甲)</a>") && html.contains(">B</a>"),
            "{html}"
        );
    }

    #[test]
    fn invalid_commands_and_literal_text_keep_the_original_source() {
        for source in [r"$$\ref{x}+\badtex$$", r"$$\ref{x$$"] {
            let html = &render(source, true)[0].html;
            assert!(html.contains(source), "{html}");
        }
        let plain = &render(r"`\ref{a}` $\text{(2)}+\eqref{x}$", true)[0].html;
        assert!(plain.contains(r"<code>\ref{a}</code>"), "{plain}");
        assert!(plain.contains("<mtext>(2)</mtext>"), "{plain}");
        assert!(plain.contains(">(??)</a>"), "{plain}");
    }
}
