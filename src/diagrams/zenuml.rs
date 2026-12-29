//! Parse calls, scopes, alternatives and return values into sequence events.
//! Parameter strings and expressions are displayed, never evaluated.
use super::super::chart_label;
use super::{Event, Label, Result, Sequence};
use std::fmt::Write;

#[derive(Clone, Copy)]
pub(super) enum Symbol {
    Actor,
    Database,
}
impl Symbol {
    pub(super) fn draw(self, out: &mut String, x: i32, y: i32) {
        let (class, shape) = match self {
            Self::Actor => (
                "zen-actor",
                r#"<circle cy="-8" r="4"/><path d="M0-4V5M-8 0H8M-6 12L0 5L6 12"/>"#,
            ),
            Self::Database => (
                "zen-database",
                r#"<ellipse cy="-8" rx="11" ry="4"/><path d="M-11-8V8A11 4 0 0 0 11 8V-8M-11 0A11 4 0 0 0 11 0"/>"#,
            ),
        };
        write!(out,r##"<g class="{class}" transform="translate({x} {y})" fill="none" stroke="#548cb0" stroke-linecap="round" stroke-width="1.8">{shape}</g>"##).unwrap();
    }
}

enum Scope {
    Call {
        from: usize,
        to: usize,
        assigned: Option<String>,
        activated: bool,
    },
    Frame(&'static str),
}
#[derive(Default)]
struct Zen {
    seq: Sequence,
    stack: Vec<Scope>,
    reply: bool,
    comments: Vec<String>,
}
impl Zen {
    fn caller(&mut self) -> Result<usize> {
        if let Some(i) = self.stack.iter().rev().find_map(|s| match s {
            Scope::Call { to, .. } => Some(*to),
            _ => None,
        }) {
            return Ok(i);
        }
        // A top-level method without an explicit sender originates outside
        // the declared participants. Reserve an internal key for that lane.
        if let Some(i) = self.seq.actors.iter().position(|(key, _)| key.is_empty()) {
            return Ok(i);
        }
        if self.seq.actors.len() >= 20 {
            return Err("最多支持 20 个参与者".into());
        }
        self.seq
            .actors
            .push((String::new(), Label::new("调用方", 128)?));
        Ok(self.seq.actors.len() - 1)
    }
    fn comment(&mut self, from: usize, to: usize) -> Result<()> {
        if !self.comments.is_empty() {
            let text = std::mem::take(&mut self.comments).join("\\n");
            self.seq.events.push(Event::Note {
                from,
                to,
                side: 0,
                label: chart_label(&text, 176)?,
            });
        }
        Ok(())
    }
    fn message(
        &mut self,
        from: usize,
        to: usize,
        text: &str,
        dashed: bool,
        open: bool,
        active: bool,
    ) -> Result<()> {
        self.comment(from, to)?;
        self.seq.events.push(Event::Message {
            from,
            to,
            label: chart_label(text, if from == to { 118 } else { 194 })?,
            dashed,
            tip: !open,
            activation: i32::from(active),
        });
        Ok(())
    }
    fn close(&mut self) -> Result<()> {
        match self.stack.pop().ok_or("多余的闭括号")? {
            Scope::Frame(_) => self.seq.events.push(Event::End),
            Scope::Call {
                from,
                to,
                assigned,
                activated,
            } => {
                if let Some(result) = assigned {
                    self.message(to, from, &result, true, false, false)?
                }
                if activated {
                    self.seq.events.push(Event::Activate(to, false));
                }
            }
        }
        Ok(())
    }
    fn actor(&mut self, text: &str) -> Result<()> {
        let (icon, decl) = if let Some(name) = text.strip_prefix("@Actor ") {
            (Some(Symbol::Actor), name)
        } else if let Some(name) = text.strip_prefix("@Database ") {
            (Some(Symbol::Database), name)
        } else {
            (None, text)
        };
        let (key, alias) = decl
            .split_once(" as ")
            .map_or((decl, None), |(id, label)| (id, Some(label.trim())));
        if alias == Some("") {
            return Err("参与者别名为空".into());
        }
        let i = self.seq.actor(key, alias)?;
        if let Some(icon) = icon {
            if self.seq.icons.iter().any(|&(actor, _)| actor == i) {
                return Err("参与者标注重复".into());
            }
            self.seq.icons.push((i, icon));
        }
        self.comments.clear();
        Ok(())
    }
    fn push(&mut self, raw: &str) -> Result<()> {
        let raw = raw.trim_end_matches(';').trim_end();
        if let Some(comment) = raw.strip_prefix("//") {
            if !comment.trim().is_empty() {
                self.comments.push(comment.trim().to_owned());
            }
            return Ok(());
        }
        if raw == "@return" || raw == "@reply" {
            if self.reply {
                return Err("重复的返回标注".into());
            }
            self.reply = true;
            return Ok(());
        }
        let reply = std::mem::take(&mut self.reply);
        if let Some((sender, tail)) = raw.split_once("->")
            && let Some((dest, msg)) = tail.split_once(':')
            && !dest.contains('(')
        {
            let from = self.seq.actor(sender, None)?;
            let to = self.seq.actor(dest, None)?;
            return self.message(from, to, msg, reply, !reply, false);
        }
        if reply {
            return Err("返回标注后应为 A->B: 消息".into());
        }
        if let Some(title) = raw.strip_prefix("title ") {
            if self.seq.title.is_some() {
                return Err("标题重复".into());
            }
            self.seq.title = Some(chart_label(title, 300)?);
            self.comments.clear();
            return Ok(());
        }
        if raw == "}" {
            return self.close();
        }
        let opens = raw.ends_with('{');
        let body = raw.strip_suffix('{').unwrap_or(raw).trim_end();
        if let Some(alt) = body.strip_prefix('}') {
            let part = alt.trim();
            let valid = match self.stack.last() {
                Some(Scope::Frame("if")) => part == "else" || part.starts_with("else if"),
                Some(Scope::Frame("try")) => part.starts_with("catch") || part == "finally",
                _ => false,
            };
            if !opens || !valid {
                return Err("分支缺少对应的 if 或 try".into());
            }
            if matches!(part, "else" | "finally") {
                *self.stack.last_mut().unwrap() = Scope::Frame("closed")
            }
            self.seq.events.push(Event::Else(chart_label(part, 224)?));
            return Ok(());
        }
        if opens {
            let word = body.split([' ', '(', '\t']).next().unwrap_or("");
            let frame = match word {
                "if" => Some("if"),
                "try" => Some("try"),
                "for" | "while" | "forEach" | "foreach" | "loop" | "opt" | "par" => Some("block"),
                _ => None,
            };
            if let Some(frame) = frame {
                self.seq.events.push(Event::Begin(chart_label(body, 224)?));
                self.stack.push(Scope::Frame(frame));
                return Ok(());
            }
        }
        if let Some(value) = body
            .strip_prefix("return ")
            .or_else(|| (body == "return").then_some("return"))
        {
            let Some(Scope::Call {
                from, to, assigned, ..
            }) = self
                .stack
                .iter_mut()
                .rev()
                .find(|s| matches!(s, Scope::Call { .. }))
            else {
                return Err("return 缺少上层调用".into());
            };
            *assigned = None;
            let (from, to) = (*from, *to);
            return self.message(to, from, value, true, false, false);
        }
        if body.starts_with('@')
            || (!opens && !body.starts_with("new ") && !body.contains(['.', '(', '=', '>']))
        {
            return self.actor(body);
        }
        let before = body.split('(').next().unwrap();
        let (assigned, call) = if let Some((left, _)) = before.split_once('=') {
            let value = left.split_whitespace().next_back().ok_or("赋值变量为空")?;
            (Some(value.to_owned()), body[left.len() + 1..].trim())
        } else {
            (None, body)
        };
        let (sender, target) = call
            .split_once("->")
            .map_or((None, call), |(a, b)| (Some(a), b.trim()));
        let from = if let Some(id) = sender {
            self.seq.actor(id, None)?
        } else {
            self.caller()?
        };
        let (id, name) = if let Some(new) = target.strip_prefix("new ") {
            (new.split('(').next().unwrap(), target)
        } else {
            target
                .split_once('.')
                .ok_or("调用应为 对象.方法()，异步消息应为 A->B: 内容")?
        };
        let to = self.seq.actor(id, None)?;
        if name.is_empty()
            || name.contains(['{', '}'])
            || (name.contains('(') && !name.ends_with(')'))
            || name.matches('(').count() != name.matches(')').count()
        {
            return Err("请检查方法名和参数括号".into());
        }
        let activated = opens
            && !self
                .stack
                .iter()
                .any(|s| matches!(s,Scope::Call{to:i,..} if *i==to));
        self.message(from, to, name, false, false, activated)?;
        if opens {
            self.stack.push(Scope::Call {
                from,
                to,
                assigned,
                activated,
            });
        } else if let Some(value) = assigned {
            self.message(to, from, &value, true, false, false)?;
        }
        Ok(())
    }
}

pub(super) fn parse(lines: &[(usize, &str)]) -> Result<Sequence> {
    let mut zen = Zen::default();
    for &(n, line) in lines {
        zen.push(line).map_err(|e| format!("第 {n} 行{e}"))?;
        if zen.stack.len() > 12 || zen.seq.events.len() > 180 {
            return Err("ZenUML 最多支持 12 层调用和 180 个事件".into());
        }
    }
    if !zen.stack.is_empty() {
        return Err("请使用 } 闭合调用或分组".into());
    }
    if zen.reply {
        return Err("返回标注缺少消息".into());
    }
    if !zen
        .seq
        .events
        .iter()
        .any(|e| matches!(e, Event::Message { .. }))
    {
        return Err("请添加调用或消息".into());
    }
    Ok(zen.seq)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lexical_caller_and_reply_targets_survive_nested_frames() {
        let seq = parse(&[
            (1, "Client->Service.run() {"),
            (2, "if(ok) {"),
            (3, "value = Store.read(1)"),
            (4, "}"),
            (5, "return value"),
            (6, "}"),
        ])
        .unwrap();
        let pairs = seq
            .events
            .iter()
            .filter_map(|e| {
                if let Event::Message {
                    from, to, dashed, ..
                } = e
                {
                    Some((*from, *to, *dashed))
                } else {
                    None
                }
            })
            .collect::<Vec<_>>();
        assert_eq!(
            pairs,
            [(0, 1, false), (1, 2, false), (2, 1, true), (1, 0, true)]
        );
        let implicit = parse(&[
            (1, "new Cache"),
            (2, "S.work() {"),
            (3, "S.recursive()"),
            (4, "}"),
        ])
        .unwrap();
        assert_eq!(implicit.actors.len(), 3);
    }
    #[test]
    fn annotated_replies_and_malformed_scopes() {
        let draw = |s: &str| crate::diagrams::render("mermaid", &format!("zenuml\n{s}"));
        let image = draw("A->B: Start\n@reply\nB->A: <image href='x'/>").unwrap();
        assert!(!image.contains("<image") && image.contains("&lt;image") && image.contains("6 4"));
        for bad in [
            "A.foo() {",
            "return x",
            "}",
            "A.method(",
            "A->: x",
            "A->B: x\n@return",
            "@Actor A\n@Actor A",
            "@Unknown B\nA->B: x",
        ] {
            assert!(draw(bad).is_err(), "{bad}")
        }
    }
}
