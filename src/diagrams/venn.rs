//! One to three named sets. A label is placed entirely inside its exact
//! membership region, not at an arbitrary average of its circles' centers.
use super::{Label, Result, accent, chart_label, csv_fields, decimal, svg};
use std::f64::consts::PI;
use std::fmt::Write;

struct Region {
    mask: u8,
    size: Option<f64>,
    lines: Vec<Label>,
    indent: usize,
}
#[derive(Default)]
struct Diagram {
    title: Option<Label>,
    keys: Vec<String>,
    regions: Vec<Region>,
}
impl Diagram {
    fn add(&mut self, line: &str) -> Result<()> {
        let text = line.trim_start();
        let indent = line.len() - text.len();
        let (kind, rest) = text.split_once(char::is_whitespace).ok_or("请填写名称")?;
        if kind == "title" {
            if self.title.is_some() {
                return Err("标题重复".into());
            }
            self.title = Some(chart_label(rest, 454)?);
            return Ok(());
        }
        let mut quote = false;
        let mut size = None;
        let mut body = rest;
        for (at, c) in rest.char_indices() {
            if c == '"' {
                quote = !quote
            }
            if c == ':' && !quote {
                size = Some(
                    decimal(&rest[at + 1..])
                        .filter(|v| *v > 0.)
                        .ok_or("集合大小必须为正数")?,
                );
                body = rest[..at].trim_end();
                break;
            }
        }
        if quote {
            return Err("请补齐标签引号".into());
        }
        let (ids, caption) = if let Some((ids, b)) = body.split_once('[') {
            (ids, Some(b.strip_suffix(']').ok_or("请补齐标签方括号")?))
        } else {
            (body, None)
        };
        let names = csv_fields(ids)?;
        if names.iter().any(|s| s.is_empty() || s.len() > 180) {
            return Err("请检查集合名称".into());
        }
        let name = caption.unwrap_or(&names[0]);
        let mask = match kind {
            "set" if names.len() == 1 => {
                if self.keys.len() >= 3 {
                    return Err("当前支持最多三个集合".into());
                }
                if self.keys.contains(&names[0]) {
                    return Err("集合已声明".into());
                }
                self.keys.push(names[0].clone());
                1 << (self.keys.len() - 1)
            }
            "union" if names.len() >= 2 => {
                let mut bits = 0;
                for s in &names {
                    let id = self
                        .keys
                        .iter()
                        .position(|k| k == s)
                        .ok_or("请先声明交叠区域的集合")?;
                    if bits & (1 << id) != 0 {
                        return Err("交叠区域包含重复集合".into());
                    }
                    bits |= 1 << id;
                }
                bits
            }
            "text" if names.len() == 1 && size.is_none() => {
                let region = self
                    .regions
                    .last_mut()
                    .filter(|r| r.indent < indent)
                    .ok_or("text 必须缩进到集合或交叠区域内")?;
                if region.lines.len() >= 6 {
                    return Err("区域文字过多".into());
                }
                region.lines.push(chart_label(name, 126)?);
                return Ok(());
            }
            _ => return Err("请使用 set、union 或缩进的 text".into()),
        };
        if self.regions.iter().any(|r| r.mask == mask) {
            return Err("交叠区域重复".into());
        }
        let lines = if kind == "union" && caption.is_none() {
            vec![]
        } else {
            vec![chart_label(name, if kind == "union" { 104 } else { 146 })?]
        };
        self.regions.push(Region {
            mask,
            size,
            lines,
            indent,
        });
        Ok(())
    }
}

