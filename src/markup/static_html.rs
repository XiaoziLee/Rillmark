//! Static block markup is reconstructed from a small vocabulary. A malformed
//! or unknown element leaves the entire block in its editable source view.
use super::{images, inline_html};
mod picture;

fn supported(tag: &str) -> bool {
    matches!(
        tag,
        "div"
            | "section"
            | "article"
            | "header"
            | "footer"
            | "aside"
            | "p"
            | "blockquote"
            | "ul"
            | "ol"
            | "li"
            | "dl"
            | "dd"
            | "dt"
            | "details"
            | "summary"
            | "figure"
            | "figcaption"
            | "pre"
            | "code"
            | "span"
            | "b"
            | "strong"
            | "i"
            | "em"
            | "del"
            | "s"
            | "ins"
            | "u"
            | "small"
            | "sup"
            | "sub"
            | "kbd"
            | "var"
            | "samp"
            | "mark"
            | "ruby"
            | "rt"
            | "rp"
            | "center"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6"
            | "table"
            | "caption"
            | "thead"
            | "tbody"
            | "tfoot"
            | "tr"
            | "td"
            | "th"
    )
}
fn static_tag(raw: &str) -> Option<(&str, &'static str)> {
    let (tag, attr) = raw.split_at(raw.find(char::is_whitespace).unwrap_or(raw.len()));
    if !supported(tag) {
        return None;
    }
    let value = attr.trim_ascii();
    let suffix = match value {
        "" => "",
        "open" | "open=\"\"" | "open=''" | "open=\"open\"" | "open='open'" if tag == "details" => {
            " open"
        }
        "align=\"left\"" | "align='left'" => " align=\"left\"",
        "align=\"right\"" | "align='right'" => " align=\"right\"",
        "align=\"center\"" | "align='center'" => " align=\"center\"",
        "dir=\"rtl\"" | "dir='rtl'" => " dir=\"rtl\"",
        "dir=\"ltr\"" | "dir='ltr'" => " dir=\"ltr\"",
        _ => return None,
    };
    Some((tag, suffix))
}
// Accept quoted values only, with a closed set of unique names. Decode once
// before validation and escape again when generating the editor's own tags.
fn attributes<'a, const N: usize>(
    mut rest: &'a str,
    names: [&str; N],
) -> Option<[Option<std::borrow::Cow<'a, str>>; N]> {
    let mut values = [const { None }; N];
    while !rest.trim_ascii().is_empty() {
        let attrs = rest.trim_ascii_start();
        if attrs.len() == rest.len() {
            return None;
        }
        let (key, rhs) = attrs.split_once('=')?;
        let index = names
            .iter()
            .position(|s| key.trim_ascii_end().eq_ignore_ascii_case(s))?;
        let rhs = rhs.trim_ascii_start();
        let quote = rhs.chars().next()?;
        if !matches!(quote, '"' | '\'') || values[index].is_some() {
            return None;
        }
        let (value, tail) = rhs[1..].split_once(quote)?;
        if value.contains(['<', '>', '\r', '\n', '\0']) {
            return None;
        }
        values[index] = Some(images::decode(value));
        rest = tail;
    }
    Some(values)
}

