//! Source edits on code blocks and bounded code fragments. All public positions
//! are UTF-16. Preserve marker widths, info-string suffixes and line endings.
use crate::edit::Edit;
use std::ops::Range;

#[path = "reindent.rs"]
mod reindent;

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

fn byte(text: &str, target: usize) -> Result<usize, String> {
    let mut offset = 0;
    for (i, ch) in text.char_indices() {
        if offset == target {
            return Ok(i);
        }
        offset += ch.len_utf16();
        if offset > target {
            break;
        }
    }
    if offset == target {
        Ok(text.len())
    } else {
        Err("选区超出代码或位于字符中间".into())
    }
}

fn language_range(text: &str) -> Result<Range<usize>, String> {
    let text = text.strip_suffix('\n').unwrap_or(text);
    let (header, rest) = text.split_once('\n').ok_or("缺少代码正文")?;
    let header = header.trim_end_matches('\r');
    let marker = header.trim_start_matches(' ');
    let width = marker
        .bytes()
        .take_while(|&c| Some(&c) == marker.as_bytes().first())
        .count();
    if header.len() - marker.len() > 3 || !marker.starts_with(['~', '\x60']) || width < 3 {
        return Err("需要完整的代码围栏".into());
    }
    let tag = &marker[width..];
    if marker.starts_with('\x60') && tag.contains('\x60') {
        return Err("无效的语言标记".into());
    }
    let closing = rest.rsplit('\n').next().unwrap_or_default();
    let end = closing.trim_start_matches(' ');
    if closing.len() - end.len() > 3
        || !end.starts_with(&marker[..width])
        || !end
            .trim_end_matches([' ', '\t', '\r'])
            .bytes()
            .all(|ch| ch == marker.as_bytes()[0])
    {
        return Err("需要完整的代码围栏".into());
    }
    let tag = tag.trim_start_matches([' ', '\t']);
    let start = header.len() - tag.len();
    Ok(start..start + tag.find([' ', '\t']).unwrap_or(tag.len()))
}

// Only physical lines intersecting the selection are changed. A selection
// ending at column zero excludes that line. Neither marker is ever indented.
fn indent(
    text: &str,
    a: usize,
    b: usize,
    remove: bool,
    unit: &str,
    body: Range<usize>,
    base: usize,
) -> Edit {
    let Range { start, end } = body;
    let mut positions = [a, b];
    let mut output = String::from(&text[..start]);
    let mut offset = start;
    for line in text[start..end].split_inclusive('\n') {
        let selected = (a < offset + line.len() && (offset < b || a == b && offset <= a))
            || (a == b && a == offset + line.len() && !line.ends_with('\n'));
        offset += line.len();
        if !selected {
            output.push_str(line);
            continue;
        }
        // CommonMark removes up to the opener's indentation from each
        // physical line. Keep that prefix independent of the program.
        let pad = base.min(line.len() - line.trim_start_matches(' ').len());
        let rest = &line[pad..];
        let cut = if !remove {
            0
        } else if rest.starts_with('\t') {
            1
        } else {
            rest.bytes()
                .take(unit.len())
                .take_while(|&c| c == b' ')
                .count()
        };
        let prefix = if remove { "" } else { unit };
        output.push_str(&line[..pad]);
        let at = output.len();
        for pos in &mut positions {
            if *pos >= at {
                *pos = at + (*pos - at).saturating_sub(cut) + prefix.len()
            }
        }
        output.push_str(prefix);
        output.push_str(&rest[cut..]);
    }
    output.push_str(&text[end..]);
    Edit {
        start: units(&output[..positions[0]]),
        end: units(&output[..positions[1]]),
        text: output,
    }
}

fn whitespace(line: &str) -> &str {
    &line[..line.len() - line.trim_start_matches([' ', '\t']).len()]
}

