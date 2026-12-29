//! Textual periods follow source order. Lay out along the time axis and
//! across the event stack so a TD chart can transpose both without turning text.
use super::{Label, Result, accent, arrow, chart_label, svg};
use std::fmt::Write;

struct Period {
    section: Option<usize>,
    label: Label,
    events: Vec<Label>,
}
#[derive(Default)]
struct Timeline {
    title: Option<Label>,
    periods: Vec<Period>,
    sections: Vec<(usize, Label)>,
}
fn fields(line: &str) -> Vec<&str> {
    let mut start = 0;
    let mut parts = vec![];
    for (at, _) in line.match_indices(':') {
        let next = &line[at + 1..];
        if next.starts_with("//")
            || (line[..at].ends_with(|c: char| c.is_ascii_digit())
                && next.starts_with(|c: char| c.is_ascii_digit()))
        {
            continue;
        }
        parts.push(line[start..at].trim());
        start = at + 1;
    }
    parts.push(line[start..].trim());
    parts
}
impl Timeline {
    fn add(&mut self, text: &str) -> Result<()> {
        let (key, rest) = text.split_once(char::is_whitespace).unwrap_or((text, ""));
        match key {
            "title" => {
                if self.title.is_some() || !self.periods.is_empty() || !self.sections.is_empty() {
                    return Err("请将唯一的标题放在时间线开头".into());
                }
                self.title = Some(chart_label(rest, 500)?);
            }
            "section" => {
                if self.waiting() {
                    return Err("请在上一分组添加时间段".into());
                }
                self.sections
                    .push((self.periods.len(), chart_label(rest, 156)?));
            }
            _ => {
                let parts = fields(text);
                if parts.len() < 2 {
                    return Err("请使用「时间段 : 事件」".into());
                }
                if !parts[0].is_empty() {
                    if self.periods.len() >= 60 {
                        return Err("时间线最多支持 60 个时间段".into());
                    }
                    self.periods.push(Period {
                        section: self.sections.len().checked_sub(1),
                        label: chart_label(parts[0], 156)?,
                        events: vec![],
                    });
                } else if self.waiting() || self.periods.is_empty() {
                    return Err("续行前请先填写时间段".into());
                }
                let period = self.periods.last_mut().unwrap();
                for event in &parts[1..] {
                    if period.events.len() >= 12 {
                        return Err("每个时间段最多支持 12 个事件".into());
                    }
                    period.events.push(chart_label(event, 156)?);
                }
            }
        }
        Ok(())
    }
    fn waiting(&self) -> bool {
        self.sections
            .last()
            .is_some_and(|(from, _)| *from == self.periods.len())
    }
}

