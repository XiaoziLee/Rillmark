//! Gregorian date/time arithmetic in civil minutes. There is no system clock,
//! time zone or locale dependency, so the desktop and WebAssembly agree.
use super::{Label, Result, escape, svg};
use std::fmt::Write;

const DAY: i64 = 24 * 60;
fn january(year: i64) -> i64 {
    let y = year - 1;
    365 * y + y / 4 - y / 100 + y / 400
}
fn months(year: i64) -> [i64; 12] {
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    [
        31,
        28 + i64::from(leap),
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ]
}
fn number(raw: &str) -> Result<i64> {
    if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err("日期或时长无效".into());
    }
    raw.parse().map_err(|_| "日期或时长过大".into())
}
fn parse_date(raw: &str, separator: char) -> Result<i64> {
    let (date, time) = raw.split_once(' ').unwrap_or((raw, "00:00"));
    let parts = date.split(separator).collect::<Vec<_>>();
    let [year, month, day] = parts.as_slice() else {
        return Err("请按年、月、日填写日期".into());
    };
    let (year, month, day) = (number(year)?, number(month)?, number(day)?);
    let (hour, minute) = time.trim().split_once(':').ok_or("时间需要时、分")?;
    let (hour, minute) = (number(hour)?, number(minute)?);
    if !(1900..=2199).contains(&year) || !(1..=12).contains(&month) || hour > 23 || minute > 59 {
        return Err("日期或时间超出范围".into());
    }
    let months = months(year);
    let index = month as usize - 1;
    if !(1..=months[index]).contains(&day) {
        return Err("日期不存在".into());
    }
    Ok((january(year) + months[..index].iter().sum::<i64>() + day - 1) * DAY + hour * 60 + minute)
}
fn format_date(instant: i64, pattern: &str) -> String {
    let day = instant / DAY;
    let (mut year, mut end) = (1900, 2201);
    while year + 1 < end {
        let mid = (end + year) / 2;
        if january(mid) > day {
            end = mid
        } else {
            year = mid
        }
    }
    let mut day = day - january(year) + 1;
    let mut month = 1;
    for length in months(year) {
        if day <= length {
            break;
        }
        day -= length;
        month += 1;
    }
    pattern
        .replace("%Y", &year.to_string())
        .replace("%m", &format!("{month:02}"))
        .replace("%d", &format!("{day:02}"))
        .replace("%H", &format!("{:02}", instant / 60 % 24))
        .replace("%M", &format!("{:02}", instant % 60))
}
fn duration(spec: &str) -> Result<Option<i64>> {
    let factor = match spec.as_bytes().last() {
        Some(b'm') => 1,
        Some(b'h') => 60,
        Some(b'd') => DAY,
        Some(b'w') => 7 * DAY,
        _ => return Ok(None),
    };
    let n = number(&spec[..spec.len() - 1])?;
    if n > 3660 * DAY / factor {
        return Err("任务跨度过大".into());
    }
    Ok(Some(n * factor))
}
fn weekend(t: i64) -> bool {
    (t / DAY) % 7 >= 5
}
fn next_workday(mut t: i64) -> i64 {
    while weekend(t) {
        t = (t / DAY + 1) * DAY
    }
    t
}
fn advance(mut t: i64, mut minutes: i64, skip: bool) -> i64 {
    if !skip {
        return t + minutes;
    }
    while minutes > 0 {
        t = next_workday(t);
        let amount = minutes.min(DAY - t % DAY);
        t += amount;
        minutes -= amount;
    }
    t
}

