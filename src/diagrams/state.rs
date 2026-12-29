//! A flat state machine shares the flowchart router. The two [*] tokens
//! are distinct pseudo-states, never the same ordinary node.
use super::{Edge, Endpoint, Graph, Label, Result, Shape, id};

fn identifier(raw: &str) -> Result<&str> {
    let (name, tail) = id(raw)?;
    if !tail.is_empty() {
        return Err("状态名请使用单个标识符".into());
    }
    Ok(name)
}

fn endpoint(graph: &mut Graph, raw: &str, source: bool) -> Result<usize> {
    if raw == "[*]" {
        let (key, shape) = if source {
            ("@initial", Shape::Initial)
        } else {
            ("@final", Shape::Final)
        };
        return graph.add(key, Some(("", shape)));
    }
    let key = identifier(raw)?;
    if let Some(index) = graph.nodes.iter().position(|node| node.id == key) {
        return Ok(index);
    }
    graph.add(key, Some((key, Shape::Round)))
}

fn statement(graph: &mut Graph, text: &str) -> Result<()> {
    if let Some(direction) = text.strip_prefix("direction ") {
        graph.direction(direction.trim())?;
        return Ok(());
    }
    if let Some(rest) = text.strip_prefix("state ") {
        if let Some(quoted) = rest.trim_start().strip_prefix('"') {
            let (name, tail) = quoted.split_once('"').ok_or("状态描述缺少右引号")?;
            let key = identifier(
                tail.trim()
                    .strip_prefix("as ")
                    .ok_or("带引号的状态描述缺少 as 标识符")?
                    .trim(),
            )?;
            if name.trim().is_empty() {
                return Err("状态描述不能为空".into());
            }
            graph.add(key, Some((name, Shape::Round)))?;
            return Ok(());
        }
        let (key, tail) = id(rest.trim())?;
        match tail {
            "" => {
                endpoint(graph, key, true)?;
            }
            "<<choice>>" => {
                let at = graph.add(key, Some(("", Shape::Diamond)))?;
                graph.nodes[at].width = 40;
                graph.nodes[at].height = 40;
            }
            _ => return Err("暂不支持这种复合状态或状态类型".into()),
        }
        return Ok(());
    }
    let (command, caption) = match text.split_once(':') {
        Some((left, right)) if !right.trim().is_empty() => (left.trim(), Some(right.trim())),
        Some(_) => return Err("冒号后缺少说明文字".into()),
        None => (text, None),
    };
    if let Some((left, right)) = command.split_once("-->") {
        let from = endpoint(graph, left.trim(), true)?;
        let to = endpoint(graph, right.trim(), false)?;
        if graph.edges.len() >= 180 {
            return Err("状态转换过多".into());
        }
        graph.edges.push(Edge {
            from,
            to,
            label: Label::new(caption.unwrap_or(""), 128)?,
            dashed: false,
            thick: false,
            tip: Endpoint::basic(true),
            back: Endpoint::basic(false),
        });
    } else if let Some(label) = caption {
        graph.add(identifier(command)?, Some((label, Shape::Round)))?;
    } else if command == "[*]" {
        return Err("初态或终态需要连接箭头".into());
    } else {
        endpoint(graph, command, true)?;
    }
    Ok(())
}
pub(super) fn render(lines: &[(usize, &str)]) -> Result<String> {
    let mut graph = Graph {
        vertical: true,
        ..Default::default()
    };
    for &(line, text) in lines {
        statement(&mut graph, text).map_err(|e| format!("第 {line} 行 · {e}"))?;
    }
    if graph.nodes.is_empty() {
        return Err("状态图中缺少状态".into());
    }
    graph.render_as("state", "状态图")
}

#[cfg(test)]
mod tests {
    use crate::diagrams::render;
    #[test]
    fn aliases_loops_and_endpoints_are_distinct() {
        let text = "stateDiagram-v2\n[*] --> Waiting\nWaiting --> Running: 启动\nRunning --> Waiting: 取消\nRunning --> [*]: 完成\nstate \"等候中\" as Waiting\nRunning : 执行中";
        let out = render("mermaid", text).unwrap();
        assert!(out.contains("diagram-state"));
        assert_eq!(out.matches("diagram-node").count(), 4);
        assert_eq!(out.matches("diagram-arrow").count(), 4);
        assert_eq!(out.matches("diagram-caption").count(), 3);
        assert_eq!(out.matches("state-initial").count(), 1);
        assert_eq!(out.matches("state-final").count(), 1);
        assert!(out.contains("等候中") && out.contains("执行中") && !out.contains("Waiting"));
    }
    #[test]
    fn choice_and_inert_text_only() {
        let text = "stateDiagram\ndirection LR\nstate check <<choice>>\n[*]-->check\ncheck-->done : <script>run()</script>\ncheck --> [*]";
        let out = render("mermaid", text).unwrap();
        assert!(
            out.contains("diagram-node decision")
                && out.contains("&lt;script&gt;")
                && !out.contains("<script")
        );
        for bad in [
            "[*]",
            "A -->",
            "A <-- B",
            "A --> B --> C",
            "direction BAD",
            "state A {",
            "click A \"file:///a\"",
            "state \"bad as id",
        ] {
            assert!(
                render("mermaid", &format!("stateDiagram\n{bad}")).is_err(),
                "{bad}"
            );
        }
    }
    #[test]
    fn parallel_transitions_have_separate_caption_centres() {
        let out = render("mermaid", "stateDiagram\nA --> B: 通过\nA --> B: 跳过").unwrap();
        let labels = out
            .split("diagram-caption")
            .skip(1)
            .map(|caption| caption.split_once("<text").unwrap().0)
            .collect::<Vec<_>>();
        assert_eq!(labels.len(), 2);
        assert_ne!(labels[0], labels[1]);
    }
}
