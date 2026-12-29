//! Exact UTF-16 spans of independent Markdown document destinations.
//! The parser identifies the link and its decoded destination. Rewrite only
//! when there is exactly one verbatim match in the original inline syntax.
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};

fn destination(raw: &str, dest: &str) -> Option<usize> {
    let mut at = None;
    for (bracket, _) in raw.match_indices("](") {
        let suffix = raw[bracket + 2..].trim_start_matches([' ', '\t', '\r', '\n']);
        let angle = suffix.starts_with('<');
        let body = suffix.strip_prefix('<').unwrap_or(suffix);
        let Some(rest) = body.strip_prefix(dest) else {
            continue;
        };
        if !(if angle {
            rest.starts_with('>')
        } else {
            rest.starts_with([')', ' ', '\t', '\r', '\n'])
        }) {
            continue;
        }
        // Reject ambiguous repetitions in link text, nested content or title.
        if at.replace(raw.len() - body.len()).is_some() {
            return None;
        }
    }
    at
}

pub(crate) fn document_ranges(text: &str) -> Result<Vec<(usize, usize)>, String> {
    let (markdown, mut options) = super::prepare(text);
    options.insert(Options::ENABLE_MATH);
    let (mut byte, mut units) = (0, 0);
    let mut ranges = vec![];
    let mut images = 0usize;
    for (event, span) in Parser::new_ext(&markdown, options).into_offset_iter() {
        let dest = match event {
            Event::Start(Tag::Image { .. }) => {
                images += 1;
                continue;
            }
            Event::End(TagEnd::Image) => {
                images = images.saturating_sub(1);
                continue;
            }
            Event::Start(Tag::Link {
                link_type: LinkType::Inline,
                dest_url,
                ..
            }) if images == 0 => dest_url,
            _ => continue,
        };
        if span.start < byte || !super::document_link(&dest) {
            continue;
        }
        let Some(offset) = destination(&text[span.clone()], &dest) else {
            continue;
        };
        let path = dest.split('#').next().unwrap_or_default();
        if !path
            .rsplit('/')
            .next()
            .is_some_and(|name| name.contains('.'))
        {
            continue;
        }
        if ranges.len() >= 1024 {
            return Err("本文直接链接超过 1,024 处，请手动检查路径".into());
        }
        let from = span.start + offset;
        let start = units + text[byte..from].encode_utf16().count();
        units = start + path.encode_utf16().count();
        byte = from + path.len();
        ranges.push((start, units));
    }
    Ok(ranges)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn paths(text: &str) -> Vec<String> {
        let units = text.encode_utf16().collect::<Vec<_>>();
        document_ranges(text)
            .unwrap()
            .into_iter()
            .map(|(a, b)| String::from_utf16(&units[a..b]).unwrap())
            .collect()
    }
    #[test]
    fn preserves_title_fragment_and_label_across_utf16_units() {
        let md = r#"🪐 [甲](<../上 一.md#后半> "标题")、[乙](./%23a(1).md#位置 '说明')
[文档 **重点**](../目录/📚.markdown)

| 标签 | 引用 |
| --- | --- |
| 行 | [列](表.md) |"#;
        assert_eq!(
            paths(md),
            [
                "../上 一.md",
                "./%23a(1).md",
                "../目录/📚.markdown",
                "表.md"
            ]
        );
    }
    #[test]
    fn omits_examples_metadata_downloads_shared_definitions_and_ambiguous_titles() {
        let md = r#"---
title: "[甲](不改.md)"
---
`[代码](不改.md)` ![封面](不改.md) [网址](https://example.org/a.md)
[非文稿](a.pdf) [短名](书) [绝对](/d/file.md)
[同名](a.md "](a.md)") [符号](a&amp;b.md)

~~~
[示例](不改.md)
~~~

[复用][r]

[r]: 文件.md"#;
        assert!(paths(md).is_empty(), "{:?}", paths(md));
    }
    #[test]
    fn refuses_an_incomplete_list_instead_of_rewriting_the_first_thousand() {
        assert!(document_ranges(&"[a](b.md) ".repeat(1025)).is_err());
    }
}
