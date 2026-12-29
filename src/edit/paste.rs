//! Convert a bounded tree of clipboard elements. No CSS, document base URLs,
//! application metadata, or arbitrary HTML enters the stored Markdown.
use serde::Deserialize;

#[derive(Deserialize, Default)]
#[serde(default)]
struct Node {
    tag: String,
    value: String,
    children: Vec<Node>,
}

fn literal(text: &str) -> String {
    let mut out = String::new();
    let mut space = false;
    for c in text.chars() {
        if c.is_whitespace() {
            if !space {
                out.push(' ')
            }
            space = true;
        } else {
            if "\\*`_~[]<>".contains(c) {
                out.push('\\')
            }
            out.push(c);
            space = false;
        }
    }
    out
}

fn wrapper(text: &str, mark: &str) -> String {
    if text.trim().is_empty() {
        return text.to_owned();
    }
    let left = &text[..text.len() - text.trim_start().len()];
    let right = &text[text.trim_end().len()..];
    format!("{left}{mark}{}{mark}{right}", text.trim())
}
pub(super) fn code(source: &str, block: bool) -> String {
    let longest = source.split(|c| c != '`').map(str::len).max().unwrap_or(0);
    let mark = "`".repeat((longest + 1).max(if block { 3 } else { 1 }));
    if block {
        let body = source.strip_suffix('\n').unwrap_or(source);
        format!("{mark}\n{body}\n{mark}")
    } else {
        let pad = if source.starts_with('`')
            || source.ends_with('`')
            || source.starts_with(' ')
                && source.ends_with(' ')
                && !source.trim_matches(' ').is_empty()
        {
            " "
        } else {
            ""
        };
        format!("{mark}{pad}{source}{pad}{mark}")
    }
}
fn link(text: &str, target: &str) -> String {
    let dest = target.trim();
    let lower = dest.to_ascii_lowercase();
    if dest.is_empty()
        || dest.chars().any(char::is_control)
        || dest.starts_with("//")
        || dest.contains('\\')
        || (dest.contains(':')
            && !["http://", "https://", "mailto:"]
                .iter()
                .any(|prefix| lower.starts_with(prefix)))
    {
        return text.to_owned();
    }
    let safe = dest
        .replace(' ', "%20")
        .replace('<', "%3C")
        .replace('>', "%3E")
        .replace('(', "%28")
        .replace(')', "%29");
    format!("[{text}]({safe})")
}
fn table(rows: &[Node]) -> String {
    let width = rows.iter().map(|r| r.children.len()).max().unwrap_or(0);
    if width == 0 || width.saturating_mul(rows.len()) > 5000 {
        return String::new();
    }
    let mut lines = Vec::new();
    for (i, row) in rows.iter().enumerate() {
        let mut line = String::from("|");
        for col in 0..width {
            line.push(' ');
            if let Some(cell) = row.children.get(col) {
                let content = render(&cell.children);
                crate::grid::write_cell(
                    &mut line,
                    &content.split_whitespace().collect::<Vec<_>>().join(" "),
                );
            }
            line.push_str(" |");
        }
        lines.push(line);
        if i == 0 {
            let mut alignment = String::from("|");
            for col in 0..width {
                alignment.push_str(match row.children.get(col).map(|n| n.value.as_str()) {
                    Some("left") => " :--- |",
                    Some("right") => " ---: |",
                    Some("center") => " :---: |",
                    _ => " --- |",
                });
            }
            lines.push(alignment);
        }
    }
    lines.join("\n")
}

