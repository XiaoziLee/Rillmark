//! The interactive view can defer expensive shaping below the fold. Refine
//! existing paragraph runs only. Disk pages and export use the original plan.
use super::equations::Atom;
use super::{Event, GraphemeCursor, Group, Parser};

const TARGET: usize = 1024;
const MIN_TAIL: usize = 512;

// Reuse the complete pairs found before any clipping. Inspect just the
// literal prose between them. A space in \text{two words} or a comma in
// TeX can never become a new line; an uncertain gap cancels the refinement.
fn split_equations(
    groups: &mut Vec<Group>,
    group: &Group,
    text: &str,
    math: &[Atom],
    base: usize,
) -> bool {
    // Bound typesetting work separately from source length. Tiny powers
    // still need a useful amount of surrounding prose for navigation.
    const TARGET_EQUATIONS: usize = 16;
    const TARGET_UNITS: usize = 768;
    const TAIL_UNITS: usize = 384;
    let a = math.partition_point(|s| s.span.start < base);
    let b = math.partition_point(|s| s.span.end <= base + text.len());
    if b.saturating_sub(a) < TARGET_EQUATIONS || text.contains(['\r', '\n']) || text.contains("$$")
    {
        return false;
    }
    let mut start = group.start;
    let mut offset = start;
    let mut byte = 0;
    let mut from = 0;
    let mut before = 0;
    let mut cuts = Vec::new();
    let mut seen = 0;
    let tail = Atom {
        span: base + text.len()..base + text.len(),
        formula: false,
    };
    for Atom { span, formula } in math[a..b].iter().chain([&tail]) {
        let end = span.start - base;
        let prose = &text[from..end];
        if prose.bytes().any(|b| b"<>[]=$^~\\\x60:@|*_".contains(&b)) {
            return false;
        }
        for (i, sep) in prose.match_indices([' ', '，', '。', '；', '！', '？']) {
            let at = from + i + sep.len();
            if at >= end || !text[at..].starts_with(char::is_alphabetic) {
                continue;
            }
            offset += text[byte..at].encode_utf16().count();
            byte = at;
            if (offset - start >= TARGET_UNITS
                || seen - before >= TARGET_EQUATIONS && offset - start >= TAIL_UNITS)
                && group.end - offset >= TAIL_UNITS
                && GraphemeCursor::new(at, text.len(), true).is_boundary(text, 0) == Ok(true)
            {
                cuts.push(offset);
                start = offset;
                before = seen;
            }
        }
        from = span.end - base;
        seen += usize::from(*formula);
    }
    if seen < TARGET_EQUATIONS || cuts.is_empty() {
        return false;
    }
    start = group.start;
    for end in cuts.into_iter().chain([group.end]) {
        groups.push(Group {
            start,
            end,
            ..*group
        });
        start = end;
    }
    true
}

pub(super) fn append(
    groups: &mut Vec<Group>,
    group: Group,
    source: &str,
    math: &[Atom],
    base: usize,
) {
    if !math.is_empty() && split_equations(groups, &group, source, math, base) {
        return;
    }
    append_text(groups, group, source);
}

