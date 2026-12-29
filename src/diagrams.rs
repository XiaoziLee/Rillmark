//! Small, bounded offline diagrams. Labels can only become escaped SVG text.
//! Identifiers are parser-internal: no source can choose an attribute, an
//! element, a URL, a CSS selector or an event handler in the output.
use std::fmt::Write;

#[path = "diagrams/directive.rs"]
mod directive;
#[path = "diagrams/flow.rs"]
mod flow;
#[path = "diagrams/gantt.rs"]
mod gantt;
#[path = "diagrams/git.rs"]
mod git;
#[path = "diagrams/ishikawa.rs"]
mod ishikawa;
#[path = "diagrams/mindmap.rs"]
mod mindmap;
#[path = "diagrams/options.rs"]
mod options;
pub use options::Style;
#[path = "diagrams/pie.rs"]
mod pie;
#[path = "diagrams/quadrant.rs"]
mod quadrant;
#[path = "diagrams/sankey.rs"]
mod sankey;
#[path = "diagrams/sequence.rs"]
mod sequence;
#[path = "diagrams/timeline.rs"]
mod timeline;
#[path = "diagrams/venn.rs"]
mod venn;
#[path = "diagrams/xy.rs"]
mod xy;

type Result<T> = std::result::Result<T, String>;

pub fn render(language: &str, source: &str) -> Result<String> {
    render_with_style(language, source, Style::default())
}

pub fn render_with_style(language: &str, source: &str, style: Style) -> Result<String> {
    if source.len() > 24576 {
        return Err("图表源码超过 24 KiB".into());
    }
    if source
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\t' | '\r'))
    {
        return Err("图表包含不支持的控制字符".into());
    }
    let mut style = style;
    let mut configured = false;
    let mut lines = Vec::new();
    let mut keep_indent = false;
    for (n, original) in source.lines().enumerate() {
        let line = original.trim();
        if line.starts_with("%%{") {
            if !language.eq_ignore_ascii_case("mermaid") || configured || !lines.is_empty() {
                return Err(format!(
                    "第 {} 行 · 只允许在 Mermaid 图表开头配置一次",
                    n + 1
                ));
            }
            style = directive::apply(line, style).map_err(|e| format!("第 {} 行 · {e}", n + 1))?;
            configured = true;
            continue;
        }
        if line.is_empty() || line.starts_with("%%") {
            continue;
        }
        lines.push((
            n + 1,
            if keep_indent {
                original.trim_end()
            } else {
                line
            },
        ));
        if lines.len() == 1 {
            keep_indent = matches!(
                line,
                "mindmap" | "venn" | "venn-beta" | "ishikawa" | "ishikawa-beta"
            );
        }
    }
    let Some(&(_, first)) = lines.first() else {
        return Err("请输入图表内容".into());
    };
    let rendered = match language.to_ascii_lowercase().as_str() {
        "sequence" => sequence::render(&lines, true, style),
        "mermaid" if first == "sequenceDiagram" => sequence::render(&lines[1..], false, style),
        "mermaid" if first == "zenuml" => sequence::zen(&lines[1..]),
        "mermaid" if first == "gantt" => gantt::render(&lines[1..], style.gantt_left_padding),
        "mermaid"
            if matches!(
                first.split_whitespace().next(),
                Some("gitGraph" | "gitGraph:")
            ) =>
        {
            let dir = first
                .trim_end_matches(':')
                .trim_end()
                .strip_prefix("gitGraph")
                .unwrap()
                .trim();
            match dir {
                "" | "LR" => git::render(&lines[1..], "LR"),
                "TB" | "BT" => git::render(&lines[1..], dir),
                _ => Err("Git 提交图方向应为 LR、TB 或 BT".into()),
            }
        }
        "mermaid" if first == "mindmap" => mindmap::render(&lines[1..]),
        "mermaid" if matches!(first, "ishikawa" | "ishikawa-beta") => ishikawa::render(&lines[1..]),
        "mermaid" if matches!(first, "venn" | "venn-beta") => venn::render(&lines[1..]),
        "mermaid" if first == "quadrantChart" => quadrant::render(&lines[1..]),
        "mermaid" if matches!(first, "sankey" | "sankey-beta") => sankey::render(&lines[1..]),
        "mermaid"
            if matches!(
                first,
                "xychart"
                    | "xychart-beta"
                    | "xychart vertical"
                    | "xychart-beta vertical"
                    | "xychart horizontal"
                    | "xychart-beta horizontal"
            ) =>
        {
            xy::render(&lines[1..], first.ends_with(" horizontal"))
        }
        "mermaid" if matches!(first, "timeline" | "timeline LR" | "timeline TD") => {
            timeline::render(&lines[1..], first.ends_with(" TD"))
        }
        "mermaid" if first == "classDiagram" => flow::classes(&lines[1..]),
        "mermaid" if first == "requirementDiagram" => flow::requirements(&lines[1..]),
        "mermaid"
            if matches!(
                first,
                "C4Context" | "C4Container" | "C4Component" | "C4Dynamic" | "C4Deployment"
            ) =>
        {
            flow::architecture(&lines[1..], first)
        }
        "mermaid" if matches!(first, "stateDiagram" | "stateDiagram-v2") => {
            flow::state(&lines[1..])
        }
        "mermaid" if first.split_ascii_whitespace().next() == Some("pie") => pie::render(&lines),
        "flow" => flow::legacy(&lines),
        "mermaid" if first.starts_with("flowchart ") || first.starts_with("graph ") => {
            flow::mermaid(&lines, style.curve)
        }
        "mermaid" => Err("尚不支持这种 Mermaid 图表".into()),
        _ => Err("未识别的图表语言".into()),
    }?;
    Ok(style.finish(rendered))
}

