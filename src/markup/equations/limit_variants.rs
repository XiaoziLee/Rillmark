//! AMS operator variants use the same movable limits as \lim.
//! Keep the parser in charge of scripts, spacing, \limits and \nolimits.
//! Its operatorname accepts text only. Use decorated Unicode operator
//! names, then group each complete decoration into one MathML accent.
//! Plain text, labels and the user's source never go through this step.
const OVER: &str = "l\u{305}i\u{305}m\u{305}";
const UNDER: &str = "l\u{332}i\u{332}m\u{332}";
const RIGHT: &str = "l\u{332}i\u{332}m\u{332}→";
const LEFT: &str = "l\u{332}i\u{332}m\u{332}←";

pub(super) fn macros() -> impl Iterator<Item = (String, String)> {
    [
        ("varlimsup", OVER),
        ("varliminf", UNDER),
        ("varinjlim", RIGHT),
        ("varprojlim", LEFT),
    ]
    .into_iter()
    .map(|(name, glyphs)| (name.into(), format!(r"\operatorname*{{{glyphs}}}")))
}

pub(super) fn accents(mut html: String) -> String {
    if !html.contains(['\u{305}', '\u{332}']) {
        return html;
    }
    for (glyphs, kind, start, stop, mark) in [
        (
            OVER,
            "upper",
            r#"<mover accent="true">"#,
            "</mover>",
            "\u{332}",
        ),
        (
            UNDER,
            "lower",
            r#"<munder accentunder="true">"#,
            "</munder>",
            "\u{332}",
        ),
        (
            RIGHT,
            "direct",
            r#"<munder accentunder="true">"#,
            "</munder>",
            "→",
        ),
        (
            LEFT,
            "inverse",
            r#"<munder accentunder="true">"#,
            "</munder>",
            "←",
        ),
    ] {
        let token = format!("<mi>{glyphs}</mi>");
        if html.contains(&token) {
            let decorated = format!(
                r#"<mrow class="rm-varlim rm-{kind}">{start}<mi>lim</mi><mo stretchy="true">{mark}</mo>{stop}<mtext aria-hidden="true"></mtext></mrow>"#
            );
            html = html.replace(&token, &decorated);
        }
    }
    html
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn ams_limit_variants_preserve_default_and_explicit_placement() {
        for (op, kind, mark) in [
            ("varlimsup", "upper", "\u{332}"),
            ("varliminf", "lower", "\u{332}"),
            ("varinjlim", "direct", "→"),
            ("varprojlim", "inverse", "←"),
        ] {
            for (delimiter, policy, expected) in [
                ("$$", "", "munder"),
                ("$", "", "msub"),
                ("$$", r"\nolimits", "msub"),
                ("$", r"\limits", "munder"),
            ] {
                let md = format!(r"{delimiter}\{op}{policy}_{{i}} X_i{delimiter}");
                let html = &render(&md, true)[0].html;
                assert!(
                    html.contains(&format!(
                        r#"<{expected}><mrow><mspace/><mrow class="rm-varlim rm-{kind}">"#
                    )),
                    "{md} {html}"
                );
                assert!(html.contains(&format!(r#"<mi>lim</mi><mo stretchy="true">{mark}</mo>"#)));
            }
        }
    }

    #[test]
    fn variant_limits_expand_in_user_commands_and_keep_plain_lim() {
        let md =
            r"$$\newcommand{\indlim}{\varinjlim}\indlim_{n} A_n+\lim_{n}B_n+\operatorname{lim} C$$";
        let html = &render(md, false)[0].html;
        assert_eq!(html.matches("rm-varlim").count(), 1, "{html}");
        assert_eq!(html.matches("<mi>lim</mi>").count(), 3, "{html}");
        assert!(
            render(r"$$\varlimsup_{n$$", false)[0]
                .html
                .contains("math-error")
        );
        let label = format!("$$\\text{{{}}}$$", super::OVER);
        assert!(!render(&label, false)[0].html.contains("rm-varlim"));
    }
}
