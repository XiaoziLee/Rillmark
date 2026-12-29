//! Native sequence layout shared by Mermaid and legacy sequence fences.
use super::{Label, Result, arrow, svg};
use std::fmt::Write;
#[path = "zenuml.rs"]
mod zenuml;

pub(super) fn zen(lines: &[(usize, &str)]) -> Result<String> {
    zenuml::parse(lines)?.layout(true)
}

enum Event {
    Message {
        from: usize,
        to: usize,
        label: Label,
        dashed: bool,
        tip: bool,
        activation: i32,
    },
    Note {
        from: usize,
        to: usize,
        side: i32,
        label: Label,
    },
    Activate(usize, bool),
    Begin(Label),
    Else(Label),
    End,
}

#[derive(Default)]
struct Sequence {
    hand: bool,
    icons: Vec<(usize, zenuml::Symbol)>,
    actors: Vec<(String, Label)>,
    events: Vec<Event>,
    number: Option<usize>,
    title: Option<Label>,
}

pub(super) fn render(lines: &[(usize, &str)], legacy: bool, style: super::Style) -> Result<String> {
    let mut sequence = Sequence {
        hand: legacy && style.sequence_theme == super::options::SequenceTheme::Hand,
        number: (!legacy && style.sequence_numbers).then_some(1),
        ..Sequence::default()
    };
    for &(n, line) in lines {
        if legacy && line.starts_with('#') {
            continue;
        }
        for item in line.split(';').map(str::trim).filter(|s| !s.is_empty()) {
            sequence
                .push(item, legacy)
                .map_err(|e| format!("第 {n} 行 · {e}"))?;
        }
        if sequence.events.len() > 180 {
            return Err("序列图消息太多".into());
        }
    }
    sequence.layout(false)
}

