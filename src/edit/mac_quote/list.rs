//! Scope an existing list command to one list in a block quote. Preserve
//! each untouched separator's exact spelling, including a trailing space.
use crate::edit::{self, Edit, byte, list_prefix, mac_list};

pub(crate) fn change(s: &str, start: usize, end: usize, action: &str, mode: &str) -> Option<Edit> {
    let (a, b) = (byte(s, start)?, byte(s, end)?);
    let command = matches!(action, "nest" | "unnest" | "toggleTasks");
    if a > b || !command && s[a..b].contains('\n') {
        return None;
    }
    let inner = s.trim_start_matches("> ");
    let quote = &s[..s.len() - inner.len()];
    if quote.is_empty() || quote.len() > 12 {
        return None;
    }
    let original: Vec<_> = s.split('\n').collect();
    let mut lines = Vec::with_capacity(original.len());
    let mut offset = 0;
    let mut selection = [start, end];
    for &row in &original {
        let text = if row == quote.trim_end() {
            ""
        } else {
            row.strip_prefix(quote)?
        };
        if text.starts_with('>') {
            return None;
        }
        let n = row.len() - text.len();
        for (index, pos) in [a, b].into_iter().enumerate() {
            if pos < offset {
                continue;
            }
            if pos < offset + n {
                return None;
            }
            selection[index] = selection[index].checked_sub(n)?;
        }
        lines.push(text);
        offset += row.len() + 1;
    }
    list_prefix(lines.first()?)?;
    let plain = lines.join("\n");
    let [x, y] = selection;
    let edited = match action {
        _ if command => edit::apply(
            &plain,
            x,
            y,
            action,
            if mode == "mac-two" { "mac-two" } else { "mac" },
        )
        .ok()?,
        "backspace" if x == y => mac_list::backspace(&plain, x)?,
        "delete" if x == y => mac_list::delete_next(&plain, x)?,
        "soft" => mac_list::line_break(&plain, x, y, true)?,
        "enter" => {
            mac_list::line_break(&plain, x, y, false).or_else(|| edit::enter(&plain, x, y).ok())?
        }
        _ => return None,
    };
    // Work in byte offsets only at character boundaries. The returned
    // textarea selection is measured in UTF-16, including all quote marks.
    let line_at = |at| {
        let pos = byte(&edited.text, at)?;
        Some(edited.text[..pos].bytes().filter(|&c| c == b'\n').count())
    };
    let current = line_at(edited.start)?;
    let last = if edited.end == edited.start {
        current
    } else {
        line_at(edited.end)?
    };
    let next: Vec<_> = edited.text.split('\n').collect();
    // An ordered split can renumber every later item. Match untouched
    // separators by distance from the edit, not by comparing line text.
    let source_row = s[..a].bytes().filter(|&c| c == b'\n').count();
    let mut output = String::new();
    let (mut from, mut to) = (edited.start, edited.end);
    for (i, part) in next.iter().enumerate() {
        if i > 0 {
            output.push('\n');
        }
        let marker = if command && part.is_empty() {
            *original.get(i)?
        } else if !part.is_empty() || i == current {
            quote
        } else {
            let old = if i < source_row && i < current {
                Some(i)
            } else {
                original
                    .len()
                    .checked_sub(next.len() - i)
                    .filter(|&k| k > source_row)
            };
            old.filter(|&k| lines[k].is_empty())
                .map_or(quote.trim_end(), |k| original[k])
        };
        if i <= current {
            from += marker.len();
        }
        if i <= last {
            to += marker.len();
        }
        output.push_str(marker);
        output.push_str(part);
    }
    Some(Edit {
        text: output,
        start: from,
        end: to,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::edit::units;
    fn change(s: &str, start: usize, end: usize, action: &str) -> Option<Edit> {
        super::change(s, start, end, action, "mac")
    }
    #[test]
    fn indent_a_quoted_range_keeps_both_source_positions() {
        let text = "> > - 父🌙\n> > - 乙\n> > \n> > - 丙\n> > - 丁";
        let from = units(&text[..text.find('乙').unwrap()]);
        let to = units(&text[..text.find('丙').unwrap()]) + 1;
        let nested = change(text, from, to, "nest").unwrap();
        assert_eq!(
            nested.text,
            "> > - 父🌙\n> >   - 乙\n> > \n> >   - 丙\n> > - 丁"
        );
        assert_eq!((nested.start, nested.end), (from + 2, to + 4));
        let back = change(&nested.text, nested.start, nested.end, "unnest").unwrap();
        assert_eq!(back.text, text);
        assert_eq!((back.start, back.end), (from, to));
        assert!(change(text, from, to - 4, "nest").is_none());
    }
    #[test]
    fn task_shortcut_on_a_continuation_uses_its_own_quoted_checkbox() {
        let input = "> - [ ] 同名🌙\n>   说明\n> - [x] 同名🌙\n>   说明\n> - [ ] 末尾";
        let at = units(&input[..input.rfind("说明").unwrap()]);
        let result = change(input, at, at + 2, "toggleTasks").unwrap();
        assert_eq!(result.text, input.replace("[x]", "[ ]"));
        assert_eq!((result.start, result.end), (at, at + 2));
        let end = units(input);
        let multi = change(input, at, end, "toggleTasks").unwrap();
        assert_eq!(
            multi.text,
            "> - [ ] 同名🌙\n>   说明\n> - [ ] 同名🌙\n>   说明\n> - [x] 末尾"
        );
        assert_eq!((multi.start, multi.end), (at, end));
        assert!(change("> - 任务", 4, 4, "toggleTasks").is_none());
    }
    fn key(text: &str, action: &str) -> String {
        let n = units(text);
        let result = change(text, n, n, action).unwrap();
        assert_eq!(result.start, units(&result.text));
        assert_eq!(result.start, result.end);
        result.text
    }

    #[test]
    fn quote_depth_and_checkbox_survive_a_return_and_exit() {
        assert_eq!(key("> > - [x] 水🌕", "enter"), "> > - [x] 水🌕\n> > - [ ] ");
        assert_eq!(key("> - 甲\n> - ", "enter"), "> - 甲\n>\n> ");
        assert_eq!(key("> > - ", "enter"), "> > ");
        assert_eq!(key("> - 父\n>   - ", "enter"), "> - 父\n> - ");
        assert_eq!(key("> - [x] 已办", "soft"), "> - [x] 已办\n>   ");
    }

    #[test]
    fn backspace_demotes_then_joins_without_losing_task_text() {
        let original = "> > - [x] 甲🌛\n> > - [ ] 乙\n> > - 丙";
        let pos = units(&original[..original.find('乙').unwrap()]);
        let first = change(original, pos, pos, "backspace").unwrap();
        assert_eq!(first.text, "> > - [x] 甲🌛\n> >\n> >   乙\n> >\n> > - 丙");
        assert_eq!(first.start, units("> > - [x] 甲🌛\n> >\n> >   "));
        let second = change(&first.text, first.start, first.end, "backspace").unwrap();
        assert_eq!(second.text, "> > - [x] 甲🌛乙\n> >\n> > - 丙");
        assert_eq!(second.start, units("> > - [x] 甲🌛"));
        assert_eq!(change("> - 甲", 4, 4, "backspace").unwrap().text, "> 甲");
        assert!(change(original, pos, pos + 1, "backspace").is_none());
    }

    #[test]
    fn delete_one_quoted_line_closes_only_its_numbering_gap() {
        let original = "> 9. 🌔甲\n> 10. 乙\n> \n> 11. 丙";
        let pos = units("> 9. 🌔甲");
        let result = change(original, pos, pos, "delete").unwrap();
        assert_eq!(result.text, "> 9. 🌔甲乙\n> \n> 10. 丙");
        assert_eq!((result.start, result.end), (pos, pos));
        assert!(change(original, pos - 1, pos, "delete").is_none());
        assert!(change(original, pos - 1, pos - 1, "delete").is_none());
    }

    #[test]
    fn ordered_continuations_and_existing_blank_lines_preserve_source() {
        let input = "> 3. 一\n> 4. 二";
        let continued = key(input, "soft");
        assert_eq!(continued, format!("{input}\n>    "));
        assert_eq!(
            key(&(continued + "补充"), "enter"),
            format!("{input}\n>    补充\n> 5. ")
        );
        let original = "> 8. 甲🌛乙\n> 9. 丙\n> \n> 10. 丁";
        let split = change(original, 8, 8, "enter").unwrap();
        assert_eq!(split.text, "> 8. 甲🌛\n> 9. 乙\n> 10. 丙\n> \n> 11. 丁");
        assert_eq!(split.start, 14);
        assert!(change(original, 7, 7, "enter").is_none());
        assert!(change(original, 5, 14, "enter").is_none());
        assert!(change("> - 甲\n> > - 乙", 5, 5, "enter").is_none());
        assert!(change("> - 甲\n- 乙", 5, 5, "enter").is_none());
    }
}
