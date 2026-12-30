//! Source ranges for independent inline images. Reference definitions can
//! have several consumers, so they need a different edit model.
use super::{Definitions, InlineInput};
use pulldown_cmark::{Event, LinkType, Options, Tag, TagEnd};
pub(crate) fn image_ranges(text: &str, inline: bool) -> Result<Vec<(usize, usize)>, String> {
    ranges(text, inline, None)
}

/// Only hit testing can treat a shared image reference as an opaque item.
/// File operations must still target independent destinations exclusively.
pub(crate) fn displayed(
    text: &str,
    inline: bool,
    refs: &Definitions,
) -> Result<Vec<(usize, usize)>, String> {
    ranges(text, inline, Some(refs))
}
fn ranges(
    text: &str,
    inline: bool,
    refs: Option<&Definitions>,
) -> Result<Vec<(usize, usize)>, String> {
    let (markdown, mut options) = super::prepare(text);
    options.set(Options::ENABLE_MATH, inline);
    let (mut byte, mut units) = (0, 0);
    let mut result = vec![];
    let mut depth = 0usize;
    let input = InlineInput::new(&markdown, options);
    for (event, mut span) in input.events(refs) {
        match event {
            Event::Start(Tag::Image { link_type, .. }) => {
                depth += 1;
                if depth != 1 || refs.is_none() && link_type != LinkType::Inline {
                    continue;
                }
            }
            Event::End(TagEnd::Image) => {
                depth = depth.saturating_sub(1);
                continue;
            }
            Event::InlineHtml(_) if depth == 0 => {
                if super::images::render(&text[span.clone()]).is_none() {
                    continue;
                }
            }
            Event::Start(Tag::HtmlBlock) if depth == 0 => {
                let raw = &text[span.clone()];
                if super::images::render(raw).is_none() {
                    continue;
                }
                span.start += raw.len() - raw.trim_start().len();
                span.end = span.start + raw.trim().len();
            }
            _ => continue,
        }
        if span.start < byte || span.is_empty() {
            continue;
        }
        if result.len() >= 256 {
            return Err("一次最多整理 256 处图片引用".into());
        }
        let start = units + text[byte..span.start].encode_utf16().count();
        units = start + text[span.clone()].encode_utf16().count();
        byte = span.end;
        result.push((start, units));
    }
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn image_ranges_target_inline_destinations_and_safe_tags_only() {
        let md = r#"---
title: "![meta](p.png)"
---
🪐 ![一](<图 一.png> "说明") 和 `![码](c.png)`

> ![二](./a.png)

![三][external]

[external]: ./a.png

<img alt="缩放" src="./b.png" width="120" />

$$
\text{![math](x.png)}
$$

<!-- ![隐藏](h.png) -->

<pre>
<img src="example.png">
</pre>

~~~md
![围栏](f.png)
~~~"#;
        let units: Vec<u16> = md.encode_utf16().collect();
        let refs: Vec<_> = image_ranges(md, true)
            .unwrap()
            .iter()
            .map(|&(a, b)| String::from_utf16(&units[a..b]).unwrap())
            .collect();
        assert_eq!(
            refs,
            [
                r#"![一](<图 一.png> "说明")"#,
                "![二](./a.png)",
                r#"<img alt="缩放" src="./b.png" width="120" />"#
            ]
        );
    }
    #[test]
    fn resolved_references_are_visible_atoms_but_not_batch_targets() {
        let refs = Definitions::from([("sea".into(), ("./海.png".into(), String::new()))]);
        let text = "🌙 ![水][sea]水 `![水](b)` ![水](c)水";
        let a = "🌙 ".encode_utf16().count();
        let b = text.find("![水](c)").unwrap();
        let b = text[..b].encode_utf16().count();
        assert_eq!(
            displayed(text, true, &refs).unwrap(),
            [(a, a + 9), (b, b + 7)]
        );
        assert_eq!(image_ranges(text, true).unwrap(), [(b, b + 7)]);
        assert_eq!(displayed("![海][missing]", true, &refs).unwrap(), []);
    }

    #[test]
    fn image_ranges_fail_before_starting_an_oversized_batch() {
        assert_eq!(image_ranges("no images", false).unwrap().len(), 0);
        assert!(image_ranges(&"![image](p.png)\n\n".repeat(257), false).is_err());
    }
}