impl Sequence {
    fn actor(&mut self, id: &str, alias: Option<&str>) -> Result<usize> {
        let id = id.trim();
        if id.is_empty()
            || id.len() > 96
            || !id.chars().all(|c| c.is_alphanumeric() || "_-.".contains(c))
        {
            return Err("参与者名称无效".into());
        }
        if let Some(i) = self.actors.iter().position(|(name, _)| name == id) {
            if let Some(label) = alias {
                self.actors[i].1 = Label::new(label, 170)?
            }
            return Ok(i);
        }
        if self.actors.len() >= 20 {
            return Err("最多支持 20 个参与者".into());
        }
        self.actors
            .push((id.to_owned(), Label::new(alias.unwrap_or(id), 170)?));
        Ok(self.actors.len() - 1)
    }
    fn push(&mut self, line: &str, legacy: bool) -> Result<()> {
        let (key, rest) = line.split_once(char::is_whitespace).unwrap_or((line, ""));
        let rest = rest.trim();
        let event = match key.to_ascii_lowercase().as_str() {
            "actor" | "participant" => {
                let (id, alias) = rest
                    .split_once(" as ")
                    .map_or((rest, None), |(a, b)| (a, Some(b)));
                self.actor(id, alias)?;
                return Ok(());
            }
            "autonumber" if rest.is_empty() => {
                self.number = Some(1);
                return Ok(());
            }
            "title" | "title:" => {
                self.title = Some(Label::new(rest, 300)?);
                return Ok(());
            }
            "activate" => Event::Activate(self.actor(rest, None)?, true),
            "deactivate" => Event::Activate(self.actor(rest, None)?, false),
            "alt" | "opt" | "loop" | "par" | "critical" | "break" => {
                Event::Begin(Label::new(line, 240)?)
            }
            "else" | "and" | "option" => Event::Else(Label::new(line, 240)?),
            "end" if rest.is_empty() => Event::End,
            "note" => {
                let (position, body) = rest.split_once(':').ok_or("注释缺少正文")?;
                let lower = position.to_ascii_lowercase();
                let (side, actors) = if lower.starts_with("over ") {
                    (0, &position[5..])
                } else if lower.starts_with("right of ") {
                    (1, &position[9..])
                } else if lower.starts_with("left of ") {
                    (-1, &position[8..])
                } else {
                    return Err("无法识别注释位置".into());
                };
                let (a, b) = actors.split_once(',').unwrap_or((actors, actors));
                Event::Note {
                    from: self.actor(a, None)?,
                    to: self.actor(b, None)?,
                    side,
                    label: Label::new(body, 178)?,
                }
            }
            _ => {
                let (route, body) = line.split_once(':').ok_or("序列消息缺少冒号")?;
                let token = ["-->>", "->>", "-->", "->"]
                    .iter()
                    .find(|&&t| route.contains(t))
                    .ok_or("不支持这种序列消息")?;
                let (sender, rest) = route.split_once(token).unwrap();
                let rest = rest.trim();
                let (receiver, activation) = if let Some(r) = rest.strip_prefix('+') {
                    (r, 1)
                } else if let Some(r) = rest.strip_prefix('-') {
                    (r, -1)
                } else {
                    (rest, 0)
                };
                let from = self.actor(sender, None)?;
                let to = self.actor(receiver, None)?;
                let mut title = body.trim().to_owned();
                if let Some(n) = &mut self.number {
                    title = format!("{} · {title}", *n);
                    *n += 1;
                }
                Event::Message {
                    from,
                    to,
                    label: Label::new(&title, if from == to { 118 } else { 208 })?,
                    dashed: token.starts_with("--"),
                    tip: legacy || token.ends_with(">>"),
                    activation,
                }
            }
        };
        self.events.push(event);
        Ok(())
    }
    fn layout(self, zen: bool) -> Result<String> {
        let count = self.actors.len();
        if count == 0 {
            return Err("请先声明参与者或消息".into());
        }
        let mut gaps = vec![166; count];
        let mut left = 128;
        let mut right = 128;
        let mut header = 46;
        let mut depth = 0i32;
        let mut levels = 0;
        for (i, (_, actor)) in self.actors.iter().enumerate() {
            header = header.max(actor.height + 20);
            if i > 0 {
                gaps[i - 1] = gaps[i - 1].max(actor.width + 60)
            }
            gaps[i] = gaps[i].max(actor.width + 60)
        }
        for event in &self.events {
            match event {
                Event::Message {
                    from, to, label, ..
                } if from == to => {
                    gaps[*from] = gaps[*from].max(label.width + 67);
                    if *from + 1 == count {
                        right = right.max(label.width + 46)
                    }
                }
                Event::Message {
                    from, to, label, ..
                } if from.abs_diff(*to) == 1 => {
                    let i = *from.min(to);
                    gaps[i] = gaps[i].max(label.width + 32);
                }
                Event::Note {
                    from, side, label, ..
                } => {
                    if *side < 0 && *from == 0 {
                        left = left.max(label.width + 53)
                    }
                    if *side > 0 && *from + 1 == count {
                        right = right.max(label.width + 53)
                    }
                }
                Event::Begin(_) => {
                    depth += 1;
                    levels = levels.max(depth);
                    if depth > 8 {
                        return Err("嵌套超过 8 层".into());
                    }
                }
                Event::Else(_) if depth == 0 => return Err("分支缺少开始语句".into()),
                Event::End if depth == 0 => return Err("end 缺少开始语句".into()),
                Event::End => depth -= 1,
                _ => {}
            }
        }
        if depth != 0 {
            return Err("序列分组缺少 end".into());
        }
        let pad = levels * 10;
        let mut x = vec![left + pad];
        for gap in gaps.iter().take(count - 1) {
            x.push(x.last().unwrap() + gap)
        }
        let width = (x[count - 1] + right + pad).max(334 + 2 * pad);
        let mut y = 14;
        let symbols = if self.icons.is_empty() { 0 } else { 32 };
        let mut body = String::new();
        if let Some(title) = self.title {
            title.draw(&mut body, width / 2, y + title.height / 2);
            y += title.height + 15
        }
        let begin = y + header + symbols;
        y = begin + 15;
        let mut messages = String::new();
        let mut background = String::new();
        let mut frames = Vec::new();
        let mut active = vec![None; count];
        for event in self.events {
            let is_else = matches!(&event, Event::Else(_));
            match event {
                Event::Message {
                    from,
                    to,
                    label,
                    dashed,
                    tip,
                    activation: change,
                } => {
                    let (a, b) = (x[from], x[to]);
                    let sign = if b < a { -1 } else { 1 };
                    let text_x = if a == b {
                        a + label.width / 2 + 16
                    } else {
                        (a + b) / 2
                    };
                    y += label.height + 13;
                    label.draw(&mut messages, text_x, y - label.height / 2 - 9);
                    let start = a + if active[from].is_some() { sign * 6 } else { 0 };
                    let end = b - if active[to].is_some() || change > 0 {
                        sign * 6
                    } else {
                        0
                    };
                    let target = end - if tip && a != b { sign * 7 } else { 0 };
                    let d = if a == b {
                        let top = y;
                        y += 30;
                        let back = a + if tip { 8 } else { 0 };
                        if self.hand {
                            format!(
                                "M{start} {top}q28 -3 60 0q2 15 0 30Q{} {} {back} {y}",
                                start + 31,
                                y + 3
                            )
                        } else {
                            format!("M{start} {top}h60V{y}H{back}")
                        }
                    } else if self.hand {
                        let third = (target - start) / 3;
                        format!(
                            "M{start} {y}C{} {} {} {} {target} {y}",
                            start + third,
                            y - 3,
                            target - third,
                            y + 3
                        )
                    } else {
                        format!("M{start} {y}H{target}")
                    };
                    let dash = if dashed {
                        r#" stroke-dasharray="6 4""#
                    } else {
                        ""
                    };
                    write!(messages,r##"<path class="diagram-edge" d="{d}" stroke="#526d74" stroke-width="1.7" fill="none"{dash}/>"##).unwrap();
                    if tip {
                        if a == b {
                            arrow(&mut messages, (a, y), -1, 0)
                        } else {
                            arrow(&mut messages, (end, y), sign, 0)
                        }
                    } else if zen {
                        let (at, dir) = if a == b { (a, -1) } else { (end, sign) };
                        write!(messages,r##"<path class="diagram-edge zen-async" d="M{} {}L{at} {y}L{} {}" fill="none" stroke="#526d74" stroke-width="1.8"/>"##,at-dir*9,y-5,at-dir*9,y+5).unwrap();
                    }
                    if change > 0 {
                        activation(&mut active, to, true, y, &x, &mut background)?
                    }
                    if change < 0 {
                        activation(&mut active, from, false, y, &x, &mut background)?
                    }
                    y += 20;
                }
                Event::Note {
                    from,
                    to,
                    side,
                    label,
                } => {
                    let w = label.width + 22;
                    let h = label.height + 16;
                    let center = (x[from] + x[to]) / 2 + side * (16 + w / 2);
                    rect(&mut messages, center, y, w, h, &label, "decision");
                    y += h + 16;
                }
                Event::Activate(i, on) => {
                    activation(&mut active, i, on, y - 10, &x, &mut background)?
                }
                Event::Begin(label) | Event::Else(label) => {
                    if is_else {
                        let inset = 18 + 10 * (frames.len() as i32 - 1);
                        write!(messages,r##"<path class="diagram-edge" stroke="#526d74" d="M{inset} {y}H{}" stroke-dasharray="4 4"/>"##,width-inset).unwrap();
                    } else {
                        frames.push(y)
                    }
                    let inset = 18 + 10 * (frames.len() as i32 - 1);
                    rect(
                        &mut messages,
                        inset + (label.width + 22) / 2,
                        y,
                        label.width + 22,
                        label.height + 9,
                        &label,
                        "terminal",
                    );
                    y += label.height + 19;
                }
                Event::End => {
                    let top = frames.pop().unwrap();
                    let inset = 18 + 10 * frames.len() as i32;
                    write!(background,r##"<rect class="diagram-frame" x="{inset}" y="{top}" width="{}" height="{}" stroke="#8a9fa4" rx="4" fill="none"/>"##,width-inset*2,y-top).unwrap();
                    y += 12;
                }
            }
        }
        for (i, (_, label)) in self.actors.iter().enumerate() {
            if active[i].is_some() {
                activation(&mut active, i, false, y, &x, &mut background)?
            }
            let at = x[i];
            if let Some((_, icon)) = self.icons.iter().find(|(actor, _)| *actor == i) {
                icon.draw(&mut body, at, begin - header - 17);
            }
            let line = if self.hand {
                let third = (y - begin) / 3;
                format!(
                    "M{at} {begin}C{} {} {} {} {at} {y}",
                    at + 3,
                    begin + third,
                    at - 3,
                    y - third
                )
            } else {
                format!("M{at} {begin}V{y}")
            };
            write!(body,r##"<path class="diagram-lifeline" d="{line}" fill="none" stroke="#98aeb5" stroke-dasharray="5 5"/>"##).unwrap();
            let w = (label.width + 32).max(90);
            for top in [begin - header, y] {
                if self.hand {
                    sketch(&mut body, at, top, w, header, label);
                } else {
                    rect(&mut body, at, top, w, header, label, "process");
                }
            }
        }
        body.push_str(&background);
        body.push_str(&messages);
        if zen {
            svg(width, y + header + 14, "zenuml", "ZenUML 序列图", &body)
        } else {
            svg(width, y + header + 14, "sequence", "序列图", &body)
        }
    }
}

// Double-trace the corners without jittering the anchors. The same drawing
// must survive editing, scrolling, printing and repeated SVG exports.
fn sketch(out: &mut String, cx: i32, top: i32, w: i32, h: i32, label: &Label) {
    let left = cx - w / 2;
    let middle = h / 2;
    let right = w - 1;
    let bottom = h - 1;
    write!(out,r##"<g class="diagram-node process" font-family="Chalkboard SE,Comic Sans MS,KaiTi,cursive,system-ui"><g fill="#eaf2fa" stroke="#526d74" stroke-linejoin="round" stroke-width="1.7" transform="translate({left} {top})"><path class="diagram-sketch" d="M1 1Q{} -2 {right} 0Q{} {middle} {w} {bottom}Q{} {} 0 {h}Q-2 {middle} 1 1Z"/><path d="M-2 2Q{} -1 {} 1M1 {}Q{} {} {} {h}" fill="none" stroke-width=".85"/></g>"##,
        w/3,w-3,w*2/3,h-3,w*2/3,w+3,h+1,w/3,h-1,w+2).unwrap();
    label.draw(out, cx, top + middle);
    out.push_str("</g>");
}

fn rect(out: &mut String, cx: i32, y: i32, width: i32, height: i32, label: &Label, kind: &str) {
    let (fill, stroke) = match kind {
        "terminal" => ("#e2f4ec", "#328168"),
        "decision" => ("#fff5dd", "#bc812c"),
        _ => ("#eaf2fa", "#5986ae"),
    };
    write!(out,r#"<g class="diagram-node {kind}"><g fill="{fill}" stroke="{stroke}" stroke-width="1.5"><rect x="{}" y="{y}" width="{width}" height="{height}" rx="6"/></g>"#,cx-width/2).unwrap();
    label.draw(out, cx, y + height / 2);
    out.push_str("</g>");
}

fn activation(
    active: &mut [Option<i32>],
    i: usize,
    on: bool,
    y: i32,
    x: &[i32],
    out: &mut String,
) -> Result<()> {
    if on {
        if active[i].replace(y).is_some() {
            return Err("暂不支持多重激活".into());
        }
    } else {
        let start = active[i].take().ok_or("缺少对应的激活消息")?;
        write!(out,r##"<rect class="diagram-activation" x="{}" y="{start}" width="12" height="{}" rx="1" fill="#c9dce9" stroke="#5986ae"/>"##,x[i]-6,(y-start).max(3)).unwrap();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use crate::diagrams::render;
    #[test]
    fn messages_notes_aliases_activation_and_frames() {
        let source = "sequenceDiagram\nactor U as 用户\nparticipant S as Server\nautonumber\nU->>+S: Question\nNote right of S: checking\nalt allowed\nS->>S: internal\nelse denied\nS-->>-U: No\nend";
        let svg = render("mermaid", source).unwrap();
        assert_eq!(svg.matches("diagram-lifeline").count(), 2);
        assert_eq!(svg.matches("diagram-arrow").count(), 3);
        assert_eq!(svg.matches("diagram-frame").count(), 1);
        assert_eq!(svg.matches("diagram-activation").count(), 1);
        for item in ["用户", "3 · No", "checking", "stroke-dasharray"] {
            assert!(svg.contains(item))
        }
    }
    #[test]
    fn preserve_legacy_arrows_and_escape_notes() {
        let source =
            "Title: hello\nA->B: Request\nNote over A,B: <script>bad()</script>\nB-->A: Done";
        let svg = render("sequence", source).unwrap();
        assert_eq!(svg.matches("diagram-arrow").count(), 2);
        assert!(!svg.contains("<script>"));
        assert!(svg.contains("Done") && svg.contains("hello"));
    }
    #[test]
    fn malformed_frames_and_unsupported_commands_stay_source() {
        for source in [
            "alt wait\nA->>B: hi",
            "end",
            "else wait",
            "deactivate A",
            "click a url",
            "A->>B missing",
            "participant <script>",
            "links A: x",
            "link B: x",
        ] {
            assert!(render("sequence", source).is_err(), "{source}");
        }
        let source = "A->B: hi\nALT test\nB-->A: yes\nELSE other\nA-->B: no\nend";
        assert!(render("sequence", source).is_ok());
    }
}