#[derive(Clone, Copy)]
struct Circle {
    x: f64,
    y: f64,
    r: f64,
}
fn area(a: f64, b: f64, d: f64) -> f64 {
    if d >= a + b {
        return 0.;
    }
    if d <= (a - b).abs() {
        return PI * a.min(b).powi(2);
    }
    let segment = |a: f64, b: f64| {
        let angle = ((d * d + a * a - b * b) / (2. * d * a))
            .clamp(-1., 1.)
            .acos();
        a * a * (angle - angle.sin() * angle.cos())
    };
    segment(a, b) + segment(b, a)
}
fn circles(diagram: &Diagram) -> Result<Vec<Circle>> {
    let n = diagram.keys.len();
    if n == 0 {
        return Err("请先用 set 声明集合".into());
    }
    let sizes = |mask| {
        diagram
            .regions
            .iter()
            .find(|r| r.mask == mask)
            .and_then(|r| r.size)
    };
    let mut c = vec![
        Circle {
            x: 0.,
            y: 0.,
            r: 1.
        };
        n
    ];
    let overlaps = |mask| diagram.regions.iter().any(|r| r.mask & mask == mask);
    if n == 1 {
        return Ok(c);
    }
    if n == 2 {
        let (a, b) = (sizes(1).unwrap_or(1.), sizes(2).unwrap_or(1.));
        let big = a.max(b);
        c[0].r = (a / big).sqrt();
        c[1].r = (b / big).sqrt();
        let mut end = c[0].r + c[1].r;
        c[1].x = if !overlaps(3) {
            end + 0.16
        } else if let Some(common) = sizes(3) {
            if sizes(1).is_none() || sizes(2).is_none() || common >= a.min(b) {
                return Err("请指定两个集合大小，交叠量应小于任一集合".into());
            }
            let mut start = (c[0].r - c[1].r).abs();
            for _ in 0..48 {
                let d = (start + end) / 2.;
                if area(c[0].r, c[1].r, d) > PI * common / big {
                    start = d
                } else {
                    end = d
                }
            }
            end
        } else {
            end - 0.74 * c[0].r.min(c[1].r)
        };
        return Ok(c);
    }
    if diagram.regions.iter().any(|r| r.size.is_some()) {
        return Err("按数值缩放当前仅支持两集合图".into());
    }
    let pairs = [3, 5, 6]
        .into_iter()
        .filter(|&mask| overlaps(mask))
        .collect::<Vec<_>>();
    match pairs.as_slice() {
        [] => {
            c[1].x = 2.14;
            c[2].x = 4.28;
        }
        [one] => {
            let side = one.trailing_zeros() as usize;
            c[side].x = 1.18;
            c[(7 ^ one).trailing_zeros() as usize].x = 3.32;
        }
        [one, two] => {
            c[(one ^ (*one & *two)).trailing_zeros() as usize].x = -1.36;
            c[(two ^ (*one & *two)).trailing_zeros() as usize].x = 1.36;
        }
        _ => {
            c[0].x = -0.54;
            c[1].x = 0.54;
            c[2].y = 0.54 * 3.0_f64.sqrt();
        }
    }
    Ok(c)
}

// Maximize signed clearance from every boundary. A disk no larger than
// that clearance is inside every owner and outside every non-owner.
fn center(circles: &[Circle], mask: u8) -> (f64, f64, f64) {
    let c = circles[mask.trailing_zeros() as usize];
    let mut best = (c.x, c.y, -1.);
    let mut step = c.r / 16.;
    for pass in [16, 3, 3, 3] {
        let (x, y, _) = best;
        for i in -pass..=pass {
            for j in -pass..=pass {
                let (px, py) = (x + i as f64 * step, y + j as f64 * step);
                let radius = circles
                    .iter()
                    .enumerate()
                    .map(|(k, s)| {
                        let inside = s.r - (s.x - px).hypot(s.y - py);
                        if mask & (1 << k) == 0 {
                            -inside
                        } else {
                            inside
                        }
                    })
                    .fold(f64::INFINITY, f64::min);
                if radius > best.2 {
                    best = (px, py, radius)
                }
            }
        }
        step /= 3.;
    }
    best
}

