//! Number only actual GFM references, in reading order. Definitions can
//! precede their references, so defer the definition header until the end.
use super::{Block, escape};
use std::{collections::HashMap, fmt::Write};

// Literal comments in user Markdown are escaped by safe_html. Like equation
// slots, this internal marker cannot be supplied by a document.
const SLOT: &str = "<!--rm-footnote-->";

#[derive(Default)]
pub(super) struct Footnotes {
    definitions: Vec<String>,
    references: HashMap<String, (usize, usize)>,
}

fn key(label: &str) -> String {
    label.to_lowercase()
}

impl Footnotes {
    pub(super) fn definition(&mut self, label: &str) -> &'static str {
        self.definitions.push(label.to_owned());
        SLOT
    }

    pub(super) fn reference(&mut self, label: &str) -> String {
        let next = self.references.len() + 1;
        let (number, occurrence) = self.references.entry(key(label)).or_insert((next, 0));
        *occurrence += 1;
        format!(
            r#"<span class="footnote-ref" data-note="{number}" data-ref="{occurrence}" data-label="{}"><sup>{number}</sup></span>"#,
            escape(label)
        )
    }

    pub(super) fn resolve(self, blocks: &mut [Block]) {
        if self.definitions.is_empty() {
            return;
        }
        let mut definitions = self.definitions.into_iter();
        let mut references = self.references;
        for block in blocks {
            if !block.html.contains(SLOT) {
                continue;
            }
            let mut pieces = block.html.split(SLOT);
            let mut html = pieces.next().unwrap_or_default().to_owned();
            for piece in pieces {
                let Some(label) = definitions.next() else {
                    break;
                };
                if let Some((number, count)) = references.remove(&key(&label)) {
                    write!(html, r#"<aside class="footnote" data-note="{number}" data-label="{}"><sup>{number}</sup>"#, escape(&label)).unwrap();
                    for occurrence in 1..=count {
                        write!(
                            html,
                            r#"<span class="footnote-back" data-ref="{occurrence}">↩"#
                        )
                        .unwrap();
                        if count > 1 {
                            write!(html, "{occurrence}").unwrap();
                        }
                        html.push_str("</span>");
                    }
                } else {
                    // An unused or repeated definition is still editable. It
                    // must not introduce duplicate navigation destinations.
                    write!(
                        html,
                        r#"<aside class="footnote" data-label="{0}"><sup>{0}</sup>"#,
                        escape(&label)
                    )
                    .unwrap();
                }
                html.push_str(piece);
            }
            block.html = html;
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn definition_order_does_not_change_numbers_or_offsets() {
        let source =
            "[^A]: 后文\r\n\r\n中🙂[^乙]、[^a]、[^乙]\r\n\r\n[^乙]: 先引用\r\n\r\n[^未使用]: 无";
        let blocks = render(source, false);
        let ref_start = source.find("中🙂").unwrap();
        assert_eq!(blocks[1].start, source[..ref_start].encode_utf16().count());
        assert_eq!(
            blocks[1].end,
            blocks[1].start + "中🙂[^乙]、[^a]、[^乙]".encode_utf16().count()
        );
        assert!(blocks[0].html.contains(r#"data-note="2""#));
        assert!(blocks[1].html.contains(r#"data-note="1" data-ref="2""#));
        assert_eq!(blocks[2].html.matches("footnote-back").count(), 2);
        assert!(blocks[3].html.contains("<sup>未使用</sup>"));
        assert!(!blocks[3].html.contains("data-note"));
    }

    #[test]
    fn comments_code_and_user_labels_do_not_supply_anchors() {
        let source = "<!--rm-footnote-->\n\n\x60[^x]\x60 [^没有] [^a\"&<b>]\n\n[^a\"&<b>]: <script>bad</script>\n\n[^x]: 示例";
        let html = render(source, false)
            .into_iter()
            .map(|b| b.html)
            .collect::<String>();
        assert!(html.contains("&lt;!--rm-footnote--&gt;"));
        assert_eq!(html.matches("footnote-ref").count(), 1, "{html}");
        assert!(html.contains("a&quot;&amp;&lt;b&gt;"));
        assert!(html.contains("[^没有]"));
        assert!(!html.contains("<script"));
        assert!(!html.contains("href="));
    }
}