#[derive(Default)]
struct Flags {
    active: bool,
    done: bool,
    critical: bool,
    milestone: bool,
}
struct Task<'a> {
    name: &'a str,
    id: Option<&'a str>,
    section: Option<&'a str>,
    flags: Flags,
    start: i64,
    end: i64,
}
#[derive(Default)]
struct Schedule<'a> {
    title: Option<&'a str>,
    section: Option<&'a str>,
    axis: Option<&'a str>,
    slash: bool,
    skip: bool,
    tasks: Vec<Task<'a>>,
}
impl<'a> Schedule<'a> {
    fn push(&mut self, line: &'a str) -> Result<()> {
        let (key, value) = line.split_once(char::is_whitespace).unwrap_or(("", ""));
        let value = value.trim();
        match key {
            "title" => self.title = Some(value),
            "section" => self.section = Some(value),
            "dateFormat" if self.tasks.is_empty() => {
                self.slash = match value {
                    "YYYY-MM-DD" | "YYYY-MM-DD HH:mm" => false,
                    "YYYY/MM/DD" | "YYYY/MM/DD HH:mm" => true,
                    _ => return Err("仅支持年、月、日和可选的时分".into()),
                }
            }
            "axisFormat" => {
                self.axis = Some(match value {
                    "%Y-%m-%d" | "%m-%d" | "%m/%d" | "%d/%m" | "%Y/%m/%d" | "%H:%M" | "%Y-%m"
                    | "%m月%d日" => value,
                    _ => return Err("日期轴格式暂不支持".into()),
                })
            }
            "excludes" if value == "weekends" && self.tasks.is_empty() => self.skip = true,
            "todayMarker" if value == "off" => (),
            _ => return self.task(line),
        }
        Ok(())
    }
    fn prior(&self, id: &str) -> Result<&Task<'a>> {
        self.tasks
            .iter()
            .find(|t| t.id == Some(id))
            .ok_or_else(|| "依赖的任务尚未声明".to_string())
    }
    fn task(&mut self, line: &'a str) -> Result<()> {
        if self.tasks.len() >= 120 {
            return Err("最多支持 120 个任务".into());
        }
        let (name, metadata) = line.split_once(':').ok_or("缺少任务时间或不支持该指令")?;
        if name.trim().is_empty() {
            return Err("任务名称为空".into());
        }
        let mut items = metadata.split(',').map(str::trim).peekable();
        let mut flags = Flags::default();
        while let Some(&tag) = items.peek() {
            match tag {
                "active" => flags.active = true,
                "done" => flags.done = true,
                "crit" => flags.critical = true,
                "milestone" => flags.milestone = true,
                _ => break,
            }
            items.next();
        }
        let items = items.collect::<Vec<_>>();
        let (id, begin, finish) = match items.as_slice() {
            [duration] => (None, None, *duration),
            [begin, duration] => (None, Some(*begin), *duration),
            [id, begin, duration] => (Some(*id), Some(*begin), *duration),
            _ => return Err("任务日期参数数量无效".into()),
        };
        if let Some(id) = id
            && (id.is_empty()
                || id.len() > 96
                || !id.chars().all(|c| c.is_alphanumeric() || "_-.".contains(c))
                || self.tasks.iter().any(|t| t.id == Some(id)))
        {
            return Err("任务 ID 无效或重复".into());
        }
        let date = |value: &str| parse_date(value, if self.slash { '/' } else { '-' });
        let mut start = match begin {
            None => self.tasks.last().ok_or("第一个任务需要开始日期")?.end,
            Some(start) if start.starts_with("after ") => {
                let mut value = 0;
                for dep in start[6..].split_whitespace() {
                    value = value.max(self.prior(dep)?.end)
                }
                if value == 0 {
                    return Err("缺少依赖任务".into());
                }
                value
            }
            Some(start) => date(start)?,
        };
        if self.skip {
            start = next_workday(start)
        }
        let end = if let Some(id) = finish.strip_prefix("until ") {
            self.prior(id.trim())?.start
        } else if let Some(minutes) = duration(finish)? {
            advance(start, minutes, self.skip)
        } else {
            date(finish)?
        };
        if end < start || end == start && !flags.milestone || end > january(2200) * DAY {
            return Err("结束时间无效".into());
        }
        self.tasks.push(Task {
            name: name.trim(),
            id,
            section: self.section.take(),
            flags,
            start,
            end,
        });
        Ok(())
    }
}

pub(super) fn render(lines: &[(usize, &str)], padding: Option<u16>) -> Result<String> {
    let mut schedule = Schedule::default();
    for &(n, line) in lines {
        schedule
            .push(line)
            .map_err(|reason| format!("第 {n} 行 · {reason}"))?
    }
    schedule.draw(padding.map(i32::from).unwrap_or(X0))
}

