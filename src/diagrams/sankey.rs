//! Layered flow conservation. A long link reserves its width in every
//! crossed layer, so it cannot pass through a third node or its caption.
use super::{Label, Result, accent, chart_label, csv_fields, escape, svg};
use std::fmt::Write;

// Fixed precision avoids displaying floating point noise in node totals.
const BASE: u128 = 1_000_000_000;
fn amount(s: &str) -> Option<u128> {
    let (a, b) = s.split_once('.').unwrap_or((s, ""));
    if a.len() > 12 || b.len() > 9 || !a.bytes().chain(b.bytes()).all(|b| b.is_ascii_digit()) {
        return None;
    }
    let n = if a.is_empty() {
        0
    } else {
        a.parse::<u128>().ok()?
    };
    let d = if b.is_empty() {
        0
    } else {
        b.parse::<u128>().ok()? * 10_u128.pow(9 - b.len() as u32)
    };
    let v = n * BASE + d;
    (v > 0).then_some(v)
}
fn display(v: u128) -> String {
    format!("{}.{:09}", v / BASE, v % BASE)
        .trim_end_matches('0')
        .trim_end_matches('.')
        .into()
}
#[derive(Default)]
struct Node {
    name: String,
    incoming: u128,
    outgoing: u128,
    rank: usize,
}
impl Node {
    fn value(&self) -> u128 {
        self.incoming.max(self.outgoing)
    }
}
struct Flow {
    from: usize,
    to: usize,
    value: u128,
}
fn index(nodes: &mut Vec<Node>, s: &str) -> Result<usize> {
    if let Some(i) = nodes.iter().position(|n| n.name == s) {
        return Ok(i);
    }
    if nodes.len() >= 96 {
        return Err("最多支持 96 个节点".into());
    }
    chart_label(s, 172)?;
    nodes.push(Node {
        name: s.into(),
        ..Default::default()
    });
    Ok(nodes.len() - 1)
}
fn parse(lines: &[(usize, &str)]) -> Result<(Vec<Node>, Vec<Flow>)> {
    let mut nodes = vec![];
    let mut flows = vec![];
    if lines.is_empty() || lines.len() > 180 {
        return Err("请添加 1 至 180 条流量记录".into());
    }
    for &(n, line) in lines {
        let err = |e: String| format!("第 {n} 行{e}");
        let row = csv_fields(line).map_err(err)?;
        let [source, dest, num] = row.as_slice() else {
            return Err(format!("第 {n} 行需要来源、去向、流量三列"));
        };
        let value = amount(num).ok_or_else(|| format!("第 {n} 行流量必须为正数"))?;
        let from = index(&mut nodes, source).map_err(err)?;
        let to = index(&mut nodes, dest).map_err(err)?;
        nodes[from].outgoing += value;
        nodes[to].incoming += value;
        flows.push(Flow { from, to, value });
    }
    let mut degree = vec![0; nodes.len()];
    for f in &flows {
        degree[f.to] += 1;
    }
    let mut queue = (0..nodes.len())
        .filter(|&i| degree[i] == 0)
        .collect::<Vec<_>>();
    let mut seen = 0;
    while let Some(i) = queue.pop() {
        seen += 1;
        for f in flows.iter().filter(|f| f.from == i) {
            nodes[f.to].rank = nodes[f.to].rank.max(nodes[i].rank + 1);
            degree[f.to] -= 1;
            if degree[f.to] == 0 {
                queue.push(f.to)
            }
        }
    }
    if seen < nodes.len() {
        return Err("桑基图不能包含回环，请检查流向".into());
    }
    let steps = flows
        .iter()
        .map(|f| nodes[f.to].rank - nodes[f.from].rank)
        .sum::<usize>();
    if steps > 768 {
        return Err("桑基图跨层连接过多，请拆分图表".into());
    }
    Ok((nodes, flows))
}
struct Spot {
    label: Label,
    total: Label,
    top: f64,
    x: i32,
    inset: f64,
    outset: f64,
}
impl Spot {
    fn head(&self) -> i32 {
        self.label.height + self.total.height + 8
    }
    fn half(&self) -> i32 {
        self.label.width.max(self.total.width) / 2 + 10
    }
}

