//! Plain-text projection of complete Markdown blocks. The same parser used
//! for the editor hides link targets, front matter and formatting markers.
use crate::markup;
use pulldown_cmark::{Event, Options, Tag, TagEnd};

fn newline(text: &mut String) {
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n')
    }
}

// pulldown-cmark can deliver a multiline HTML comment in several events.
// Fenced and inline code are Text/Code events and remain byte-for-byte visible.
fn html_text(out: &mut String, mut raw: &str, comment: &mut bool) {
    loop {
        if *comment {
            let Some((_, tail)) = raw.split_once("-->") else {
                return;
            };
            *comment = false;
            if tail == "\n" || tail == "\r\n" {
                return;
            }
            raw = tail;
        }
        let Some((visible, tail)) = raw.split_once("<!--") else {
            out.push_str(raw);
            return;
        };
        out.push_str(visible);
        raw = tail;
        *comment = true;
    }
}

pub fn plain(text: &str, first: bool, inline: bool) -> String {
    let (masked, mut options) = markup::prepare(text);
    options.set(Options::ENABLE_YAML_STYLE_METADATA_BLOCKS, first);
    options.set(Options::ENABLE_MATH, inline);
    options.insert(Options::ENABLE_OLD_FOOTNOTES);
    let mut result = String::new();
    let mut hidden = false;
    let mut comment = false;
    let input = markup::InlineInput::new(&masked, options);
    for (event, range) in input.events(None) {
        match event {
            Event::Start(Tag::MetadataBlock(_)) => hidden = true,
            Event::End(TagEnd::MetadataBlock(_)) => hidden = false,
            _ if hidden => {}
            Event::Text(s) | Event::Code(s) | Event::InlineMath(s) | Event::DisplayMath(s) => {
                result.push_str(&s)
            }
            Event::InlineHtml(s) | Event::Html(s) => html_text(&mut result, &s, &mut comment),
            Event::SoftBreak | Event::HardBreak => result.push('\n'),
            Event::TaskListMarker(checked) => {
                result.push_str(if checked { "☑ " } else { "☐ " })
            }
            Event::Start(Tag::Item | Tag::CodeBlock(_) | Tag::Table(_)) => newline(&mut result),
            Event::End(TagEnd::TableCell) => result.push('\t'),
            Event::End(TagEnd::TableRow | TagEnd::TableHead) => {
                if result.ends_with('\t') {
                    result.pop();
                }
                result.push('\n');
            }
            Event::End(
                TagEnd::Heading(_)
                | TagEnd::Paragraph
                | TagEnd::CodeBlock
                | TagEnd::Item
                | TagEnd::FootnoteDefinition
                | TagEnd::HtmlBlock,
            ) => newline(&mut result),
            Event::Start(Tag::FootnoteDefinition(label)) => result.push_str(&format!("[{label}] ")),
            Event::FootnoteReference(label) => result.push_str(&format!("[{label}]")),
            Event::Rule => {
                // Display math is masked by equal-length thematic breaks.
                // Use the unmodified source range, without the delimiters.
                let original = text[range].trim();
                let equation = original
                    .strip_prefix("$$")
                    .and_then(|s| s.strip_suffix("$$"))
                    .or_else(|| {
                        original
                            .strip_prefix(r"\[")
                            .and_then(|s| s.strip_suffix(r"\]"))
                    });
                if let Some(tex) = equation {
                    result.push_str(tex.trim_matches(['\n', '\r']));
                }
                newline(&mut result);
            }
            _ => {}
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn plain_currency_before_code_survives_inline_math_export() {
        let text = "🪐 $2 和 $3，`$x$` 与 $x$\r\n";
        for first in [true, false] {
            assert_eq!(plain(text, first, true), "🪐 $2 和 $3，$x$ 与 x\n");
            assert_eq!(plain(text, first, false), "🪐 $2 和 $3，$x$ 与 $x$\n");
        }
    }

    #[test]
    fn omits_html_notes_but_keeps_examples_in_code() {
        let text = "A<!--内部-->B\n\n<!--\n内部\n-->\n\n~~~html\n<!--code-->\n~~~\n";
        let result = plain(text, true, false);
        assert!(!result.contains("内部"));
        assert!(result.contains("AB") && result.contains("<!--code-->"));
    }
    #[test]
    fn projects_visible_text_and_preserves_fence_contents_tables_and_equations() {
        let text = "---\nprivate: true\n---\n# 标题🌛\n\n> **正文** ![插图](./hidden.png) [链接](https://invalid.local)\n\n- [x] 准备\n- [ ] 完成\n\n|表|值|\n|---|---|\n|甲|10|\n\n~~~rust\n# 不是标题\n\n*a*\n~~~\n\n$$\nx^2 = y\n$$\n\n\\[U+V\\]\n";
        let actual = plain(text, true, true);
        assert_eq!(
            actual,
            "标题🌛\n正文 插图 链接\n☑ 准备\n☐ 完成\n表\t值\n甲\t10\n# 不是标题\n\n*a*\nx^2 = y\nU+V\n"
        );
    }
    #[test]
    fn fragment_does_not_drop_document_body_or_unresolved_notes() {
        let text = "---\nbody: **important**\n---\n\nSee [^abc] and $x_1$.\n";
        assert_eq!(
            plain(text, false, true),
            "body: important\nSee [abc] and x_1.\n"
        );
        assert_eq!(
            plain("[^abc]: _Explanatory_ text.", false, true),
            "[abc] Explanatory text.\n"
        );
    }
}