pub(super) fn render(source: &str) -> Option<String> {
    let mut remaining = source.trim_ascii();
    if !remaining.starts_with('<') || remaining.len() > 256 * 1024 {
        return None;
    }
    let mut output = String::new();
    let mut stack = Vec::new();
    let mut count = 0;
    while !remaining.is_empty() {
        if !remaining.starts_with('<') {
            let n = remaining.find('<').unwrap_or(remaining.len());
            // Preserve HTML character references only in text nodes. No text
            // is ever interpolated into an element name or attribute value.
            output.push_str(&remaining[..n]);
            remaining = &remaining[n..];
            continue;
        }
        let (token, after) = remaining.split_once('>')?;
        let raw = token[1..].trim_ascii_end();
        count += 1;
        if count > 4096 {
            return None;
        }
        let full = &remaining[..token.len() + 1];
        remaining = after;
        if raw.eq_ignore_ascii_case("picture") {
            output.push_str(&picture::read(&mut remaining)?);
            continue;
        }
        if inline_html::line_break(full) {
            output.push_str("<br>");
            continue;
        }
        if raw.get(..3).is_some_and(|s| s.eq_ignore_ascii_case("img")) {
            output.push_str(&images::render(full)?);
            continue;
        }
        if raw.get(..1).is_some_and(|s| s.eq_ignore_ascii_case("a"))
            && raw.as_bytes().get(1).is_some_and(u8::is_ascii_whitespace)
        {
            if stack.len() >= 48 || stack.iter().any(|s| s == "a") || raw.len() > 16384 {
                return None;
            }
            let [dest, title] = attributes(&raw[1..], ["href", "title"])?;
            output.push_str(&super::link_open(&dest?, title.as_deref().unwrap_or(""))?);
            stack.push("a".to_owned());
            continue;
        }
        if raw.len() > 100 {
            return None;
        }
        let lower = raw.to_ascii_lowercase();
        if matches!(lower.as_str(), "hr" | "hr/" | "hr /") {
            output.push_str("<hr>");
            continue;
        }
        if let Some(name) = lower.strip_prefix('/') {
            if stack.pop().as_deref() != Some(name) {
                return None;
            }
            output.push_str("</");
            output.push_str(name);
            output.push('>');
            continue;
        }
        let (name, attrs) = static_tag(&lower)?;
        if stack.len() >= 48 {
            return None;
        }
        if name == "summary" && stack.last().map(String::as_str) != Some("details") {
            return None;
        }
        stack.push(name.to_owned());
        output.push('<');
        output.push_str(name);
        output.push_str(attrs);
        output.push('>');
    }
    if !stack.is_empty() {
        return None;
    }
    Some(format!(r#"<div class="static-html">{output}</div>"#))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn static_html_preserves_entities_literal_markdown_and_offsets() {
        let text = "<DETAILS OPEN>\n<summary>🦀 &amp; 科学</summary>\n<p align='center'>**原文** $a$<br><ruby>星<rt>xīng</rt></ruby></p>\n</DETAILS>\n\n# 后文";
        let b = super::super::render(text, true);
        assert_eq!(b.len(), 2);
        assert!(b[0].html.contains("<details open>"));
        assert!(b[0].html.contains("🦀 &amp; 科学"));
        assert!(
            b[0].html
                .contains("<p align=\"center\">**原文** $a$<br><ruby>星<rt>xīng</rt></ruby></p>")
        );
        assert_eq!(
            b[1].start,
            text.split('#').next().unwrap().encode_utf16().count()
        );
    }
    #[test]
    fn link_text_and_case_survive_normalization_without_live_navigation() {
        let block = r##"<p align="center">
  <A TITLE = '甲 &amp; &quot;乙&quot;' HREF="Docs/入门.MD#上一章"><strong>🦀</strong></A>　·　<a href='#索引'>目录</a> <a href="https://example.org/?a=1&amp;b=2">站点</a>
</p>"##;
        let src = format!("{block}\n\n# 索引");
        let result = super::super::render(&src, false);
        let html = &result[0].html;
        assert!(html.contains(r#"<a title="甲 &amp; &quot;乙&quot;" data-document="Docs/入门.MD#上一章"><strong>🦀</strong></a>"#),"{html}");
        assert!(html.contains(r#"data-heading="索引""#));
        assert!(html.contains(r#"data-external="https://example.org/?a=1&amp;b=2""#));
        assert!(!html.contains("href="));
        assert_eq!(result[0].end, block.encode_utf16().count());
        assert_eq!(result[1].start, result[0].end + 2);
    }
    #[test]
    fn invalid_or_ambiguous_links_leave_the_whole_block_in_source() {
        for link in [
            "<a href='one.md' href='two.md'>x</a>",
            "<a href='one.md'title='x'>x</a>",
            "<a href='javascript:alert(1)'>x</a>",
            "<a href='one.md' target='_blank'>x</a>",
            "<a href='one.md'><a href='two.md'>x</a></a>",
            "<a href='one.md' onclick='x'>x</a>",
            "<a href='one.md'>x",
            "<a title='empty'>x</a>",
        ] {
            assert!(
                render(&format!("<div><p>保留</p>{link}</div>")).is_none(),
                "{link}"
            );
        }
    }
    #[test]
    fn static_html_rebuilds_local_figures_and_tables() {
        let figure =
            r#"<figure><img src="./图.png" width="90"><figcaption>一</figcaption></figure>"#;
        let rendered = render(figure).unwrap();
        assert!(rendered.contains("data-path=\"./图.png\""));
        assert!(!rendered.contains(" src="));
        let table = "<table><tr><td>甲</td><td>乙</td></tr></table>";
        assert!(render(table).unwrap().contains(table));
    }
    #[test]
    fn static_html_falls_back_atomically_for_unknown_attributes_and_bad_nesting() {
        for bad in [
            "<div><p>甲</div>",
            "<style>body{}</style>",
            "<div class='demo'>x</div>",
            "<div onclick='x'>x</div>",
            "<details><summary>标题</summary>",
            "<section><script>x</script></section>",
            "<p><img src='http://example.org/a.png'></p>",
            "<div><br title='x'></div>",
            "<div><p align='center' id='paper'>x</p></div>",
        ] {
            assert!(render(bad).is_none(), "{bad}");
        }
        assert!(render(&format!("{}{}", "<div>".repeat(49), "</div>".repeat(49))).is_none());
    }
}