pub(super) fn render(lines: &[(usize, &str)]) -> Result<String> {
    let (nodes, flows) = parse(lines)?;
    let count = 1 + nodes.iter().map(|n| n.rank).max().unwrap();
    let mut levels = vec![vec![]; count];
    let mut spots = vec![];
    for (i, n) in nodes.iter().enumerate() {
        levels[n.rank].push(i);
        spots.push(Spot {
            label: chart_label(&n.name, 172)?,
            total: chart_label(&display(n.value()), 244)?,
            top: 0.,
            x: 0,
            inset: 0.,
            outset: 0.,
        });
    }
    let mut total = vec![0; count];
    let mut space = vec![0; count];
    let mut sizes = vec![0; count];
    for (l, ids) in levels.iter().enumerate() {
        for &id in ids {
            total[l] += nodes[id].value();
            space[l] += spots[id].head() + 20;
            sizes[l] = sizes[l].max(spots[id].half());
        }
    }
    for f in &flows {
        for q in &mut total[nodes[f.from].rank + 1..nodes[f.to].rank] {
            *q += f.value;
        }
    }
    let scale = 300. / *total.iter().max().unwrap() as f64;
    let heights = total
        .iter()
        .zip(&space)
        .map(|(&flow, &gap)| flow as f64 * scale + gap as f64)
        .collect::<Vec<_>>();
    let height = heights.iter().copied().fold(0., f64::max).ceil() as i32 + 32;
    let mut cross = vec![0.; count];
    let mut middle = vec![0; count];
    let mut width = 20;
    for (i, level) in levels.iter().enumerate() {
        let mut y = (height as f64 - heights[i]) / 2.;
        middle[i] = width + sizes[i];
        width += 2 * sizes[i] + 94;
        for &id in level {
            let n = &nodes[id];
            let s = &mut spots[id];
            y += s.head() as f64;
            s.top = y;
            s.x = middle[i];
            s.inset = y + (n.value() - n.incoming) as f64 * scale / 2.;
            s.outset = y + (n.value() - n.outgoing) as f64 * scale / 2.;
            y += n.value() as f64 * scale + 20.;
        }
        cross[i] = y;
    }
    // Edges leave each level in destination order. A constant vertical
    // difference between the two curves encodes the original amount.
    let mut order = (0..flows.len()).collect::<Vec<_>>();
    order.sort_by_key(|&i| flows[i].to);
    let mut paths = vec![String::new(); flows.len()];
    for i in order {
        let f = &flows[i];
        let (first, last) = (nodes[f.from].rank, nodes[f.to].rank);
        let thick = f.value as f64 * scale;
        let mut ys = vec![spots[f.from].outset];
        spots[f.from].outset += thick;
        for level in &mut cross[first + 1..last] {
            ys.push(*level);
            *level += thick;
        }
        ys.push(spots[f.to].inset);
        spots[f.to].inset += thick;
        let path = &mut paths[i];
        let color = accent(f.from);
        let desc = format!(
            "{} → {} · {}",
            nodes[f.from].name,
            nodes[f.to].name,
            display(f.value)
        );
        write!(
            path,
            r#"<path class="sankey-link" fill="{color}" fill-opacity=".42" d="M{} {:.8}"#,
            middle[first] + 8,
            ys[0]
        )
        .unwrap();
        for j in first..last {
            let a = middle[j] + sizes[j];
            let b = middle[j + 1] - sizes[j + 1];
            let m = (a + b) / 2;
            let (y, z) = (ys[j - first], ys[j - first + 1]);
            write!(path, "H{a}C{m} {y:.8} {m} {z:.8} {b} {z:.8}").unwrap();
        }
        write!(path, "H{}v{thick:.8}", middle[last] - 8).unwrap();
        for j in (first..last).rev() {
            let a = middle[j] + sizes[j];
            let b = middle[j + 1] - sizes[j + 1];
            let m = (a + b) / 2;
            let (y, z) = (ys[j - first] + thick, ys[j - first + 1] + thick);
            write!(path, "H{b}C{m} {z:.8} {m} {y:.8} {a} {y:.8}").unwrap();
        }
        write!(
            path,
            "H{}Z\"><title>{}</title></path>",
            middle[first] + 8,
            escape(&desc)
        )
        .unwrap();
    }
    let mut out = paths.concat();
    for (i, s) in spots.iter().enumerate() {
        let color = accent(i);
        let thick = nodes[i].value() as f64 * scale;
        write!(out,r#"<g class="sankey-node"><rect fill="{color}" x="{}" y="{:.8}" width="16" height="{thick:.8}" rx="2"/><g font-weight="600">"#,s.x-8,s.top).unwrap();
        let y = s.top.round() as i32;
        s.label
            .draw(&mut out, s.x, y - s.head() + s.label.height / 2);
        out.push_str(r#"</g><g font-size="13">"#);
        s.total.draw(&mut out, s.x, y - 7 - s.total.height / 2);
        out.push_str("</g></g>");
    }
    svg(width - 74, height, "sankey", "桑基图", &out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn quoted_sources_merge_into_one_node_with_an_exact_total() {
        let (nodes, flows) = parse(&[
            (1, "\"甲,乙\", \"汇\"\"合\", 0.1"),
            (2, "丙,\"汇\"\"合\",.2"),
            (3, "\"汇\"\"合\",出口,0.3"),
        ])
        .unwrap();
        assert_eq!(nodes.len(), 4);
        assert_eq!(flows[0].to, flows[1].to);
        assert_eq!(nodes[1].name, "汇\"合");
        assert_eq!(display(nodes[1].incoming), "0.3");
        assert_eq!(nodes[1].incoming, nodes[1].outgoing);
        assert_eq!(nodes[3].rank, 2);
    }
    #[test]
    fn reject_malformed_values_cycles_and_unbounded_records() {
        let draw = |s: &str| crate::diagrams::render("mermaid", &format!("sankey\n{s}"));
        for bad in [
            "a,b,0",
            "a,b,-1",
            "a,b,1e3",
            "a,b,c,d",
            "a,a,1",
            "a,b,1\nb,a,1",
            "\"a,b,1",
            "\"a\"x,b,1",
            ",b,2",
            "a,b,NaN",
        ] {
            assert!(draw(bad).is_err(), "{bad}")
        }
        assert!(draw(&"a,b,1\n".repeat(181)).is_err());
        let chain = (0..40)
            .map(|i| format!("{i},{},1\n", i + 1))
            .collect::<String>();
        assert!(draw(&(chain + &"0,40,2\n".repeat(20))).is_err());
        let image = draw("甲,<image href='x'/>,10").unwrap();
        assert!(image.contains("&lt;image") && !image.contains("<image"));
    }
}
