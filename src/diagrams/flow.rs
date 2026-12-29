use super::{Label, Result, arrow, svg};
use std::fmt::Write;

#[path = "class.rs"]
mod class;
use class::Endpoint;
#[path = "c4.rs"]
mod c4;
#[path = "card.rs"]
mod card;
pub(super) fn architecture(lines: &[(usize, &str)], kind: &str) -> Result<String> {
    c4::render(lines, kind)
}
#[path = "requirement.rs"]
mod requirement;
pub(super) fn requirements(lines: &[(usize, &str)]) -> Result<String> {
    requirement::render(lines)
}

#[derive(Debug)]
struct Card {
    kind: &'static str,
    tone: usize,
    subtitle: Label,
    fields: Vec<Label>,
}
pub(super) fn classes(lines: &[(usize, &str)]) -> Result<String> {
    class::render(lines)
}

#[path = "state.rs"]
mod state;
pub(super) fn state(lines: &[(usize, &str)]) -> Result<String> {
    state::render(lines)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Shape {
    Box,
    Round,
    Capsule,
    Circle,
    Diamond,
    Hexagon,
    Subprocess,
    Storage,
    Input,
    Initial,
    Final,
}

#[derive(Debug)]
struct Node {
    id: String,
    label: Label,
    details: Option<Box<class::Details>>,
    card: Option<Box<Card>>,
    shape: Shape,
    width: i32,
    height: i32,
    rank: usize,
    u: i32,
    v: i32,
}
impl Node {
    fn new(id: &str, name: &str, shape: Shape) -> Result<Self> {
        let label = Label::new(name, 170)?;
        let width = (label.width + 38).max(92);
        let height = (label.height + 25).max(46);
        let (width, height) = match shape {
            Shape::Diamond => (
                (label.width * 2 + 46).max(120),
                (label.height * 2 + 46).max(84),
            ),
            Shape::Circle => {
                let d = (label.width + label.height + 16).max(68);
                (d, d)
            }
            Shape::Storage => (width, height + 18),
            Shape::Initial => (20, 20),
            Shape::Final => (28, 28),
            Shape::Input | Shape::Hexagon | Shape::Subprocess => (width + 20, height),
            _ => (width, height),
        };
        Ok(Self {
            id: id.to_owned(),
            label,
            details: None,
            card: None,
            shape,
            width: width + width % 2,
            height: height + height % 2,
            rank: 0,
            u: 0,
            v: 0,
        })
    }
    fn size(&self, vertical: bool) -> (i32, i32) {
        if vertical {
            (self.width, self.height)
        } else {
            (self.height, self.width)
        }
    }
}

#[derive(Debug)]
struct Edge {
    from: usize,
    to: usize,
    label: Label,
    dashed: bool,
    thick: bool,
    tip: Endpoint,
    back: Endpoint,
}

#[derive(Default)]
struct Graph {
    curve: super::options::Curve,
    title: Option<Label>,
    nodes: Vec<Node>,
    edges: Vec<Edge>,
    vertical: bool,
    reverse: bool,
    groups: Vec<Group>,
    current: Option<usize>,
}

struct Group {
    key: String,
    title: Label,
    members: Vec<usize>,
}

fn id(input: &str) -> Result<(&str, &str)> {
    let mut end = 0;
    for (i, c) in input.char_indices() {
        if !(c.is_alphanumeric()
            || c == '_'
            || c == '.'
            || c == '-' && !input[i..].starts_with("--") && !input[i..].starts_with("-."))
        {
            break;
        }
        end = i + c.len_utf8();
    }
    if end == 0 || end > 96 {
        return Err("节点名称无效".into());
    }
    Ok((&input[..end], input[end..].trim_start()))
}

impl Graph {
    fn direction(&mut self, dir: &str) -> Result<()> {
        self.vertical = matches!(dir, "TB" | "TD" | "BT");
        self.reverse = matches!(dir, "BT" | "RL");
        if !self.vertical && !matches!(dir, "LR" | "RL") {
            return Err("图表方向应为 TD、TB、BT、LR 或 RL".into());
        }
        Ok(())
    }
    fn add(&mut self, key: &str, name: Option<(&str, Shape)>) -> Result<usize> {
        let found = self.nodes.iter().position(|n| n.id == key);
        if let Some(i) = found {
            if let Some((label, shape)) = name {
                self.nodes[i] = Node::new(key, label, shape)?;
            }
            return Ok(i);
        }
        if self.nodes.len() >= 96 {
            return Err("图表最多支持 96 个节点".into());
        }
        let (label, shape) = name.unwrap_or((key, Shape::Box));
        self.nodes.push(Node::new(key, label, shape)?);
        Ok(self.nodes.len() - 1)
    }
    fn node<'a>(&mut self, input: &'a str) -> Result<(usize, &'a str)> {
        let (key, rest) = id(input)?;
        let options = [
            ("([", "])", Shape::Capsule),
            ("((", "))", Shape::Circle),
            ("[[", "]]", Shape::Subprocess),
            ("[(", ")]", Shape::Storage),
            ("[/", "/]", Shape::Input),
            ("{{", "}}", Shape::Hexagon),
            ("[", "]", Shape::Box),
            ("(", ")", Shape::Round),
            ("{", "}", Shape::Diamond),
        ];
        for (open, close, shape) in options {
            let Some(body) = rest.strip_prefix(open) else {
                continue;
            };
            let quoted = body.starts_with('"');
            let token = if quoted {
                format!("\"{close}")
            } else {
                close.to_owned()
            };
            let end = body.find(&token).ok_or("节点缺少闭合标记")?;
            let name = body.get(usize::from(quoted)..end).ok_or("节点文字错误")?;
            return Ok((
                self.add(key, Some((name, shape)))?,
                body[end + token.len()..].trim_start(),
            ));
        }
        Ok((self.add(key, None)?, rest))
    }
    fn nodes<'a>(&mut self, mut text: &'a str) -> Result<(Vec<usize>, &'a str)> {
        let mut ids = Vec::new();
        loop {
            let (node, rest) = self.node(text)?;
            if let Some(group) = self.current
                && !self.groups.iter().any(|item| item.members.contains(&node))
            {
                self.groups[group].members.push(node);
            }
            ids.push(node);
            let Some(next) = rest.strip_prefix('&') else {
                return Ok((ids, rest));
            };
            text = next.trim_start()
        }
    }
    fn statement(&mut self, text: &str) -> Result<()> {
        if let Some(spec) = text.strip_prefix("subgraph ") {
            if self.current.is_some() {
                return Err("暂不支持嵌套子图".into());
            }
            if self.groups.len() >= 24 {
                return Err("子图数量超过 24 个".into());
            }
            let (key, caption) = if let Some((key, label)) = spec.split_once('[') {
                (
                    key.trim(),
                    label.trim().strip_suffix(']').ok_or("子图标题缺少右括号")?,
                )
            } else {
                (spec.trim(), spec.trim())
            };
            if key.is_empty()
                || caption.trim().is_empty()
                || self.groups.iter().any(|item| item.key == key)
            {
                return Err("子图名称重复或为空".into());
            }
            self.current = Some(self.groups.len());
            self.groups.push(Group {
                key: key.to_owned(),
                title: Label::new(caption, 208)?,
                members: Vec::new(),
            });
            return Ok(());
        }
        if text == "end" {
            let at = self.current.take().ok_or("end 缺少对应的子图")?;
            if self.groups[at].members.is_empty() {
                return Err("子图中缺少节点".into());
            }
            return Ok(());
        }
        if self.current.is_some()
            && let Some(dir) = text.strip_prefix("direction ")
        {
            if matches!(
                (self.vertical, self.reverse, dir.trim()),
                (true, false, "TD" | "TB")
                    | (true, true, "BT")
                    | (false, false, "LR")
                    | (false, true, "RL")
            ) {
                return Ok(());
            }
            return Err("当前子图只支持与主图相同的方向".into());
        }
        let (mut source, mut line) = self.nodes(text)?;
        while !line.is_empty() {
            let (link, caption, rest) = link(line)?;
            let (dest, tail) = self.nodes(rest)?;
            let label = Label::new(caption, 128)?;
            for &from in &source {
                for &to in &dest {
                    if self.edges.len() >= 180 {
                        return Err("连线过多".into());
                    }
                    self.edges.push(Edge {
                        from,
                        to,
                        label: label.clone(),
                        dashed: link.contains('.'),
                        thick: link.contains('='),
                        tip: Endpoint::basic(link.ends_with('>')),
                        back: Endpoint::basic(link.starts_with('<')),
                    });
                }
            }
            source = dest;
            line = tail;
        }
        Ok(())
    }
}

