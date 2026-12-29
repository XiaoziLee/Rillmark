//! SysML requirement records and directed, labeled traceability relations.
//! A document reference is always inert text, never a link or a file read.
use super::super::chart_label;
use super::{Card, Edge, Endpoint, Graph, Label, Result};

const TYPES: [&str; 7] = [
    "requirement",
    "functionalRequirement",
    "interfaceRequirement",
    "performanceRequirement",
    "physicalRequirement",
    "designConstraint",
    "element",
];
const RELATIONS: [&str; 7] = [
    "contains",
    "copies",
    "derives",
    "satisfies",
    "verifies",
    "refines",
    "traces",
];
fn value(raw: &str) -> Result<&str> {
    let s = raw.trim();
    let s = if let Some(s) = s.strip_prefix('"') {
        s.strip_suffix('"').ok_or("请补齐双引号")?
    } else {
        s
    };
    if s.trim().is_empty() || s.contains('"') {
        return Err("请检查名称、引号和属性值".into());
    }
    Ok(s)
}

struct Record<'a> {
    kind: &'static str,
    name: &'a str,
    fields: Vec<(&'static str, &'a str)>,
}
impl<'a> Record<'a> {
    fn new(text: &'a str) -> Result<Self> {
        let (kind, name) = text
            .trim()
            .split_once(char::is_whitespace)
            .ok_or("请填写类型和名称")?;
        let kind = *TYPES
            .iter()
            .find(|s| s.eq_ignore_ascii_case(kind))
            .ok_or("未识别的需求类型")?;
        Ok(Self {
            kind,
            name: value(name)?,
            fields: vec![],
        })
    }
    fn field(&mut self, text: &'a str) -> Result<()> {
        let (k, v) = text.split_once(':').ok_or("属性需要「名称: 值」")?;
        let v = value(v)?;
        let key = match (
            self.kind == "element",
            k.trim().to_ascii_lowercase().as_str(),
        ) {
            (true, "type") => "Type",
            (true, "docref") => "DocRef",
            (false, "id") => "ID",
            (false, "text") => "Text",
            (false, "risk") => {
                if !["low", "medium", "high"]
                    .iter()
                    .any(|s| s.eq_ignore_ascii_case(v))
                {
                    return Err("风险应为 Low、Medium 或 High".into());
                }
                "Risk"
            }
            (false, "verifymethod") => {
                if !["analysis", "inspection", "test", "demonstration"]
                    .iter()
                    .any(|s| s.eq_ignore_ascii_case(v))
                {
                    return Err("验证方法应为 Analysis、Inspection、Test 或 Demonstration".into());
                }
                "VerifyMethod"
            }
            _ => return Err("此类型不支持这个属性".into()),
        };
        if self.fields.iter().any(|(s, _)| *s == key) {
            return Err("属性重复".into());
        }
        self.fields.push((key, v));
        Ok(())
    }
    fn finish(self, graph: &mut Graph) -> Result<()> {
        let fields = self
            .fields
            .iter()
            .map(|(k, v)| chart_label(&format!("{k}: {v}"), 234))
            .collect::<Result<_>>()?;
        let tone = match self.kind {
            "element" => 0,
            "designConstraint" => 2,
            _ => 1,
        };
        graph.add_card(
            self.name,
            self.name,
            Card {
                kind: "requirement-node",
                tone,
                // Keep even the longest fixed stereotype with both guillemets.
                subtitle: chart_label(&format!("«{}»", self.kind), 288)?,
                fields,
            },
        )?;
        Ok(())
    }
}

