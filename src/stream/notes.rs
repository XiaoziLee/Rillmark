//! Discover references independently of their definitions. A scan window may
//! include adjacent text for context; the caller owns rows by UTF-16 start.
use super::{Context, ranges::carried_fence_bytes};
use crate::markup;
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use serde::Serialize;

#[derive(Serialize)]
pub struct Note {
    pub offset: usize,
    pub label: String,
    pub definition: bool,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub excerpt: String,
}

pub fn scan_notes(text: &str, meta: Option<&Context>, last: bool, inline: bool) -> Vec<Note> {
    if !text.contains("[^") {
        return vec![];
    }
    let start = carried_fence_bytes(text, meta);
    let (masked, mut options, open) = markup::prepare_window(&text[start..]);
    let end = if last {
        masked.len()
    } else {
        open.unwrap_or(masked.len())
    };
    options.set(Options::ENABLE_MATH, inline);
    let mut result = Vec::<Note>::new();
    let mut current = None;
    let mut image = 0usize;
    let (mut byte, mut offset) = (0, 0);
    let source = &masked[..end];
    let events = Parser::new_ext(source, options).into_offset_iter();
    for (event, range) in markup::include_drafts(source, options, events, true) {
        let definition = matches!(event, Event::Start(Tag::FootnoteDefinition(_)));
        match event {
            Event::Start(Tag::Image { .. }) => image += 1,
            Event::End(TagEnd::Image) => image = image.saturating_sub(1),
            Event::Start(Tag::FootnoteDefinition(label)) | Event::FootnoteReference(label)
                if image == 0 =>
            {
                let position = start + range.start;
                offset += text[byte..position].encode_utf16().count();
                byte = position;
                if definition {
                    current = Some(result.len());
                }
                result.push(Note {
                    offset,
                    label: label.to_string(),
                    definition,
                    excerpt: String::new(),
                });
            }
            Event::End(TagEnd::FootnoteDefinition) => current = None,
            Event::Text(s)
            | Event::Code(s)
            | Event::InlineMath(s)
            | Event::DisplayMath(s)
            | Event::InlineHtml(s)
            | Event::Html(s) => {
                if let Some(index) = current {
                    let excerpt = &mut result[index].excerpt;
                    let count =
                        s.floor_char_boundary(1024usize.saturating_sub(excerpt.len()).min(s.len()));
                    excerpt.push_str(&s[..count]);
                }
            }
            Event::SoftBreak | Event::HardBreak | Event::End(TagEnd::Paragraph) => {
                if let Some(index) = current
                    && result[index].excerpt.len() < 1024
                {
                    result[index].excerpt.push(' ');
                }
            }
            _ => {}
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    fn query(request: Value) -> Value {
        serde_json::from_slice::<Value>(&crate::exchange(request.to_string().as_bytes())).unwrap()["ok"].clone()
    }

    #[test]
    fn writing_notes_keep_gfm_continuations_and_unresolved_inline_ranges() {
        let text = "[^a]\n\n[^draft] \x60[^code]\x60 [^link](#b) **[^乙]**\n\n[^a]: First\n\n    Second *word*";
        for syntax in [json!({"writingNotes":true}), json!({"fragment":true})] {
            let blocks = query(json!({"op":"render","text":text,"syntax":syntax}));
            assert_eq!(blocks.as_array().unwrap().len(), 3);
            let html = blocks[1]["html"].as_str().unwrap();
            assert_eq!(html.matches("footnote-ref").count(), 2, "{html}");
            assert!(html.contains("data-heading=\"b\"") && html.contains("<code>[^code]</code>"));
            assert!(
                blocks[2]["html"]
                    .as_str()
                    .unwrap()
                    .contains("<p>Second <em>word</em></p>")
            );
        }
        let rows = scan_notes(text, None, true, true);
        assert_eq!(
            rows.iter().map(|n| n.label.as_str()).collect::<Vec<_>>(),
            ["a", "draft", "乙", "a"]
        );
        assert_eq!(rows[3].excerpt.trim(), "First Second word");
        for s in [
            "[^solo]",
            "🌊[^北🌙]",
            "前[^a_b]后",
            "**[^one]**",
            "[^a &amp; b]",
        ] {
            let blocks = query(json!({"op":"render","text":s,"syntax":{"writingNotes":true}}));
            assert!(
                blocks[0]["html"].as_str().unwrap().contains("footnote-ref"),
                "{s} {blocks}"
            );
        }
    }

    #[test]
    fn an_unfinished_note_cannot_swallow_a_crossing_emphasis_or_the_next_block() {
        for text in [
            "A[^a*] *after* still*.\n\nNext",
            "*A [^a*] after.\n\nNext",
            "A[^a*] after*.\n\nNext",
            "A[^a_] after_ normal.\n\nNext",
        ] {
            let blocks = query(json!({"op":"render","text":text,"syntax":{"writingNotes":true}}));
            assert_eq!(blocks.as_array().unwrap().len(), 2, "{text} {blocks}");
            let html = blocks[0]["html"].as_str().unwrap();
            assert!(html.contains("after"), "{text} {html}");
            assert_eq!(
                html.matches("<em>").count(),
                html.matches("</em>").count(),
                "{text} {html}"
            );
            assert_eq!(blocks[1]["html"], "<p>Next</p>\n");
        }
    }

    #[test]
    fn unresolved_in_fragments_only() {
        let text = "🙂[^甲] 与 \x60[^乙]\x60";
        let ordinary = query(json!({"op":"render","text":text}));
        let fragment = query(json!({"op":"render","text":text,"syntax":{"fragment":true}}));
        assert!(
            !ordinary[0]["html"]
                .as_str()
                .unwrap()
                .contains("footnote-ref")
        );
        assert_eq!(
            fragment[0]["html"]
                .as_str()
                .unwrap()
                .matches("footnote-ref")
                .count(),
            1
        );
        let rows = query(json!({"op":"scanNotes","text":text}));
        assert_eq!(rows, json!([{"label":"甲","offset":2,"definition":false}]));
    }

    #[test]
    fn carried_code_math_escapes_and_utf16_locations() {
        let meta = Context {
            fence: "~~~".into(),
            fence_length: 3,
            ..Default::default()
        };
        let text = "[^example]: example\n~~~\n\n🌕[^x] \\[^escaped]\n\n[^x]: **说明** 与 \x60a\x60\n\n$$\n[^skip]\n";
        let rows = scan_notes(text, Some(&meta), false, true);
        assert_eq!(rows.len(), 2);
        assert_eq!(
            rows[0].offset,
            text[..text.find("[^x]").unwrap()].encode_utf16().count()
        );
        assert!(rows[1].definition);
        assert_eq!(rows[1].excerpt.trim(), "说明 与 a");
        assert_eq!(
            rows[1].offset,
            text[..text.find("[^x]:").unwrap()].encode_utf16().count()
        );
    }
}
