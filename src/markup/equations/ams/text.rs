//! amstext.sty installs the surrounding style through \everymath, even
//! inside a display. The choice selects a style only and never duplicates
//! the user's expression. A separate \intertext paragraph starts in text style.
use super::Rename;

const INNER: &str = r"}{\mathchoice{\displaystyle}{\textstyle}{\scriptstyle}{\scriptscriptstyle}";

// Restrict the contents to a single balanced formula. Breaking out of the
// enclosing table, introducing an equation number or redefining a command
// is not meaningful inside a word. Leave unsupported input to diagnostics.
pub(in crate::markup::equations) fn end_math(s: &str) -> Option<usize> {
    let mut depth = 0usize;
    let mut chars = s.char_indices();
    while let Some((i, c)) = chars.next() {
        if i > 16_384 || depth > 64 {
            return None;
        }
        match c {
            '$' => return (depth == 0 && !s[..i].trim().is_empty()).then_some(i),
            '{' => depth += 1,
            '}' => depth = depth.checked_sub(1)?,
            '%' | '&' | '#' => return None,
            '\\' => {
                let (_, token) = chars.next()?;
                if token == '\\' {
                    return None;
                }
                if token.is_ascii_alphabetic() {
                    let name = &s[i + 1..];
                    let len = name.bytes().take_while(u8::is_ascii_alphabetic).count();
                    if matches!(
                        &name[..len],
                        "begin"
                            | "end"
                            | "tag"
                            | "label"
                            | "notag"
                            | "nonumber"
                            | "intertext"
                            | "shortintertext"
                            | "newcommand"
                            | "renewcommand"
                            | "providecommand"
                            | "def"
                            | "gdef"
                            | "DeclareMathOperator"
                    ) {
                        return None;
                    }
                }
            }
            _ => {}
        }
    }
    None
}

// Returns the byte index of the closing brace, relative to the body.
pub(super) fn segments(
    text: &str,
    body: &str,
    prose: bool,
    edits: &mut Vec<Rename>,
) -> Option<usize> {
    let base = text.len() - body.len();
    let mut i = 0;
    let mut pairs = 0;
    while i < 16_384 && edits.len() < 8192 {
        let c = body[i..].chars().next()?;
        match c {
            '}' => return (prose || pairs != 0).then_some(i),
            '\\' => {
                // A backslash here can only escape punctuation in text.
                if !matches!(
                    body[i + 1..].chars().next()?,
                    '%' | '&' | '_' | '#' | '{' | '}' | '$'
                ) {
                    return None;
                }
                i += 2;
                if body[i..].starts_with(' ') {
                    // Control symbols preserve a following word space.
                    edits.push(Rename {
                        original: base + i..base + i + 1,
                        replacement: "~",
                    });
                }
            }
            '$' if pairs < 128 => {
                let end = i + 1 + end_math(&body[i + 1..])?;
                edits.push(Rename {
                    original: base + i..base + i + 1,
                    replacement: if prose { r"}{\textstyle " } else { INNER },
                });
                edits.push(Rename {
                    original: base + end..base + end + 1,
                    replacement: r"}\text{",
                });
                pairs += 1;
                i = end + 1;
            }
            '$' | '{' | '%' | '&' | '#' => return None,
            _ => i += c.len_utf8(),
        }
    }
    None
}

pub(super) fn rewrite<'a>(text: &str, rest: &'a str, edits: &mut Vec<Rename>) -> Option<&'a str> {
    let body = rest.trim_start().strip_prefix('{')?;
    let before = edits.len();
    let start = text.len() - rest.len();
    edits.push(Rename {
        original: start - 5..start,
        replacement: r"{\text",
    });
    let Some(end) = segments(text, body, false, edits) else {
        edits.truncate(before);
        return None;
    };
    let pos = text.len() - body.len() + end;
    edits.push(Rename {
        original: pos..pos + 1,
        replacement: "}}",
    });
    Some(&body[end + 1..])
}

#[cfg(test)]
mod tests {
    use super::super::expand;
    use crate::markup::render;
    #[test]
    fn text_math_retains_one_group_and_selects_the_local_math_size() {
        let text = r"$$\text{若 $x^2>0$，则 $\sqrt{x}=\frac{a+b}{c}$。}^2$$";
        let html = &render(text, true)[0].html;
        assert!(
            html.contains("<msup><mrow><mtext>若")
                && html.contains("<msqrt>")
                && html.contains("<mfrac>"),
            "{html}"
        );
        assert_eq!(
            html.matches(r#"<mrow displaystyle="true" scriptlevel="0">"#)
                .count(),
            2,
            "{html}"
        );
        assert!(
            html.contains("<mtext>。</mtext></mrow><mn>2</mn></msup>"),
            "{html}"
        );
        let text = r"$$p_{\text{if $i=0$}} + q_{u_{\text{when $j=1$}}}$$";
        let html = &render(text, true)[0].html;
        for style in ["1", "2"] {
            assert!(
                html.contains(&format!(
                    r#"<mrow displaystyle="false" scriptlevel="{style}">"#
                )),
                "{html}"
            );
        }
    }
    #[test]
    fn dollar_literals_escapes_and_incomplete_islands_do_not_steal_text() {
        let text = r"$$\text{A \& B: \$8, $x<y$ and $z_{i+1}$!}$$";
        let html = render(text, true)[0].html.replace('\u{a0}', " ");
        assert!(
            html.contains("A &amp; B: $8, ") && html.contains("&lt;") && html.contains("<msub>"),
            "{html}"
        );
        for input in [
            r"\text{plain \$8}",
            r"\text{if $x then}",
            r"\text{if $ $ then}",
            r"\text{a $x_{i$ }",
            r"\text{a $\tag{1}$}",
            r"\text{$x\\y$}",
            r"\text{a $\label{n}$}",
            r"\text{a $a&b$}",
            r"\text{a $$x$$}",
        ] {
            let mut text = input.to_string();
            assert!(expand(&mut text, true).is_none(), "{input}");
            assert_eq!(text, input);
        }
    }
    #[test]
    fn inner_and_following_error_locations_map_back_to_the_original_text() {
        let mut text = r"\text{因此 $a+b$ 有 $\bogus$。}+\later".to_owned();
        let original = expand(&mut text, true).unwrap();
        for word in [r"\bogus", r"\later"] {
            let at = text.find(word).unwrap();
            let (raw, span) = original.span(at..at + word.len()).unwrap();
            assert_eq!(&raw[span], word);
        }
    }
}