// Tinted fills use the same opaque line color at low opacity. They stay
// readable on both paper palettes and in standalone SVG without extra CSS.
fn accent(i: usize) -> &'static str {
    const COLORS: [&str; 8] = [
        "#269686", "#538ec9", "#dc8a3b", "#9573c3", "#cc647d", "#69994b", "#539aa9", "#be7855",
    ];
    COLORS[i % COLORS.len()]
}

fn chart_label(raw: &str, width: i32) -> Result<Label> {
    let label = Label::new(raw, width)?;
    if label.lines.iter().all(|s| s.trim().is_empty()) {
        return Err("标签内容不能为空".into());
    }
    Ok(label)
}

// Bounded ordinary decimals only. Never pass the source representation
// into SVG geometry or accept infinities, exponents and non-numeric values.
fn decimal(s: &str) -> Option<f64> {
    let s = s.trim();
    let unsigned = s.strip_prefix(['+', '-']).unwrap_or(s);
    let (whole, fraction) = unsigned.split_once('.').unwrap_or((unsigned, ""));
    if whole.len() > 12
        || fraction.len() > 9
        || !whole
            .bytes()
            .chain(fraction.bytes())
            .all(|b| b.is_ascii_digit())
    {
        return None;
    }
    s.parse().ok()
}

// Single-line comma-separated data. Double quotes can contain a comma or
// a doubled quote, but surrounding syntax cannot extend into another row.
fn csv_fields(line: &str) -> Result<Vec<String>> {
    let mut rest = line.trim();
    let mut fields = Vec::new();
    loop {
        if fields.len() >= 16 {
            return Err("字段过多".into());
        }
        if let Some(tail) = rest.strip_prefix('"') {
            rest = tail;
            let mut value = String::new();
            loop {
                let (piece, tail) = rest.split_once('"').ok_or("请补齐字段引号")?;
                value.push_str(piece);
                if let Some(tail) = tail.strip_prefix('"') {
                    value.push('"');
                    rest = tail;
                } else {
                    rest = tail.trim_start();
                    break;
                }
            }
            fields.push(value.trim().to_owned());
        } else {
            let (part, tail) = rest.split_at(rest.find(',').unwrap_or(rest.len()));
            if part.contains('"') {
                return Err("请检查字段引号".into());
            }
            fields.push(part.trim().to_owned());
            rest = tail;
        }
        if rest.is_empty() {
            return Ok(fields);
        }
        rest = rest
            .strip_prefix(',')
            .ok_or("字段之间需要逗号")?
            .trim_start();
    }
}

