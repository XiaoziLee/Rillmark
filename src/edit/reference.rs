//! Convert a selected phrase to a reference link or add just a definition.
//! Reparse before applying the replacement: text that changes the link's
//! boundaries, target or title must never silently replace the selection.
use super::{Edit, note::validate_position, units};
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag};
use serde::Deserialize;

#[derive(Deserialize, Default)]
#[serde(default)]
struct Input {
    label: String,
    caption: String,
    dest: String,
    title: String,
    existing: bool,
    only: bool,
}

fn definition(input: &Input) -> Result<String, String> {
    let Input {
        label, dest, title, ..
    } = input;
    if label.is_empty()
        || label.trim() != label
        || label.contains("  ")
        || label.chars().count() > 96
        || !label
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '.' | '-' | '_'))
    {
        return Err("标识限 96 个文字、数字、点、连字符、下划线和单个空格".into());
    }
    if !crate::markup::reference_target(dest)
        || dest.len() > 8192
        || dest.contains(['<', '>', '\\'])
        || dest.chars().any(char::is_control)
        || title.chars().any(char::is_control)
        || title.len() > 2048
    {
        return Err("请输入有效的网页地址、文档路径或 #标题，并检查标题文字".into());
    }
    let url = dest.replace('&', "\\&");
    let suffix = if title.is_empty() {
        String::new()
    } else {
        let safe = title
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('&', "\\&");
        format!(" \"{safe}\"")
    };
    Ok(format!("[{label}]: <{url}>{suffix}"))
}

pub(super) fn insert(source: &str, start: usize, end: usize, value: &str) -> Result<Edit, String> {
    if start > end {
        return Err("选区方向错误".into());
    }
    let input: Input = serde_json::from_str(value).map_err(|_| "请检查引用信息")?;
    let def = definition(&input)?;
    if input.existing && input.only {
        return Err("此定义已存在".into());
    }
    let mut text = source.to_owned();
    let mut caret = units(&source[..end]);
    let mut expected = None;
    if !input.only {
        validate_position(source, start)?;
        validate_position(source, end)?;
        let caption = if start != end {
            &source[start..end]
        } else {
            &input.caption
        };
        if caption.trim().is_empty() || caption.contains(['\n', '\r', '\0']) || caption.len() > 8192
        {
            return Err("请选中一行内的文字，或输入链接文字".into());
        }
        let marker = format!("[{caption}][{}]", input.label);
        expected = Some(start..start + marker.len());
        text.replace_range(start..end, &marker);
        caret = units(&source[..start]) + units(&marker);
    }
    let at = text.trim_end_matches('\n').len();
    let gap = if at == 0 { "" } else { "\n\n" };
    let block = format!("{gap}{def}");
    let mut probe = text.clone();
    probe.insert_str(at, &block);
    let (masked, mut options) = crate::markup::prepare(&probe);
    options.insert(Options::ENABLE_MATH);
    let parser = Parser::new_ext(&masked, options);
    let parsed = parser
        .reference_definitions()
        .get(&input.label)
        .ok_or("当前位置无法插入引用定义")?;
    if parsed.dest.as_ref() != input.dest
        || parsed.title.as_deref().unwrap_or("") != input.title
        || !input.existing && parsed.span.start != at + gap.len()
    {
        return Err("已有同名定义，或地址不能原样保存".into());
    }
    if let Some(expected) = expected
        && !parser.into_offset_iter().any(|(e, span)| {
            span == expected
                && matches!(
                    e,
                    Event::Start(Tag::Link {
                        link_type: LinkType::Reference,
                        ..
                    })
                )
        })
    {
        return Err("请检查选择范围，避免截断链接或图片".into());
    }
    if !input.existing {
        text.insert_str(at, &block);
        if input.only {
            caret = units(&text[..at + block.len()])
        }
    }
    Ok(Edit {
        text,
        start: caret,
        end: caret,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn preserve_selected_format_title_and_utf16_position() {
        let q = json!({"label":"读 1","dest":"../第一 章.md","title":"引号 \" & 说明"});
        let e =
            super::super::apply("🌏**阅读**文档", 2, 8, "reference-link", &q.to_string()).unwrap();
        assert_eq!(
            e.text,
            "🌏[**阅读**][读 1]文档\n\n[读 1]: <../第一 章.md> \"引号 \\\" \\& 说明\""
        );
        assert_eq!(e.start, units("🌏[**阅读**][读 1]"));
        let html = &crate::markup::render(&e.text, false)[0].html;
        assert!(
            html.contains("data-document=\"../第一 章.md\"")
                && html.contains("<strong>阅读</strong>")
        );
    }
    #[test]
    fn reuse_reference_and_definition_only_do_not_delete_selected_text() {
        let q = json!({"label":"sec","dest":"#标题","existing":true,"caption":"查看"});
        let e = insert("正文", 0, 0, &q.to_string()).unwrap();
        assert_eq!(e.text, "[查看][sec]正文");
        let q = json!({"label":"sec","dest":"#标题","only":true});
        let e = insert("正文\n", 0, 6, &q.to_string()).unwrap();
        assert_eq!(e.text, "正文\n\n[sec]: <#标题>\n");
        assert!(insert(&e.text, 0, 0, &q.to_string()).is_err());
    }
    #[test]
    fn block_ambiguous_unsafe_and_inside_code_requests() {
        for target in [
            "",
            "#",
            "javascript:alert(1)",
            "https://site.example/<bad>",
            "a.md\n[b]: fake",
        ] {
            assert!(insert("x", 0, 1, &json!({"label":"a","dest":target}).to_string()).is_err());
        }
        let q = json!({"label":"a","dest":"https://example.org/?a=1&b=2","caption":"此处"});
        assert!(insert("`x`", 1, 1, &q.to_string()).is_err());
        assert!(insert("a]([b", 0, 5, &q.to_string()).is_err());
        assert!(insert("x", 0, 1, &q.to_string()).is_ok());
    }
}
