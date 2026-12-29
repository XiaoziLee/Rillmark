//! Re-indent physical lines from the structure of the *entire* fence. An
//! unbalanced edit or whitespace-sensitive language must not be rewritten.
use super::super::{Language, scan};
use super::{Edit, units};

fn structure(name: &str, source: &str) -> Result<Vec<u8>, String> {
    use Language::*;
    if source.len() > 64 * 1024 {
        return Err("自动缩进仅支持 64 KiB 以内的代码块".into());
    }
    let language = match Language::parse(name) {
        Some(
            lang @ (Rust | Js | Ts | Go | C | Cpp | Json | Java | Kotlin | Swift | CSharp | Css),
        ) if !name.eq_ignore_ascii_case("jsx") && !name.eq_ignore_ascii_case("tsx") => lang,
        _ => return Err("此语言请使用 Tab 和减少缩进，不自动重排".into()),
    };
    // Keep unfamiliar multiline literal syntaxes intact. In these languages
    // leading spaces inside the literal can change runtime values.
    if matches!(language, Java | Kotlin | Swift | CSharp) && source.contains("\"\"\"")
        || language == Cpp && source.contains("R\"")
        || language == CSharp && source.contains("@\"")
        || language == Rust && source.contains("br#")
        || source.contains("\\\n")
        || source.contains("\\\r\n")
    {
        return Err("检测到特殊多行文本，请使用手动缩进".into());
    }
    let mut result = source.as_bytes().to_vec();
    let mut at = 0;
    while at < source.len() {
        let (len, kind) = scan(&source[at..], language);
        if matches!(kind, "string" | "key" | "comment") {
            // Also mask newlines: these lines start inside a token and their
            // whitespace belongs to the literal or multiline comment.
            result[at..at + len].fill(b'~');
        }
        at += len;
    }
    Ok(result)
}

pub(super) fn apply(
    text: &str,
    language: &str,
    a: usize,
    b: usize,
    unit: &str,
) -> Result<Edit, String> {
    let body = text.find('\n').unwrap() + 1;
    let close = text.strip_suffix('\n').unwrap_or(text).rfind('\n').unwrap() + 1;
    let source = &text[body..close];
    let tokens = structure(language, source)?;
    let base = text.len() - text.trim_start_matches(' ').len();
    let marker = text.as_bytes()[base];
    let fence_width = text[base..].bytes().take_while(|b| *b == marker).count();
    let mut result = String::from(&text[..body]);
    let mut positions = [a, b];
    let mut stack = Vec::new();
    let mut offset = 0;
    let mismatch = "括号未配对，修正后可自动缩进";
    for line in source.split_inclusive('\n') {
        let start = offset;
        offset += line.len();
        let mut depth = stack.len();
        let mut prefix = true;
        for &c in &tokens[start..offset] {
            if c.is_ascii_whitespace() {
                continue;
            }
            match c {
                b')' | b'}' | b']' => {
                    if stack.pop() != Some(c) {
                        return Err(mismatch.into());
                    }
                    if prefix {
                        depth = stack.len()
                    }
                    continue;
                }
                b'(' => stack.push(b')'),
                b'{' => stack.push(b'}'),
                b'[' => stack.push(b']'),
                _ => {}
            }
            if stack.len() > 64 {
                return Err("代码嵌套超过 64 层，请使用手动缩进".into());
            }
            prefix = false;
        }
        let selected = a == b || a < body + offset && body + start < b;
        let token_continues = start > 0 && tokens[start - 1] != b'\n';
        let content = line.trim_start_matches([' ', '\t']);
        if !selected || token_continues || content.trim().is_empty() {
            result.push_str(line);
            continue;
        }
        let old = line.len() - content.len();
        let keep = if depth == 0 {
            base.min(line.len() - line.trim_start_matches(' ').len())
        } else {
            base
        };
        let new = keep + depth * unit.len();
        let token = content.trim_end_matches(['\r', '\n', ' ', '\t']);
        if new <= 3 && token.len() >= fence_width && token.bytes().all(|b| b == marker) {
            return Err("自动缩进会产生额外的闭合围栏，已取消".into());
        }
        let left = result.len();
        if left + new + content.len() > 512 * 1024 {
            return Err("自动缩进后的内容过长".into());
        }
        for pos in &mut positions {
            if *pos >= left {
                let local = *pos - left;
                *pos = left
                    + if local < old {
                        local.min(new)
                    } else {
                        new + local - old
                    };
            }
        }
        result.push_str(&" ".repeat(new));
        result.push_str(content);
    }
    if !stack.is_empty() {
        return Err(mismatch.into());
    }
    result.push_str(&text[close..]);
    Ok(Edit {
        start: units(&result[..positions[0]]),
        end: units(&result[..positions[1]]),
        text: result,
    })
}

#[cfg(test)]
mod tests {
    use super::super::edit;
    use super::*;
    #[test]
    fn selection_uses_context_but_never_indents_neighbours() {
        let before = "  ~~~~rust note\r\n  fn main() {\r\n";
        let body = "  甲(🪐);\r\n if a {\r\nb();\r\n }\r\n";
        let after = "    // unchanged\r\n  }\r\n ~~~~~";
        let source = format!("{before}{body}{after}");
        let edited = edit(
            &source,
            "autoIndent",
            units(before) + 2,
            units(before) + units(body),
            "2",
        )
        .unwrap();
        let expected = "    甲(🪐);\r\n    if a {\r\n      b();\r\n    }\r\n";
        assert_eq!(edited.text, format!("{before}{expected}{after}"));
        assert_eq!(edited.start, units(before) + 4);
        assert_eq!(edited.end, units(before) + units(expected));
    }
    #[test]
    fn braces_in_comments_keys_and_strings_do_not_change_depth() {
        let code = "~~~rust\nfn demo(){\nlet s=r#\"}\n  text {\n\"#;\n/* {\n   } */\n  \ncall(); // }\n}\n~~~";
        let result = edit(code, "autoIndent", 0, 0, "2").unwrap();
        assert_eq!(
            result.text,
            "~~~rust\nfn demo(){\n  let s=r#\"}\n  text {\n\"#;\n  /* {\n   } */\n  \n  call(); // }\n}\n~~~"
        );
        let json = "~~~json\n{\n\"}\": [\n1,2\n]\n}\n~~~";
        let formatted = edit(json, "autoIndent", 0, 0, "2").unwrap();
        assert_eq!(
            formatted.text,
            "~~~json\n{\n  \"}\": [\n    1,2\n  ]\n}\n~~~"
        );
    }
    #[test]
    fn no_partial_result_on_ambiguous_or_unbalanced_input() {
        for input in [
            "~~~py\nif x:\n  return\n~~~",
            "~~~js\n{\n]\n~~~",
            "~~~rs\nfn x() {\n~~~",
            "~~~js\n    ~~~\n~~~",
            "~~~java\n\"\"\"\ntext\n\"\"\"\n~~~",
        ] {
            assert!(edit(input, "autoIndent", 0, 0, "").is_err(), "{input}");
        }
    }
}
