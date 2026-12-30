//! Checkbox indices follow Markdown parser order, including nested lists.

use crate::markup::lists;
use pulldown_cmark::{Event, Parser};

pub fn toggle(text: &str, index: usize) -> Result<String, String> {
    toggle_with(text, index, false)
}
pub(crate) fn toggle_with(text: &str, index: usize, loose: bool) -> Result<String, String> {
    let (markdown, options) = crate::markup::prepare(text);
    let projection = if loose {
        lists::project(&markdown, options)
    } else {
        Default::default()
    };
    let (checked, span) = Parser::new_ext(projection.markdown(&markdown), options)
        .into_offset_iter()
        .filter_map(|(event, span)| match event {
            Event::TaskListMarker(checked) => Some((checked, projection.range(span))),
            _ => None,
        })
        .nth(index)
        .ok_or("未找到对应的任务")?;

    // The event may include indentation before the bracket. Change only the
    // ASCII byte between the brackets, keeping all other source bytes intact.
    let Some([.., b'[', _, b']']) = text.as_bytes().get(span.clone()) else {
        return Err("无法定位任务标记".into());
    };
    let mut result = text.to_owned();
    result.replace_range(span.end - 2..span.end - 1, if checked { " " } else { "x" });
    Ok(result)
}

/// Toggle the selected physical lines and the first continuation's owner.
/// Extending the selection back to that marker would include its children.
/// Parsing the whole editable block excludes fenced examples and metadata.
pub(crate) fn toggle_lines(
    text: &str,
    a: usize,
    b: usize,
    loose: bool,
    owner: Option<usize>,
) -> Result<String, String> {
    if a > b {
        return Err("选区方向错误".into());
    }
    let start = text[..a].rfind('\n').map_or(0, |i| i + 1);
    let end = if a != b && text[..b].ends_with('\n') {
        b
    } else {
        text[b..].find('\n').map_or(text.len(), |i| b + i)
    };
    let extra = owner.filter(|&at| at < start).and_then(|at| {
        let line = text.get(at..)?.split('\n').next()?;
        Some(at..at + line.len())
    });
    let padded = format!("{text}\n");
    let (markdown, options) = crate::markup::prepare(&padded);
    let mut output = text.to_owned();
    let mut found = false;
    let projection = if loose {
        lists::project(&markdown, options)
    } else {
        Default::default()
    };
    for (event, span) in Parser::new_ext(projection.markdown(&markdown), options).into_offset_iter()
    {
        let Event::TaskListMarker(done) = event else {
            continue;
        };
        let span = projection.range(span);
        let selected = span.end > start && span.end <= end;
        let on_owner = extra
            .as_ref()
            .is_some_and(|line| line.contains(&span.start));
        if !selected && !on_owner {
            continue;
        }
        let Some([.., b'[', _, b']']) = text.as_bytes().get(span.clone()) else {
            return Err("无法定位任务标记".into());
        };
        output.replace_range(span.end - 2..span.end - 1, if done { " " } else { "x" });
        found = true;
    }
    if found {
        Ok(output)
    } else {
        Err("请把光标放在任务列表中".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loose_lists_checkbox_and_selection_target_only_the_original_markers() {
        let text = "10. 父\n  1. 🦀\n    - [ ] 第一\n    - [x] 第二\n11. 末项";
        assert_eq!(
            toggle_with(text, 1, true).unwrap(),
            text.replace("[x]", "[ ]")
        );
        let at = text.find("第一").unwrap();
        assert_eq!(
            toggle_lines(text, at, at, true, None).unwrap(),
            text.replace("[ ]", "[x]")
        );
    }

    #[test]
    fn toggle_lines_excludes_code_and_the_line_after_a_trailing_newline() {
        let text = "~~~\n- [ ] 示例\n~~~\n\n- [ ] 🦀\n  - [X] 嵌套\n- [ ]";
        let end = text.rfind("- [ ]").unwrap();
        assert_eq!(
            toggle_lines(text, 0, end, false, None).unwrap(),
            "~~~\n- [ ] 示例\n~~~\n\n- [x] 🦀\n  - [ ] 嵌套\n- [ ]"
        );
        assert_eq!(
            toggle_lines(text, end, end, false, None).unwrap(),
            format!("{}- [x]", &text[..end])
        );
        assert!(toggle_lines(text, 0, 1, false, None).is_err());
    }
    #[test]
    fn nested_markers_keep_unicode_crlf_and_trailing_spaces() {
        let input = "> - [X] 🦀 父项 [ ]  \r\n>   - [ ] 子项 **笔记**\r\n>   - [x] 子项\r\n";
        let changed = toggle(input, 1).unwrap();
        assert_eq!(changed, input.replace("[ ] 子项", "[x] 子项"));
        assert_eq!(toggle(&changed, 1).unwrap(), input);
        assert_eq!(toggle(input, 0).unwrap(), input.replace("[X]", "[ ]"));
        assert_eq!(toggle(input, 2).unwrap(), input.replace("[x]", "[ ]"));
    }

    #[test]
    fn ignore_brackets_in_metadata_prose_escaped_text_and_code() {
        let input = "---\nitems:\n- [x] metadata\n---\n\n[ ] 普通文字\n\n~~~md\n- [ ] 例子\n~~~\n\n- \\[x] 引用\n- [x]实词\n- [ ] 目标\n";
        assert_eq!(
            toggle(input, 0).unwrap(),
            input.replace("[ ] 目标", "[x] 目标")
        );
        assert!(toggle(input, 1).is_err());
    }

    #[test]
    fn ordered_list_preserves_padding_and_tabs() {
        let input = "1.   [\t] 第一项\n\n2. [ ]\n";
        assert_eq!(toggle(input, 0).unwrap(), "1.   [x] 第一项\n\n2. [ ]\n");
        assert_eq!(toggle(input, 1).unwrap(), "1.   [\t] 第一项\n\n2. [x]\n");
    }

    #[test]
    fn display_equations_and_preview_have_the_same_task_count() {
        let input = "$$\n- [ ] 公式不是任务\n$$\n\n- [ ] 🧪 核查";
        let count: usize = crate::markup::render(input, true)
            .iter()
            .map(|b| b.html.matches("checkbox").count())
            .sum();
        assert_eq!(count, 1);
        assert_eq!(toggle(input, 0).unwrap(), input.replace("[ ] 🧪", "[x] 🧪"));
        assert!(toggle(input, count).is_err());
    }

    #[test]
    fn unknown_or_stale_index_is_an_error() {
        for input in ["", "- [a] 无效", "[x] 无列表", "- [X]abc", "    - [x] 代码"] {
            assert!(toggle(input, 0).is_err(), "{input:?}");
        }
        assert!(toggle("- [x] 任务", usize::MAX).is_err());
    }
}