fn link(graph: &mut Graph, raw: &str) -> Result<()> {
    let invalid = "请使用「来源 - 关系 -> 目标」或「目标 <- 关系 - 来源」";
    let parts = if let Some((from, to)) = raw.split_once("->") {
        let (source, rel) = from.rsplit_once('-').ok_or(invalid)?;
        (source, rel, to)
    } else if let Some((to, from)) = raw.split_once("<-") {
        let (rel, source) = from.split_once('-').ok_or(invalid)?;
        (source, rel, to)
    } else {
        return Err(invalid.into());
    };
    let lookup = |s: &str| -> Result<usize> {
        let key = value(s)?;
        graph
            .nodes
            .iter()
            .position(|n| n.id == key)
            .ok_or("请先声明关系两端的名称".into())
    };
    let from = lookup(parts.0)?;
    let to = lookup(parts.2)?;
    let rel = parts.1.trim().to_ascii_lowercase();
    if !RELATIONS.contains(&rel.as_str()) {
        return Err("未知的需求关系".into());
    }
    if graph.edges.len() >= 96 {
        return Err("需求图最多支持 96 条关系".into());
    }
    graph.edges.push(Edge {
        from,
        to,
        label: Label::new(&format!("«{rel}»"), 154)?,
        dashed: rel != "contains",
        thick: false,
        tip: Endpoint::basic(true),
        back: Endpoint::basic(false),
    });
    Ok(())
}
pub(super) fn render(lines: &[(usize, &str)]) -> Result<String> {
    let mut graph = Graph {
        vertical: true,
        ..Default::default()
    };
    let mut record: Option<Record> = None;
    let mut relations = vec![];
    for &(n, text) in lines {
        let err = |e: String| format!("第 {n} 行{e}");
        if text == "}" {
            record
                .take()
                .ok_or_else(|| format!("第 {n} 行多余的闭括号"))?
                .finish(&mut graph)
                .map_err(err)?;
        } else if let Some(current) = &mut record {
            current.field(text).map_err(err)?;
        } else if let Some(dir) = text.strip_prefix("direction ") {
            graph.direction(dir.trim()).map_err(err)?;
        } else if let Some(start) = text.strip_suffix('{') {
            record = Some(Record::new(start).map_err(err)?);
        } else {
            relations.push((n, text));
        }
    }
    if record.is_some() {
        return Err("请用 } 结束需求或元素".into());
    }
    for (n, text) in relations {
        link(&mut graph, text).map_err(|e| format!("第 {n} 行{e}"))?
    }
    if graph.nodes.is_empty() {
        return Err("请添加需求或元素".into());
    }
    graph.render_as("requirement", "需求图")
}

#[cfg(test)]
mod tests {
    use crate::diagrams::render;
    #[test]
    fn types_attributes_and_reverse_relations_are_checked() {
        for kind in &super::TYPES[..6] {
            let header = format!(
                "requirementDiagram\n{kind} req {{\nid: 1.0\ntext: 说明\nrisk: MEDIUM\nverifyMethod: test\n}}\nelement test {{\ntype: 测试\ndocRef: 说明书\n}}"
            );
            for relation in super::RELATIONS {
                let direct =
                    render("mermaid", &format!("{header}\ntest - {relation} -> req")).unwrap();
                let back =
                    render("mermaid", &format!("{header}\nreq <- {relation} - test")).unwrap();
                assert_eq!(direct, back);
                assert!(direct.contains(&format!(">«{kind}»</text>")));
                for token in [
                    "ID: 1.0",
                    "Text: 说明",
                    "VerifyMethod: test",
                    "DocRef: 说明书",
                    relation,
                ] {
                    assert!(direct.contains(token))
                }
            }
        }
    }
    #[test]
    fn no_unknown_references_or_active_text() {
        let chart = |s: &str| {
            render(
                "mermaid",
                &format!("requirementDiagram\nrequirement r {{\n{s}"),
            )
        };
        for raw in [
            "risk: critical\n}",
            "verifymethod: x\n}",
            "text: unclosed",
            "id: a\nid: b\n}",
            "}\nx - satisfies -> r",
            "}\nerro - x -> r",
            "}\nelement r {\n}",
            "type: service\n}",
        ] {
            assert!(chart(raw).is_err(), "{raw}");
        }
        let svg = chart("text: <image href='x'/>\n}").unwrap();
        assert!(svg.contains("&lt;image") && !svg.contains("<image"));
    }
}