fn append_text(groups: &mut Vec<Group>, mut group: Group, source: &str) {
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
    use super::super::{View, planned_ranges, ranges, tests::check};

    fn check_viewport(text: &str) -> Vec<String> {
        check(
            text,
            &planned_ranges(text, true, true, 4096, None, View::Viewport),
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
        let view = planned_ranges(&text, true, true, 4096, None, View::Viewport);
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
                to_value(planned_ranges(
                    &text,
                    true,
                    true,
                    4096,
                    None,
                    View::Viewport
                ))
                .unwrap(),
                to_value(ranges(&text, true, true, 4096)).unwrap(),
                "{atom}"
            );
        }
        let body = "👩🏽‍💻 **文字** 普通段落 ".repeat(170);
        for text in [body.clone(), format!("~~~txt\n{}\n~~~", body.repeat(3))] {
            assert_eq!(
                to_value(planned_ranges(
                    &text,
                    true,
                    true,
                    4096,
                    None,
                    View::Viewport
                ))
                .unwrap(),
                to_value(ranges(&text, true, true, 4096)).unwrap()
            );
        }
    }

    #[test]
    fn inline_math_windows_preserve_expressions_across_all_cuts() {
        for atom in [
            "首段 $x^2$ 与中文输入响应。👩🏽‍💻 ",
            r"首段 $\frac{1}{\sqrt{x+1}}$ 与中文输入响应。 ",
            r"é $n_{i+1}+\text{two words long}$ 原文保留 ",
        ] {
            let text = atom.repeat(600);
            let view = planned_ranges(&text, true, true, 4096, None, View::Typeset);
            let parts = check(&text, &view, 4096);
            let original = ranges(&text, true, true, 4096);
            assert!(parts.len() > 2 * original.ranges.len());
            assert!((384..768).contains(&parts[0].encode_utf16().count()));
            assert_eq!(parts[0].matches('$').count(), 32);
            let body = atom.split('$').nth(1).unwrap();
            let mut seen = 0;
            for part in &parts {
                for (i, item) in part.split('$').enumerate() {
                    if i % 2 != 0 {
                        assert_eq!(item, body);
                        seen += 1;
                    }
                }
                assert!(!part.starts_with(['\u{301}', '\u{200d}']));
            }
            assert_eq!(seen, 600);
            for seam in original.ranges {
                assert!(view.ranges.iter().any(|g| g.end == seam.end));
            }
            assert!(
                view.ranges
                    .iter()
                    .all(|g| g.block_start == Some(0) && g.block_end == Some(view.length))
            );
        }
    }

    #[test]
    fn dense_chinese_equations_use_prose_even_without_spaces() {
        for (atom, expr) in [
            (
                r"潮位\(\frac{1}{\sqrt{x+1}}\)，潮水上升。",
                r"\(\frac{1}{\sqrt{x+1}}\)",
            ),
            (r"观测$\frac{1}{2}$，然后计算。", r"$\frac{1}{2}$"),
            (
                r"观测\(a+\text{two words，原文}\)波浪$y^2$；明天继续！",
                r"\(a+\text{two words，原文}\)",
            ),
        ] {
            let text = atom.repeat(700);
            let view = planned_ranges(&text, true, true, 4096, None, View::Typeset);
            let parts = check(&text, &view, 4096);
            let first = parts[0].encode_utf16().count();
            assert!((384..860).contains(&first), "{atom} {first}");
            assert!(parts[0].ends_with(['，', '。', '；', '！']));
            assert_eq!(
                parts.iter().map(|s| s.matches(expr).count()).sum::<usize>(),
                700
            );
            assert_eq!(parts.concat(), text);
            assert!(
                view.ranges
                    .iter()
                    .all(|g| g.block_start == Some(0) && g.block_end == Some(view.length))
            );
            let off = check_viewport(&text);
            assert!(off[0].encode_utf16().count() > 3900);
        }
    }

    #[test]
    fn picture_labels_and_dimensions_survive_dense_equation_layout() {
        for picture in [
            "![日出](dawn.png)",
            r#"![海边，潮水 🌙](<./海 平面.png> "月出 以前")"#,
            r#"<img src="dawn.png" alt="日出，海潮 🌊" width="24">"#,
            r#"![价钱 $x$ 还有 \(y\)](./a.png)"#,
        ] {
            let phrase = format!(r"首段 {picture} **清晨** \(\frac{{1}}{{2}}\) 米。 ");
            let text = phrase.repeat(600);
            let plan = planned_ranges(&text, true, true, 4096, None, View::Typeset);
            let parts = check(&text, &plan, 4096);
            assert!(parts[0].encode_utf16().count() < 900, "{picture}");
            for token in [picture, "**清晨**", r"\(\frac{1}{2}\)"] {
                assert_eq!(
                    parts
                        .iter()
                        .map(|s| s.matches(token).count())
                        .sum::<usize>(),
                    600,
                    "{token}"
                );
            }
            assert_eq!(parts.concat(), text);
            let off = planned_ranges(&text, true, true, 4096, None, View::Viewport);
            assert!(off.ranges[0].end > 3800);
        }
    }

    #[test]
    fn pictures_never_count_as_equations_or_hide_an_unresolved_reference() {
        for atom in [
            r"首段 ![金额 $m$ 和 \(s\)](./tide.png) 清晨 文字。 ",
            r"首段 ![未定][ref] \(y\) 清晨 文字。 ",
            r#"首段 <img src="a.png" onclick="bad"> \(y\) 清晨 文字。 "#,
            r"首段 [![图](pic.png)](./page.md) \(y\) 清晨 文字。 ",
        ] {
            let text = "公式 $q$ ".to_owned() + &atom.repeat(600);
            let plan = planned_ranges(&text, true, true, 4096, None, View::Typeset);
            let parts = check(&text, &plan, 4096);
            assert!(parts[0].encode_utf16().count() > 3800, "{atom}");
        }
    }

    #[test]
    fn rich_equation_runs_keep_emphasis_intact_and_count_only_equations() {
        for style in [
            "**潮位 上升**",
            "*tide level*",
            "__水位，观察 *every hour*__",
        ] {
            let atom = format!(r"观测 {style} \(\frac{{1}}{{2}}\) 下一项。 ");
            let text = atom.repeat(600);
            let view = planned_ranges(&text, true, true, 4096, None, View::Typeset);
            let parts = check(&text, &view, 4096);
            assert!(
                (384..768).contains(&parts[0].encode_utf16().count()),
                "{atom}"
            );
            assert_eq!(parts[0].matches(r"\(").count(), 16);
            for token in [style, r"\(\frac{1}{2}\)"] {
                assert_eq!(
                    parts
                        .iter()
                        .map(|s| s.matches(token).count())
                        .sum::<usize>(),
                    600,
                    "{token}"
                );
            }
            assert_eq!(parts.concat(), text);
        }
        let text = "实测 $x$ ".to_owned() + &"观测 **潮位 上升** 下一项。 ".repeat(600);
        let view = planned_ranges(&text, true, true, 4096, None, View::Typeset);
        assert!(view.ranges[0].end > 3900);
    }

    #[test]
    fn ambiguous_math_rolls_back_every_proposed_cut_in_its_run() {
        use super::super::Group;
        for ending in [
            "$unclosed",
            "$5 and $2",
            "$$x$$",
            r"\$x",
            "and [a](b)",
            "a ==mark==",
            "a **unfinished",
            "a **[label](link)**",
            "a *broken**",
            "a <tag>",
            "a \x60$x$\x60",
            "\r\nnext",
            "a :wave:",
            "one | two",
            "x__z",
        ] {
            let source = "Words $a+b$ followed by prose ".repeat(100) + ending;
            let group = Group {
                start: 17,
                end: 17 + source.encode_utf16().count(),
                lines: 1,
                blocks: 1,
                partial: true,
                kind: "paragraph",
                block_start: Some(12),
                block_end: Some(7000),
                carried: true,
            };
            let mut groups = Vec::new();
            let math = super::super::equations::spans(&source);
            super::append(&mut groups, group, &source, &math, 0);
            assert_eq!(groups.len(), 1, "{ending}");
            assert_eq!(groups[0].start, 17);
            assert!(groups[0].carried);
        }
    }
}
