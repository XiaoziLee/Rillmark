//! A single-file presentation. Pandoc supplies slide structure, never a
//! standalone template, executable content, styles or resource locations.
use std::io;

const HEADER: &str = concat!(
    r#"<!doctype html>
<html lang="zh-CN"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-qhu78mF7I6YjsjYSyzxb22PeUS5lK/IPz6gysEXTeEQ=' 'sha256-nSvx+KnyRd/6/nnZPjRdciqOlnf/Z2Ecp5G2xiZ4inU='; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Rillmark · 离线演示</title>
<style>"#,
    include_str!("reveal/reset.css"),
    include_str!("reveal/reveal.css"),
    include_str!("reveal/theme.css"),
    "</style></head><body>\n<div class=\"reveal\"><div class=\"slides\">\n"
);
const FOOTER: &str = concat!(
    "\n</div></div>\n<!-- reveal.js 6.0.2\n",
    include_str!("reveal/LICENSE"),
    "\n-->\n<script>",
    include_str!("reveal/reveal.js"),
    "</script>\n<script>",
    include_str!("reveal/player.js"),
    "</script>\n</body></html>\n"
);

pub(super) fn valid(bytes: &[u8]) -> bool {
    bytes.starts_with(HEADER.as_bytes()) && bytes.ends_with(FOOTER.as_bytes())
}

fn unsupported() -> io::Error {
    io::Error::other("Pandoc 返回了无法安全嵌入的幻灯片，请检查文稿与 Pandoc 版本")
}

// This accepts only the escaped text and a small structural subset emitted
// by Pandoc. It is deliberately NOT a general HTML parser. Rebuild every tag
// without attributes and reject unexpected markup rather than forwarding it.
pub(super) fn deck(bytes: &[u8]) -> io::Result<Vec<u8>> {
    let mut rest = std::str::from_utf8(bytes).map_err(|_| unsupported())?;
    if rest.contains('\0') {
        return Err(unsupported());
    }
    let mut out = String::with_capacity(bytes.len() + HEADER.len() + FOOTER.len());
    out.push_str(HEADER);
    let (mut depth, mut slides) = (0usize, 0usize);
    while let Some((text, after)) = rest.split_once('<') {
        out.push_str(text);
        let (token, tail) = after.split_once('>').ok_or_else(unsupported)?;
        rest = tail;
        if token.contains('<') {
            return Err(unsupported());
        }
        let closing = token.starts_with('/');
        let name = token
            .trim_start_matches('/')
            .split([' ', '\n', '\t', '\r', '/'])
            .next()
            .unwrap_or_default();
        match name {
            "section" => {
                if closing {
                    depth = depth.checked_sub(1).ok_or_else(unsupported)?;
                } else {
                    slides += 1;
                    depth += 1;
                    if depth > 2 {
                        return Err(unsupported());
                    }
                }
            }
            "input" if !closing && token.contains("type=\"checkbox\"") => {
                out.push_str(if token.contains("checked") {
                    "☑ "
                } else {
                    "☐ "
                });
                continue;
            }
            "a" | "span" | "div" | "label" | "col" | "colgroup" => continue,
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "strong" | "em" | "s" | "del" | "u"
            | "sup" | "sub" | "pre" | "code" | "kbd" | "blockquote" | "ol" | "ul" | "li" | "dt"
            | "dd" | "dl" | "table" | "caption" | "thead" | "tbody" | "tfoot" | "tr" | "td"
            | "th" | "br" | "hr" | "aside" | "figure" | "figcaption" | "q" => {}
            _ => return Err(unsupported()),
        }
        out.push('<');
        if closing {
            out.push('/')
        }
        out.push_str(name);
        out.push('>');
    }
    if depth != 0 || slides == 0 || !rest.trim().is_empty() {
        return Err(unsupported());
    }
    out.push_str(FOOTER);
    Ok(out.into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn only_structural_markup_survives() {
        let bytes = deck(
            br##"<section data-background="example"><section id="id"><h2>Title</h2>
        <a href="#/4">next</a><input type="checkbox" checked="" />
        <pre class="sourceCode"><code>&lt;x&gt;</code></pre></section></section>"##,
        )
        .unwrap();
        let page = String::from_utf8(bytes).unwrap();
        let middle = page
            .strip_prefix(HEADER)
            .unwrap()
            .strip_suffix(FOOTER)
            .unwrap();
        assert!(middle.starts_with("<section><section><h2>Title</h2>"));
        assert!(middle.contains("next☑ "));
        assert!(middle.contains("<pre><code>&lt;x&gt;</code></pre>"));
        assert!(!middle.contains('='));
        assert!(page.contains(include_str!("reveal/LICENSE")));
        assert_eq!(page.matches("<script>").count(), 2);
        assert!(valid(page.as_bytes()));
        for input in [
            "",
            "<p>no slides</p>",
            "<section>",
            "</section>",
            "<section><img src=x></section>",
            "<section><script>bad</script></section>",
            "<section><style>bad</style></section>",
            "<section><iframe></iframe></section>",
        ] {
            assert!(deck(input.as_bytes()).is_err());
        }
    }
    #[test]
    fn links_become_plain_labels_before_writing() {
        let mut src = json!({"blocks":[{"t":"Link","c":[["bad",[],[]],[{"t":"Str","c":"Label"}],["https://example.invalid",""]]}]});
        let n = super::super::simplify(&mut src, false);
        let s = src.to_string();
        assert_eq!(n, 1);
        assert!(s.contains("Label") && !s.contains("bad") && !s.contains("https://"));
    }
}
