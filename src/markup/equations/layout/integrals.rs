//! Side limits on definite integrals and AMS multiple display integrals.
//! AMS display integrals use repeated single signs, spaced 12mu apart.
//! Latin Modern's precomposed multiple integral has a much tighter advance,
//! and MathML engines disagree about its italic correction before a script.
pub(super) mod inline;

fn operator(tag: &str) -> Option<(char, usize, bool, usize)> {
    let (attrs, body) = tag.strip_prefix("<mo")?.split_once('>')?;
    let gap = match attrs {
        r#" lspace="0""# => true,
        r#" lspace="0" rspace="0""# => false,
        _ => return None,
    };
    let symbol = body.chars().next()?;
    let count = match symbol {
        '∫' => 1,
        '∬' => 2,
        '∭' => 3,
        '⨌' => 4,
        _ => return None,
    };
    let after = body[symbol.len_utf8()..].strip_prefix("</mo>")?;
    Some((symbol, count, gap, tag.len() - after.len()))
}

// These optical widths are for ordinary 7pt limits. A stacked expression,
// explicit spacing, or a different font should retain native dimensions.
fn symbol(s: &str) -> Option<(char, &str)> {
    if let Some(s) = s.strip_prefix("<mn>") {
        let c = s.chars().next()?;
        return c
            .is_ascii_digit()
            .then_some((c, s[c.len_utf8()..].strip_prefix("</mn>")?));
    }
    let s = s.strip_prefix("<mi>")?;
    let c = s.chars().next()?;
    if !c.is_ascii_alphabetic() && !matches!(c, 'π' | '∞' | 'ω' | 'α' | 'β') {
        return None;
    }
    Some((c, s[c.len_utf8()..].strip_prefix("</mi>")?))
}

fn atom(s: &str) -> Option<&str> {
    let (c, tail) = symbol(s)?;
    (!c.is_ascii_uppercase()).then_some(tail)
}

const SIGN: &str = r#"<mrow><mo lspace="0" rspace="0">"#;

fn simple_limits(s: &str) -> bool {
    fn limit(s: &str) -> Option<&str> {
        if let Some(s) = s.strip_prefix(SIGN) {
            let item = s
                .strip_prefix("−</mo>")
                .or_else(|| s.strip_prefix("+</mo>"))?;
            return atom(item)?.strip_prefix("</mrow>");
        }
        atom(s)
    }
    limit(s)
        .and_then(limit)
        .is_some_and(|tail| tail.starts_with("</msubsup>"))
}

