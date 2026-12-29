//! TeX box dimensions affect the surrounding layout, not the visibility
//! of the argument. Keep its original math style and parse it exactly once.
//! The tiny glue + zero kern signatures are internal and removed before
//! rendering. Only snippets explicitly lowered here run this pass.
use super::{Rename, after_group};

pub(super) fn rewrite<'a>(
    source: &str,
    command: &str,
    rest: &'a str,
    edits: &mut Vec<Rename>,
) -> Option<&'a str> {
    let mut body = rest.trim_start();
    let replacement = match command {
        "mathclap" => r"{\hspace{0.000034em}\mkern0mu",
        "mathllap" => r"{\hspace{0.000035em}\mkern0mu",
        "mathrlap" => r"{\hspace{0.000036em}\mkern0mu",
        "smash" => {
            let mode = if let Some(s) = body.strip_prefix('[') {
                let (mode, tail) = s.split_once(']')?;
                body = tail.trim_start();
                mode
            } else {
                "tb"
            };
            match mode {
                "tb" | "bt" => r"{\hspace{0.000031em}\mkern0mu",
                "t" => r"{\hspace{0.000032em}\mkern0mu",
                "b" => r"{\hspace{0.000033em}\mkern0mu",
                _ => return None,
            }
        }
        _ => return None,
    };
    let tail = after_group(body)?;
    let start = source.len() - rest.len() - command.len() - 1;
    let open = source.len() - body.len();
    let end = open + body[..body.len() - tail.len()].trim_end().len();
    edits.push(Rename {
        original: start..open,
        replacement,
    });
    edits.push(Rename {
        original: end..end,
        replacement: "}",
    });
    // Normal scanning still visits nested delimiters, labels and scripts.
    Some(body)
}

fn marker(row: &str) -> Option<(&'static str, usize)> {
    let prefix = r#"<mrow><mspace width="0.00003"#;
    let suffix = r#"em"/><mspace width="0"/>"#;
    let code = row.strip_prefix(prefix)?;
    let rest = code.get(1..)?.strip_prefix(suffix)?;
    let attrs = match code.as_bytes()[0] {
        b'1' => r#"<mpadded class="rm-smash" height="0" depth="0"><mrow>"#,
        b'2' => r#"<mpadded class="rm-smash" height="0"><mrow>"#,
        b'3' => r#"<mpadded class="rm-smash" depth="0"><mrow>"#,
        // Keep MathML offsets for engines reading plain HTML. Chromium
        // and WebKit also need a translation in the app stylesheet.
        b'4' => r#"<mpadded class="rm-mathclap" width="0" lspace="-0.5width"><mrow>"#,
        b'5' => r#"<mpadded class="rm-mathllap" width="0" lspace="-1width"><mrow>"#,
        b'6' => r#"<mpadded class="rm-mathrlap" width="0"><mrow>"#,
        _ => return None,
    };
    Some((attrs, row.len() - rest.len()))
}

pub(super) fn position(html: String) -> String {
    let mut stack = Vec::new();
    let mut out = String::with_capacity(html.len());
    let mut cursor = 0;
    for (i, _) in html.match_indices('<') {
        if i < cursor {
            continue;
        }
        let rest = &html[i..];
        if rest.starts_with("<mrow") {
            let tag = marker(rest);
            stack.push(tag.is_some());
            if let Some((open, len)) = tag {
                out.push_str(&html[cursor..i]);
                out.push_str(open);
                cursor = i + len;
            }
        } else if rest.starts_with("</mrow>") && stack.pop() == Some(true) {
            cursor = {
                let end = i + "</mrow>".len();
                out.push_str(&html[cursor..end]);
                out.push_str("</mpadded>");
                end
            };
        }
    }
    out.push_str(&html[cursor..]);
    out
}

#[cfg(test)]
mod tests {
    use crate::markup::{render, render_tagged};
    use math_core::TaggingStrategy;
    #[test]
    fn math_overlaps_have_zero_advance_and_retain_limits_in_each_direction() {
        for (cmd, shift) in [
            ("mathclap", "-0.5width"),
            ("mathllap", "-1width"),
            ("mathrlap", ""),
        ] {
            let source = format!(r"$$\sum_{{\{cmd}{{1\le i\le n}}}} x_i$$");
            let html = &render(&source, true)[0].html;
            assert!(
                html.contains("<munder")
                    && html.contains(&format!(r#"<mpadded class="rm-{cmd}" width="0""#)),
                "{html}"
            );
            assert_eq!(html.matches('≤').count(), 2, "{html}");
            if shift.is_empty() {
                assert!(html.contains(r#"class="rm-mathrlap" width="0">"#), "{html}")
            } else {
                assert!(html.contains(&format!(r#"lspace="{shift}""#)), "{html}")
            }
            assert!(!html.contains("0.00003"), "{html}");
        }
    }
    #[test]
    fn overlap_and_smash_can_nest_independently() {
        let source = r"$x+\mathllap{\smash[t]{\sqrt{y+1}}}+\mathrlap{z}$";
        let html = &render(source, true)[0].html;
        for class in ["rm-mathllap", "rm-mathrlap", "rm-smash"] {
            assert_eq!(html.matches(class).count(), 1, "{html}");
        }
        assert!(html.contains("<msqrt>"), "{html}");
        for x in [r"\mathclap{}", r"\mathrlap[\bogus]{x}", r"\mathllap{a"] {
            assert!(
                super::super::expand(&mut x.to_owned(), true).is_none(),
                "{x}"
            );
        }
    }
    #[test]
    fn smash_modes_retain_the_ink_and_only_suppress_the_requested_dimensions() {
        for (arg, expected) in [
            ("", r#"height="0" depth="0""#),
            ("[tb]", r#"height="0" depth="0""#),
            ("[t]", r#"height="0""#),
            ("[b]", r#"depth="0""#),
        ] {
            let text = format!(r"$$X+\smash{arg}{{\frac{{A}}{{g}}}}+Y$$");
            let html = &render(&text, true)[0].html;
            assert!(
                html.contains(&format!(
                    r#"<mpadded class="rm-smash" {expected}><mrow><mfrac>"#
                )),
                "{html}"
            );
            assert!(
                html.contains("</mfrac></mrow></mpadded>") && !html.contains("0.00003"),
                "{html}"
            );
        }
    }
    #[test]
    fn nested_boxes_and_error_positions_keep_their_original_boundaries() {
        let text = r"$$\begin{align}u&=\smash{\sqrt{\smash[b]{x_i}+1}}\\v&=\smash[t]{y}\label{last}\end{align}$$";
        let html = &render_tagged(text, true, TaggingStrategy::Ams)[0].html;
        assert_eq!(html.matches("rm-smash").count(), 3, "{html}");
        assert!(
            html.contains("<msqrt>") && html.contains("<msub") && html.contains("(2)"),
            "{html}"
        );
        for source in [
            r"\smash[x]{y}",
            r"\smash{\sqrt{x}",
            r"\smash{}",
            r"% \smash{x}",
        ] {
            let mut tex = source.to_owned();
            assert!(super::super::expand(&mut tex, true).is_none(), "{tex}");
            assert_eq!(tex, source);
        }
        let mut tex = r"\smash[b]{x_{\mistake}}+\later".to_string();
        let origin = super::super::expand(&mut tex, true).unwrap();
        for token in [r"\mistake", r"\later"] {
            let at = tex.find(token).unwrap();
            let (s, r) = origin.span(at..at + token.len()).unwrap();
            assert_eq!(&s[r], token);
        }
    }
}
