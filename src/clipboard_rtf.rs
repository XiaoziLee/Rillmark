//! An optional clipboard flavor for native rich-text destinations. Only
//! literal text and a fixed set of controls can enter this RTF document.
use pulldown_cmark::{Event, Options, Tag, TagEnd};
use std::fmt::Write;

fn literal(out: &mut String, value: &str) {
    for unit in value.encode_utf16() {
        match unit {
            9 => out.push_str(r"\tab "),
            10 => out.push_str(r"\line "),
            0..=8 | 11..=31 => (),
            92 | 123 | 125 => {
                out.push('\\');
                out.push(unit as u8 as char)
            }
            32..=126 => out.push(unit as u8 as char),
            _ => write!(out, r"\u{}?", unit as i16).unwrap(),
        }
    }
}
pub fn convert(text: &str, inline: bool) -> Option<String> {
    if text.len() > 512 * 1024 {
        return None;
    }
    let mut flags = Options::ENABLE_TABLES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS;
    flags.set(Options::ENABLE_MATH, inline);
    let mut out = String::from(
        r"{\rtf1\ansi\deff0\uc1{\fonttbl{\f0\fswiss Arial;}{\f1\fmodern Courier New;}}\f0\fs24 ",
    );
    let (mut hidden, mut depth, mut newline) = (false, 0usize, false);
    let input = crate::markup::InlineInput::new(text, flags);
    for (event, _) in input.events(None) {
        match event {
            Event::Start(Tag::MetadataBlock(_)) => {
                hidden = true;
                continue;
            }
            Event::End(TagEnd::MetadataBlock(_)) => {
                hidden = false;
                continue;
            }
            _ if hidden => continue,
            _ => (),
        }
        if newline && !matches!(event, Event::End(_)) {
            out.push_str(r"\par ");
            newline = false;
        }
        match event {
            Event::Start(tag) => {
                depth += 1;
                if depth > 100 {
                    return None;
                }
                out.push('{');
                match tag {
                    Tag::Strong => out.push_str(r"\b "),
                    Tag::Emphasis => out.push_str(r"\i "),
                    Tag::Strikethrough => out.push_str(r"\strike "),
                    Tag::CodeBlock(_) => out.push_str(r"\f1 "),
                    Tag::Heading { level, .. } => write!(
                        out,
                        r"\b\fs{} ",
                        [44, 38, 32, 28, 26, 24][level as usize - 1]
                    )
                    .unwrap(),
                    Tag::Link { .. } => out.push_str(r"\ul "),
                    Tag::Item => out.push_str(r"\bullet\tab "),
                    Tag::BlockQuote(_) => out.push_str(r"\li360 "),
                    _ => (),
                }
            }
            Event::End(tag) => {
                out.push('}');
                depth = depth.checked_sub(1)?;
                match tag {
                    TagEnd::TableCell => out.push_str(r"\tab "),
                    TagEnd::Paragraph
                    | TagEnd::Heading(_)
                    | TagEnd::Item
                    | TagEnd::TableRow
                    | TagEnd::TableHead
                    | TagEnd::CodeBlock => newline = true,
                    _ => (),
                }
            }
            Event::Text(s) | Event::DisplayMath(s) | Event::InlineMath(s) => literal(&mut out, &s),
            Event::Code(s) => {
                out.push_str(r"{\f1 ");
                literal(&mut out, &s);
                out.push('}')
            }
            Event::HardBreak | Event::SoftBreak | Event::Rule => out.push_str(r"\line "),
            Event::TaskListMarker(done) => literal(&mut out, if done { "☑ " } else { "☐ " }),
            Event::FootnoteReference(s) => literal(&mut out, &format!("[{s}]")),
            Event::Html(_) | Event::InlineHtml(_) => (),
        }
        if out.len() > 4 * 1024 * 1024 {
            return None;
        }
    }
    out.push('}');
    (depth == 0).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rich_currency_before_code_keeps_the_price_and_literal_code() {
        let text = "Cost $2 and $3, `$x$` then $x$";
        assert!(
            convert(text, true)
                .unwrap()
                .contains(r"Cost $2 and $3, {\f1 $x$} then x")
        );
        assert!(
            convert(text, false)
                .unwrap()
                .contains(r"Cost $2 and $3, {\f1 $x$} then $x$")
        );
    }

    #[test]
    fn rich_copy_maps_styles_and_unicode_without_executable_fields() {
        let s = convert(
            "# 标题\n\n**中文** *X* ~~Y~~ 🪐 [链接](https://example.invalid) `{\\field}`",
            false,
        )
        .unwrap();
        assert!(s.is_ascii());
        for value in [
            r"{\b\fs44 ",
            r"{\b \u20013?\u25991?}",
            r"{\i X}",
            r"{\strike Y}",
            r"\u-10178?\u-8560?",
            r"\{\\field\}",
            r"\par ",
        ] {
            assert!(s.contains(value), "{value} / {s}");
        }
        assert!(!s.contains("example.invalid"));
    }
    #[test]
    fn rich_copy_excludes_metadata_comments_and_external_image_locations() {
        let s = convert(
            "---\ntitle: private\n---\n\n<!--internal-->\n\n![alt](../private.png)\n\n`line`\nend",
            false,
        )
        .unwrap();
        assert!(!s.contains("private") && !s.contains("internal"));
        assert!(s.contains("alt") && s.contains(r"{\f1 line}\line end"));
        assert!(convert(&"x".repeat(512 * 1024 + 1), false).is_none());
    }
}
