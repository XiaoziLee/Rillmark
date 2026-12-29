//! Render the five GFM blockquote variants identified by pulldown-cmark.
//! The title and outline icon are fixed data, independent of the source body.
use pulldown_cmark::BlockQuoteKind;

pub(super) fn open(kind: BlockQuoteKind) -> String {
    let (class, caption, path) = match kind {
        BlockQuoteKind::Note => (
            "note",
            "注意",
            "M10 2a8 8 0 1 0 0 16 8 8 0 1 0 0-16M10 9v5M10 6v.3",
        ),
        BlockQuoteKind::Tip => (
            "tip",
            "提示",
            "M7 13c0-2-3-2-3-6a6 6 0 0 1 12 0c0 4-3 4-3 6ZM8 16h4M9 18h2",
        ),
        BlockQuoteKind::Important => (
            "important",
            "重要",
            "M3 2h14v12H9l-5 4v-4H3ZM10 5v4M10 11v.1",
        ),
        BlockQuoteKind::Warning => ("warning", "警告", "M10 2 1.5 17h17ZM10 7v4M10 14v.2"),
        BlockQuoteKind::Caution => (
            "caution",
            "当心",
            "M7 2h6l5 5v6l-5 5H7l-5-5V7ZM10 6v5M10 14v.2",
        ),
    };
    format!(
        r#"<blockquote class="markdown-alert markdown-alert-{class}"><p class="markdown-alert-title"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="{path}"/></svg>{caption}</p>"#
    )
}

#[cfg(test)]
mod tests {
    use crate::markup::{Syntax, render, render_with};
    use math_core::TaggingStrategy;

    #[test]
    fn all_kinds_preserve_source_and_markdown_children() {
        for (kind, caption) in [
            ("NOTE", "注意"),
            ("TIP", "提示"),
            ("IMPORTANT", "重要"),
            ("WARNING", "警告"),
            ("CAUTION", "当心"),
        ] {
            let text = format!("🙂\r\n\r\n> [!{kind}]\r\n> **段落**\r\n>\r\n> - 一\r\n> - 二\r\n");
            let blocks = render(&text, false);
            assert_eq!(blocks.len(), 2);
            let alert = &blocks[1];
            assert_eq!(alert.kind, "quote");
            assert_eq!(alert.start, 6);
            assert_eq!(alert.end, text.trim_end().encode_utf16().count());
            assert!(
                alert
                    .html
                    .contains(&format!("markdown-alert-{}", kind.to_lowercase()))
            );
            assert!(alert.html.contains(caption));
            assert!(alert.html.contains("<strong>段落</strong>"));
            assert!(alert.html.contains("<li>一</li>"));
            assert_eq!(alert.html.matches("</blockquote>").count(), 1);
        }
    }

    #[test]
    fn disabling_reveals_literal_marker_and_keeps_the_quote() {
        let text = "> [!tip]\n> 🌙";
        let plain = render_with(
            text,
            false,
            TaggingStrategy::None,
            Syntax {
                alerts: Some(false),
                ..Default::default()
            },
        );
        assert!(plain[0].html.contains("<blockquote>"));
        assert!(plain[0].html.contains("[!tip]"));
        assert!(render(text, false)[0].html.contains("markdown-alert-tip"));
        for source in [
            "> [!EXAMPLE]\n> 测试",
            "> 正文 [!NOTE]",
            "> [!TIP] text",
            "~~~\n> [!NOTE]\n~~~",
        ] {
            assert!(
                !render(source, false)[0].html.contains("markdown-alert"),
                "{source}"
            );
        }
    }
}