fn render(nodes: &[Node]) -> String {
    let mut out = String::new();
    for node in nodes {
        let tag = node.tag.as_str();
        let body = match tag {
            "table" | "ul" | "ol" | "script" | "style" | "iframe" | "object" | "svg"
            | "template" => String::new(),
            _ => render(&node.children),
        };
        let (block, text) = match tag {
            "#" => (false, literal(&node.value)),
            "br" => (false, "  \n".to_owned()),
            "strong" | "b" => (false, wrapper(&body, "**")),
            "em" | "i" => (false, wrapper(&body, "*")),
            "del" | "s" | "strike" => (false, wrapper(&body, "~~")),
            "a" => (false, link(&body, &node.value)),
            "code" => (false, code(&node.value, false)),
            "pre" => (true, code(&node.value, true)),
            "blockquote" => (
                true,
                body.trim()
                    .lines()
                    .map(|l| format!("> {l}"))
                    .collect::<Vec<_>>()
                    .join("\n"),
            ),
            "table" => (true, table(&node.children)),
            "hr" => (true, "---".to_owned()),
            "img" => (false, literal(&node.value)),
            "ul" | "ol" => {
                let mut list = Vec::new();
                let number = node.value.parse::<u32>().unwrap_or(1);
                for item in node.children.iter().filter(|n| n.tag == "li") {
                    let marker = if tag == "ol" {
                        format!("{}. ", number.saturating_add(list.len() as u32))
                    } else {
                        "- ".to_owned()
                    };
                    let body = render(&item.children);
                    let indent = " ".repeat(marker.len());
                    let mut lines = body.trim().lines();
                    let mut entry = marker + lines.next().unwrap_or("");
                    for line in lines {
                        if line.trim().is_empty() {
                            continue;
                        }
                        entry.push('\n');
                        entry.push_str(&indent);
                        entry.push_str(line);
                    }
                    list.push(entry);
                }
                (true, list.join("\n"))
            }
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => (
                true,
                format!(
                    "{} {}",
                    "#".repeat(usize::from(tag.as_bytes()[1] - b'0')),
                    body.trim()
                ),
            ),
            "p" | "div" | "section" | "article" => (true, body.trim().to_owned()),
            "script" | "style" | "iframe" | "object" | "svg" | "template" => continue,
            _ => (false, body),
        };
        if text.is_empty() {
            continue;
        }
        if block {
            if !out.trim().is_empty() && !out.ends_with("\n\n") {
                out.push_str("\n\n")
            }
            out.push_str(&text);
            out.push_str("\n\n");
        } else if text != " " || !out.ends_with([' ', '\n']) {
            out.push_str(&text);
        }
    }
    out
}

pub(super) fn markdown(tree: &str) -> Result<String, String> {
    if tree.len() > 2 * 1024 * 1024 {
        return Err("剪贴板内容过长".into());
    }
    let nodes: Vec<Node> = serde_json::from_str(tree).map_err(|_| "剪贴板结构无效")?;
    let text = render(&nodes);
    let text = text.trim();
    if text.is_empty() || text.len() > 2 * 1024 * 1024 {
        return Err("无可用的格式文本".into());
    }
    Ok(text.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn table_alignment_escape_and_ragged_cells() {
        let json = r##"[{"tag":"table","children":[
           {"tag":"tr","children":[{"tag":"th","value":"center","children":[{"tag":"#","value":"名称"}]},{"tag":"th","value":"right","children":[{"tag":"#","value":"单位"}]}]},
           {"tag":"tr","children":[{"tag":"td","children":[{"tag":"#","value":"A|B"}]}]}
        ]}]"##;
        let md = markdown(json).unwrap();
        assert_eq!(md, "| 名称 | 单位 |\n| :---: | ---: |\n| A\\|B |  |");
        assert!(
            crate::markup::render(&md, false)[0]
                .html
                .contains("<td style=\"text-align: center\">A|B</td>")
        );
    }
    #[test]
    fn headings_lists_links_and_quotes() {
        let tree = r##"[{"tag":"h2","children":[{"tag":"#","value":"示意"}]},
        {"tag":"ol","value":"2","children":[{"tag":"li","children":[{"tag":"b","children":[{"tag":"#","value":"图"}]}]},
        {"tag":"li","children":[{"tag":"a","value":"https://example.org/a b","children":[{"tag":"#","value":"标题"}]}]}]},
        {"tag":"blockquote","children":[{"tag":"#","value":"备注"}]}]"##;
        assert_eq!(
            markdown(tree).unwrap(),
            "## 示意\n\n2. **图**\n3. [标题](https://example.org/a%20b)\n\n> 备注"
        );
    }
    #[test]
    fn code_chooses_longer_fence_and_unsafe_links_stay_text() {
        assert_eq!(code("```\n", true), "````\n```\n````");
        assert_eq!(code("a`b", false), "``a`b``");
        assert_eq!(link("保留", "JavaScript:alert(1)"), "保留");
        assert_eq!(literal("*未加粗*"), r"\*未加粗\*");
        assert!(markdown(r#"[{"tag":"script","value":"doSomething()"}]"#).is_err());
    }
}