fn link(line: &str) -> Result<(&str, &str, &str)> {
    for token in ["<-->", "-.->", "==>", "-->", "---", "-.-", "==="] {
        if let Some(tail) = line.strip_prefix(token) {
            let tail = tail.trim_start();
            if let Some(caption) = tail.strip_prefix('|') {
                let (label, rest) = caption.split_once('|').ok_or("连线说明缺少竖线")?;
                return Ok((token, label, rest.trim_start()));
            }
            return Ok((token, "", tail));
        }
    }
    for (prefix, suffix, token) in [
        ("--", "-->", "-->"),
        ("-.", " .->", "-.->"),
        ("==", "==>", "==>"),
    ] {
        if let Some(tail) = line.strip_prefix(prefix)
            && let Some((label, rest)) = tail.split_once(suffix)
        {
            return Ok((token, label, rest.trim_start()));
        }
    }
    Err("连线或语法暂不支持".into())
}

pub(super) fn mermaid(lines: &[(usize, &str)], curve: super::options::Curve) -> Result<String> {
    let mut graph = Graph {
        curve,
        ..Graph::default()
    };
    let mut header = true;
    for &(n, line) in lines {
        let mut quote = false;
        let mut depth = 0;
        let mut start = 0;
        for (pos, ch) in line.char_indices().chain([(line.len(), ';')]) {
            if ch == '"' {
                quote = !quote;
                continue;
            }
            if quote {
                continue;
            }
            match ch {
                '[' | '{' | '(' => depth += 1,
                ']' | '}' | ')' => depth -= 1,
                ';' if depth == 0 => {
                    let statement = line[start..pos].trim();
                    start = pos + 1;
                    if statement.is_empty() {
                        continue;
                    }
                    if header {
                        let dir = statement
                            .split_once(char::is_whitespace)
                            .map(|(_, s)| s.trim())
                            .unwrap_or_default();
                        graph.direction(dir)?;
                        header = false;
                    } else {
                        graph
                            .statement(statement)
                            .map_err(|e| format!("第 {n} 行 · {e}"))?;
                    }
                }
                _ => (),
            }
        }
        if depth != 0 || quote {
            return Err(format!("第 {n} 行括号或引号不匹配"));
        }
    }
    if graph.current.is_some() {
        return Err("子图缺少 end".into());
    }
    if graph
        .groups
        .iter()
        .any(|group| graph.nodes.iter().any(|n| n.id == group.key))
    {
        return Err("请将连线接到子图内的具体节点".into());
    }
    graph.render()
}