pub(super) fn render(lines: &[(usize, &str)]) -> Result<String> {
    let mut chart = Diagram::default();
    for &(line, text) in lines {
        chart.add(text).map_err(|e| format!("第 {line} 行{e}"))?
    }
    let circles = circles(&chart)?;
    let mut scale = if circles.len() == 3 {
        152.0_f64
    } else {
        124.0_f64
    };
    let mut anchors = vec![];
    for region in &chart.regions {
        let (x, y, r) = center(&circles, region.mask);
        let h = region.lines.iter().map(|l| l.height + 5).sum::<i32>();
        let w = region.lines.iter().map(|l| l.width).max().unwrap_or(0);
        if r <= 0. || scale > 1024. {
            return Err("区域过小，无法容纳文字".into());
        }
        if h != 0 {
            scale = scale.max((8. + (w as f64).hypot(h as f64) / 2.) / r)
        }
        anchors.push((x, y, h));
    }
    if scale > 1024. {
        return Err("交叠区域文字太长，请缩短后重试".into());
    }
    let heading = chart.title.as_ref().map_or(0, |t| t.height + 22);
    let bounds = |axis: fn(&Circle) -> f64| {
        let low = circles
            .iter()
            .map(|c| axis(c) - c.r)
            .fold(f64::INFINITY, f64::min);
        let high = circles
            .iter()
            .map(|c| axis(c) + c.r)
            .fold(f64::NEG_INFINITY, f64::max);
        (low, ((high - low) * scale).ceil() as i32)
    };
    let (x0, w) = bounds(|c| c.x);
    let (y0, h) = bounds(|c| c.y);
    let width = 36 + w.max(chart.title.as_ref().map_or(0, |t| t.width));
    let point = |x: f64, y: f64| {
        (
            (x - x0) * scale + (width - w) as f64 / 2.,
            (y - y0) * scale + (heading + 18) as f64,
        )
    };
    let mut out = String::new();
    if let Some(t) = chart.title {
        out.push_str(r#"<g font-weight="650">"#);
        t.draw(&mut out, width / 2, 16 + t.height / 2);
        out.push_str("</g>")
    }
    for (i, c) in circles.iter().enumerate() {
        let (x, y) = point(c.x, c.y);
        let color = accent(i);
        write!(out,r#"<circle class="venn-set" cx="{x:.5}" cy="{y:.5}" r="{:.5}" fill="{color}" fill-opacity=".22" stroke="{color}" stroke-width="2"/>"#,c.r*scale).unwrap();
    }
    for (r, (x, y, h)) in chart.regions.iter().zip(anchors) {
        let (x, y) = point(x, y);
        let mut top = y.round() as i32 - h / 2;
        let role = if r.mask.count_ones() > 1 {
            "venn-overlap"
        } else {
            "venn-label"
        };
        write!(out, r#"<g class="{role}">"#).unwrap();
        for (j, l) in r.lines.iter().enumerate() {
            let weight = if j == 0 { 600 } else { 400 };
            write!(out, r#"<g font-weight="{weight}">"#).unwrap();
            l.draw(&mut out, x.round() as i32, top + l.height / 2);
            out.push_str("</g>");
            top += l.height + 5;
        }
        out.push_str("</g>");
    }
    svg(width, h + heading + 36, "venn", "维恩图", &out)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn two_area_weights_and_overlap_match_their_numeric_ratios() {
        let mut d = Diagram::default();
        for l in ["set A[甲]:20", "set B[乙]:12", "union B,A[共同]:3"] {
            d.add(l).unwrap()
        }
        let c = circles(&d).unwrap();
        assert!((c[1].r * c[1].r - 0.6).abs() < 1e-10);
        assert!((area(c[0].r, c[1].r, c[1].x) / PI - 0.15).abs() < 1e-10);
    }
    #[test]
    fn reject_nonexistent_or_repeated_members_and_inert_styles() {
        for body in [
            "union A,B",
            "set A\nset A",
            "set A\nset B\nunion A,B\nunion B,A",
            "set A\nset B\nunion A,A",
            "set A\ntext t",
            "set A\nstyle A fill:red",
            "set A:2\nset B:3\nunion A,B:4",
        ] {
            assert!(
                crate::diagrams::render("mermaid", &format!("venn\n{body}")).is_err(),
                "{body}"
            )
        }
        let xml =
            crate::diagrams::render("mermaid", "venn-beta\nset A[\"<image href='x'/>\"]").unwrap();
        assert!(xml.contains("&lt;image") && !xml.contains("<image"));
    }
}
