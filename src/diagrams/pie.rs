//! Mermaid pie charts, in clockwise source order. Parse fixed-point cents
//! before computing any angles; non-finite SVG numbers are never accepted.
use super::{Label, Result, escape, svg};
use std::f64::consts::{FRAC_PI_2, TAU};
use std::fmt::Write;

const COLORS: [&str; 16] = [
    "#258875", "#547cb8", "#e2a348", "#9a74ba", "#ce6558", "#4a9db5", "#899f50", "#c16891",
    "#496969", "#859fd2", "#c57e3e", "#765195", "#df9183", "#3684a0", "#abc572", "#9d4168",
];
struct Slice<'a> {
    name: &'a str,
    amount: u64,
    label: Label,
    height: i32,
}

fn cents(raw: &str) -> Option<u64> {
    let (whole, fraction) = match raw.split_once('.') {
        Some((whole, digits))
            if matches!(digits.len(), 1 | 2) && digits.bytes().all(|b| b.is_ascii_digit()) =>
        {
            let f = digits.parse::<u64>().ok()?;
            (whole, if digits.len() == 1 { f * 10 } else { f })
        }
        Some(_) => return None,
        None => (raw, 0),
    };
    if whole.len() > 12 || !whole.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let value = whole.parse::<u64>().ok()? * 100 + fraction;
    (value != 0).then_some(value)
}

fn percentage(amount: u64, total: u64) -> String {
    let tenths = (amount * 1000 + total / 2) / total;
    match tenths {
        0 => "&lt;0.1%".to_owned(),
        1000 if amount < total => "&gt;99.9%".to_owned(),
        n if n % 10 == 0 => format!("{}%", n / 10),
        n => format!("{}.{:01}%", n / 10, n % 10),
    }
}

