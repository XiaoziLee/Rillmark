//! C4 aliases are separate from their labels and role/technology text.
//! One-level boundaries use the same disjoint lanes as grouped flowcharts.
use super::super::{chart_label, csv_fields};
use super::{Card, Edge, Endpoint, Graph, Group, Result};

fn alias(s: &str) -> Result<()> {
    if s.is_empty()
        || s.len() > 96
        || s.chars()
            .any(|c| !c.is_alphanumeric() && !matches!(c, '_' | '-' | '.'))
    {
        return Err("请使用有效的 C4 标识符".into());
    }
    Ok(())
}
fn role(graph: &mut Graph, kind: &str, parts: &[String]) -> Result<()> {
    let base = kind.strip_suffix("_Ext").unwrap_or(kind);
    let tech = match base {
        "Person" | "System" | "SystemDb" | "SystemQueue" => false,
        "Container" | "ContainerDb" | "ContainerQueue" | "Component" | "ComponentDb"
        | "ComponentQueue" => true,
        _ => return Err("暂不支持这种 C4 声明或样式".into()),
    };
    if parts.len() < 2 || parts.len() > 3 + usize::from(tech) {
        return Err("请核对 C4 条目的名称、技术和说明".into());
    }
    let key = &parts[0];
    alias(key)?;
    if graph.groups.iter().any(|g| g.key == *key) {
        return Err("该标识符已用于边界".into());
    }
    let subtitle = if tech && parts.get(2).is_some_and(|s| !s.is_empty()) {
        format!("[{kind}: {}]", parts[2])
    } else {
        format!("[{kind}]")
    };
    let fields = parts
        .get(2 + usize::from(tech))
        .filter(|s| !s.is_empty())
        .map(|s| chart_label(s, 224))
        .transpose()?
        .into_iter()
        .collect();
    let tone = if base != kind {
        7
    } else if base == "Person" {
        0
    } else if base.ends_with("Db") {
        3
    } else if base.ends_with("Queue") {
        2
    } else {
        1
    };
    let index = graph.add_card(
        key,
        &parts[1],
        Card {
            kind: "c4-node",
            tone,
            subtitle: chart_label(&subtitle, 234)?,
            fields,
        },
    )?;
    if let Some(i) = graph.current {
        graph.groups[i].members.push(index)
    }
    Ok(())
}
fn boundary(graph: &mut Graph, kind: &str, args: &[String]) -> Result<()> {
    if graph.current.is_some() {
        return Err("当前仅支持单层 C4 边界".into());
    }
    let limit = match kind {
        "System_Boundary" | "Enterprise_Boundary" | "Container_Boundary" => 2,
        "Boundary" => 3,
        "Deployment_Node" | "Node" => 4,
        _ => return Err("不支持该 C4 边界类型".into()),
    };
    if args.len() < 2 || args.len() > limit || args[1].is_empty() {
        return Err("请核对边界名称与参数".into());
    }
    let key = &args[0];
    alias(key)?;
    if graph.nodes.iter().any(|n| n.id == *key) || graph.groups.iter().any(|g| g.key == *key) {
        return Err("C4 边界标识符重复".into());
    }
    let title = args[1..].join(" · ");
    graph.current = Some(graph.groups.len());
    graph.groups.push(Group {
        key: key.clone(),
        title: chart_label(&title, 240)?,
        members: vec![],
    });
    Ok(())
}
fn relation(graph: &mut Graph, kind: &str, parts: &[String], dynamic: bool) -> Result<()> {
    let fields = if kind == "RelIndex" {
        parts.get(1..).ok_or("关系编号后需要指定来源和去向")?
    } else {
        parts
    };
    if !(3..=5).contains(&fields.len()) || fields[2].is_empty() {
        return Err("关系需要起点、终点和说明".into());
    }
    let lookup = |s: &str| {
        graph
            .nodes
            .iter()
            .position(|n| n.id == s)
            .ok_or("关系中存在未声明的标识符")
    };
    let (mut from, mut to) = (lookup(&fields[0])?, lookup(&fields[1])?);
    if kind == "Rel_Back" {
        std::mem::swap(&mut from, &mut to)
    }
    let mut caption = if dynamic {
        format!("{}. {}", graph.edges.len() + 1, fields[2])
    } else {
        fields[2].clone()
    };
    if let Some(tech) = fields.get(3).filter(|s| !s.is_empty()) {
        caption.push_str(&format!("\\n[{tech}]"))
    }
    if let Some(desc) = fields.get(4) {
        caption.push_str(&format!("\\n{desc}"))
    }
    if graph.edges.len() >= 96 {
        return Err("C4 图最多支持 96 条关系".into());
    }
    graph.edges.push(Edge {
        from,
        to,
        label: chart_label(&caption, 158)?,
        dashed: true,
        thick: false,
        tip: Endpoint::basic(true),
        back: Endpoint::basic(kind == "BiRel"),
    });
    Ok(())
}
pub(super) fn render(lines: &[(usize, &str)], family: &str) -> Result<String> {
    let mut graph = Graph::default();
    let mut relations = vec![];
    for &(line, text) in lines {
        let err = |s: String| format!("第 {line} 行{s}");
        if let Some(title) = text.strip_prefix("title ") {
            if graph.title.is_some() {
                return Err(err("标题重复".into()));
            }
            graph.title = Some(chart_label(title, 510).map_err(err)?);
            continue;
        }
        if text == "}" {
            let current = graph
                .current
                .take()
                .ok_or_else(|| err("多余的闭括号".into()))?;
            if graph.groups[current].members.is_empty() {
                return Err(err("边界内没有节点".into()));
            }
            continue;
        }
        let group = text.strip_suffix('{');
        let Some((kind, body)) = group
            .unwrap_or(text)
            .trim_end()
            .strip_suffix(')')
            .and_then(|s| s.split_once('('))
        else {
            return Err(err("请核对声明的圆括号".into()));
        };
        let kind = kind.trim();
        let args = csv_fields(body).map_err(err)?;
        if args.iter().any(|s| s.starts_with('$') && s.contains('=')) {
            return Err(err("不支持命名样式、链接或配置".into()));
        }
        if group.is_some() {
            boundary(&mut graph, kind, &args).map_err(err)?;
        } else if matches!(
            kind,
            "Rel"
                | "BiRel"
                | "RelIndex"
                | "Rel_Back"
                | "Rel_U"
                | "Rel_D"
                | "Rel_L"
                | "Rel_R"
                | "Rel_Up"
                | "Rel_Down"
                | "Rel_Left"
                | "Rel_Right"
        ) {
            relations.push((line, kind, args));
        } else {
            role(&mut graph, kind, &args).map_err(err)?;
        }
    }
    if graph.current.is_some() {
        return Err("请用 } 结束 C4 边界".into());
    }
    if graph.nodes.is_empty() {
        return Err("请声明 C4 参与者、系统、容器或组件".into());
    }
    for (line, kind, args) in relations {
        relation(&mut graph, kind, &args, family == "C4Dynamic")
            .map_err(|e| format!("第 {line} 行{e}"))?
    }
    graph.render_as("c4", family)
}