fn escape(text: &str) -> String {
    let mut result = String::new();
    for ch in text.chars() {
        match ch {
            '&' => result.push_str("&amp;"),
            '<' => result.push_str("&lt;"),
            '>' => result.push_str("&gt;"),
            '"' => result.push_str("&quot;"),
            '\'' => result.push_str("&#39;"),
            _ => result.push(ch),
        }
    }
    result
}

fn width(ch: char) -> i32 {
    match ch {
        'i' | 'l' | 't' | 'f' | '.' | ',' | ' ' | ':' | ';' | '!' | '\'' | '|' => 6,
        'm' | 'M' | 'w' | 'W' | '@' | '%' => 15,
        'A'..='Z' => 12,
        _ if ch.is_ascii() => 10,
        _ if ch as u32 > 0xffff => 18,
        _ => 16,
    }
}

#[derive(Clone, Debug)]
struct Label {
    lines: Vec<String>,
    width: i32,
    height: i32,
}
impl Label {
    fn new(raw: &str, limit: i32) -> Result<Self> {
        let raw = raw.trim();
        let raw = raw
            .strip_prefix('"')
            .and_then(|s| s.strip_suffix('"'))
            .unwrap_or(raw);
        if raw.chars().count() > 240 {
            return Err("图表文字太长".into());
        }
        let content = raw
            .replace("<br/>", "\n")
            .replace("<br />", "\n")
            .replace("<br>", "\n")
            .replace(r"\n", "\n");
        let mut lines = Vec::new();
        let mut longest = 0;
        for row in content.lines() {
            let mut line = String::new();
            let mut length = 0;
            for word in row.split_inclusive(' ') {
                if length > 0 && length + word.trim_end().chars().map(width).sum::<i32>() > limit {
                    lines.push(line.trim_end().to_owned());
                    longest = longest.max(length);
                    line.clear();
                    length = 0;
                }
                for c in word.chars() {
                    if length + width(c) > limit {
                        lines.push(std::mem::take(&mut line));
                        longest = longest.max(length);
                        length = 0;
                    }
                    if c == ' ' && line.is_empty() {
                        continue;
                    }
                    length += width(c);
                    line.push(c);
                }
            }
            lines.push(line.trim_end().to_owned());
            longest = longest.max(length);
        }
        if lines.len() > 8 {
            return Err("图表文字换行过多".into());
        }
        Ok(Self {
            height: lines.len() as i32 * 21,
            lines,
            width: longest,
        })
    }
    fn draw(&self, out: &mut String, x: i32, y: i32) {
        for (i, line) in self.lines.iter().enumerate() {
            let cy = y - self.height / 2 + 10 + 21 * i as i32;
            write!(out,r##"<text x="{x}" y="{cy}" text-anchor="middle" dominant-baseline="central" fill="#243d40">{}</text>"##,escape(line)).unwrap();
        }
    }
}

fn svg(width: i32, height: i32, kind: &str, caption: &str, body: &str) -> Result<String> {
    if width > 18000 || height > 18000 {
        return Err("图表尺寸过大，请拆分图表".into());
    }
    Ok(format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" class="diagram-{kind}" role="img" aria-label="{caption}" width="{width}" height="{height}" viewBox="0 0 {width} {height}" font-family="system-ui,sans-serif" font-size="15">{body}</svg>"#
    ))
}

