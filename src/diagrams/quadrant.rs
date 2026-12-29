//! Four equal quadrants with exact point coordinates. Label placement is
//! independent of the data so resolving a collision cannot move a point.
use super::{Label, Result, accent, arrow, chart_label, decimal, escape, svg};
use std::fmt::Write;

type Axis = Vec<Label>;
#[derive(Default)]
struct Chart {
    title: Option<Label>,
    axes: [Axis; 2],
    names: [Option<Label>; 4],
    points: Vec<(Label, f64, f64)>,
}
fn insert(target: &mut Option<Label>, text: &str, max: i32) -> Result<()> {
    if target.is_some() {
        return Err("请勿重复定义标签".into());
    }
    *target = Some(chart_label(text, max)?);
    Ok(())
}
impl Chart {
    fn add(&mut self, text: &str) -> Result<()> {
        let (key, body) = text.split_once(char::is_whitespace).unwrap_or((text, ""));
        if key == "title" {
            return insert(&mut self.title, body, 490);
        }
        if matches!(key, "x-axis" | "y-axis") {
            let x = key == "x-axis";
            let axis = &mut self.axes[usize::from(!x)];
            if !axis.is_empty() {
                return Err("坐标轴标签重复".into());
            }
            for part in body.split("-->") {
                if axis.len() >= 2 {
                    return Err("每条坐标轴最多两个标签".into());
                }
                axis.push(chart_label(part, if x { 228 } else { 128 })?);
            }
            return Ok(());
        }
        if let Some(index) = key.strip_prefix("quadrant-") {
            let i = index
                .parse::<usize>()
                .ok()
                .filter(|n| (1..=4).contains(n))
                .ok_or("象限编号须为 1 至 4")?;
            return insert(&mut self.names[i - 1], body, 224);
        }
        if self.points.len() >= 64 {
            return Err("象限图最多支持 64 个点".into());
        }
        let (name, coords) = text
            .rsplit_once(':')
            .ok_or("请用「名称: [x, y]」标注数据点")?;
        let (x, y) = coords
            .trim()
            .strip_prefix('[')
            .and_then(|s| s.strip_suffix(']'))
            .and_then(|s| s.split_once(','))
            .ok_or("数据点需要两个坐标 [x, y]")?;
        let coord = |s: &str| {
            decimal(s)
                .filter(|n| (0.0..=1.0).contains(n))
                .ok_or("坐标应在 0 到 1 之间")
        };
        self.points
            .push((chart_label(name, 184)?, coord(x)?, coord(y)?));
        Ok(())
    }
}

#[derive(Clone, Copy)]
struct Area {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}
impl Area {
    fn contains(self, other: Self) -> bool {
        other.x >= self.x
            && other.y >= self.y
            && other.x + other.w <= self.x + self.w
            && other.y + other.h <= self.y + self.h
    }
    fn intersects(self, other: Self) -> bool {
        self.x < other.x + other.w
            && self.x + self.w > other.x
            && self.y < other.y + other.h
            && self.y + self.h > other.y
    }
    fn reserve(self, label: &Label, x: i32, y: i32, used: &mut Vec<Area>) -> bool {
        let (w, h) = (label.width + 14, label.height + 7);
        let candidate = Area {
            x: x - w / 2,
            y: y - h / 2,
            w,
            h,
        };
        if !self.contains(candidate) || used.iter().any(|&r| r.intersects(candidate)) {
            return false;
        }
        used.push(candidate);
        true
    }
}