const X0: i32 = 246;
const X1: i32 = 740;

impl Schedule<'_> {
    fn draw(&self, padding: i32) -> Result<String> {
        if !(75..=400).contains(&padding) {
            return Err("甘特图左边距需在 75 到 400 之间".into());
        }
        // Keep the time scale and tick spacing fixed. With little space,
        // put the status on its own line under the wrapped task name.
        let width = 800 + padding - X0;
        let compact = padding < 165;
        let start = self
            .tasks
            .iter()
            .map(|t| t.start)
            .min()
            .ok_or("请添加甘特图任务")?;
        let last = self.tasks.iter().map(|t| t.end).max().unwrap();
        let span = (last - start).max(60);
        if span > 3660 * DAY {
            return Err("甘特图跨度请控制在十年以内".into());
        }
        let x = |at: i64| padding + (((at - start) * i64::from(X1 - X0) + span / 2) / span) as i32;
        let mut body = String::new();
        let mut rows = String::new();
        let mut y = 14;
        if let Some(title) = self.title {
            let label = Label::new(title, width - 100)?;
            body.push_str(r#"<g font-weight="600" font-size="17">"#);
            label.draw(&mut body, width / 2, y + label.height / 2);
            body.push_str("</g>");
            y += label.height + 16;
        }
        let header = y;
        y += 34;
        let top = y;
        for task in &self.tasks {
            if let Some(section) = task.section {
                let label = Label::new(section, width - 100)?;
                let h = label.height + 12;
                write!(body,r##"<rect class="gantt-section" x="12" y="{y}" width="{}" height="{h}" rx="4" fill="#eef4f6"/>"##,width-24).unwrap();
                rows.push_str(r#"<g font-size="14" font-weight="600">"#);
                label.draw(&mut rows, 28 + label.width / 2, y + h / 2);
                rows.push_str("</g>");
                y += h;
            }
            let label = Label::new(
                task.name,
                if compact { padding - 26 } else { padding - 100 },
            )?;
            let height = (label.height + if compact { 40 } else { 18 }).max(40);
            let center = y + height / 2;
            let (status, color) = if task.flags.done {
                ("完成", "#328168")
            } else if task.flags.active {
                ("进行", "#376fab")
            } else if task.flags.critical {
                ("关键", "#bf534a")
            } else if task.flags.milestone {
                ("节点", "#8058aa")
            } else {
                ("计划", "#7892ab")
            };
            let stroke = if task.flags.critical {
                "#bd433d"
            } else {
                color
            };
            let a = x(task.start);
            let width = (x(task.end) - a).max(3);
            let stamp = |time| {
                format_date(
                    time,
                    if time % DAY == 0 {
                        "%Y-%m-%d"
                    } else {
                        "%Y-%m-%d %H:%M"
                    },
                )
            };
            write!(
                rows,
                r#"<g class="gantt-task"><title>{} · {} → {}</title>"#,
                escape(task.name),
                stamp(task.start),
                stamp(task.end)
            )
            .unwrap();
            let (name_x, name_y, status_x, status_y) = if compact {
                (padding / 2, center - 11, padding / 2, y + height - 19)
            } else {
                (padding / 2 - 27, center, padding - 43, center)
            };
            label.draw(&mut rows, name_x, name_y);
            rows.push_str(r#"<g font-size="12">"#);
            Label::new(status, 60)?.draw(&mut rows, status_x, status_y);
            rows.push_str("</g>");
            if task.flags.milestone {
                let at = x((task.start + task.end) / 2);
                write!(rows,r#"<path class="gantt-milestone" d="M{at} {}l9 9 -9 9 -9 -9Z" fill="{color}" stroke="{stroke}" stroke-width="2"/>"#,center-9).unwrap();
            } else {
                write!(rows,r#"<rect class="gantt-bar" x="{a}" y="{}" width="{width}" height="17" rx="4" fill="{color}" stroke="{stroke}" stroke-width="2"/>"#,center-8).unwrap();
            }
            rows.push_str("</g>");
            y += height;
            write!(
                body,
                r##"<path class="gantt-grid" d="M12 {y}H788" stroke="#dee8eb"/>"##
            )
            .unwrap();
        }
        if self.skip && span <= 90 * DAY {
            for day in start / DAY..=(start + span) / DAY {
                if !weekend(day * DAY) {
                    continue;
                }
                let left = x((day * DAY).max(start));
                let width = x(((day + 1) * DAY).min(start + span)) - left;
                write!(body,r##"<rect class="gantt-weekend" x="{left}" y="{top}" width="{width}" height="{}" fill="#c8d5d9" opacity=".35"/>"##,y-top).unwrap();
            }
        }
        let pattern = self.axis.unwrap_or(if span < DAY {
            "%H:%M"
        } else if span < 4 * DAY && (start % DAY != 0 || last % DAY != 0) {
            "%m-%d"
        } else {
            "%Y-%m-%d"
        });
        let short = pattern == "%H:%M";
        let step = if short { 60 } else { DAY };
        let divisions = (span / step).clamp(1, 4);
        for i in 0..=divisions {
            let t = if i == divisions {
                start + span
            } else {
                start + ((span * i / divisions + step / 2) / step) * step
            };
            let position = x(t);
            let label = format_date(t, pattern);
            write!(body,r##"<path class="gantt-grid" d="M{position} {top}V{y}" stroke="#c9d6d9" stroke-dasharray="3 4"/><text class="gantt-tick" x="{position}" y="{}" font-size="13" fill="#526d74" text-anchor="middle">{label}</text>"##,header+21).unwrap();
        }
        body.push_str(&rows);
        svg(width, y + 15, "gantt", "甘特图", &body)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn civil_days_round_trip_across_leap_and_century_boundaries() {
        for stamp in [
            "1900-03-01 00:00",
            "2000-02-29 13:42",
            "2024-12-31 23:59",
            "2100-03-01 15:15",
            "2199-12-31 21:02",
        ] {
            let date = parse_date(stamp, '-').unwrap();
            assert_eq!(format_date(date, "%Y-%m-%d %H:%M"), stamp);
        }
        assert!(parse_date("2100-02-29", '-').is_err());
        assert_eq!(
            format_date(parse_date("2024-02-28", '-').unwrap() + DAY, "%Y-%m-%d"),
            "2024-02-29"
        );
    }
    #[test]
    fn excludes_weekends_and_resolves_latest_dependency_and_milestone() {
        let mut chart = Schedule::default();
        for entry in [
            "dateFormat YYYY-MM-DD",
            "excludes weekends",
            "section 准备",
            "一 :done, a, 2026-01-02, 2d",
            "二 :crit, b, 2026-01-05, 2d",
            "三 :active, c, after a b, 12h",
            "完成 :milestone, mark, after c, 0d",
        ] {
            chart.push(entry).unwrap();
        }
        let stamp = |t| format_date(t, "%Y-%m-%d %H:%M");
        assert_eq!(stamp(chart.tasks[0].end), "2026-01-06 00:00");
        assert_eq!(stamp(chart.tasks[2].start), "2026-01-07 00:00");
        assert_eq!(stamp(chart.tasks[3].end), "2026-01-07 12:00");
        let output = chart.draw(X0).unwrap();
        assert_eq!(output.matches("gantt-bar").count(), 3);
        assert_eq!(output.matches("gantt-milestone").count(), 1);
        assert!(output.contains("gantt-weekend"));
    }
    #[test]
    fn invalid_dates_durations_order_and_commands_are_rejected() {
        for line in [
            "unknown directive",
            "dateFormat MMM-DD",
            "x :2026-02-29, 1d",
            "x :after missing, 1d",
            "x :2024-01-02, 2024-01-01",
            "x :2024-03-05, 99999999999999999999w",
            "x :2024-01-01, 0d",
            "click x href",
        ] {
            let mut chart = Schedule::default();
            assert!(chart.push(line).is_err(), "{line}");
        }
    }
}