// Longest-path ranks preserve diamonds and joins. When a cycle remains,
// break it at the earliest node with the fewest unplaced predecessors;
// its returning edges are routed in outer lanes instead of crossing nodes.
impl Graph {
    fn layers(&mut self) -> Vec<Vec<usize>> {
        let mut remaining = vec![0usize; self.nodes.len()];
        let mut placed = vec![false; self.nodes.len()];
        for edge in &self.edges {
            if edge.from != edge.to {
                remaining[edge.to] += 1
            }
        }
        let mut layers: Vec<Vec<usize>> = Vec::new();
        for _ in 0..self.nodes.len() {
            let at = (0..self.nodes.len())
                .filter(|&i| !placed[i])
                .min_by_key(|&i| remaining[i])
                .unwrap();
            placed[at] = true;
            let rank = self.nodes[at].rank;
            while layers.len() <= rank {
                layers.push(Vec::new())
            }
            layers[rank].push(at);
            for edge in self.edges.iter().filter(|e| e.from == at) {
                if !placed[edge.to] {
                    remaining[edge.to] -= 1;
                    self.nodes[edge.to].rank = self.nodes[edge.to].rank.max(rank + 1);
                }
            }
        }
        // Put successors of neighboring parents next to each other.
        let mut order = vec![0; self.nodes.len()];
        for (rank, layer) in layers.iter_mut().enumerate() {
            layer.sort_by_key(|&node| {
                let mut sum = 0;
                let mut count = 0;
                for edge in self
                    .edges
                    .iter()
                    .filter(|edge| edge.to == node && self.nodes[edge.from].rank < rank)
                {
                    sum += order[edge.from];
                    count += 1;
                }
                sum / count.max(1)
            });
            for (i, &at) in layer.iter().enumerate() {
                order[at] = i * 1000 / layer.len()
            }
        }
        layers
    }
    fn render(self) -> Result<String> {
        self.render_as("flow", "流程图")
    }
    fn render_as(mut self, kind: &str, caption: &str) -> Result<String> {
        if self.nodes.is_empty() {
            return Err("还没有流程节点".into());
        }
        let layers = self.layers();
        let vertical = self.vertical;
        let label_span = |label: &Label| if vertical { label.width } else { label.height };
        let side_gap = self
            .edges
            .iter()
            .map(|e| label_span(&e.label))
            .max()
            .unwrap_or(0)
            .max(36);
        let spread = |layer: &[usize]| {
            layer
                .iter()
                .map(|&i| self.nodes[i].size(vertical).0)
                .sum::<i32>()
                + (layer.len() as i32 - 1) * side_gap
        };
        let cross = layers.iter().map(|layer| spread(layer)).max().unwrap();
        let grouped = !self.groups.is_empty();
        let margin = if grouped {
            self.groups.iter().map(|g| g.title.height).max().unwrap() + 44
        } else {
            28
        };
        let mut along = margin;
        let mut bands = Vec::new();
        for layer in &layers {
            let mut thickness = layer
                .iter()
                .map(|&i| self.nodes[i].size(vertical).1)
                .max()
                .unwrap();
            if !vertical {
                for group in &self.groups {
                    if group.members.iter().any(|node| layer.contains(node)) {
                        thickness = thickness.max(group.title.width + 12)
                    }
                }
            }
            let total = layer
                .iter()
                .map(|&i| self.nodes[i].size(vertical).0)
                .sum::<i32>()
                + (layer.len() as i32 - 1) * side_gap;
            let mut start = (cross - total) / 2;
            let mut gap = if grouped { margin + 34 } else { 56 };
            for &i in layer {
                let node = &mut self.nodes[i];
                let size = node.size(vertical);
                node.u = start + size.0 / 2;
                node.v = along + thickness / 2;
                start += size.0 + side_gap;
                for edge in self.edges.iter().filter(|e| e.from == i) {
                    let label = if vertical {
                        edge.label.height
                    } else {
                        edge.label.width
                    };
                    gap = gap.max(label + 52 + edge.tip.clearance() + edge.back.clearance());
                }
            }
            bands.push((along, along + thickness));
            along += thickness + gap;
        }
        let cross = if grouped {
            self.group_columns(&layers, side_gap)
        } else {
            cross
        };
        let length = bands.last().unwrap().1 + margin;
        let mut borders = [0, cross];
        let mut lanes = vec![None; self.edges.len()];
        for (i, edge) in self.edges.iter().enumerate() {
            let (from, to) = (&self.nodes[edge.from], &self.nodes[edge.to]);
            // Two labelled transitions can have the same endpoints. Share
            // the direct route only once so later captions get their own lane.
            if to.rank == from.rank + 1
                && !self.edges[..i]
                    .iter()
                    .any(|other| other.from == edge.from && other.to == edge.to)
            {
                continue;
            }
            let right = from.u + to.u >= cross;
            let sign = if right { 1 } else { -1 };
            let width = label_span(&edge.label);
            let border = &mut borders[usize::from(right)];
            lanes[i] = Some(*border + sign * (32 + width / 2));
            *border += sign * (42 + width);
        }
        let breadth = borders[1] - borders[0] + 40;
        let point = |u: i32, v: i32| {
            let a = u + 20 - borders[0];
            let b = if self.reverse { length - v } else { v };
            if vertical { (a, b) } else { (b, a) }
        };
        let sign = if self.reverse { -1 } else { 1 };
        let (dx, dy) = if vertical { (0, sign) } else { (sign, 0) };
        let mut body = String::new();
        let mut captions = String::new();
        self.draw_groups(&mut body, &mut captions, &point);
        for (i, edge) in self.edges.iter().enumerate() {
            let from = &self.nodes[edge.from];
            let to = &self.nodes[edge.to];
            let anchor = |node: &Node, outgoing: bool| {
                let mut peers = self
                    .edges
                    .iter()
                    .enumerate()
                    .filter(|(_, other)| {
                        if outgoing {
                            other.from == edge.from
                        } else {
                            other.to == edge.to
                        }
                    })
                    .map(|(j, other)| {
                        (
                            lanes[j].unwrap_or(
                                self.nodes[if outgoing { other.to } else { other.from }].u,
                            ),
                            j,
                        )
                    })
                    .collect::<Vec<_>>();
                peers.sort_unstable();
                let index = peers.iter().position(|&(_, j)| j == i).unwrap() as i32;
                let (w, h) = node.size(vertical);
                let offset = (2 * index + 1 - peers.len() as i32) * w / (3 * peers.len() as i32);
                let delta = match node.shape {
                    Shape::Diamond => h / 2 - h * offset.abs() / w,
                    Shape::Circle | Shape::Initial | Shape::Final => {
                        (((h / 2).pow(2) - offset.pow(2)) as f64).sqrt() as i32
                    }
                    Shape::Capsule if !vertical => {
                        h / 2 - w / 2 + (((w / 2).pow(2) - offset.pow(2)) as f64).sqrt() as i32
                    }
                    _ => h / 2,
                };
                (
                    node.u + offset,
                    node.v + if outgoing { delta } else { -delta },
                )
            };
            let (u, v) = anchor(from, true);
            let (s, t) = anchor(to, false);
            let (x, y) = point(u, v);
            let (a, b) = point(s, t);
            let x0 = x + dx * edge.back.extent();
            let y0 = y + dy * edge.back.extent();
            let x1 = a - dx * edge.tip.extent();
            let y1 = b - dy * edge.tip.extent();
            let (d, center) = if let Some(lane) = lanes[i] {
                let top = bands[from.rank].1 + 19;
                let bottom = bands[to.rank].0 - 19;
                let coords = [
                    (x0, y0),
                    point(u, top),
                    point(lane, top),
                    point(lane, bottom),
                    point(s, bottom),
                    (x1, y1),
                ];
                let path = match self.curve {
                    super::options::Curve::Linear | super::options::Curve::Step => {
                        polyline(&coords)
                    }
                    _ => rounded(&coords),
                };
                (path, point(lane, (top + bottom) / 2))
            } else {
                let (cx, cy) = point(u, (v + t) / 2);
                let (ex, ey) = point(s, (v + t) / 2);
                use super::options::Curve;
                let coords = [(x0, y0), (cx, cy), (ex, ey), (x1, y1)];
                let path = match self.curve {
                    Curve::Natural => format!("M{x0} {y0} C{cx} {cy} {ex} {ey} {x1} {y1}"),
                    Curve::Basis => basis(&coords),
                    Curve::Step => polyline(&coords),
                    // Short tangents leave the existing arrowheads normal to
                    // node boundaries, including right-to-left directions.
                    Curve::Linear => polyline(&[
                        (x0, y0),
                        (x0 + dx * 6, y0 + dy * 6),
                        (x1 - dx * 6, y1 - dy * 6),
                        (x1, y1),
                    ]),
                };
                (path, point((u + s) / 2, (v + t) / 2))
            };
            let dash = if edge.dashed {
                r#" stroke-dasharray="5 5""#
            } else {
                ""
            };
            let weight = if edge.thick { 3.0 } else { 1.8 };
            write!(body,r##"<path class="diagram-edge" d="{d}" stroke="#526d74" fill="none" stroke-width="{weight}" stroke-linecap="round"{dash}/>"##).unwrap();
            edge.tip.draw(&mut body, (a, b), dx, dy);
            edge.back.draw(&mut body, (x, y), -dx, -dy);
            if !edge.label.lines.is_empty() {
                let (cx, cy) = center;
                let w = edge.label.width + 14;
                let h = edge.label.height + 4;
                write!(captions,r##"<g class="diagram-caption" font-size="13"><rect x="{}" y="{}" width="{w}" height="{h}" rx="5" fill="#ffffff"/>"##,cx-w/2,cy-h/2).unwrap();
                edge.label.draw(&mut captions, cx, cy);
                captions.push_str("</g>");
            }
        }
        for node in &self.nodes {
            node.draw(&mut body, point(node.u, node.v));
        }
        body.push_str(&captions);
        let (w, h) = if vertical {
            (breadth, length)
        } else {
            (length, breadth)
        };
        if let Some(title) = self.title {
            let top = title.height + 18;
            let width = w.max(title.width + 32);
            let mut headed = String::from(r#"<g font-weight="650">"#);
            title.draw(&mut headed, width / 2, 16 + title.height / 2);
            write!(
                headed,
                r#"</g><g transform="translate({} {top})">{body}</g>"#,
                (width - w) / 2
            )
            .unwrap();
            return svg(width, h + top, kind, caption, &headed);
        }
        svg(w, h, kind, caption, &body)
    }
}

fn polyline(points: &[(i32, i32)]) -> String {
    let mut path = format!("M{} {}", points[0].0, points[0].1);
    for &(x, y) in &points[1..] {
        write!(path, " L{x} {y}").unwrap();
    }
    path
}

// Uniform cubic B-spline over the two endpoint tangents. Duplicate endpoints
// make the curve meet both arrowheads without moving either anchor.
fn basis(points: &[(i32, i32); 4]) -> String {
    let [p, q, r, s] = *points;
    let knot = |a: (i32, i32), b: (i32, i32), c: (i32, i32)| {
        let x = (a.0 + 4 * b.0 + c.0) as f64 / 6.;
        let y = (a.1 + 4 * b.1 + c.1) as f64 / 6.;
        format!("{x:.2} {y:.2}")
    };
    let mut path = format!("M{} {} L{}", p.0, p.1, knot(p, p, q));
    for (a, b, c) in [(p, q, r), (q, r, s), (r, s, s)] {
        write!(
            path,
            " C{} {} {}",
            knot(b, a, b),
            knot(a, b, a),
            knot(a, b, c)
        )
        .unwrap();
    }
    write!(path, " L{} {}", s.0, s.1).unwrap();
    path
}

fn rounded(points: &[(i32, i32)]) -> String {
    let mut d = format!("M{} {}", points[0].0, points[0].1);
    for trio in points.windows(3) {
        let (x, y) = trio[1];
        let near = |(a, b): (i32, i32)| {
            let scale = 8.min(((a - x).abs() + (b - y).abs()) / 2);
            (x + (a - x).signum() * scale, y + (b - y).signum() * scale)
        };
        let (a, b) = near(trio[0]);
        let (c, e) = near(trio[2]);
        write!(d, "L{a} {b}Q{x} {y} {c} {e}").unwrap();
    }
    let (x, y) = points.last().unwrap();
    write!(d, "L{x} {y}").unwrap();
    d
}

impl Node {
    fn draw(&self, out: &mut String, (x, y): (i32, i32)) {
        if let Some(card) = &self.card {
            card.draw(self, out, x, y);
            return;
        }
        if let Some(details) = &self.details {
            details.draw(self, out, x, y);
            return;
        }
        if matches!(self.shape, Shape::Initial | Shape::Final) {
            let final_state = self.shape == Shape::Final;
            let kind = if final_state { "final" } else { "initial" };
            write!(out,r##"<g class="diagram-node state-{kind}" fill="#315c61"><circle cx="{x}" cy="{y}" r="{}"/>"##,if final_state{9}else{10}).unwrap();
            if final_state {
                write!(out,r##"<circle cx="{x}" cy="{y}" r="13" stroke="#315c61" fill="none" stroke-width="2"/>"##).unwrap()
            }
            out.push_str("</g>");
            return;
        }
        let (w, h) = (self.width, self.height);
        let (a, b, c, d) = (x - w / 2, y - h / 2, x + w / 2, y + h / 2);
        let kind = match self.shape {
            Shape::Diamond | Shape::Hexagon => "decision",
            Shape::Capsule | Shape::Circle => "terminal",
            _ => "process",
        };
        let (fill, stroke) = match kind {
            "decision" => ("#fff5dd", "#bc812c"),
            "terminal" => ("#e2f4ec", "#328168"),
            _ => ("#eaf2fa", "#5986ae"),
        };
        write!(out,r#"<g class="diagram-node {kind}"><g fill="{fill}" stroke="{stroke}" stroke-width="1.6" stroke-linejoin="round">"#).unwrap();
        match self.shape{
            Shape::Diamond=>write!(out,r#"<path d="M{x} {b}L{c} {y} {x} {d} {a} {y}Z"/>"#).unwrap(),
            Shape::Circle=>write!(out,r#"<circle cx="{x}" cy="{y}" r="{}"/>"#,w/2).unwrap(),
            Shape::Hexagon=>write!(out,r#"<path d="M{} {b}L{} {b} {c} {y} {} {d} {} {d} {a} {y}Z"/>"#,a+17,c-17,c-17,a+17).unwrap(),
            Shape::Input=>write!(out,r#"<path d="M{} {b}L{c} {b} {} {d} {a} {d}Z"/>"#,a+16,c-16).unwrap(),
            Shape::Storage=>write!(out,r#"<path d="M{a} {}a{} 9 0 0 1 {w} 0V{}a{} 9 0 0 1 -{w} 0Z M{a} {}a{} 9 0 0 0 {w} 0"/>"#,b+9,w/2,d-9,w/2,b+9,w/2).unwrap(),
            _=>{
                let radius=match self.shape{Shape::Round=>12,Shape::Capsule=>h/2,_=>3};
                write!(out,r#"<rect x="{a}" y="{b}" width="{w}" height="{h}" rx="{radius}"/>"#).unwrap();
                if self.shape==Shape::Subprocess{write!(out,r#"<path d="M{} {b}V{d}M{} {b}V{d}"/>"#,a+9,c-9).unwrap()}
            }
        }
        out.push_str("</g>");
        self.label
            .draw(out, x, y + if self.shape == Shape::Storage { 5 } else { 0 });
        out.push_str("</g>");
    }
}

// The older flowchart.js spelling separates declarations from paths.
// Normalize only known node shapes and branch labels. In particular, its
// link and callback extensions have no representation here.
pub(super) fn legacy(lines: &[(usize, &str)]) -> Result<String> {
    let mut graph = Graph {
        vertical: true,
        ..Default::default()
    };
    let mut paths = Vec::new();
    for &(n, line) in lines {
        if line.contains(":>") || line.contains(":$") {
            return Err(format!("第 {n} 行不支持链接或回调"));
        }
        let Some((key, rest)) = line.split_once("=>") else {
            paths.push((n, line));
            continue;
        };
        let (name, tail) = id(key.trim())?;
        if !tail.is_empty() {
            return Err(format!("第 {n} 行节点名称无效"));
        }
        let (kind, text) = rest.split_once(':').unwrap_or((rest, ""));
        let shape = match kind.trim() {
            "start" | "end" => Shape::Capsule,
            "operation" => Shape::Box,
            "condition" => Shape::Diamond,
            "subroutine" => Shape::Subprocess,
            "inputoutput" | "input" | "output" => Shape::Input,
            _ => return Err(format!("第 {n} 行节点类型暂不支持")),
        };
        let text = if text.is_empty() {
            kind.trim()
        } else {
            text.trim()
        };
        graph.add(name, Some((text, shape)))?;
    }
    for (n, path) in paths {
        let mut previous = None;
        let mut label = "";
        for spec in path.split("->") {
            let (name, options) = id(spec.trim())?;
            let to = graph
                .nodes
                .iter()
                .position(|node| node.id == name)
                .ok_or_else(|| format!("第 {n} 行存在未声明的节点"))?;
            if let Some(from) = previous {
                if graph.edges.len() >= 180 {
                    return Err("连线过多".into());
                }
                graph.edges.push(Edge {
                    from,
                    to,
                    label: Label::new(label, 128)?,
                    dashed: false,
                    thick: false,
                    tip: Endpoint::basic(true),
                    back: Endpoint::basic(false),
                });
            }
            label = "";
            if !options.is_empty() {
                let items = options
                    .strip_prefix('(')
                    .and_then(|s| s.strip_suffix(')'))
                    .ok_or("分支格式无效")?;
                for item in items.split(',').map(str::trim) {
                    match item {
                        "yes" | "no" | "true" | "false" => label = item,
                        "left" | "right" | "top" | "bottom" => (),
                        _ => return Err(format!("第 {n} 行分支格式暂不支持")),
                    }
                }
            }
            previous = Some(to);
        }
    }
    graph.render()
}

#[cfg(test)]
mod legacy_tests {
    use crate::diagrams::render;
    #[test]
    fn condition_and_return_path_keep_their_source_labels() {
        let source = "a=>start: 输入\nb=>operation: 处理\nc=>condition: 继续？\nd=>end: 退出\na->b->c\nc(yes,right)->b\nc(no)->d";
        let svg = render("flow", source).unwrap();
        assert_eq!(svg.matches("class=\"diagram-node ").count(), 4);
        assert_eq!(svg.matches("class=\"diagram-edge\"").count(), 4);
        assert!(svg.contains(">yes</text>") && svg.contains(">no</text>"));
        assert!(render("flow", "a=>start: 标签:>https://example.test").is_err());
        assert!(render("flow", "a=>start\na->missing").is_err());
    }
}

impl Graph {
    // Disjoint rank intervals can reuse a lane. Concurrent subgraphs and
    // ungrouped nodes occupy separate lanes so a frame cannot enclose an
    // unrelated node, even at a shared depth in a branching graph.
    fn group_columns(&mut self, layers: &[Vec<usize>], gap: i32) -> i32 {
        let mut columns = vec![None; self.nodes.len()];
        let mut intervals = Vec::new();
        for group in &self.groups {
            let span = group.members.iter().map(|&n| self.nodes[n].rank);
            intervals.push((span.clone().min().unwrap(), span.max().unwrap()));
        }
        let mut occupied: Vec<Vec<bool>> = Vec::new();
        let mut headers: Vec<i32> = Vec::new();
        let mut widths: Vec<i32> = Vec::new();
        for (group, &(a, b)) in self.groups.iter().zip(&intervals) {
            let lane = occupied
                .iter()
                .position(|taken| !taken[a..=b].contains(&true))
                .unwrap_or_else(|| {
                    occupied.push(vec![false; layers.len()]);
                    headers.push(0);
                    widths.push(0);
                    occupied.len() - 1
                });
            occupied[lane][a..=b].fill(true);
            if self.vertical {
                widths[lane] = widths[lane].max(group.title.width + 12)
            } else {
                headers[lane] = headers[lane].max(group.title.height + 24)
            }
            for &i in &group.members {
                columns[i] = Some(lane)
            }
        }
        let extra = occupied.len();
        headers.push(0);
        widths.push(0);
        let mut rows = Vec::new();
        let mut cross = 0;
        for (rank, layer) in layers.iter().enumerate() {
            let mut slots = vec![Vec::new(); extra + 1];
            for &i in layer {
                slots[columns[i].unwrap_or(extra)].push(i)
            }
            let separate = occupied.iter().any(|taken| taken[rank]);
            let mut bands = Vec::new();
            for (lane, items) in slots.into_iter().enumerate() {
                if items.is_empty() {
                    continue;
                }
                let span = items
                    .iter()
                    .map(|&i| self.nodes[i].size(self.vertical).0)
                    .sum::<i32>()
                    + (items.len() as i32 - 1) * gap;
                if separate {
                    widths[lane] = widths[lane].max(span)
                } else {
                    cross = cross.max(span)
                }
                bands.push((items, lane, span, separate));
            }
            rows.push(bands);
        }
        let mut offsets = Vec::new();
        let mut breadth = 0;
        for (&size, &margin) in widths.iter().zip(&headers) {
            offsets.push(breadth);
            if size > 0 {
                breadth += size + margin + 60
            }
        }
        breadth -= 60;
        cross = cross.max(breadth);
        for (items, lane, span, separate) in rows.into_iter().flatten() {
            let mut offset = if separate {
                (cross - breadth) / 2 + offsets[lane] + headers[lane] + (widths[lane] - span) / 2
            } else {
                (cross - span) / 2
            };
            for i in items {
                let width = self.nodes[i].size(self.vertical).0;
                self.nodes[i].u = offset + width / 2;
                offset += width + gap;
            }
        }
        cross
    }
    fn draw_groups(
        &self,
        out: &mut String,
        titles: &mut String,
        point: &impl Fn(i32, i32) -> (i32, i32),
    ) {
        for group in &self.groups {
            let (mut x, mut y, mut right, mut bottom) = (i32::MAX, i32::MAX, 0, 0);
            for &i in &group.members {
                let node = &self.nodes[i];
                let (cx, cy) = point(node.u, node.v);
                x = x.min(cx - node.width / 2);
                y = y.min(cy - node.height / 2);
                right = right.max(cx + node.width / 2);
                bottom = bottom.max(cy + node.height / 2);
            }
            let width = (right - x + 36).max(group.title.width + 40);
            let height = bottom - y + group.title.height + 42;
            let cx = (x + right) / 2;
            x = cx - width / 2;
            y -= group.title.height + 24;
            write!(out,r##"<g class="diagram-group"><rect x="{x}" y="{y}" width="{width}" height="{height}" rx="12" stroke="#b3c7ce" fill="#f5f9fb"/></g>"##).unwrap();
            write!(titles,r##"<g class="diagram-group-title" font-size="14" font-weight="600"><rect x="{}" y="{}" width="{}" height="{}" fill="#f5f9fb"/>"##,cx-group.title.width/2-6,y+12,group.title.width+12,group.title.height).unwrap();
            group
                .title
                .draw(titles, cx, y + group.title.height / 2 + 12);
            titles.push_str("</g>");
        }
    }
}

#[cfg(test)]
mod group_tests {
    use crate::diagrams::render;
    #[test]
    fn group_names_and_node_links_are_independent() {
        for direction in ["LR", "TD", "BT", "RL"] {
            let source = format!(
                "graph {direction}; subgraph ingress [入口]; a-->b;end;subgraph 应用;c-->d;end;b-->c"
            );
            let svg = render("mermaid", &source).unwrap();
            assert_eq!(svg.matches("class=\"diagram-group\"").count(), 2);
            assert_eq!(svg.matches("class=\"diagram-node ").count(), 4);
            assert_eq!(svg.matches("class=\"diagram-edge\"").count(), 3);
            assert!(svg.contains("入口") && svg.contains("应用"))
        }
    }
    #[test]
    fn invalid_subgraphs_do_not_generate_partial_charts() {
        for source in [
            "subgraph first;a-->b",
            "end",
            "subgraph legacy;end",
            "subgraph s;subgraph x;a;end;end",
            "subgraph db; a;end;db-->b",
        ] {
            assert!(
                render("mermaid", &format!("graph TD;{source}")).is_err(),
                "{source}"
            )
        }
    }
}