fn label_position(
    plot: Area,
    label: &Label,
    (x, y): (i32, i32),
    used: &mut Vec<Area>,
) -> Option<(i32, i32)> {
    let (dx, dy) = (label.width / 2 + 19, label.height / 2 + 15);
    for (a, b) in [
        (0, -dy),
        (0, dy),
        (dx, 0),
        (-dx, 0),
        (dx, -dy),
        (-dx, -dy),
        (dx, dy),
        (-dx, dy),
    ] {
        let px = (x + a).clamp(
            plot.x + label.width / 2 + 9,
            plot.x + plot.w - label.width / 2 - 9,
        );
        let py = (y + b).clamp(
            plot.y + label.height / 2 + 5,
            plot.y + plot.h - label.height / 2 - 5,
        );
        // A label for a point near a divider must not imply that the
        // point belongs to the neighboring quadrant.
        let (cx, cy) = (plot.x + plot.w / 2, plot.y + plot.h / 2);
        if (px - cx) * (x - cx) < 0 || (py - cy) * (y - cy) < 0 {
            continue;
        }
        if plot.reserve(label, px, py, used) {
            return Some((px, py));
        }
    }
    None
}

pub(super) fn render(lines: &[(usize, &str)]) -> Result<String> {
    let mut chart = Chart::default();
    for &(n, line) in lines {
        chart.add(line).map_err(|e| format!("第 {n} 行{e}"))?;
    }
    if lines.is_empty() {
        return Err("请为象限图添加标签或数据点".into());
    }
    let Chart {
        title,
        axes: [x_axis, y_axis],
        names,
        points,
    } = chart;
    const SIDE: i32 = 520;
    let half = SIDE / 2;
    let top = 28 + title.as_ref().map_or(0, |s| s.height + 20);
    let left = 28 + y_axis.iter().map(|s| s.width + 12).max().unwrap_or(0);
    let width = left + SIDE + 28;
    let mut height = top + SIDE + 26 + x_axis.iter().map(|s| s.height + 12).max().unwrap_or(0);
    let plot = Area {
        x: left,
        y: top,
        w: SIDE,
        h: SIDE,
    };
    let mut out = String::new();
    if let Some(title) = title {
        out.push_str(r#"<g font-weight="650">"#);
        title.draw(&mut out, width / 2, 18 + title.height / 2);
        out.push_str("</g>");
    }
    for (i, label) in x_axis.iter().enumerate() {
        label.draw(
            &mut out,
            left + half / 2 + i as i32 * half,
            top + SIDE + 18 + label.height / 2,
        );
    }
    for (i, label) in y_axis.iter().enumerate() {
        label.draw(
            &mut out,
            (left - 10) / 2,
            top + SIDE - half / 2 - i as i32 * half,
        );
    }
    let positions: Vec<_> = points
        .iter()
        .map(|(_, x, y)| {
            (
                left as f64 + x * SIDE as f64,
                top as f64 + (1. - y) * SIDE as f64,
            )
        })
        .collect();
    let mut used = positions
        .iter()
        .map(|&(x, y)| Area {
            x: x.round() as i32 - 9,
            y: y.round() as i32 - 9,
            w: 18,
            h: 18,
        })
        .collect::<Vec<_>>();
    let mut rest = Vec::new();
    for (i, (col, row)) in [(1, 0), (0, 0), (0, 1), (1, 1)].into_iter().enumerate() {
        let (x, y) = (left + half * col, top + half * row);
        let tint = accent(i);
        write!(out,r#"<g class="quadrant-zone"><rect x="{x}" y="{y}" width="{half}" height="{half}" fill="{tint}" fill-opacity=".105" stroke="{tint}" stroke-opacity=".44"/>"#).unwrap();
        if let Some(name) = &names[i] {
            let area = Area {
                x,
                y,
                w: half,
                h: half,
            };
            let cx = x + half / 2;
            let start = if points.is_empty() {
                y + half / 2
            } else {
                y + name.height / 2 + 13
            };
            if let Some(cy) = (start..y + half)
                .step_by(8)
                .find(|&cy| area.reserve(name, cx, cy, &mut used))
            {
                out.push_str(r#"<g font-weight="650">"#);
                name.draw(&mut out, cx, cy);
                out.push_str("</g>");
            } else {
                rest.push((name, format!("第 {} 象限", i + 1), tint));
            }
        }
        out.push_str("</g>");
    }
    let (right, bottom) = (left + SIDE, top + SIDE);
    let (cx, cy) = (left + half, top + half);
    write!(out,r##"<path class="diagram-edge" fill="none" stroke="#71828c" stroke-width="1.3" d="M{left} {cy}H{} M{cx} {bottom}V{}"/>"##,right+12,top-12).unwrap();
    arrow(&mut out, (right + 14, cy), 1, 0);
    arrow(&mut out, (cx, top - 14), 0, -1);
    used.extend([
        Area {
            x: cx - 3,
            y: top,
            w: 6,
            h: SIDE,
        },
        Area {
            x: left,
            y: cy - 3,
            w: SIDE,
            h: 6,
        },
    ]);
    for (i, ((name, x, y), &(px, py))) in points.iter().zip(&positions).enumerate() {
        let same = positions[..i].iter().position(|p| *p == (px, py));
        let color = accent(same.unwrap_or(i));
        let title = escape(&name.lines.join(" "));
        write!(out,r#"<g class="quadrant-point"><title>{title} [{x}, {y}]</title><circle cx="{px:.6}" cy="{py:.6}" r="6.5" fill="{color}"/>"#).unwrap();
        if same.is_none()
            && let Some((nx, ny)) = label_position(
                plot,
                name,
                (px.round() as i32, py.round() as i32),
                &mut used,
            )
        {
            name.draw(&mut out, nx, ny);
        } else {
            rest.push((name, format!("[{x}, {y}]"), color))
        }
        out.push_str("</g>");
    }
    // Dense or coincident points keep their precise coordinates in a key.
    for (name, value, color) in rest {
        let meta = chart_label(&value, 220)?;
        let length = name.height.max(meta.height) + 16;
        let cy = height + length / 2;
        write!(
            out,
            r#"<g class="quadrant-key"><circle cx="25" cy="{cy}" r="6" fill="{color}"/>"#
        )
        .unwrap();
        name.draw(&mut out, 155, cy);
        meta.draw(&mut out, 406, cy);
        out.push_str("</g>");
        height += length;
    }
    svg(width, height + 8, "quadrant", "象限图", &out)
}

#[cfg(test)]
mod tests {
    use crate::diagrams::render;
    #[test]
    fn corners_match_normalized_cartesian_coordinates_and_zones() {
        let image=render("mermaid","quadrantChart\nquadrant-1 右上\nquadrant-3 左下\n甲: [0, 0]\n乙: [1.0, 1]\n丙: [.5, .5]").unwrap();
        for token in [
            r#"cx="28.000000" cy="548.000000""#,
            r#"cx="548.000000" cy="28.000000""#,
            r#"cx="288.000000" cy="288.000000""#,
            ">右上<",
            ">左下<",
        ] {
            assert!(image.contains(token), "{token}");
        }
        assert_eq!(image.matches("quadrant-zone").count(), 4);
        let dense = render(
            "mermaid",
            &format!("quadrantChart\n{}", "重叠点: [0.25, 0.75]\n".repeat(16)),
        )
        .unwrap();
        assert!(dense.contains("quadrant-key") && dense.contains("[0.25, 0.75]"));
    }
    #[test]
    fn invalid_points_and_configurations_fail_locally() {
        let chart = |s: &str| render("mermaid", &format!("quadrantChart\n{s}"));
        for bad in [
            "Q: [-1,1]",
            "Q: [NaN,1]",
            "Q: [1e900,2]",
            "P:[1.0001,0]",
            "A: [1]",
            "Z: [1, 0, 0]",
            "x-axis A -->",
            "quadrant-0 A",
            "quadrant-2 A\nquadrant-2 B",
            "classDef blue fill:red",
            "P: [1,1] color:blue",
        ] {
            assert!(chart(bad).is_err(), "{bad}");
        }
        assert!(chart(&"P: [0,0]\n".repeat(65)).is_err());
        let xml = chart("</title><image href='x'>: [0,0]").unwrap();
        assert!(xml.contains("&lt;image") && !xml.contains("<image"));
    }
}
