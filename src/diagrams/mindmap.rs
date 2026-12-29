//! Indentation determines parentage. Each branch owns a disjoint vertical
//! interval. Split the root's ordered children once to balance the two sides.
use super::{Label, Result, accent, chart_label, svg};
use std::fmt::Write;

#[derive(Clone, Copy, PartialEq)]
enum Shape {
    Plain,
    Box,
    Rounded,
    Circle,
    Hex,
    Cloud,
    Burst,
}

struct Node {
    label: Label,
    shape: Shape,
    children: Vec<usize>,
    w: i32,
    h: i32,
    span: i32,
    extent: i32,
}

fn node(item: &str) -> Result<Node> {
    if item.starts_with("::") || item.starts_with("click ") || item.starts_with("classDef ") {
        return Err("暂不支持图标、样式和交互指令".into());
    }
    let mut shape = Shape::Plain;
    let mut name = item;
    if let Some(start) = item.find(['[', '(', ')', '{'])
        && item[..start]
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-'))
    {
        let suffix = &item[start..];
        for (open, close, kind) in [
            ("((", "))", Shape::Circle),
            ("))", "((", Shape::Burst),
            ("{{", "}}", Shape::Hex),
            ("[", "]", Shape::Box),
            ("(", ")", Shape::Rounded),
            (")", "(", Shape::Cloud),
        ] {
            if let Some(body) = suffix.strip_prefix(open) {
                name = body.strip_suffix(close).ok_or("请补齐节点形状的定界符")?;
                shape = kind;
                break;
            }
        }
    }
    let label = chart_label(name, if shape == Shape::Circle { 128 } else { 184 })?;
    let mut w = (label.width + 34).max(70);
    let mut h = label.height + 24;
    match shape {
        Shape::Circle => {
            w = (((label.width + 20) as f64)
                .hypot((label.height + 20) as f64)
                .ceil() as i32)
                .max(88);
            h = w;
        }
        Shape::Hex => w += 24,
        Shape::Cloud | Shape::Burst => {
            w = (w * 3 / 2).max(104);
            h = (h * 3 / 2).max(74);
        }
        _ => {}
    }
    Ok(Node {
        label,
        shape,
        children: vec![],
        w,
        h,
        span: h,
        extent: w,
    })
}
fn parse(lines: &[(usize, &str)]) -> Result<Vec<Node>> {
    let mut nodes: Vec<Node> = Vec::new();
    let mut parents: Vec<(usize, usize)> = Vec::new();
    for &(n, line) in lines {
        if nodes.len() >= 96 {
            return Err("思维导图最多支持 96 个节点".into());
        }
        let item = line.trim_start();
        let indent = line[..line.len() - item.len()]
            .chars()
            .map(|c| if c == '\t' { 4 } else { 1 })
            .sum::<usize>();
        while parents.last().is_some_and(|&(depth, _)| depth >= indent) {
            parents.pop();
        }
        if parents.len() >= 24 {
            return Err(format!("第 {n} 行超过 24 层"));
        }
        let index = nodes.len();
        if let Some((_, parent)) = parents.last() {
            nodes[*parent].children.push(index);
        } else if index != 0 {
            return Err(format!("第 {n} 行出现第二个根节点，请缩进为子节点"));
        }
        let current = node(item).map_err(|e| format!("第 {n} 行{e}"))?;
        nodes.push(current);
        parents.push((indent, index));
    }
    if nodes.is_empty() {
        return Err("思维导图需要根节点".into());
    }
    Ok(nodes)
}