// Filled arrowheads avoid SVG fragment links and shared marker IDs.
fn arrow(out: &mut String, (x, y): (i32, i32), dx: i32, dy: i32) {
    let (a, b) = (x - dx * 10 - dy * 5, y - dy * 10 + dx * 5);
    let (c, d) = (x - dx * 10 + dy * 5, y - dy * 10 - dx * 5);
    write!(
        out,
        r##"<path class="diagram-arrow" fill="#526d74" d="M{x} {y}L{a} {b}L{c} {d}Z"/>"##
    )
    .unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    fn chart(input: &str) -> String {
        render("mermaid", input).unwrap()
    }
    #[test]
    fn branches_merges_cycles_and_mixed_edges_are_all_visible() {
        let output = chart(
            "%% comment\nflowchart TD\nA([起点])-->B{完成？}; B-->|是|C[提交]\nB -- 否 --> D(重试)\nD -.-> B\nC ==> E((完))",
        );
        assert_eq!(output.matches("class=\"diagram-node ").count(), 5);
        assert_eq!(output.matches("class=\"diagram-edge\"").count(), 5);
        assert_eq!(output.matches("class=\"diagram-arrow\"").count(), 5);
        assert_eq!(output.matches("class=\"diagram-caption\"").count(), 2);
        assert!(output.contains("stroke-dasharray=") && output.contains("stroke-width=\"3\""));
        assert!(output.contains(">是</text>") && output.contains(">否</text>"));
        assert_eq!(output.matches("<circle").count(), 1);
        assert!(output.contains("Q"));
    }
    #[test]
    fn aliases_and_branches_preserve_node_identity() {
        let source = r#"graph LR; A["A ; B"] --> B & C; B & C --- D; D<-->E; E["结果<br/>更新"]"#;
        let output = chart(source);
        assert_eq!(output, chart(source));
        assert_eq!(output.matches("class=\"diagram-node ").count(), 5);
        assert_eq!(output.matches("class=\"diagram-arrow\"").count(), 4);
        assert_eq!(output.matches("class=\"diagram-edge\"").count(), 5);
        for token in [">A ; B<", ">结果<", ">更新<"] {
            assert!(output.contains(token))
        }
    }
    #[test]
    fn text_only_labels_and_no_active_grammar() {
        let svg = chart(
            r#"graph TD; a["<script>alert(1)</script>"] --> b["</text><image href='file:///tmp/data' onload='x'>"]"#,
        );
        for forbidden in [
            "<script",
            "<image",
            "<a ",
            "<foreignObject",
            "<style",
            "<use",
            "<iframe",
        ] {
            assert!(!svg.contains(forbidden))
        }
        assert!(svg.contains("&lt;script&gt;") && svg.contains("&lt;/text&gt;"));
        for bad in [
            "graph LR\nclick A \"https://example.org\"",
            "flowchart TD; A-->",
            "graph TD\nA-->B;style B fill:red",
            "%%{init: x}%%\ngraph LR; A",
            "graph AB; A",
            "graph TD; A[unclosed",
            "graph TD; A-->B@{shape:img}",
        ] {
            assert!(render("mermaid", bad).is_err(), "{bad}");
        }
    }
    #[test]
    fn disconnected_nodes_parallel_edges_reverse_directions_and_loops_are_finite() {
        for dir in ["LR", "RL", "TD", "TB", "BT"] {
            let svg = chart(&format!(
                "graph {dir}; a-->a; a --> b; b-->a; c; d --> a; f --> e; a --> b"
            ));
            assert_eq!(svg.matches("class=\"diagram-node ").count(), 6);
            assert_eq!(svg.matches("class=\"diagram-edge\"").count(), 6);
            assert!(!svg.contains("NaN") && !svg.contains("inf"));
        }
    }
    #[test]
    fn reject_excessive_work_before_generating_svg() {
        let many = (0..97)
            .map(|i| format!("x{i}"))
            .collect::<Vec<_>>()
            .join("-->");
        assert!(render("mermaid", &format!("graph TD\n{many}")).is_err());
        assert!(render("mermaid", &format!("graph LR; {}", "x-->y;".repeat(181))).is_err());
        assert!(render("mermaid", &" ".repeat(24577)).is_err());
        assert!(render("mermaid", &format!("graph TD; a[{}]", "x".repeat(241))).is_err());
        assert!(render("mermaid", "graph LR\nA[\0]").is_err());
    }
}
