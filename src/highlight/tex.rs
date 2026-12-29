//! A bounded lexical pass for live, possibly unfinished TeX. No macro
//! expansion or HTML generation. Return only UTF-16 offsets and fixed names.
use super::Span;

pub(crate) fn spans(text: &str) -> Option<Vec<Span>> {
    if text.len() > 32 * 1024 {
        return None;
    }
    let mut source = text;
    let mut out = Vec::new();
    let mut start = 0;
    while let Some(c) = source.chars().next() {
        let tail = &source[c.len_utf8()..];
        let (n, kind) = match c {
            '\\' => {
                let letters = tail.bytes().take_while(u8::is_ascii_alphabetic).count();
                let symbol = || {
                    tail.chars()
                        .next()
                        .filter(|c| *c != '\n')
                        .map_or(0, char::len_utf8)
                };
                (1 + if letters == 0 { symbol() } else { letters }, "command")
            }
            '%' => (source.find('\n').unwrap_or(source.len()), "comment"),
            '{' | '}' => (1, "brace"),
            '0'..='9' => (
                source.bytes().take_while(u8::is_ascii_digit).count(),
                "number",
            ),
            _ => (c.len_utf8(), ""),
        };
        let (token, rest) = source.split_at(n);
        let end = start + token.encode_utf16().count();
        if !kind.is_empty() {
            if out.len() >= 1024 {
                return None;
            }
            out.push((start, end, kind));
        }
        source = rest;
        start = end;
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unfinished_input_preserves_unicode_offsets_and_escaped_symbols() {
        let s = "🌙x=\\frac{12}{a}\\% % \\sqrt3\n\\{\\🌙\\";
        let u: Vec<_> = s.encode_utf16().collect();
        let tokens = spans(s).unwrap();
        assert_eq!(tokens[0].0, 4);
        let actual: Vec<_> = tokens
            .iter()
            .map(|&(a, b, k)| (String::from_utf16(&u[a..b]).unwrap(), k))
            .collect();
        let wanted = [
            ("\\frac", "command"),
            ("{", "brace"),
            ("12", "number"),
            ("}", "brace"),
            ("{", "brace"),
            ("}", "brace"),
            ("\\%", "command"),
            ("% \\sqrt3", "comment"),
            ("\\{", "command"),
            ("\\🌙", "command"),
            ("\\", "command"),
        ];
        assert_eq!(actual, wanted.map(|(s, k)| (s.to_string(), k)));
    }

    #[test]
    fn escaped_backslash_does_not_eat_comment_and_large_input_stays_plain() {
        assert_eq!(
            spans("\\\\%1\n2"),
            Some(vec![(0, 2, "command"), (2, 4, "comment"), (5, 6, "number")])
        );
        assert!(spans(&"{}".repeat(513)).is_none());
        assert!(spans(&"x".repeat(32769)).is_none());
        assert_eq!(spans(""), Some(vec![]));
    }
}
