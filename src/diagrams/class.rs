//! A bounded UML subset. Class identity, displayed caption and member
//! compartments stay separate, even when a relationship precedes a declaration.
use super::super::escape;
use super::{Edge, Graph, Label, Node, Result, arrow};
use std::fmt::Write;

#[derive(Clone, Copy, Debug)]
enum Mark {
    None,
    Arrow,
    Open,
    Triangle,
    Composition,
    Aggregation,
}

#[derive(Debug)]
pub(super) struct Endpoint {
    mark: Mark,
    count: Option<String>,
}
impl Endpoint {
    pub(super) fn basic(visible: bool) -> Self {
        Self {
            mark: if visible { Mark::Arrow } else { Mark::None },
            count: None,
        }
    }
    pub(super) fn extent(&self) -> i32 {
        match self.mark {
            Mark::None | Mark::Open => 0,
            Mark::Arrow => 7,
            Mark::Triangle => 14,
            Mark::Composition | Mark::Aggregation => 18,
        }
    }
    pub(super) fn clearance(&self) -> i32 {
        if self.count.is_some() { 42 } else { 0 }
    }
    pub(super) fn draw(&self, out: &mut String, (x, y): (i32, i32), dx: i32, dy: i32) {
        let angle = match (dx, dy) {
            (1, 0) => 0,
            (-1, 0) => 180,
            (0, 1) => 90,
            _ => -90,
        };
        if let Some(text) = &self.count {
            let along = if dx == 0 {
                17
            } else {
                12 + text.len() as i32 * 4
            };
            let tx = x - dx * along + dy * (13 + text.len() as i32 * 4);
            let ty = y - dy * along - dx * 14;
            write!(out,r##"<text class="class-count" x="{tx}" y="{ty}" fill="#36535a" font-size="13" text-anchor="middle" dominant-baseline="central">{}</text>"##,escape(text)).unwrap();
        }
        let (shape, path, fill) = match self.mark {
            Mark::None => return,
            Mark::Arrow => return arrow(out, (x, y), dx, dy),
            Mark::Open => ("association", "M-11 -6L0 0 -11 6", "none"),
            Mark::Triangle => ("inheritance", "M0 0L-14 -8V8Z", "#ffffff"),
            Mark::Composition => ("composition", "M0 0L-9 -6 -18 0 -9 6Z", "#526d74"),
            Mark::Aggregation => ("aggregation", "M0 0L-9 -6 -18 0 -9 6Z", "#ffffff"),
        };
        write!(out,r##"<path class="class-marker class-{shape}" d="{path}" transform="translate({x} {y}) rotate({angle})" stroke="#526d74" stroke-width="1.8" stroke-linejoin="round" fill="{fill}"/>"##).unwrap();
    }
}

#[derive(Debug)]
struct Member {
    name: Label,
    modifier: &'static str,
}
#[derive(Default, Debug)]
pub(super) struct Details {
    stereotype: Option<Label>,
    fields: Vec<Member>,
    methods: Vec<Member>,
}
impl Details {
    fn add(&mut self, raw: &str) -> Result<()> {
        let raw = raw.trim().trim_end_matches(';').trim_end();
        if raw.is_empty() || raw.contains(['{', '}']) {
            return Err("无效的类成员".into());
        }
        if let Some(note) = raw.strip_prefix("<<").and_then(|s| s.strip_suffix(">>")) {
            if note.trim().is_empty() || self.stereotype.is_some() {
                return Err("类标注为空或重复".into());
            }
            self.stereotype = Some(Label::new(&format!("«{}»", note.trim()), 220)?);
            return Ok(());
        }
        if self.fields.len() + self.methods.len() >= 48 {
            return Err("每个类最多支持 48 个成员".into());
        }
        let target = if raw.contains('(') {
            &mut self.methods
        } else {
            &mut self.fields
        };
        let (name, modifier) = if let Some(name) = raw.strip_suffix('$') {
            (name, r#" text-decoration="underline""#)
        } else if let Some(name) = raw.strip_suffix('*') {
            (name, r#" font-style="italic""#)
        } else {
            (raw, "")
        };
        target.push(Member {
            name: Label::new(name, 260)?,
            modifier,
        });
        Ok(())
    }
    fn size(&self, title: &Label) -> (i32, i32) {
        let mut w = title.width.max(92);
        let mut h = title.height + 20;
        if let Some(note) = &self.stereotype {
            w = w.max(note.width);
            h += note.height
        }
        for section in [&self.fields, &self.methods] {
            h += 16;
            for row in section {
                w = w.max(row.name.width);
                h += row.name.height + 2;
            }
        }
        (w + 34 + w % 2, h + h % 2)
    }
    pub(super) fn draw(&self, node: &Node, out: &mut String, x: i32, y: i32) {
        let (w, h) = (node.width, node.height);
        let left = x - w / 2;
        let top = y - h / 2;
        let mut cursor = top + 10;
        let heading = node.label.height + 20 + self.stereotype.as_ref().map_or(0, |s| s.height);
        write!(out,r##"<g class="diagram-node class-node"><rect x="{left}" y="{top}" width="{w}" height="{h}" fill="#fbfcfd" rx="5"/><rect class="class-heading" x="{left}" y="{top}" width="{w}" height="{heading}" fill="#e3eff5" rx="5"/>"##).unwrap();
        if let Some(note) = &self.stereotype {
            out.push_str(r#"<g font-size="13">"#);
            note.draw(out, x, cursor + note.height / 2);
            out.push_str("</g>");
            cursor += note.height;
        }
        out.push_str(r#"<g class="class-title" font-weight="600">"#);
        node.label.draw(out, x, cursor + node.label.height / 2);
        out.push_str("</g>");
        cursor += node.label.height + 10;
        for (kind, members) in [("field", &self.fields), ("method", &self.methods)] {
            write!(out,r##"<path class="class-line" d="M{left} {cursor}h{w}" fill="none" stroke="#728d9b"/>"##).unwrap();
            cursor += 8;
            for row in members {
                write!(
                    out,
                    r#"<g class="class-{kind}" font-size="14"{}>"#,
                    row.modifier
                )
                .unwrap();
                for line in &row.name.lines {
                    write!(out,r##"<text x="{}" y="{}" dominant-baseline="central" fill="#243d40">{}</text>"##,left+14,cursor+10,escape(line)).unwrap();
                    cursor += 21;
                }
                cursor += 2;
                out.push_str("</g>");
            }
            cursor += 8;
        }
        write!(out,r##"<rect class="class-outline" x="{left}" y="{top}" width="{w}" height="{h}" rx="5" fill="none" stroke="#557d94" stroke-width="1.6"/></g>"##).unwrap();
    }
}

fn name(input: &str) -> Result<(&str, &str)> {
    let text = input.trim_start();
    let (key, rest) = if let Some(quoted) = text.strip_prefix('\x60') {
        quoted.split_once('\x60').ok_or("类名缺少右反引号")?
    } else {
        let mut end = 0;
        for (i, ch) in text.char_indices() {
            if !(ch.is_alphanumeric() || ch == '_' || ch == '-' && !text[i..].starts_with("--")) {
                break;
            }
            end = i + ch.len_utf8();
        }
        text.split_at(end)
    };
    if key.trim().is_empty() || key.len() > 96 {
        return Err("缺少或无效的类名".into());
    }
    Ok((key, rest.trim_start()))
}
fn ensure(graph: &mut Graph, key: &str) -> Result<usize> {
    let index = graph.add(key, None)?;
    graph.nodes[index]
        .details
        .get_or_insert_with(Default::default);
    Ok(index)
}
fn member(graph: &mut Graph, index: usize, text: &str) -> Result<()> {
    graph.nodes[index]
        .details
        .as_mut()
        .expect("class")
        .add(text)
}
fn quantity(text: &str) -> Result<(Option<String>, &str)> {
    let Some(rest) = text.strip_prefix('"') else {
        return Ok((None, text));
    };
    let (value, tail) = rest.split_once('"').ok_or("关系基数缺少右引号")?;
    if value.is_empty()
        || value.len() > 8
        || !value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".*+-".contains(c))
    {
        return Err("关系基数应为简短的数值或范围".into());
    }
    Ok((Some(value.to_owned()), tail.trim_start()))
}
fn marker(input: &str, left: bool) -> (Mark, &str) {
    for (token, mark) in [
        (if left { "<|" } else { "|>" }, Mark::Triangle),
        (if left { "<" } else { ">" }, Mark::Open),
        ("*", Mark::Composition),
        ("o", Mark::Aggregation),
    ] {
        if let Some(tail) = input.strip_prefix(token) {
            return (mark, tail);
        }
    }
    (Mark::None, input)
}
fn relation(graph: &mut Graph, from: usize, text: &str) -> Result<()> {
    let (a, tail) = quantity(text)?;
    let (left, tail) = marker(tail, true);
    let dashed = tail.starts_with("..");
    let tail = tail
        .strip_prefix(if dashed { ".." } else { "--" })
        .ok_or("无法识别类关系")?;
    let (right, tail) = marker(tail, false);
    let (b, tail) = quantity(tail.trim_start())?;
    let (target, rest) = name(tail)?;
    let to = ensure(graph, target)?;
    let label = if rest.is_empty() {
        ""
    } else {
        rest.strip_prefix(':').ok_or("关系说明前需要冒号")?.trim()
    };
    if graph.edges.len() >= 180 {
        return Err("类关系过多".into());
    }
    graph.edges.push(Edge {
        from,
        to,
        label: Label::new(label, 128)?,
        dashed,
        thick: false,
        back: Endpoint {
            mark: left,
            count: a,
        },
        tip: Endpoint {
            mark: right,
            count: b,
        },
    });
    Ok(())
}
fn statement(graph: &mut Graph, inside: &mut Option<usize>, line: &str) -> Result<()> {
    let line = line.trim_end_matches(';').trim_end();
    if let Some(index) = *inside {
        if line == "}" {
            *inside = None;
            return Ok(());
        }
        return member(graph, index, line);
    }
    if let Some(dir) = line.strip_prefix("direction ") {
        return graph.direction(dir.trim());
    }
    if line.starts_with("<<") {
        let (stereotype, tail) = line.split_once(">>").ok_or("类标注缺少 >>")?;
        let (key, rest) = name(tail)?;
        if !rest.is_empty() {
            return Err("类标注后只接受一个类名".into());
        }
        let index = ensure(graph, key)?;
        return member(graph, index, &format!("{stereotype}>>"));
    }
    if let Some(declaration) = line.strip_prefix("class ") {
        let (key, mut rest) = name(declaration)?;
        let index = ensure(graph, key)?;
        if let Some(raw) = rest.strip_prefix('[') {
            let (label, tail) = raw.split_once(']').ok_or("类标签缺少右括号")?;
            graph.nodes[index].label = Label::new(label, 234)?;
            rest = tail.trim();
        } else if let Some(raw) = rest.strip_prefix('~') {
            let (generic, tail) = raw.split_once('~').ok_or("类泛型缺少结尾的 ~")?;
            graph.nodes[index].label = Label::new(&format!("{key}<{generic}>"), 234)?;
            rest = tail.trim();
        }
        if let Some(raw) = rest.strip_prefix('{') {
            if let Some(members) = raw.strip_suffix('}') {
                for part in members.split(';').filter(|v| !v.trim().is_empty()) {
                    member(graph, index, part)?
                }
            } else if raw.trim().is_empty() {
                *inside = Some(index);
            } else {
                return Err("请将类成员放在独立的行内".into());
            }
        } else if rest.starts_with("<<") && rest.ends_with(">>") {
            member(graph, index, rest)?;
        } else if !rest.is_empty() {
            return Err("无法识别类声明".into());
        }
        return Ok(());
    }
    let (key, rest) = name(line)?;
    let from = ensure(graph, key)?;
    if let Some(value) = rest.strip_prefix(':') {
        member(graph, from, value)
    } else {
        relation(graph, from, rest)
    }
}

pub(super) fn render(lines: &[(usize, &str)]) -> Result<String> {
    let mut graph = Graph {
        vertical: true,
        ..Default::default()
    };
    let mut current = None;
    for &(number, text) in lines {
        statement(&mut graph, &mut current, text)
            .map_err(|err| format!("第 {number} 行 · {err}"))?;
    }
    if current.is_some() {
        return Err("类定义缺少右花括号".into());
    }
    if graph.nodes.is_empty() {
        return Err("类图中缺少类".into());
    }
    for node in &mut graph.nodes {
        (node.width, node.height) = node.details.as_ref().expect("class").size(&node.label);
    }
    graph.render_as("class", "类图")
}

#[cfg(test)]
mod tests {
    use crate::diagrams::render;

    #[test]
    fn members_and_aliases_are_attached_to_implicit_classes() {
        let input = "classDiagram\nAnimal <|-- Duck\nclass Animal {\n<<interface>>\n+int age\n+speak() String*\n}\nDuck : -String name\nDuck : +swim()$\nclass Duck[\"野鸭\"]";
        let svg = render("mermaid", input).unwrap();
        assert_eq!(svg.matches("class-node").count(), 2);
        assert_eq!(svg.matches("class-field").count(), 2);
        assert_eq!(svg.matches("class-method").count(), 2);
        assert!(svg.contains("«interface»") && svg.contains("野鸭") && !svg.contains(">Duck<"));
        assert!(svg.contains(r#"class-inheritance"#) && svg.contains("rotate(-90)"));
        assert!(svg.contains("underline") && svg.contains("italic"));
    }
    #[test]
    fn relation_shapes_multiplicity_and_dashing_are_explicit() {
        for (symbol, kind, dashed) in [
            ("--|>", "class-inheritance", false),
            ("<|..", "class-inheritance", true),
            ("*--", "class-composition", false),
            ("--o", "class-aggregation", false),
            ("<--", "class-association", false),
            ("..>", "class-association", true),
            ("--", "", false),
            ("..", "", true),
        ] {
            let txt = format!("classDiagram\ndirection LR\nA \"1\" {symbol} \"0..*\" B : owns");
            let svg = render("mermaid", &txt).unwrap();
            assert_eq!(svg.contains("stroke-dasharray"), dashed);
            assert_eq!(svg.matches("class-count").count(), 2);
            assert!(svg.contains(">0..*</text>") && svg.contains(">owns</text>"));
            assert_eq!(svg.contains("class-marker"), !kind.is_empty());
            assert!(svg.contains(kind));
        }
        let generic = render(
            "mermaid",
            "classDiagram\nclass Box~T~ {+T value; +get() T}\nBox..>T",
        )
        .unwrap();
        assert!(generic.contains("Box&lt;T&gt;") && generic.contains(">+get() T<"));
    }
    #[test]
    fn no_active_grammar_and_no_partial_output() {
        for bad in [
            "class A {",
            "class B ]",
            "class A\nclick A \"file:///abc\"",
            "link A \"http://host\"",
            "A <|--",
            "A --> B ***",
            "A \"oops --> B",
            "namespace x {",
        ] {
            assert!(
                render("mermaid", &format!("classDiagram\n{bad}")).is_err(),
                "{bad}"
            );
        }
        let out = render(
            "mermaid",
            "classDiagram\nclass Q\nQ : <script>bad()</script>\nQ --> X : <image>",
        )
        .unwrap();
        assert!(
            out.contains("&lt;script&gt;") && !out.contains("<script") && !out.contains("<image")
        );
        let too_many = format!("classDiagram\nclass A {{\n{}}}", "+field\n".repeat(49));
        assert!(render("mermaid", &too_many).is_err());
    }
}