// Return whether the new line starts an indented suite, and the original
// indentation of a matching closer just to the right of the selection.
fn split_hint<'a>(
    source: &'a str,
    language: &str,
    a: usize,
    b: usize,
    mac: bool,
) -> (bool, Option<&'a str>) {
    let Some(lang) = super::Language::parse(language) else {
        return (false, None);
    };
    let line = source[..a].rfind('\n').map_or(0, |i| i + 1);
    let rest = source[b..].trim_start_matches([' ', '\t']);
    if source.len() > 64 * 1024
        || !source[line..a].contains(['{', '[', '(', ':']) && !rest.starts_with(['}', ']', ')'])
    {
        return (false, None);
    }
    let mut stack = Vec::new();
    let mut last = None;
    let mut at = 0;
    while at < a {
        let (len, kind) = super::scan(&source[at..], lang);
        let token = &source[at..at + len];
        if !token.as_bytes()[0].is_ascii_whitespace() {
            if matches!(kind, "comment" | "string" | "key") && at + len > a {
                return (false, None);
            }
            if at >= line && kind != "comment" {
                last = Some(token)
            }
            match token {
                "{" => stack.push(("}", at)),
                "(" => stack.push((")", at)),
                "[" => stack.push(("]", at)),
                "}" | "]" | ")" => {
                    let balanced = stack.pop().is_some_and(|(close, _)| close == token);
                    if !balanced {
                        stack.clear()
                    }
                }
                _ => {}
            }
        }
        at += len;
    }
    let deeper = matches!(last, Some("{" | "(" | "["))
        || lang == super::Language::Python && last == Some(":");
    let closing = stack.last().and_then(|&(close, start)| {
        rest.starts_with(close)
            .then(|| whitespace(source[..start].rsplit('\n').next().unwrap_or("")))
    });
    // In a Mac script fence only adjacent empty array and object
    // literals open two lines. A call or a replaced argument splits once.
    // Use the token stack above so strings and comments remain literal.
    if mac
        && matches!(lang, super::Language::Js | super::Language::Ts)
        && closing.is_some()
        && (a != b
            || !matches!(
                (source.as_bytes()[..a].last(), source.as_bytes().get(b)),
                (Some(b'{'), Some(b'}')) | (Some(b'['), Some(b']'))
            ))
    {
        return (false, closing);
    }
    (deeper, closing)
}

fn newline(
    text: &str,
    language: &str,
    a: usize,
    b: usize,
    unit: &str,
    code: Range<usize>,
    mac: bool,
) -> Result<Edit, String> {
    let Range { start: body, end } = code;
    if a < body || body != 0 && b >= end {
        return Err("光标需要位于代码正文内".into());
    }
    let eol = if text[..body].ends_with("\r\n")
        || body == 0
            && text
                .split_once('\n')
                .is_some_and(|(s, _)| s.ends_with('\r'))
    {
        "\r\n"
    } else {
        "\n"
    };
    let line = text[..a].rsplit('\n').next().unwrap_or_default();
    let indent = whitespace(line);
    let (deeper, closing) = split_hint(&text[body..end], language, a - body, b - body, mac);
    let mut left = &text[..a];
    let mut right = &text[b..];
    if closing.is_some() {
        right = right.trim_start_matches([' ', '\t']);
        if deeper {
            left = left.trim_end_matches([' ', '\t'])
        }
    }
    let mut output = String::from(left);
    output.push_str(eol);
    if deeper {
        output.push_str(indent);
        output.push_str(if indent.ends_with('\t') { "\t" } else { unit });
    } else {
        output.push_str(closing.unwrap_or(indent));
    }
    let caret = units(&output);
    if deeper && let Some(parent) = closing {
        output.push_str(eol);
        output.push_str(parent);
    }
    output.push_str(right);
    Ok(Edit {
        text: output,
        start: caret,
        end: caret,
    })
}

fn width(value: &str) -> Result<&'static str, String> {
    match value {
        "2" => Ok("  "),
        "" | "4" => Ok("    "),
        "8" => Ok("        "),
        _ => Err("缩进宽度可选 2、4 或 8".into()),
    }
}

/// The caller supplies only the projected code and known opener indent.
/// Never treat a complete-looking example inside this fragment as a fence.
pub fn fragment(
    text: &str,
    action: &str,
    start: usize,
    end: usize,
    value: &str,
    base: usize,
    opening: &str,
) -> Result<Edit, String> {
    if text.len() > 128 * 1024 || base > 3 || start > end {
        return Err("请在一个代码片段内选择要调整的行".into());
    }
    if matches!(action, "newline" | "mac-newline") {
        // Only the first fragment can safely interpret braces and strings.
        // Other fragments inherit physical indentation without guessing
        // whether the current line is inside a multiline comment or string.
        let language = opening
            .trim_start()
            .trim_start_matches(['~', '\x60'])
            .split_whitespace()
            .next()
            .unwrap_or("");
        return newline(
            text,
            language,
            byte(text, start)?,
            byte(text, end)?,
            width(value)?,
            0..text.len(),
            action == "mac-newline",
        );
    }
    if !matches!(action, "indent" | "outdent") {
        return Err("此操作需要完整的代码围栏".into());
    }
    Ok(indent(
        text,
        byte(text, start)?,
        byte(text, end)?,
        action == "outdent",
        width(value)?,
        0..text.len(),
        base,
    ))
}