pub(super) fn render(lines: &[(usize, &str)]) -> Result<String> {
    let mut title = None;
    let mut show = false;
    let mut slices: Vec<Slice<'_>> = Vec::new();
    for (i, &(number, line)) in lines.iter().enumerate() {
        let mut rest = if i == 0 {
            line["pie".len()..].trim_start()
        } else {
            line
        };
        if rest.split_ascii_whitespace().next() == Some("showData") && !show && slices.is_empty() {
            show = true;
            rest = rest["showData".len()..].trim_start();
        }
        if rest.is_empty() {
            continue;
        }
        if let Some(name) = rest.strip_prefix("title ") {
            if title.is_some() || !slices.is_empty() {
                return Err(format!("第 {number} 行标题应在数据前且只出现一次"));
            }
            title = Some(Label::new(name, 430)?);
            continue;
        }
        if slices.len() == COLORS.len() {
            return Err(format!("饼图最多支持 {} 项", COLORS.len()));
        }
        let invalid = || format!("第 {number} 行请使用双引号标签、冒号和正数，最多两位小数");
        let (name, tail) = rest
            .strip_prefix('"')
            .and_then(|v| v.split_once('"'))
            .ok_or_else(invalid)?;
        let value = tail
            .trim_start()
            .strip_prefix(':')
            .ok_or_else(invalid)?
            .trim();
        let amount = cents(value).ok_or_else(invalid)?;
        let name = name.trim();
        if name.is_empty() {
            return Err(invalid());
        }
        if slices.iter().any(|s| s.name == name) {
            return Err(format!("第 {number} 行标签重复"));
        }
        let display = if show {
            format!("{name}  [{value}]")
        } else {
            name.to_owned()
        };
        let label = Label::new(&display, 218)?;
        let height = label.height + 13;
        slices.push(Slice {
            name,
            amount,
            label,
            height,
        });
    }
    let total: u64 = slices.iter().map(|s| s.amount).sum();
    if total == 0 {
        return Err("饼图需要至少一项数据".into());
    }
    let heading = title.as_ref().map_or(0, |label| label.height + 18);
    let rows: i32 = slices.iter().map(|s| s.height).sum();
    let height = heading + rows.max(244) + 36;
    let width = 430
        + slices
            .iter()
            .map(|s| s.label.width)
            .max()
            .unwrap_or_default()
            .max(100);
    let cx = 143;
    let cy = (height + heading) / 2;
    let point = |fraction: f64, r: f64| {
        let angle = fraction * TAU - FRAC_PI_2;
        (cx as f64 + angle.cos() * r, cy as f64 + angle.sin() * r)
    };
    let mut out = String::new();
    if let Some(title) = title {
        out.push_str(r#"<g font-weight="600">"#);
        title.draw(&mut out, width / 2, 14 + title.height / 2);
        out.push_str("</g>");
    }
    let mut y = cy - rows / 2;
    let mut drawn = 0;
    let mut badges = String::new();
    for (i, slice) in slices.iter().enumerate() {
        let first = drawn as f64 / total as f64;
        drawn += slice.amount;
        let last = drawn as f64 / total as f64;
        let color = COLORS[i];
        let percent = percentage(slice.amount, total);
        write!(out,r##"<g class="pie-slice" fill="{color}" stroke="#ffffff" stroke-width="1.5"><title>{} · {percent}</title>"##,escape(slice.name)).unwrap();
        // Coincident endpoints make SVG discard an arc. A share within
        // 0.0001% of the entire circle is smaller than our path precision.
        if last - first > 0.999999 {
            write!(out, r#"<circle cx="{cx}" cy="{cy}" r="122"/>"#).unwrap();
        } else {
            let (x1, y1) = point(first, 122.);
            let (x2, y2) = point(last, 122.);
            let large = u8::from(slice.amount * 2 > total);
            write!(
                out,
                r#"<path d="M{cx} {cy}L{x1:.4} {y1:.4}A122 122 0 {large} 1 {x2:.4} {y2:.4}Z"/>"#
            )
            .unwrap();
        }
        out.push_str("</g>");
        // Small slices keep their exact percentage in the legend. Badges
        // reserve enough arc length to stay clear of both radial borders.
        if slice.amount * 7 >= total {
            let (x, y) = point(
                (first + last) / 2.,
                if slices.len() == 1 { 0. } else { 79. },
            );
            write!(badges,r##"<g class="pie-badge" transform="translate({x:.2} {y:.2})"><rect x="-28" y="-12" width="56" height="24" rx="12" fill="#ffffff" opacity=".94"/><text text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="#243d40">{percent}</text></g>"##).unwrap();
        }
        let mid = y + slice.height / 2;
        write!(out,r#"<g class="pie-entry"><rect x="302" y="{}" width="14" height="14" rx="4" fill="{color}"/>"#,mid-7).unwrap();
        for (row, line) in slice.label.lines.iter().enumerate() {
            let baseline = mid - slice.label.height / 2 + 10 + row as i32 * 21;
            write!(out,r##"<text x="326" y="{baseline}" dominant-baseline="central" fill="#243d40">{}</text>"##,escape(line)).unwrap();
        }
        write!(out,r##"<text class="pie-percent" x="{}" y="{mid}" text-anchor="end" dominant-baseline="central" font-weight="600" fill="#243d40">{percent}</text></g>"##,width-16).unwrap();
        y += slice.height;
    }
    out.push_str(&badges);
    svg(width, height, "pie", "饼图", &out)
}

#[cfg(test)]
mod tests {
    use crate::diagrams::render;
    #[test]
    fn clockwise_decimal_slices_and_legend_in_source_order() {
        let image = render(
            "mermaid",
            "pie showData title 时间\n\"工作\" : 2.50\n\"睡眠\" : 7.5",
        )
        .unwrap();
        assert!(image.contains("A122 122 0 0 1 265.0000 "));
        assert!(image.contains("A122 122 0 1 1 143.0000 "));
        assert!(image.contains("工作  [2.50]") && image.contains("睡眠  [7.5]"));
        assert!(image.contains(">25%</text>") && image.contains(">75%</text>"));
        let one = render("mermaid", "pie\n\"单项\" : 123").unwrap();
        assert!(one.contains("<circle") && !one.contains("<path") && one.contains(">100%"));
        let tiny = render("mermaid", "pie\n\"长尾\" : 0.01\n\"主要\" : 10000").unwrap();
        assert_eq!(tiny.matches("pie-badge").count(), 1);
        assert!(tiny.contains("&lt;0.1%") && tiny.contains("&gt;99.9%"));
    }
    #[test]
    fn validate_amounts_and_escape_labels() {
        for raw in [
            "0",
            "-1",
            "1e999",
            "inf",
            "NaN",
            "1.001",
            "1.",
            "9999999999999",
            "5;click A",
        ] {
            assert!(
                render("mermaid", &format!("pie\n\"A\":{raw}")).is_err(),
                "{raw}"
            );
        }
        for bad in [
            "pie",
            "pie\nbad : 1",
            "pie\n\"A\":1\n\"A\":2",
            "pie\n\"\": 4",
            "pie\nclick A",
        ] {
            assert!(render("mermaid", bad).is_err());
        }
        let image = render("mermaid", "pie\n\"</text><image href='x'/>\" : 1").unwrap();
        assert!(!image.contains("<image") && image.contains("&lt;image"));
    }
}