#[cfg(test)]
mod tests {
    use crate::diagrams::render;
    #[test]
    fn actor_types_technology_and_indexed_relationships() {
        for name in [
            "C4Context",
            "C4Container",
            "C4Component",
            "C4Deployment",
            "C4Dynamic",
        ] {
            let body = format!(
                "{name}\nPerson_Ext(a,访客)\nNode(n,应用主机,Linux) {{\nComponent(b,服务,Rust,校验)\nContainerDb(db,数据库,SQLite)\n}}\nBiRel(a,b,请求,HTTPS)\nRel(b,db,写入)"
            );
            let svg = render("mermaid", &body).unwrap();
            assert_eq!(svg.matches("c4-node").count(), 3);
            assert_eq!(svg.matches("diagram-arrow").count(), 3);
            for s in [
                "[Person_Ext]",
                "[Component: Rust]",
                "[ContainerDb: SQLite]",
                "[HTTPS]",
            ] {
                assert!(svg.contains(s))
            }
            assert_eq!(svg.contains("2. 写入"), name == "C4Dynamic");
        }
    }
    #[test]
    fn invalid_boundary_alias_and_commands_do_not_partially_render() {
        let draw = |s: &str| render("mermaid", &format!("C4Context\nPerson(a,甲)\n{s}"));
        for bad in [
            "System(a,乙)",
            "Rel(a,b,访问)",
            "Boundary(b,外层) {\n}",
            "Boundary(b,外层) {\nPerson(c,丙)",
            "Boundary(b,外层) {\nBoundary(c,内层) {",
            "System(b,服务,$link=\"x\")",
            "UpdateLayoutConfig(x)",
            "}",
        ] {
            assert!(draw(bad).is_err(), "{bad}")
        }
        let svg = draw("System(b,\"<image href='x'/>\")").unwrap();
        assert!(svg.contains("&lt;image") && !svg.contains("<image"));
    }
}
