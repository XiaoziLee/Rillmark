//! A footnote and its first reference form a single undoable replacement.
//! Keep existing text verbatim, including selected words and trailing breaks.
use super::{Edit, units};
use pulldown_cmark::{Event, Options, Parser, Tag};

pub(super) fn validate_position(source: &str, at: usize) -> Result<(), String> {
    let (masked, mut options) = crate::markup::prepare(source);
    options.insert(Options::ENABLE_MATH);
    for (event, span) in Parser::new_ext(&masked, options).into_offset_iter() {
        if span.start >= at {
            break;
        }
        if span.end > at
            && matches!(
                event,
                Event::Start(
                    Tag::CodeBlock(_)
                        | Tag::HtmlBlock
                        | Tag::MetadataBlock(_)
                        | Tag::Image { .. }
                        | Tag::Link { .. }
                        | Tag::Table(_)
                ) | Event::Code(_)
                    | Event::InlineHtml(_)
                    | Event::InlineMath(_)
                    | Event::DisplayMath(_)
                    | Event::FootnoteReference(_)
                    | Event::Rule
            )
        {
            return Err("请将光标移出代码、公式、图片、表格和链接".into());
        }
    }
    Ok(())
}

pub(super) fn insert(
    source: &str,
    end: usize,
    value: &str,
    existing: bool,
) -> Result<Edit, String> {
    let (label, body) = value.split_once('\n').ok_or("请输入脚注标识")?;
    if label.is_empty()
        || label.chars().count() > 64
        || !label
            .chars()
            .all(|ch| ch.is_alphanumeric() || matches!(ch, '_' | '-' | '.'))
    {
        return Err("标识限 1 至 64 个文字、数字、点、连字符或下划线".into());
    }
    let body = body.trim();
    if existing && !body.is_empty() {
        return Err("此脚注已存在，留空正文即可复用".into());
    }
    if !existing && body.is_empty() {
        return Err("请输入新脚注的说明文字".into());
    }
    if body.len() > 16384 || body.contains(['\0', '\r']) {
        return Err("请检查脚注内容或缩短至 16 KiB 以内".into());
    }
    validate_position(source, end)?;
    let mut text = source.to_string();
    let at = units(&source[..end]);
    let marker = format!("[^{label}]");
    text.insert_str(end, &marker);
    let caret = at + units(&marker);
    let mut definition = None;
    if !existing {
        let p = text.trim_end_matches('\n').len();
        let block = format!("\n\n{marker}: {}", body.replace('\n', "\n    "));
        definition = Some(units(&text[..p]) + 2);
        text.insert_str(p, &block);
    }
    let rows = crate::stream::scan_notes(&text, None, true, true);
    if !rows
        .iter()
        .any(|r| !r.definition && r.offset == at && r.label == label)
    {
        return Err("此位置无法显示脚注，请将光标移到普通文字中".into());
    }
    if let Some(pos) = definition
        && !rows
            .iter()
            .any(|r| r.definition && r.offset == pos && r.label == label)
    {
        return Err("无法在段末创建脚注，请检查段落标记".into());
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
    use crate::edit::apply;
    #[test]
    fn places_marker_after_selection_and_definition_after_paragraph() {
        let e = apply("🌏行星在转动。\n", 2, 4, "add-note", "甲\n**说明**\n下一行").unwrap();
        assert_eq!(
            e.text,
            "🌏行星[^甲]在转动。\n\n[^甲]: **说明**\n    下一行\n"
        );
        assert_eq!((e.start, e.end), (8, 8));
        let blocks = crate::markup::render(&e.text, false);
        assert!(blocks[0].html.contains("footnote-ref"));
        assert!(blocks[1].html.contains("<strong>说明</strong>"));
        assert!(blocks[1].html.contains("下一行"));
    }
    #[test]
    fn reuse_only_adds_one_marker() {
        let e = apply("# 星球", 4, 4, "reuse-note", "1\n").unwrap();
        assert_eq!(e.text, "# 星球[^1]");
        assert!(apply("甲", 0, 1, "reuse-note", "a\n内容").is_err());
    }
    #[test]
    fn rejects_literal_positions_and_invalid_labels() {
        for (text, at) in [
            ("`abc`", 2),
            ("$abc$", 2),
            ("![图](a.png)", 3),
            ("~~~\nabc\n~~~", 5),
            ("\\", 1),
        ] {
            assert!(
                apply(text, at, at, "add-note", "1\n说明").is_err(),
                "{text}"
            );
        }
        for value in ["..\n", "\n说明", "bad]\n注", "a b\n注", "b\n \t  "] {
            assert!(insert("文本", 0, value, false).is_err());
        }
    }
}