pub fn edit(
    text: &str,
    action: &str,
    start: usize,
    end: usize,
    value: &str,
) -> Result<Edit, String> {
    if start > end {
        return Err("选区方向错误".into());
    }
    let range = language_range(text)?;
    let a = byte(text, start)?;
    let b = byte(text, end)?;
    if matches!(
        action,
        "indent" | "outdent" | "newline" | "mac-newline" | "autoIndent"
    ) {
        let unit = width(value)?;
        if action == "autoIndent" {
            return reindent::apply(text, &text[range], a, b, unit);
        }
        let start = text.find('\n').unwrap() + 1;
        let end = text.strip_suffix('\n').unwrap_or(text).rfind('\n').unwrap() + 1;
        if matches!(action, "newline" | "mac-newline") {
            return newline(
                text,
                &text[range],
                a,
                b,
                unit,
                start..end,
                action == "mac-newline",
            );
        }
        let base = text.len() - text.trim_start_matches(' ').len();
        return Ok(indent(
            text,
            a,
            b,
            action == "outdent",
            unit,
            start..end,
            base,
        ));
    }
    if action != "language" {
        return Err("未知代码操作".into());
    }
    if value.chars().count() > 32
        || !value
            .chars()
            .all(|c| c.is_alphanumeric() || "_-+#./".contains(c))
    {
        return Err("语言名称请使用字母、数字或 _ - + # . /，最多 32 个字符".into());
    }
    // If attributes follow, deleting the name would turn the first
    // attribute into the language. Keep an explicit plain-text token.
    let tail = text[range.end..].split('\n').next().unwrap_or_default();
    let name = if value.is_empty() && !tail.trim().is_empty() {
        "text"
    } else {
        value
    };
    let left = units(&text[..range.start]);
    let right = left + units(&text[range.clone()]);
    let shift = |offset: usize| {
        if offset < left {
            offset
        } else {
            left + units(name) + offset.saturating_sub(right)
        }
    };
    let mut output = text.to_owned();
    output.replace_range(range, name);
    Ok(Edit {
        text: output,
        start: shift(start),
        end: shift(end),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fragment_indentation_tracks_unicode_columns_and_unterminated_tails() {
        let input = "  🪐\r\n  乙\n\t丙";
        let changed = fragment(input, "indent", 2, 9, "2", 2, "").unwrap();
        assert_eq!(changed.text, "    🪐\r\n    乙\n\t丙");
        assert_eq!((changed.start, changed.end), (4, 13));
        let restored = fragment(&changed.text, "outdent", 4, 13, "2", 2, "").unwrap();
        assert_eq!(restored.text, input);
        assert_eq!((restored.start, restored.end), (2, 9));
        let tail = fragment("x\n\t乙", "outdent", 4, 4, "4", 0, "").unwrap();
        assert_eq!(tail.text, "x\n乙");
        assert_eq!((tail.start, tail.end), (3, 3));
        let example = fragment("~~~rs\n甲\n~~~", "indent", 0, 10, "2", 0, "").unwrap();
        assert_eq!(example.text, "  ~~~rs\n  甲\n  ~~~");
    }
    #[test]
    fn fragment_rejects_invalid_width_selection_and_whole_fence_actions() {
        assert!(fragment("🪐", "indent", 1, 1, "2", 0, "").is_err());
        assert!(fragment("x", "indent", 1, 0, "2", 0, "").is_err());
        assert!(fragment("x", "indent", 0, 0, "16", 0, "").is_err());
        assert!(fragment("x", "autoIndent", 0, 0, "2", 0, "").is_err());
        assert!(fragment("x", "language", 0, 0, "rust", 0, "").is_err());
        assert!(fragment(&"x".repeat(131073), "indent", 0, 0, "4", 0, "").is_err());
    }
    #[test]
    fn fragment_uses_only_known_lexical_context_for_newlines() {
        let text = "  🪐{}\r\nnext";
        let first = fragment(text, "newline", 5, 5, "2", 0, "~~~ rust title\n").unwrap();
        assert_eq!(first.text, "  🪐{\r\n    \r\n  }\r\nnext");
        assert_eq!((first.start, first.end), (11, 11));
        let later = fragment(text, "newline", 5, 5, "2", 0, "").unwrap();
        assert_eq!(later.text, "  🪐{\r\n  }\r\nnext");
        let tail = fragment("\tif ok:", "newline", 7, 7, "4", 0, "~~~py\n").unwrap();
        assert_eq!(tail.text, "\tif ok:\n\t\t");
        assert!(fragment("🪐", "newline", 1, 1, "2", 0, "").is_err());
    }
    #[test]
    fn mac_script_return_splits_calls_once_and_expands_empty_literals() {
        for (left, selected, right, next, tail) in [
            ("  f(", "", ")", "  ", ")"),
            ("  f(", "", " )", "  ", ")"),
            ("  f(", "🎈", ")", "  ", ")"),
            ("  return f(", "", "a)", "    ", "a)"),
            ("  let a = {", "", "};", "    ", "\r\n  };"),
            ("  let a = {", "", "  };", "  ", "};"),
            ("  let b = [", "", "];", "    ", "\r\n  ];"),
            ("  let b = [", "item", "]", "  ", "]"),
            ("  const s = '{", "", "}'", "  ", "}'"),
            ("  // {", "", "}", "  ", "}"),
        ] {
            for lang in ["javascript", "ts"] {
                let head = format!("~~~{lang}\r\n");
                let fragment_text = format!("{left}{selected}{right}\r\n");
                let source = format!("{head}{fragment_text}~~~");
                let a = units(left);
                let b = a + units(selected);
                let prefix = format!("{left}\r\n{next}");
                let body = format!("{prefix}{tail}\r\n");
                let result = edit(
                    &source,
                    "mac-newline",
                    units(&head) + a,
                    units(&head) + b,
                    "2",
                )
                .unwrap();
                assert_eq!(result.text, format!("{head}{body}~~~"));
                assert_eq!(
                    (result.start, result.end),
                    (units(&head) + units(&prefix), units(&head) + units(&prefix))
                );
                let part = fragment(&fragment_text, "mac-newline", a, b, "2", 0, &head).unwrap();
                assert_eq!(part.text, body);
                assert_eq!((part.start, part.end), (units(&prefix), units(&prefix)));
            }
        }
        for (language, action) in [("js", "newline"), ("go", "mac-newline")] {
            let head = format!("~~~{language}\nf(");
            let source = format!("{head})\n~~~");
            let result = edit(&source, action, head.len(), head.len(), "4").unwrap();
            assert_eq!(result.text, format!("{head}\n    \n)\n~~~"));
        }
        let part = fragment("  a{}\n", "mac-newline", 4, 4, "2", 0, "").unwrap();
        assert_eq!(part.text, "  a{\n  }\n");
    }

    #[test]
    fn newline_uses_parent_indentation_around_comments_and_spaced_closers() {
        for (lang, before, after, inserted) in [
            ("rs", "  fn test() { // text }", "", "\n    "),
            ("python", "if ready:  # note", "", "\n  "),
            ("go", "\tcall(  ", "   )", "\n\t\t\n\t)"),
            ("rust", "  fn main(){\n      call();", "  }", "\n  }"),
            ("js", "  let s='x{", "}';", "\n  }';"),
            ("python", "  # if ready:", "", "\n  "),
        ] {
            let prefix = format!("~~~{lang}\n{before}");
            let source = format!("{prefix}{after}\n~~~");
            let result = edit(&source, "newline", units(&prefix), units(&prefix), "2").unwrap();
            assert_eq!(result.text, format!("{}{inserted}\n~~~", prefix.trim_end()));
        }
    }
    #[test]
    fn code_width_controls_indent_outdent_and_brace_newlines() {
        for width in [2, 4, 8] {
            let spaces = " ".repeat(width);
            let option = width.to_string();
            let source = "~~~go\n𝑥{}\n~~~";
            let indented = edit(source, "indent", 8, 8, &option).unwrap();
            assert_eq!(indented.text, format!("~~~go\n{spaces}𝑥{{}}\n~~~"));
            assert_eq!(indented.start, 8 + width);
            let restored = edit(&indented.text, "outdent", 8 + width, 8 + width, &option).unwrap();
            assert_eq!(restored.text, source);
            assert_eq!(restored.start, 8);
            let next = edit(source, "newline", 9, 9, &option).unwrap();
            assert_eq!(next.text, format!("~~~go\n𝑥{{\n{spaces}\n}}\n~~~"));
            assert_eq!(next.start, 10 + width);
        }
        assert!(edit("~~~go\n\n~~~", "indent", 6, 6, "9999999").is_err());
    }
    #[test]
    fn newline_copies_whitespace_and_indents_braces_and_python_suites() {
        for (header, left, right, insert, tail) in [
            ("rs", "    甲🪐", "x", "\n    ", ""),
            ("go", "\tif ok {", "}", "\n\t\t", "\n\t"),
            ("rust", "    // example {", "", "\n    ", ""),
            ("python", "if ok:", "", "\n    ", ""),
            ("py", "    # ignored:", "", "\n    ", ""),
            ("txt", "    {", "", "\n    ", ""),
        ] {
            let prefix = format!("~~~{header}\n{left}");
            let text = format!("{prefix}{right}\n~~~");
            let next = edit(&text, "newline", units(&prefix), units(&prefix), "").unwrap();
            assert_eq!(next.text, format!("{prefix}{insert}{tail}{right}\n~~~"));
            assert_eq!(
                (next.start, next.end),
                (
                    units(&prefix) + units(insert),
                    units(&prefix) + units(insert)
                )
            );
        }
        let original = "~~~js\r\n  abc\r\n~~~";
        assert_eq!(
            edit(original, "newline", 9, 11, "").unwrap().text,
            "~~~js\r\n  \r\n  c\r\n~~~"
        );
        assert!(edit(original, "newline", 0, 1, "").is_err());
        assert!(edit(original, "newline", 7, 14, "").is_err());
    }
    #[test]
    fn indent_tracks_utf16_and_excludes_the_line_after_a_selection() {
        let text = "~~~rs\n甲🪐\n  乙\n第三行\n~~~";
        let start = units("~~~rs\n甲");
        let end = units("~~~rs\n甲🪐\n  乙\n");
        let result = edit(text, "indent", start, end, "").unwrap();
        assert_eq!(result.text, "~~~rs\n    甲🪐\n      乙\n第三行\n~~~");
        assert_eq!((result.start, result.end), (start + 4, end + 8));
        assert_eq!(
            edit(&result.text, "outdent", result.start, result.end, "").unwrap(),
            Edit {
                text: text.into(),
                start,
                end
            }
        );
        let empty = edit("~~~\n\n~~~", "indent", 4, 4, "").unwrap();
        assert_eq!(
            empty,
            Edit {
                text: "~~~\n    \n~~~".into(),
                start: 8,
                end: 8
            }
        );
    }
    #[test]
    fn outdent_keeps_the_fence_and_base_indent() {
        let text = "  ~~~~js\r\n  \t甲\r\n    乙\r\n  丙\r\n  ~~~~\r\n";
        let result = edit(text, "outdent", 0, units(text), "").unwrap();
        assert_eq!(
            result.text,
            "  ~~~~js\r\n  甲\r\n  乙\r\n  丙\r\n  ~~~~\r\n"
        );
        assert_eq!(result.end, units(&result.text));
        assert_eq!(edit(text, "indent", 1, 1, "").unwrap().text, text);
        assert_eq!(
            edit("~~~\n~~~", "indent", 4, 4, "").unwrap().text,
            "~~~\n~~~"
        );
    }
    #[test]
    fn language_preserves_delimiters_attributes_and_unicode_selection() {
        let text = "  ~~~~  C++  extra\r\n🚀正文\r\n ~~~~~  ";
        let changed = edit(text, "language", 20, 22, "rust").unwrap();
        assert_eq!(changed.text, "  ~~~~  rust  extra\r\n🚀正文\r\n ~~~~~  ");
        assert_eq!((changed.start, changed.end), (21, 23));
        assert_eq!(
            edit(&changed.text, "language", 0, 0, "").unwrap().text,
            "  ~~~~  text  extra\r\n🚀正文\r\n ~~~~~  "
        );
        let unnamed = "~~~\n\n~~~";
        assert_eq!(
            edit(unnamed, "language", 4, 4, "C#").unwrap().text,
            "~~~C#\n\n~~~"
        );
    }
    #[test]
    fn language_rejects_incomplete_blocks_and_control_characters() {
        for text in [
            "  code",
            "~~~~js\nx\n~~~",
            "~~~js\nx\n\x60\x60\x60",
            "~~~js\nx",
            "    ~~~\nx\n~~~",
        ] {
            assert!(edit(text, "language", 0, 0, "rust").is_err());
        }
        for name in [
            "<script>",
            "js x",
            "js\n~~~",
            "x\x60",
            "~html",
            "\" onclick=",
        ] {
            assert!(edit("~~~\nx\n~~~", "language", 0, 0, name).is_err());
        }
        assert!(edit("~~~\n🧪\n~~~", "language", 5, 5, "js").is_err());
    }
}
