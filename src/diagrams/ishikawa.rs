//! Ishikawa cause-and-effect diagrams. Each rib owns one column above or
//! below the backbone, and each secondary cause attaches to its own stem.
use super::{Label, Result, accent, arrow, chart_label, svg};
use std::fmt::Write;

struct Cause {
    label: Label,
    factors: Vec<Label>,
}
impl Cause {
    fn arm(&self) -> i32 {
        self.factors
            .iter()
            .map(|f| f.width + 18)
            .sum::<i32>()
            .max(44)
            + 20
            // A tall factor must also clear the diagonal rib above it.
            + self.factors.iter().map(|f| (f.height+29)/2).max().unwrap_or(0)
    }
    fn outer(&self) -> i32 {
        (self.label.height / 2).max(
            self.factors
                .iter()
                .map(|l| l.height + 29)
                .max()
                .unwrap_or(0),
        ) + 9
    }
    fn inner(&self) -> i32 {
        self.label.height / 2 + 14
    }
}
struct Rib {
    label: Label,
    causes: Vec<Cause>,
}
impl Rib {
    fn length(&self) -> i32 {
        (self
            .causes
            .iter()
            .map(|c| c.outer() + c.inner())
            .sum::<i32>()
            + 46)
            .max(90)
    }
    fn left(&self) -> i32 {
        (self.label.width / 2 + 18).max(
            self.causes
                .iter()
                .map(|c| c.label.width + c.arm() + 12)
                .max()
                .unwrap_or(88),
        )
    }
    fn skew(&self) -> i32 {
        (self.length() / 2).clamp(60, 108)
    }
    fn width(&self) -> i32 {
        self.left() + self.skew().max(self.label.width / 2 + 22) + 24
    }
    fn height(&self) -> i32 {
        self.length() + self.label.height + 22
    }
    fn draw(&self, out: &mut String, x: i32, mid: i32, index: usize) {
        let sign = if index.is_multiple_of(2) { -1 } else { 1 };
        let color = accent(index);
        let (cx, len, skew) = (x + self.left(), self.length(), self.skew());
        let end = mid + sign * len;
        write!(out,r#"<g class="fish-rib"><path class="fish-bone" d="M{cx} {end}L{} {mid}" fill="none" stroke="{color}" stroke-width="2.8"/>"#,cx+skew).unwrap();
        let heading = end + sign * (self.label.height / 2 + 10);
        tile(out, &self.label, cx, heading, color);
        let mut dist = 18;
        for c in &self.causes {
            dist += c.outer();
            let y = end - sign * dist;
            let px = cx as f64 + (dist * skew) as f64 / len as f64;
            let from = px.round() as i32 - c.arm();
            write!(out,r#"<g class="fish-cause"><path class="fish-stem" d="M{from} {y}H{px:.4}" stroke="{color}" stroke-width="2"/>"#).unwrap();
            c.label.draw(out, from - c.label.width / 2 - 8, y);
            let mut cursor = from + 8;
            for factor in &c.factors {
                let fx = cursor + factor.width / 2;
                write!(out,r#"<g class="fish-factor"><path d="M{fx} {}L{} {y}" stroke="{color}" stroke-width="1.5"/>"#,y+sign*22,fx+12).unwrap();
                factor.draw(out, fx, y + sign * (29 + factor.height / 2));
                out.push_str("</g>");
                cursor += factor.width + 18;
            }
            out.push_str("</g>");
            dist += c.inner();
        }
        out.push_str("</g>");
    }
}
fn tile(out: &mut String, label: &Label, x: i32, y: i32, color: &str) {
    let (w, h) = (label.width + 32, label.height + 20);
    write!(out,r#"<g font-weight="650"><rect x="{}" y="{}" width="{w}" height="{h}" rx="8" fill="{color}" fill-opacity=".15" stroke="{color}" stroke-width="1.6"/>"#,x-w/2,y-h/2).unwrap();
    label.draw(out, x, y);
    out.push_str("</g>");
}
fn parse(lines: &[(usize, &str)]) -> Result<(Label, Vec<Rib>)> {
    if lines.len() > 96 {
        return Err("鱼骨图最多支持 96 项".into());
    }
    let mut indents = vec![];
    let mut ribs: Vec<Rib> = vec![];
    let mut effect = None;
    for &(n, line) in lines {
        let text = line.trim_start();
        let indent = line[..line.len() - text.len()]
            .chars()
            .map(|c| if c == '\t' { 4 } else { 1 })
            .sum::<usize>();
        while indents.last().is_some_and(|&d| d >= indent) {
            indents.pop();
        }
        let label = chart_label(text, if indents.len() == 3 { 126 } else { 166 })
            .map_err(|e| format!("第 {n} 行{e}"))?;
        match indents.len() {
            0 if effect.is_none() => effect = Some(label),
            0 => return Err(format!("第 {n} 行请缩进原因，鱼骨图仅有一个结果")),
            1 => ribs.push(Rib {
                label,
                causes: vec![],
            }),
            2 => ribs.last_mut().unwrap().causes.push(Cause {
                label,
                factors: vec![],
            }),
            3 => ribs
                .last_mut()
                .unwrap()
                .causes
                .last_mut()
                .unwrap()
                .factors
                .push(label),
            _ => return Err(format!("第 {n} 行超过三层原因")),
        }
        indents.push(indent);
    }
    if ribs.is_empty() {
        return Err("请填写结果和缩进的原因".into());
    }
    Ok((effect.unwrap(), ribs))
}
pub(super) fn render(lines: &[(usize, &str)]) -> Result<String> {
    let (effect, ribs) = parse(lines)?;
    let mut heights = [effect.height / 2 + 26; 2];
    let mut width = 22;
    for (i, r) in ribs.iter().enumerate() {
        heights[i % 2] = heights[i % 2].max(r.height() + 18);
    }
    let mid = heights[0];
    let mut out = String::new();
    for (i, pair) in ribs.chunks(2).enumerate() {
        let column = pair.iter().map(Rib::width).max().unwrap();
        for (j, rib) in pair.iter().enumerate() {
            rib.draw(&mut out, width + (column - rib.width()) / 2, mid, i * 2 + j);
        }
        width += column;
    }
    let edge = width + 24;
    write!(out,r##"<path class="diagram-edge fish-spine" d="M14 {mid}H{}" fill="none" stroke="#526d74" stroke-width="3.6"/>"##,edge-7).unwrap();
    arrow(&mut out, (edge, mid), 1, 0);
    out.push_str(r#"<g class="fish-effect">"#);
    tile(
        &mut out,
        &effect,
        edge + effect.width / 2 + 16,
        mid,
        accent(0),
    );
    out.push_str("</g>");
    svg(
        edge + effect.width + 50,
        mid + heights[1],
        "ishikawa",
        "鱼骨图",
        &out,
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cause_parentage_follows_indentation() {
        let (effect, ribs) = parse(&[
            (2, " 问题"),
            (3, "   人"),
            (4, "     学习"),
            (5, "       经验"),
            (6, "     时间"),
            (7, "   环境"),
        ])
        .unwrap();
        assert_eq!(effect.lines, ["问题"]);
        assert_eq!(ribs.len(), 2);
        assert_eq!(ribs[0].causes[0].factors[0].lines, ["经验"]);
        assert!(ribs[0].causes[1].factors.is_empty());
        assert!(ribs[1].causes.is_empty());
    }
    #[test]
    fn no_multiple_effects_overflow_or_active_labels() {
        let draw = |s: &str| crate::diagrams::render("mermaid", &format!("ishikawa\n{s}"));
        for s in ["问题", "问题\n多余", "a\n b\n  c\n   d\n    e"] {
            assert!(draw(s).is_err())
        }
        assert!(draw(&format!("问题{}", "\n  原因".repeat(96))).is_err());
        let image = draw("问题\n  <image href='x'/>").unwrap();
        assert!(!image.contains("<image") && image.contains("&lt;image"));
    }
}