// The two layout coordinates are along and across. Physical x and y
// are only needed when emitting the final SVG primitives.
#[derive(Clone, Copy)]
struct Axis {
    down: bool,
    x: i32,
    y: i32,
}
impl Axis {
    fn point(self, a: i32, b: i32) -> (i32, i32) {
        if self.down {
            (b + self.x, a + self.y)
        } else {
            (a + self.x, b + self.y)
        }
    }
    fn along(self, label: &Label) -> i32 {
        if self.down { label.height } else { label.width }
    }
    fn across(self, label: &Label) -> i32 {
        if self.down { label.width } else { label.height }
    }
    fn tile(self, out: &mut String, kind: &str, area: [i32; 4], label: &Label, color: &str) {
        let [a, b, span, depth] = area;
        let (x, y) = self.point(a, b);
        let (end, bottom) = self.point(a + span, b + depth);
        let (w, h) = (end - x, bottom - y);
        let (tint, weight) = match kind {
            "section" => (".22", 650),
            "period" => (".14", 600),
            _ => (".07", 400),
        };
        write!(out,r#"<g class="timeline-{kind}" font-weight="{weight}"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="7" fill="{color}" fill-opacity="{tint}" stroke="{color}" stroke-opacity=".55"/>"#).unwrap();
        label.draw(out, x + w / 2, y + h / 2);
        out.push_str("</g>");
    }
}

pub(super) fn render(lines: &[(usize, &str)], down: bool) -> Result<String> {
    let mut chart = Timeline::default();
    for &(line, text) in lines {
        chart.add(text).map_err(|e| format!("第 {line} 行{e}"))?;
    }
    if chart.periods.is_empty() || chart.waiting() {
        return Err("请为时间线添加时间段和事件".into());
    }
    let Timeline {
        title,
        periods,
        sections,
    } = chart;
    let mut axis = Axis { down, x: 0, y: 0 };
    let heading = title.as_ref().map_or(0, |t| t.height + 18);
    let group = sections
        .iter()
        .map(|(_, s)| axis.across(s) + 32)
        .max()
        .unwrap_or(0);
    let band = periods
        .iter()
        .map(|p| axis.across(&p.label) + 26)
        .max()
        .unwrap();
    let rail = group + band + 19;
    let depth = rail
        + 20
        + periods
            .iter()
            .map(|p| p.events.iter().map(|e| axis.across(e) + 34).sum::<i32>())
            .max()
            .unwrap();
    let mut positions = vec![0];
    for p in &periods {
        let size = std::iter::once(&p.label)
            .chain(&p.events)
            .chain(p.section.map(|i| &sections[i].1))
            .map(|s| axis.along(s) + 42)
            .max()
            .unwrap()
            .max(if down { 66 } else { 122 });
        positions.push(positions.last().unwrap() + size);
    }
    let span = *positions.last().unwrap();
    let (w, h) = axis.point(span, depth);
    let width = w.max(title.as_ref().map_or(0, |t| t.width)) + 48;
    let height = h + heading + 38;
    axis.x = (width - w) / 2;
    axis.y = heading + 19;
    let mut out = String::new();
    if let Some(title) = title {
        out.push_str(r#"<g font-weight="650">"#);
        title.draw(&mut out, width / 2, 18 + title.height / 2);
        out.push_str("</g>");
    }
    let (x, y) = axis.point(-8, rail);
    let end = axis.point(span + 10, rail);
    write!(
        out,
        r##"<path class="diagram-edge" stroke="#767f8c" stroke-width="2" d="M{x} {y}L{} {}"/>"##,
        end.0, end.1
    )
    .unwrap();
    arrow(&mut out, end, (!down) as i32, down as i32);
    for (i, (first, label)) in sections.iter().enumerate() {
        let start = positions[*first];
        let next = sections
            .get(i + 1)
            .map_or(span, |(from, _)| positions[*from]);
        axis.tile(
            &mut out,
            "section",
            [start + 6, 0, next - start - 12, group - 10],
            label,
            accent(i),
        );
    }
    for (i, period) in periods.iter().enumerate() {
        let color = accent(period.section.unwrap_or(i));
        let a = positions[i] + 6;
        let size = positions[i + 1] - positions[i] - 12;
        axis.tile(
            &mut out,
            "period",
            [a, group, size, band],
            &period.label,
            color,
        );
        let center = a + size / 2;
        let (x, y) = axis.point(center, rail);
        let (mut sx, mut sy) = axis.point(center, group + band);
        let mut b = rail + 20;
        for event in &period.events {
            let len = axis.across(event) + 22;
            let (ex, ey) = axis.point(center, b);
            write!(
                out,
                r#"<path stroke="{color}" stroke-width="1.5" d="M{sx} {sy}L{ex} {ey}"/>"#
            )
            .unwrap();
            axis.tile(&mut out, "event", [a, b, size, len], event, color);
            b += len + 12;
            // Only bridge the gap, never draw through a previous label.
            (sx, sy) = axis.point(center, b - 12);
        }
        write!(
            out,
            r#"<circle class="timeline-mark" cx="{x}" cy="{y}" r="6" fill="{color}"/>"#
        )
        .unwrap();
    }
    svg(width, height, "timeline", "时间线", &out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn periods_have_ordered_events_and_continuations_stay_in_their_section() {
        let mut t = Timeline::default();
        for line in [
            "title 采访",
            "section 准备",
            "09:00 : 录音 : 记笔记",
            ": 拍照",
            "10:00 : 写稿",
            "section 发布",
            "下周 : 复盘",
        ] {
            t.add(line).unwrap()
        }
        assert_eq!(t.sections[1].0, 2);
        assert_eq!(t.periods[0].label.lines, ["09:00"]);
        assert_eq!(t.periods[0].events.len(), 3);
        assert_eq!(t.periods[0].events[2].lines, ["拍照"]);
        assert_eq!(t.periods[2].section, Some(1));
    }
    #[test]
    fn reject_dangling_events_or_oversize_and_escape_each_label() {
        let chart = |s: &str| crate::diagrams::render("mermaid", &format!("timeline\n{s}"));
        for src in [
            ": 事件",
            "title",
            "1 :",
            "1 : x : ",
            "a : x\nsection 次日\n : y",
            "section 开头",
            "title 甲\ntitle 乙\n年 : 事件",
        ] {
            assert!(chart(src).is_err(), "{src}");
        }
        assert!(chart(&"1 : x\n".repeat(61)).is_err());
        assert!(chart(&format!("1{}", " : x".repeat(13))).is_err());
        let image = chart("一 : <image href='https://a'/>").unwrap();
        assert!(image.contains("&lt;image") && !image.contains("<image"));
    }
}