const GAP: i32 = 16;
const LINK: i32 = 47;
fn height(nodes: &[Node], ids: &[usize]) -> i32 {
    (ids.iter().map(|&i| nodes[i].span + GAP).sum::<i32>() - GAP).max(0)
}
fn extent(nodes: &[Node], ids: &[usize]) -> i32 {
    ids.iter()
        .map(|&i| nodes[i].extent + LINK)
        .max()
        .unwrap_or(0)
}
impl Node {
    fn draw(&self, out: &mut String, x: i32, y: i32, color: &str, root: bool) {
        let (w, h) = (self.w, self.h);
        let (a, b) = (x - w / 2, y - h / 2);
        let weight = if root { 650 } else { 500 };
        let tint = if root { ".22" } else { ".11" };
        write!(out,r#"<g class="mind-node" font-weight="{weight}"><g stroke="{color}" stroke-width="1.8" fill="{color}" fill-opacity="{tint}">"#).unwrap();
        match self.shape {
            Shape::Circle => write!(out, r#"<circle cx="{x}" cy="{y}" r="{}"/>"#, w / 2).unwrap(),
            Shape::Hex => write!(
                out,
                r#"<path d="M{a} {y}l14 -{}h{}l14 {}l-14 {}h-{}Z"/>"#,
                h / 2,
                w - 28,
                h / 2,
                h / 2,
                w - 28
            )
            .unwrap(),
            Shape::Cloud | Shape::Burst => {
                let cloud = self.shape == Shape::Cloud;
                let steps = if cloud { 12 } else { 24 };
                out.push_str(r#"<path d=""#);
                for i in 0..=steps {
                    let t = std::f64::consts::TAU * i as f64 / steps as f64;
                    let point = |angle: f64, r: f64| {
                        (
                            x as f64 + r * w as f64 * angle.cos() / 2.,
                            y as f64 + r * h as f64 * angle.sin() / 2.,
                        )
                    };
                    let (px, py) = point(
                        t,
                        if cloud && i % 6 != 0 {
                            0.93
                        } else if i % 2 == 0 {
                            1.0
                        } else {
                            0.84
                        },
                    );
                    if i == 0 {
                        write!(out, "M{px:.1} {py:.1}").unwrap();
                    } else if cloud {
                        let (tx, ty) = point(t - std::f64::consts::PI / steps as f64, 1.11);
                        write!(out, "Q{tx:.1} {ty:.1} {px:.1} {py:.1}").unwrap();
                    } else {
                        write!(out, "L{px:.1} {py:.1}").unwrap();
                    }
                }
                out.push_str(r#"Z"/>"#);
            }
            shape => {
                let radius = match shape {
                    Shape::Rounded => 17,
                    Shape::Box => 1,
                    _ => 8,
                };
                write!(
                    out,
                    r#"<rect x="{a}" y="{b}" width="{w}" height="{h}" rx="{radius}"/>"#
                )
                .unwrap();
            }
        }
        out.push_str("</g>");
        self.label.draw(out, x, y);
        out.push_str("</g>");
    }
}
fn branch(
    out: &mut String,
    nodes: &[Node],
    index: usize,
    (x, y): (i32, i32),
    dir: i32,
    color: &str,
) {
    let current = &nodes[index];
    let edge = x + dir * LINK;
    let center = edge + dir * (current.w / 2);
    current.draw(out, center, y, color, false);
    let mut top = y - height(nodes, &current.children) / 2;
    for &id in &current.children {
        let cy = top + nodes[id].span / 2;
        connect(out, edge + dir * current.w, y, cy, dir, color);
        branch(out, nodes, id, (edge + dir * current.w, cy), dir, color);
        top += nodes[id].span + GAP;
    }
}
fn connect(out: &mut String, x: i32, y: i32, cy: i32, dir: i32, color: &str) {
    let mid = x + dir * LINK / 2;
    let end = x + dir * LINK;
    write!(out,r#"<path class="mind-link" fill="none" stroke="{color}" stroke-width="2.2" d="M{x} {y}C{mid} {y} {mid} {cy} {end} {cy}"/>"#).unwrap();
}
pub(super) fn render(lines: &[(usize, &str)]) -> Result<String> {
    let mut nodes = parse(lines)?;
    for i in (1..nodes.len()).rev() {
        nodes[i].span = nodes[i].h.max(height(&nodes, &nodes[i].children));
        nodes[i].extent = nodes[i].w + extent(&nodes, &nodes[i].children);
    }
    let root = &nodes[0];
    let ids = &root.children;
    let split = (1..ids.len())
        .min_by_key(|&i| height(&nodes, &ids[..i]).max(height(&nodes, &ids[i..])))
        .unwrap_or(ids.len());
    let (right, left) = ids.split_at(split);
    let width = extent(&nodes, left) + root.w + extent(&nodes, right) + 36;
    let h = height(&nodes, left).max(height(&nodes, right)).max(root.h) + 36;
    let x = 18 + extent(&nodes, left) + root.w / 2;
    let mut out = String::new();
    root.draw(&mut out, x, h / 2, accent(0), true);
    for (side, dir, first) in [(right, 1, 1), (left, -1, split + 1)] {
        let edge = x + dir * root.w / 2;
        let mut top = (h - height(&nodes, side)) / 2;
        for (j, &index) in side.iter().enumerate() {
            let cy = top + nodes[index].span / 2;
            let color = accent(j + first);
            connect(&mut out, edge, h / 2, cy, dir, color);
            branch(&mut out, &nodes, index, (edge, cy), dir, color);
            top += nodes[index].span + GAP;
        }
    }
    svg(width, h, "mindmap", "思维导图", &out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hierarchy_uses_nearest_less_indented_parent_and_preserves_duplicates() {
        let nodes = parse(&[
            (1, "  根"),
            (2, "    甲"),
            (3, "      子"),
            (4, "     子"),
            (5, "    乙"),
        ])
        .unwrap();
        assert_eq!(nodes[0].children, [1, 4]);
        assert_eq!(nodes[1].children, [2, 3]);
        let source = "%% 忽略\nmindmap\n  root((知识))\n    a[一]\n     b(二)\n     c{{三}}\n    d)四(\n     e))五((\n    六";
        let image = crate::diagrams::render("mermaid", source).unwrap();
        assert_eq!(image.matches("mind-node").count(), 7);
        assert_eq!(image.matches("mind-link").count(), 6);
        assert_eq!(image.matches("<circle").count(), 1);
        for label in ["知识", "一", "二", "三", "四", "五", "六"] {
            assert!(image.contains(&format!(">{label}<")))
        }
    }
    #[test]
    fn keep_labels_inert_and_limit_depth_and_nodes() {
        for raw in [
            "mindmap",
            "mindmap\nr\nx",
            "mindmap\nr\n  a((标签)",
            "mindmap\nr\n  ::icon(x)",
            "mindmap\nr\n  a[]",
        ] {
            assert!(crate::diagrams::render("mermaid", raw).is_err(), "{raw}");
        }
        let deep = (0..25)
            .map(|i| format!("\n{}x", " ".repeat(i)))
            .collect::<String>();
        for extra in [deep, "\nr".to_owned() + &"\n x".repeat(96)] {
            assert!(crate::diagrams::render("mermaid", &format!("mindmap{extra}")).is_err());
        }
        let image = crate::diagrams::render(
            "mermaid",
            "mindmap\nr\n\ta[</text><image href='https://a'/>]",
        )
        .unwrap();
        assert!(!image.contains("<image") && image.contains("&lt;image"));
    }
}