// A Gaussian or exponential factor may have a short coefficient, one
// nested power and a slash. Never apply the extra script width to fractions,
// roots, nested functions, delimiters or explicit spaces.
fn exponential(s: &str) -> bool {
    let Some(mut tail) = s
        .strip_prefix("<msup><mi>e</mi>")
        .and_then(|s| s.strip_prefix(SIGN))
        .and_then(|s| s.strip_prefix("−</mo>"))
    else {
        return false;
    };
    for _ in 0..4 {
        let token = if let Some(power) = tail.strip_prefix("<msup><mi>") {
            power
                .chars()
                .next()
                .filter(char::is_ascii_lowercase)
                .and_then(|_| power[1..].strip_prefix("</mi>"))
                .filter(|s| s.starts_with("<mn>"))
                .and_then(atom)
                .and_then(|s| s.strip_prefix("</msup>"))
        } else {
            atom(tail)
        };
        let Some(rest) = token else { return false };
        if rest.starts_with("</mrow></msup>") {
            return true;
        }
        tail = rest
            .strip_prefix(r#"<mo lspace="0" rspace="0">/</mo>"#)
            .unwrap_or(rest);
    }
    false
}

pub(super) fn mark(html: String) -> String {
    if !html.starts_with(r#"<math display="block">"#) || !html.contains(['∫', '∬', '∭', '⨌'])
    {
        return html;
    }
    let mut out = String::new();
    let mut depth = 0usize;
    let mut start = 0;
    let mut after_script: Option<&str> = None;
    for (at, _) in html.match_indices('<') {
        let tag = &html[at..];
        if tag.starts_with("</") {
            depth = depth.saturating_sub(1);
            if depth == 1
                && let Some(close) = after_script.take()
                && let Some(tail) = tag.strip_prefix(close)
            {
                let (len, class) = if tail.starts_with("<mi>f</mi>") {
                    ("<mi".len(), r#" class="rm-integrand-f""#)
                } else if exponential(tail) {
                    ("<msup".len(), r#" class="rm-exponential""#)
                } else {
                    continue;
                };
                let end = at + close.len() + len;
                out.push_str(&html[start..end]);
                out.push_str(class);
                start = end;
            }
            continue;
        }
        if tag
            .split_once('>')
            .is_some_and(|(open, _)| open.ends_with('/'))
        {
            continue;
        }
        depth += 1;
        if depth > 3 || !tag.starts_with("<mo ") {
            continue;
        }
        let Some((symbol, count, gap, len)) = operator(tag) else {
            continue;
        };
        if count == 1
            && (depth != 3 || !html[..at].ends_with("<msubsup>") || !simple_limits(&tag[len..]))
        {
            continue;
        }
        // Only a direct display or its base with side limits. Inline,
        // \limits, fractions and scripts retain the original MathML sign.
        after_script = match depth {
            2 => None,
            3 if html[..at].ends_with("<msub>") => Some("</msub>"),
            3 if html[..at].ends_with("<msubsup>") => Some("</msubsup>"),
            _ => continue,
        };
        out.push_str(&html[start..at]);
        out.push_str(if count == 1 {
            r#"<mrow class="rm-bounds"#
        } else {
            r#"<mrow class="rm-integral"#
        });
        if gap {
            out.push_str(" rm-integral-gap");
        }
        out.push_str(r#"" aria-label=""#);
        out.push(symbol);
        out.push_str(r#"">"#);
        for _ in 0..count {
            out.push_str(r#"<mo lspace="0" rspace="0">∫</mo>"#);
        }
        if count == 1 {
            // End the operator row with zero space so engines do not
            // subtract the sign's italic correction a second time.
            out.push_str(r#"<mspace width="0"/>"#);
        }
        out.push_str("</mrow>");
        start = at + len;
    }
    if start == 0 {
        return html;
    }
    out.push_str(&html[start..]);
    out
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn definite_integrals_mark_only_display_side_limits_and_short_integrands() {
        for expr in [
            r"\int_{-\infty}^\infty e^{-x^2}\,dx",
            r"\int_{-1}^1 e^{-a x^2/2}\,dx",
            r"\int_0^{+\infty} e^{-t}\,dt",
        ] {
            let html = &render(&format!("$${expr}$$"), false)[0].html;
            assert!(
                html.contains("rm-bounds") && html.contains("rm-exponential"),
                "{html}"
            );
            assert_eq!(html.matches("∫</mo>").count(), 1);
        }
        for expr in [
            r"\int_D f",
            r"\int\limits_a^b f",
            r"\int_0^{1+x} f",
            r"\int_{x^2}^1 f",
            r"\int_{\text{低}}^{\text{高}} f",
            r"\oint_a^b f",
            r"\frac{\int_a^b f}{c}",
        ] {
            let html = &render(&format!("$${expr}$$"), false)[0].html;
            assert!(
                !html.contains("rm-bounds") && !html.contains("rm-integrand-f"),
                "{html}"
            );
        }
        assert!(
            !render(r"$\int_a^b e^{-x^2}$", true)[0]
                .html
                .contains("rm-bounds")
        );
        let html = &render(r"$$\int_a^b e^{-\frac{x^2}2}\,dx$$", false)[0].html;
        assert!(
            html.contains("rm-bounds") && !html.contains("rm-exponential"),
            "{html}"
        );
    }

    #[test]
    fn ams_multiple_integrals_retain_one_label_and_bind_their_limits_once() {
        for (body, label, count) in [
            (r"\iint", "∬", 2),
            (r"A=\iiint_V f\,dV", "∭", 3),
            (r"\iiiint_0^1 x", "⨌", 4),
        ] {
            let html = &render(&format!("$${body}$$"), false)[0].html;
            assert_eq!(html.matches("∫</mo>").count(), count, "{html}");
            assert_eq!(
                html.matches(&format!("aria-label=\"{label}\"")).count(),
                1,
                "{html}"
            );
            assert_eq!(html.contains("rm-integral-gap"), count > 2, "{html}");
            assert_eq!(html.contains("rm-integrand-f"), count == 3, "{html}");
        }
        let both = &render(r"$$\iint_D f(x,y)+\iint_{S} g$$", false)[0].html;
        assert_eq!(both.matches("<msub>").count(), 2);
        assert_eq!(both.matches("∫</mo>").count(), 4);
        assert_eq!(both.matches("rm-integrand-f").count(), 1);
    }

    #[test]
    fn inline_nested_and_explicit_limits_keep_the_single_unicode_operator() {
        for text in [
            r"$\iint_D f$",
            r"$$\iint\limits_D f$$",
            r"$$x^{\iint_D f}$$",
            r"$$\frac{\iint_D f}{2}$$",
        ] {
            let html = &render(text, true)[0].html;
            assert!(
                html.contains('∬') && !html.contains("rm-integral"),
                "{html}"
            );
        }
        let html = &render(r"$$\int_D f+\oint_C f$$", false)[0].html;
        assert!(!html.contains("rm-integral"));
    }
}
