//! Remove paired inline delimiters only. Headings, list markers, link
//! destinations, math, comments and literal code blocks remain source data.
use super::{Edit, units};
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use std::ops::Range;

pub(super) fn clear(source: &str, a: usize, b: usize, extensions: &str) -> Result<Edit, String> {
    if a > b {
        return Err("选区方向错误".into());
    }
    let (text, mut options) = crate::markup::prepare(source);
    options.insert(Options::ENABLE_MATH);
    options.insert(Options::ENABLE_SUBSCRIPT);
    let mut cuts: Vec<Range<usize>> = Vec::new();
    let mut html = Vec::new();
    let mut protected = 0usize;
    let mut pair = |range: Range<usize>, left: usize, right: usize| {
        if range.len() < left + right {
            return;
        }
        let (start, end) = (range.start + left, range.end - right);
        let selected = if a == b {
            start <= a && a <= end
        } else {
            a <= start && end <= b
        };
        if selected && source.is_char_boundary(start) && source.is_char_boundary(end) {
            cuts.push(range.start..start);
            cuts.push(end..range.end);
        }
    };
    let input = Parser::new_ext(&text, options).into_offset_iter();
    for (event, span) in crate::markup::cjk_formatting(&text, input) {
        let Some(raw) = source.get(span.clone()) else {
            continue;
        };
        match event {
            Event::Start(
                Tag::Image { .. } | Tag::CodeBlock(_) | Tag::MetadataBlock(_) | Tag::HtmlBlock,
            ) => protected += 1,
            Event::End(
                TagEnd::Image | TagEnd::CodeBlock | TagEnd::MetadataBlock(_) | TagEnd::HtmlBlock,
            ) => protected = protected.saturating_sub(1),
            _ if protected != 0 => {}
            Event::Start(tag) => {
                let width = match tag {
                    Tag::Strong | Tag::Strikethrough => 2,
                    Tag::Emphasis => 1,
                    Tag::Subscript if extensions.contains('~') => 1,
                    _ => continue,
                };
                if let Some(marker) = raw.get(..width)
                    && marker
                        .bytes()
                        .all(|byte| matches!(byte, b'*' | b'_' | b'^' | b'~'))
                    && raw.ends_with(marker)
                {
                    pair(span, width, width);
                }
            }
            Event::Code(_) => {
                let width = raw.bytes().take_while(|c| *c == b'`').count();
                if width > 0 {
                    pair(span, width, width)
                }
            }
            Event::InlineHtml(_) => {
                let name = raw
                    .trim_start_matches('<')
                    .trim_end_matches('>')
                    .to_ascii_lowercase();
                if matches!(
                    name.as_str(),
                    "u" | "kbd"
                        | "sup"
                        | "sub"
                        | "mark"
                        | "del"
                        | "s"
                        | "b"
                        | "strong"
                        | "i"
                        | "em"
                        | "small"
                        | "samp"
                        | "var"
                ) {
                    html.push((name, span))
                } else if let Some(close) = name.strip_prefix('/')
                    && let Some((open, _)) = html.last()
                    && open == close
                {
                    let (_, start) = html.pop().unwrap();
                    pair(start.start..span.end, start.len(), span.len());
                }
            }
            Event::End(
                TagEnd::Paragraph | TagEnd::Heading(_) | TagEnd::Item | TagEnd::TableCell,
            ) => html.clear(),
            Event::Text(ref value) if value.as_ref() == raw && raw.contains(['=', '~', '^']) => {
                let bytes = raw.as_bytes();
                let mut i = 0;
                while i < raw.len() {
                    let token = bytes[i];
                    let marker = match token {
                        b'=' if extensions.contains('=') => "==",
                        b'^' if extensions.contains('^') => "^",
                        b'~' if extensions.contains('~') => "~",
                        _ => {
                            i += 1;
                            continue;
                        }
                    };
                    let width = marker.len();
                    if !bytes[i..].starts_with(marker.as_bytes())
                        || i > 0 && bytes[i - 1] == token
                        || bytes.get(i + width) == Some(&token)
                        || i == 0 && source[..span.start].ends_with('\\')
                    {
                        i += 1;
                        continue;
                    }
                    let Some(distance) = raw[i + width..].find(marker) else {
                        i += width;
                        continue;
                    };
                    let end = i + width + distance;
                    let body = &raw[i + width..end];
                    if !body.is_empty()
                        && body.trim() == body
                        && bytes.get(end + width) != Some(&token)
                        && (width == 2 || !body.contains(char::is_whitespace))
                    {
                        pair(span.start + i..span.start + end + width, width, width);
                        i = end + width;
                    } else {
                        i += width
                    }
                }
            }
            _ => {}
        }
    }
    cuts.sort_unstable_by_key(|r| r.start);
    let mut content = String::with_capacity(source.len());
    let mut cursor = 0;
    let mut mapped = [a, b];
    for range in cuts {
        if range.start < cursor {
            return Err("样式范围重叠，未修改原文".into());
        }
        content.push_str(&source[cursor..range.start]);
        for (index, pos) in [a, b].into_iter().enumerate() {
            mapped[index] -= pos.min(range.end).saturating_sub(range.start);
        }
        cursor = range.end;
    }
    content.push_str(&source[cursor..]);
    Ok(Edit {
        start: units(&content[..mapped[0]]),
        end: units(&content[..mapped[1]]),
        text: content,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clears_nested_styles_without_changing_block_or_link_targets() {
        let input = "# **标题** 🪐\n\n- ***强调***，<u>下划线</u> 与 ~~旧~~\n- [**去**](a.md) ![**图**](图.png) `x`";
        let edit = clear(input, 0, input.len(), "=~^").unwrap();
        assert_eq!(
            edit.text,
            "# 标题 🪐\n\n- 强调，下划线 与 旧\n- [去](a.md) ![**图**](图.png) x"
        );
        assert_eq!(edit.end, units(&edit.text));
    }
    #[test]
    fn scope_and_caret_track_utf16_after_unwrapping() {
        let value = "🪐**<u>天气</u>** 与 **月**";
        let pos = value.find("气").unwrap();
        let caret = clear(value, pos, pos, "").unwrap();
        assert_eq!(caret.text, "🪐天气 与 **月**");
        assert_eq!((caret.start, caret.end), (3, 3));
        let text = "🌏**天气**!";
        let selected = crate::edit::apply(text, 4, 6, "clear-format", "").unwrap();
        assert_eq!(selected.text, "🌏天气!");
        assert_eq!((selected.start, selected.end), (2, 4));
        assert_eq!(
            crate::edit::apply(text, 4, 5, "clear-format", "")
                .unwrap()
                .text,
            text
        );
    }
    #[test]
    fn leaves_display_math_metadata_escapes_and_unpaired_markup_alone() {
        let raw = "---\ntitle: '**甲**'\n---\n\n$$\nx^2+y^2 = **x**\n$$\n\n\\*literal\\* <u>未关闭\n\n后文</u> **正文**";
        let out = clear(raw, 0, raw.len(), "=~^").unwrap();
        assert_eq!(out.text, raw.replace("**正文**", "正文"));
    }
    #[test]
    fn respects_extensions_fences_comments_and_equations() {
        let raw = "x^2^ H~2~O ==浅==，<!-- **a** --> $x^2+y^2$\n\n~~~md\n==不动== **bold**\n~~~";
        let plain = clear(raw, 0, raw.len(), "").unwrap();
        assert_eq!(plain.text, raw);
        let out = clear(raw, 0, raw.len(), "=~^").unwrap();
        assert_eq!(out.text, raw.replace("x^2^ H~2~O ==浅==", "x2 H2O 浅"));
    }
}
