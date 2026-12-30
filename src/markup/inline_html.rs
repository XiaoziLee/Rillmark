//! No document-supplied HTML token is ever passed through verbatim. Emit
//! only canonical static tags, balanced within a single Markdown container.
use pulldown_cmark::Event;

pub(crate) const PAIRS: &[(&str, &str, &str)] = &[
    ("u", "<u>", "</u>"),
    ("kbd", "<kbd>", "</kbd>"),
    ("samp", "<samp>", "</samp>"),
    ("mark", "<mark>", "</mark>"),
    ("sup", "<sup>", "</sup>"),
    ("sub", "<sub>", "</sub>"),
    ("var", "<var>", "</var>"),
    ("small", "<small>", "</small>"),
];

/// Keep comments visible for editing without adding their contents to a
/// heading's text, ID or table of contents. Never emit real HTML comments:
/// the equation and footnote renderers reserve internal marker comments.
pub(super) fn comment(raw: &str) -> Option<String> {
    let source = raw.trim_ascii();
    let mut rest = source;
    if !rest.starts_with("<!--") {
        return None;
    }
    // A block can include text after the closing marker. Preserve that text
    // even when a subsequent opening marker was left incomplete.
    let mut html = String::new();
    while let Some((prefix, body)) = rest.split_once("<!--") {
        let Some((comment, tail)) = body.split_once("-->") else {
            break;
        };
        html.push_str(&super::escape(prefix));
        html.push_str(r#"<span class="markdown-comment" data-comment="&lt;!--"#);
        html.push_str(&super::escape(comment));
        html.push_str(r#"--&gt;" role="note"></span>"#);
        rest = tail;
    }
    if html.is_empty() {
        return None;
    }
    html.push_str(&super::escape(rest));
    Some(html)
}

pub(crate) fn line_break(raw: &str) -> bool {
    let Some(inner) = raw.strip_prefix('<').and_then(|s| s.strip_suffix('>')) else {
        return false;
    };
    inner
        .strip_suffix('/')
        .unwrap_or(inner)
        .trim_ascii_end()
        .eq_ignore_ascii_case("br")
}

/// Locate only actual hard breaks in an already decoded table cell. The
/// inline prefix keeps a lone tag out of the HTML-block grammar. The source
/// keeps its spelling, while a native textarea uses one LF at each span.
pub(crate) fn cell_breaks(text: &str, inline: bool) -> Vec<[usize; 2]> {
    use pulldown_cmark::{Options, Tag, TagEnd};
    if !text.contains('<') || text.contains(['\r', '\n']) {
        return Vec::new();
    }
    let source = format!("x {text} x");
    let mut options = Options::ENABLE_STRIKETHROUGH;
    options.set(Options::ENABLE_MATH, inline);
    let input = super::InlineInput::new(&source, options);
    let mut result = Vec::new();
    let mut image = 0usize;
    let (mut cursor, mut units) = (2, 0);
    for (event, span) in input.events(None) {
        match event {
            Event::Start(Tag::Image { .. }) => image += 1,
            Event::End(TagEnd::Image) => image = image.saturating_sub(1),
            Event::InlineHtml(raw)
                if image == 0
                    && line_break(&raw)
                    && span.start >= cursor
                    && span.end <= text.len() + 2
                    && &source[span.clone()] == raw.as_ref() =>
            {
                let start = units + source[cursor..span.start].encode_utf16().count();
                units = start + raw.encode_utf16().count();
                result.push([start, units]);
                cursor = span.end;
            }
            _ => {}
        }
    }
    result
}

pub(super) fn paired(events: &[Event<'_>]) -> Vec<&'static str> {
    let mut result = Vec::new();
    let mut stack = Vec::new();
    let mut depth = 0usize;
    for (index, event) in events.iter().enumerate() {
        match event {
            Event::Start(_) => depth += 1,
            Event::End(_) => {
                depth = depth.saturating_sub(1);
                while let Some(&(_, _, level)) = stack.last()
                    && level > depth
                {
                    stack.pop();
                }
            }
            Event::InlineHtml(raw) => {
                let Some(tag) = raw.strip_prefix('<').and_then(|s| s.strip_suffix('>')) else {
                    continue;
                };
                let (name, closing) = tag
                    .strip_prefix('/')
                    .map_or((tag, false), |name| (name, true));
                let Some(&(_, open, close)) = PAIRS
                    .iter()
                    .find(|(n, _, _)| name.trim_ascii_end().eq_ignore_ascii_case(n))
                else {
                    continue;
                };
                if !closing {
                    // Bound the extra nesting introduced by optional HTML.
                    if stack.len() >= 64 {
                        return Vec::new();
                    }
                    stack.push((index, open, depth));
                } else if let Some((at, token, level)) = stack.pop() {
                    if token != open || level != depth {
                        stack.clear();
                        continue;
                    }
                    if result.is_empty() {
                        result.resize(events.len(), "");
                    }
                    result[at] = open;
                    result[index] = close;
                }
            }
            _ => {}
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn table_breaks_keep_exact_utf16_boundaries_and_spelling() {
        assert_eq!(
            super::cell_breaks("🌙<br>甲<BR/><br />乙", true),
            [[2, 6], [7, 12], [12, 18]]
        );
        assert_eq!(super::cell_breaks("<br />", true), [[0, 6]]);
        let text = "甲<br/>乙**丙<br>丁**";
        let row = format!("| A | B |\n| --- | --- |\n| 1 | {text} |");
        let rendered = &render(&row, true)[0].html;
        assert_eq!(
            super::cell_breaks(text, true).len(),
            rendered.matches("<br").count()
        );
    }

    #[test]
    fn table_breaks_leave_code_escapes_attributes_and_math_literal() {
        for text in [
            "`<br />`",
            r"\<br>",
            "![<br>](x.png)",
            "<br title='keep'>",
            "A &lt;br&gt; B",
            "$a<br>b$",
        ] {
            assert!(super::cell_breaks(text, true).is_empty(), "{text}");
        }
        assert_eq!(super::cell_breaks("$a<br>b$", false), [[2, 6]]);
    }

    #[test]
    fn comments_are_escaped_placeholders_and_preserve_offsets() {
        let source = "🙂 A <!-- \"注释\" <script> --> B\n\n<!--\n单独一段\n-->";
        let blocks = render(source, false);
        assert_eq!(blocks.len(), 2);
        assert_eq!(blocks[0].html.matches("markdown-comment").count(), 1);
        assert!(blocks[0].html.contains("&quot;注释&quot; &lt;script&gt;"));
        assert!(!blocks[0].html.contains("<script"));
        assert!(blocks[1].html.contains("markdown-comment"));
        assert_eq!(blocks[1].end, source.encode_utf16().count());
        assert!(super::comment("<!--x--> <!--y-->").is_some());
        assert!(
            super::comment("<!--x--> text")
                .unwrap()
                .ends_with("</span> text")
        );
        for text in ["> <!--\n> 注释\n> -->", "- <!--\n  注释\n  -->"] {
            assert!(render(text, false)[0].html.contains("markdown-comment"));
        }
        for text in [
            "<!-- incomplete",
            "\x60<!-- example -->\x60",
            "~~~\n<!-- example -->\n~~~",
        ] {
            assert!(!render(text, false)[0].html.contains("markdown-comment"));
        }
    }

    #[test]
    fn balanced_tags_keep_unicode_markdown_and_raw_offsets() {
        let source = "🪐 <U>星 **亮** <kbd>⌘ K</kbd></u> 甲<BR />乙<br/>丙<br>丁";
        let blocks = render(source, false);
        let html = &blocks[0].html;
        assert_eq!(blocks[0].end, source.encode_utf16().count());
        assert!(
            html.contains("<u>星 <strong>亮</strong> <kbd>⌘ K</kbd></u>"),
            "{html}"
        );
        assert_eq!(html.matches("<br").count(), 3);
        assert_eq!(render("<br/>", false)[0].html, "<br>");
        for (name, open, close) in super::PAIRS {
            let input = format!("甲<{name}>x</{name}>乙");
            let html = &render(&input, false)[0].html;
            assert!(
                html.contains(open) && html.contains(close),
                "{input}: {html}"
            );
        }
    }

    #[test]
    fn attributes_mismatches_and_code_never_control_presentation() {
        for source in [
            "甲 <u style='color:red'>字</u>",
            "甲 <kbd onclick='evil()'>K</kbd>",
            "甲 <u>跨 **段</u>**",
            "甲 <u><kbd>错序</u></kbd>",
            "甲 <u>未闭合",
            "甲 <u>未闭合\n\n下一段</u>",
            "|甲|乙|\n|-|-|\n|<u>左|右</u>|",
            "甲 <br onload='x'>乙",
            "\x60<u>不是格式</u><br/>\x60",
            "~~~html\n<u>文本</u>\n~~~",
            r"\<u>转义\</u>",
        ] {
            for block in render(source, false) {
                for opening in ["<u>", "</u>", "<kbd>", "</kbd>", "<br "] {
                    assert!(!block.html.contains(opening), "{source}: {}", block.html);
                }
            }
        }
    }
}
