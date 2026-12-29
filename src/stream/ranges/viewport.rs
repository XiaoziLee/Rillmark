//! The interactive view can defer expensive shaping below the fold. Refine
//! existing paragraph runs only. Disk pages and export use the original plan.
use super::{Event, GraphemeCursor, Group, Parser};

const TARGET: usize = 1024;
const MIN_TAIL: usize = 512;

pub(super) fn append(groups: &mut Vec<Group>, mut group: Group, source: &str) {
    // Boundaries must not change the interpretation of an extension, URL,
    // inline image, equation, reference, escape, or multi-line paragraph.
    // The cheap marker count keeps plain long lines on the regular path.
    if source
        .bytes()
        .any(|b| b"\r\n<>[]=$^~\\\x60:@|".contains(&b))
        || source
            .chars()
            .filter(|&ch| matches!(ch, '*' | '_' | '\u{200d}') || ch.len_utf16() > 1)
            .take(64)
            .count()
            < 64
    {
        groups.push(group);
        return;
    }

    // Only break at an existing word space inside literal top-level text.
    // A node boundary is not evidence of a word boundary. Avoid breaking
    // before punctuation, ordered markers, or combining marks. Each new
    // run owns exactly its UTF-16 slice, including any trailing space.
    let mut depth = 0;
    let mut byte = 0;
    let mut offset = group.start;
    for (event, span) in Parser::new(source).into_offset_iter() {
        match event {
            Event::Start(_) => depth += 1,
            Event::End(_) => depth -= 1,
            Event::Text(_) if depth == 1 => {
                for (i, _) in source[span.clone()].match_indices(' ') {
                    let at = span.start + i + 1;
                    if at >= span.end || at <= byte {
                        continue;
                    }
                    offset += source[byte..at].encode_utf16().count();
                    byte = at;
                    if group.end - offset < MIN_TAIL {
                        groups.push(group);
                        return;
                    }
                    if offset - group.start < TARGET
                        || !source[at..].starts_with(char::is_alphabetic)
                        || GraphemeCursor::new(at, source.len(), true).is_boundary(source, 0)
                            != Ok(true)
                    {
                        continue;
                    }
                    groups.push(Group {
                        end: offset,
                        ..group
                    });
                    group.start = offset;
                }
            }
            _ => {}
        }
    }
    groups.push(group);
}

#[cfg(test)]
mod tests {
    use super::super::{planned_ranges, ranges, tests::check};

    fn check_viewport(text: &str) -> Vec<String> {
        check(
            text,
            &planned_ranges(text, true, true, 4096, None, true),
            4096,
        )
    }
    use serde_json::to_value;

    #[test]
    fn dense_line_splits_at_text_spaces_outside_nested_formatting_only() {
        let atom = "👩🏽‍💻 **强调 文字 *deep words* 更多** 下一句 e\u{301} ";
        let text = atom.repeat(420);
        let runs = check_viewport(&text);
        assert!(runs.len() > 8);
        assert!((1024..1100).contains(&runs[0].encode_utf16().count()));
        for fragment in &runs {
            assert_eq!(
                fragment.matches("强调").count(),
                fragment.matches("更多").count()
            );
            assert!(!fragment.starts_with('\u{301}'));
        }
        let regular = ranges(&text, true, true, 4096);
        assert!(regular.ranges.len() < runs.len());
        let view = planned_ranges(&text, true, true, 4096, None, true);
        for seam in regular.ranges {
            assert!(view.ranges.iter().any(|g| g.end == seam.end));
        }
        assert!(
            view.ranges
                .iter()
                .all(|g| g.block_start == Some(0) && g.block_end == Some(view.length))
        );
    }

    #[test]
    fn leaves_complete_blocks_literal_context_formulas_and_links_alone() {
        for atom in [
            "plain words ",
            "👩🏽‍💻👩🏽‍💻",
            "👩🏽‍💻 **多次** [read this](./a) 后文 ",
            "👩🏽‍💻 **多次** $x + y$ 后文 ",
            "👩🏽‍💻 ==有空格 的高亮== 后文 ",
            "👩🏽‍💻 每一行。\r\n",
        ] {
            let text = atom.repeat(800);
            check_viewport(&text);
            assert_eq!(
                to_value(planned_ranges(&text, true, true, 4096, None, true)).unwrap(),
                to_value(ranges(&text, true, true, 4096)).unwrap(),
                "{atom}"
            );
        }
        let body = "👩🏽‍💻 **文字** 普通段落 ".repeat(170);
        for text in [body.clone(), format!("~~~txt\n{}\n~~~", body.repeat(3))] {
            assert_eq!(
                to_value(planned_ranges(&text, true, true, 4096, None, true)).unwrap(),
                to_value(ranges(&text, true, true, 4096)).unwrap()
            );
        }
    }
}
