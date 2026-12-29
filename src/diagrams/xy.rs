//! A common scale for line and bar series, including a true zero baseline
//! when zero lies inside the requested domain. Categories stay in source order.
use super::{Label, Result, accent, chart_label, decimal, svg};
use std::fmt::Write;

#[derive(Default)]
struct Axis {
    title: Option<Label>,
    range: Option<(f64, f64)>,
    labels: Vec<Label>,
}
struct Series {
    name: Option<Label>,
    values: Vec<f64>,
    bars: bool,
    line: usize,
}
#[derive(Default)]
struct Chart {
    title: Option<Label>,
    x: Option<Axis>,
    y: Option<Axis>,
    series: Vec<Series>,
}

fn label(raw: &str, width: i32) -> Result<Label> {
    let text = raw.trim();
    if text.starts_with('"') != text.ends_with('"') || text.trim_matches('"').contains('"') {
        return Err("请检查标签的引号".into());
    }
    chart_label(text, width)
}
fn optional(text: &str, width: i32) -> Result<Option<Label>> {
    (!text.trim().is_empty())
        .then(|| label(text, width))
        .transpose()
}
fn list(text: &str) -> Result<(&str, Vec<&str>)> {
    let (name, tail) = text.split_once('[').ok_or("请将数据放在方括号内")?;
    let body = tail.strip_suffix(']').ok_or("请补齐数据的右方括号")?;
    let mut items = vec![];
    let mut quote = false;
    let mut start = 0;
    for (i, c) in body.char_indices() {
        match c {
            '"' => quote = !quote,
            ',' if !quote => {
                items.push(body[start..i].trim());
                start = i + 1;
            }
            '[' | ']' if !quote => return Err("不支持嵌套的数据组".into()),
            _ => {}
        }
    }
    if quote {
        return Err("请补齐数据标签的引号".into());
    }
    items.push(body[start..].trim());
    if items.len() > 60 || items.iter().any(|s| s.is_empty()) {
        return Err("请填写 1 至 60 个非空数据项".into());
    }
    Ok((name.trim(), items))
}
fn axis(text: &str, x: bool) -> Result<Axis> {
    let mut axis = Axis::default();
    let name = if text.contains('[') {
        if !x {
            return Err("数值轴不能用分类标签".into());
        }
        let (name, parts) = list(text)?;
        axis.labels = parts
            .into_iter()
            .map(|s| label(s, 154))
            .collect::<Result<_>>()?;
        name
    } else if let Some((left, right)) = text.split_once("-->") {
        let (name, min) = left
            .trim_end()
            .rsplit_once(char::is_whitespace)
            .unwrap_or(("", left));
        let start = decimal(min).ok_or("请填写有效的坐标下限")?;
        let end = decimal(right).ok_or("请填写有效的坐标上限")?;
        if start >= end {
            return Err("坐标上限必须大于下限".into());
        }
        axis.range = Some((start, end));
        name
    } else {
        if text.is_empty() || text.contains("->") || text.contains(']') {
            return Err("请填写轴名或「下限 --> 上限」".into());
        }
        text
    };
    axis.title = optional(name, 240)?;
    Ok(axis)
}
impl Chart {
    fn add(&mut self, line: usize, text: &str) -> Result<()> {
        let (key, body) = text.split_once(char::is_whitespace).unwrap_or((text, ""));
        let body = body.trim();
        match key {
            "title" if self.title.is_none() => self.title = Some(label(body, 470)?),
            "x-axis" if self.x.is_none() => self.x = Some(axis(body, true)?),
            "y-axis" if self.y.is_none() => self.y = Some(axis(body, false)?),
            "bar" | "line" => {
                if self.series.len() >= 8 {
                    return Err("最多支持 8 组数据".into());
                }
                let (name, parts) = list(body)?;
                let values = parts
                    .iter()
                    .map(|s| decimal(s).ok_or("请填写有效的十进制数值"))
                    .collect::<std::result::Result<Vec<_>, _>>()?;
                self.series.push(Series {
                    name: optional(name, 178)?,
                    values,
                    bars: key == "bar",
                    line,
                });
            }
            "title" | "x-axis" | "y-axis" => return Err("标题或坐标轴重复".into()),
            _ => return Err("只支持标题、坐标轴、bar 与 line 数据".into()),
        }
        Ok(())
    }
}
fn display(n: f64) -> String {
    if n == 0. {
        return "0".into();
    }
    if n.abs() < 1e-8 {
        return format!("{n:.5e}");
    }
    let digits = (12. - n.abs().log10().floor()).clamp(0., 11.) as usize;
    if digits == 0 {
        return format!("{n:.0}");
    }
    format!("{n:.digits$}")
        .trim_end_matches('0')
        .trim_end_matches('.')
        .to_owned()
}
fn categories(x: &Axis, n: usize) -> Result<Vec<Label>> {
    if !x.labels.is_empty() {
        if x.labels.len() != n {
            return Err("分类标签数量与数据项数量不一致".into());
        }
        return Ok(x.labels.clone());
    }
    let (a, b) = x.range.unwrap_or((1., n as f64));
    (0..n)
        .map(|i| {
            let t = if n == 1 {
                0.
            } else {
                i as f64 / (n - 1) as f64
            };
            chart_label(&display(a + t * (b - a)), 220)
        })
        .collect()
}
fn scale(y: &Axis, series: &[Series]) -> Result<((f64, f64), i32)> {
    let (mut lo, mut hi) = (0.0_f64, 0.0_f64);
    for row in series {
        if row.values.len() != series[0].values.len() {
            return Err(format!("第 {} 行数据项数量与首组不一致", row.line));
        }
        for &v in &row.values {
            if let Some((a, b)) = y.range
                && !(a..=b).contains(&v)
            {
                return Err(format!("第 {} 行数据超出数值轴范围", row.line));
            }
            lo = lo.min(v);
            hi = hi.max(v);
        }
    }
    if let Some(range) = y.range {
        return Ok((range, 5));
    }
    if lo == hi {
        return Ok(((0., 1.), 5));
    }
    // Aim for about five readable intervals with a labeled zero tick.
    let rough = (hi - lo) / 5.;
    let pow = 10.0_f64.powf(rough.log10().floor());
    let step = [1., 2., 2.5, 5., 10.]
        .into_iter()
        .find(|n| n * pow >= rough)
        .unwrap_or(10.)
        * pow;
    let low = (lo / step).floor() * step;
    let high = (hi / step).ceil() * step;
    Ok(((low, high), ((high - low) / step).round() as i32))
}
fn max_width(labels: &[Label]) -> i32 {
    labels.iter().map(|s| s.width).max().unwrap_or(0)
}
fn max_height(labels: &[Label]) -> i32 {
    labels.iter().map(|s| s.height).max().unwrap_or(0)
}
fn heading_size(label: Option<&Label>) -> i32 {
    label.map_or(0, |s| s.height + 14)
}
fn caption(out: &mut String, label: &Label, x: i32, top: i32) {
    out.push_str(r#"<g font-weight="600">"#);
    label.draw(out, x, top + label.height / 2);
    out.push_str("</g>");
}

struct Plot {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    horizontal: bool,
    domain: (f64, f64),
    step: f64,
}
impl Plot {
    fn point(&self, along: f64, value: f64) -> (f64, f64) {
        let fraction = (value - self.domain.0) / (self.domain.1 - self.domain.0);
        if self.horizontal {
            (
                self.x as f64 + fraction * self.w as f64,
                self.y as f64 + along,
            )
        } else {
            (
                self.x as f64 + along,
                self.y as f64 + (1. - fraction) * self.h as f64,
            )
        }
    }
    fn grid(&self, out: &mut String, cats: &[Label], ticks: &[(f64, Label)]) {
        let (x, y, right, bottom) = (self.x, self.y, self.x + self.w, self.y + self.h);
        for (value, label) in ticks {
            let (a, b) = self.point(0., *value);
            let (tx, ty, path) = if self.horizontal {
                (
                    a.round() as i32,
                    bottom + 21,
                    format!("M{a:.2} {y}V{bottom}"),
                )
            } else {
                (
                    x - 14 - label.width / 2,
                    b.round() as i32,
                    format!("M{x} {b:.2}H{right}"),
                )
            };
            write!(
                out,
                r##"<g class="xy-tick"><path stroke="#7b8a92" stroke-opacity=".32" d="{path}"/>"##
            )
            .unwrap();
            label.draw(out, tx, ty);
            out.push_str("</g>");
        }
        for (i, label) in cats.iter().enumerate() {
            let offset = (self.step * (i as f64 + 0.5)).round() as i32;
            let (tx, ty) = if self.horizontal {
                (x - 14 - label.width / 2, y + offset)
            } else {
                (x + offset, bottom + 14 + label.height / 2)
            };
            out.push_str(r#"<g class="xy-category">"#);
            label.draw(out, tx, ty);
            out.push_str("</g>");
        }
        let (a, b) = self.point(0., 0.0_f64.clamp(self.domain.0, self.domain.1));
        let path = if self.horizontal {
            format!("M{a:.2} {y}V{bottom}")
        } else {
            format!("M{x} {b:.2}H{right}")
        };
        write!(
            out,
            r##"<path class="xy-baseline" stroke="#81929b" stroke-width="1.5" d="{path}"/>"##
        )
        .unwrap();
    }
    fn bars(&self, out: &mut String, series: &Series, color: &str, slot: i32, count: i32) {
        let group = (self.step * 0.72).min(44. * count as f64);
        let dw = group / count as f64;
        let thickness = dw - 3.;
        let zero = 0.0_f64.clamp(self.domain.0, self.domain.1);
        for (i, &v) in series.values.iter().enumerate() {
            let start = (i as f64 + 0.5) * self.step - group / 2. + slot as f64 * dw + 1.5;
            let (x0, y0) = self.point(start, zero);
            let (x1, y1) = self.point(start + thickness, v);
            let (x, y, w, h) = (x0.min(x1), y0.min(y1), (x1 - x0).abs(), (y1 - y0).abs());
            write!(out,r#"<rect class="xy-bar" x="{x:.3}" y="{y:.3}" width="{w:.3}" height="{h:.3}" fill="{color}" fill-opacity=".78" rx="2"><title>{v}</title></rect>"#).unwrap();
        }
    }
    fn trace(&self, out: &mut String, series: &Series, color: &str) {
        let points = series
            .values
            .iter()
            .enumerate()
            .map(|(i, &v)| self.point((i as f64 + 0.5) * self.step, v))
            .collect::<Vec<_>>();
        write!(out,r#"<g class="xy-line" fill="{color}"><path stroke="{color}" stroke-width="3" fill="none" stroke-linejoin="round" d=""#).unwrap();
        for (i, (x, y)) in points.iter().enumerate() {
            let op = if i == 0 { 'M' } else { 'L' };
            write!(out, "{op}{x:.3} {y:.3}").unwrap();
        }
        out.push_str(r#""/>"#);
        for ((x, y), v) in points.iter().zip(&series.values) {
            write!(
                out,
                r#"<circle cx="{x:.3}" cy="{y:.3}" r="4.5"><title>{v}</title></circle>"#
            )
            .unwrap();
        }
        out.push_str("</g>");
    }
}

fn legend(out: &mut String, width: i32, top: &mut i32, rows: &[Series]) {
    let named = rows
        .iter()
        .enumerate()
        .filter_map(|(i, s)| Some((s.name.as_ref()?, s.bars, accent(i))))
        .collect::<Vec<_>>();
    let cols = ((width - 28) / 222).max(1) as usize;
    for row in named.chunks(cols) {
        let mut left = (width - row.len() as i32 * 222) / 2;
        let h = row.iter().map(|(l, _, _)| l.height).max().unwrap();
        let cy = *top + h / 2;
        for &(name, bars, color) in row {
            write!(out, r#"<g class="xy-key" fill="{color}">"#).unwrap();
            if bars {
                write!(
                    out,
                    r#"<rect x="{left}" y="{}" width="18" height="14" rx="2"/>"#,
                    cy - 7
                )
                .unwrap();
            } else {
                write!(out,r#"<path stroke="{color}" stroke-width="3" d="M{left} {cy}h20"/><circle cx="{}" cy="{cy}" r="4"/>"#,left+10).unwrap();
            }
            name.draw(out, left + 30 + name.width / 2, cy);
            out.push_str("</g>");
            left += 222;
        }
        *top += h + 12;
    }
}
pub(super) fn render(lines: &[(usize, &str)], horizontal: bool) -> Result<String> {
    let mut chart = Chart::default();
    for &(n, text) in lines {
        chart.add(n, text).map_err(|e| format!("第 {n} 行{e}"))?
    }
    let Chart {
        title,
        x,
        y,
        series,
    } = chart;
    if series.is_empty() {
        return Err("请添加 bar 或 line 数据".into());
    }
    let (x, y) = (x.unwrap_or_default(), y.unwrap_or_default());
    let n = series[0].values.len();
    let cats = categories(&x, n)?;
    let (domain, bands) = scale(&y, &series)?;
    let mut ticks = Vec::new();
    for i in 0..=bands {
        let v = if i == bands {
            domain.1
        } else {
            domain.0 + (domain.1 - domain.0) * i as f64 / bands as f64
        };
        let v = if v.abs() < (domain.1 - domain.0) * 1e-14 {
            0.
        } else {
            v
        };
        ticks.push((v, chart_label(&display(v), 232)?));
    }
    let widest = ticks.iter().map(|(_, s)| s.width).max().unwrap();
    let bars = series.iter().filter(|s| s.bars).count() as i32;
    let n = n as i32;
    let stride = if horizontal {
        max_height(&cats) + 18
    } else {
        max_width(&cats) + 20
    };
    let extent = n * stride.max(bars * 16 + 14).max(38);
    let (w, h, left, right, below) = if horizontal {
        (
            440.max((widest + 18) * bands),
            extent.max(216),
            max_width(&cats).max(widest / 2) + 32,
            widest / 2 + 22,
            44,
        )
    } else {
        (
            478.max(extent),
            300,
            widest + 32,
            24,
            max_height(&cats) + 24,
        )
    };
    let width = (left + w + right).max(516);
    let (side, foot) = if horizontal {
        (&x.title, &y.title)
    } else {
        (&y.title, &x.title)
    };
    let mut top = 18;
    let mut out = String::new();
    if let Some(title) = title.as_ref() {
        caption(&mut out, title, width / 2, top);
        top += heading_size(Some(title));
    }
    legend(&mut out, width, &mut top, &series);
    if let Some(name) = side {
        caption(&mut out, name, 22 + name.width / 2, top);
        top += heading_size(Some(name));
    }
    top += 16;
    let plot = Plot {
        x: left,
        y: top,
        w,
        h,
        horizontal,
        domain,
        step: if horizontal { h } else { w } as f64 / n as f64,
    };
    plot.grid(&mut out, &cats, &ticks);
    for (slot, (i, s)) in series
        .iter()
        .enumerate()
        .filter(|(_, s)| s.bars)
        .enumerate()
    {
        plot.bars(&mut out, s, accent(i), slot as i32, bars);
    }
    for (i, s) in series.iter().enumerate().filter(|(_, s)| !s.bars) {
        plot.trace(&mut out, s, accent(i));
    }
    let bottom = top + h + below;
    if let Some(name) = foot {
        caption(&mut out, name, left + w / 2, bottom);
    }
    svg(
        width,
        bottom + heading_size(foot.as_ref()) + 12,
        "xy",
        "XY 图",
        &out,
    )
}

#[cfg(test)]
mod tests {
    use super::super::render;
    #[test]
    fn mixed_categories_and_numbers_use_one_scale() {
        let s=render("mermaid","xychart-beta\nx-axis 季节 [春, \"夏, 秋\", 冬]\ny-axis 气温 -10 --> 40\nline [.1, 25, -3]\nbar \"温度\" [0,30,-10]").unwrap();
        assert_eq!(s.matches("xy-bar").count(), 3);
        assert_eq!(s.matches("xy-key").count(), 1);
        assert!(s.contains(">夏, 秋<") && s.contains(">-10<") && s.contains(">40<"));
        let s = render(
            "mermaid",
            "xychart horizontal\nx-axis \"年份\" 2022 --> 2024\nline [0,0,0]",
        )
        .unwrap();
        assert!(s.contains(">2023<") && !s.contains("NaN"));
        let s = render("mermaid", "xychart\nbar [2.0, -1, .98]").unwrap();
        assert_eq!(s.matches("xy-category").count(), 3);
        assert!(!s.contains("inf"));
    }
    #[test]
    fn malformed_ranges_lists_and_values_are_rejected() {
        for raw in [
            "title 重复\ntitle 再次",
            "bar []",
            "line [1,,2]",
            "line [1,2",
            "bar [NaN]",
            "line [1e999]",
            "bar [1]\nline [1,2]",
            "x-axis [甲, 乙]\nbar [1]",
            "y-axis 标签 0 --> 1\nbar [-1]",
            "y-axis 1 --> 1\nline [1]",
            "x-axis [\"甲]\nbar [2]",
            "bar [1] color:red",
            "click A",
        ] {
            assert!(
                render("mermaid", &format!("xychart\n{raw}")).is_err(),
                "{raw}"
            );
        }
        let xml = render(
            "mermaid",
            "xychart\ntitle </text><image href='https://a'/>\nbar [1]",
        )
        .unwrap();
        assert!(xml.contains("&lt;image") && !xml.contains("<image"));
    }
}
