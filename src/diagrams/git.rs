//! A local history model only. The graph never invokes Git or reads a repository.
use super::{Label, Result, accent, chart_label, svg};
use std::fmt::Write;

struct Branch {
    name: String,
    head: Option<usize>,
    order: u32,
}
struct Commit {
    id: String,
    label: Label,
    tag: Option<Label>,
    branch: usize,
    parents: Vec<usize>,
    kind: String,
}
struct History {
    branches: Vec<Branch>,
    current: usize,
    commits: Vec<Commit>,
}
fn token(s: &str) -> Result<(&str, &str)> {
    let s = s.trim_start();
    let (word, tail) = if let Some(s) = s.strip_prefix('"') {
        s.split_once('"').ok_or("请补齐名称的双引号")?
    } else {
        s.split_once(char::is_whitespace).unwrap_or((s, ""))
    };
    if word.trim().is_empty() || word.len() > 180 {
        return Err("分支名或提交属性为空或过长".into());
    }
    Ok((word, tail.trim_start()))
}
fn options(mut s: &str) -> Result<[Option<&str>; 4]> {
    let mut values = [None; 4];
    while !s.is_empty() {
        let (key, rest) = s.split_once(':').ok_or("提交属性需要冒号")?;
        let index = match key.trim() {
            "id" => 0,
            "tag" => 1,
            "type" => 2,
            "parent" => 3,
            _ => return Err("不支持该提交属性".into()),
        };
        let (value, tail) = token(rest)?;
        if values[index].replace(value).is_some() {
            return Err("提交属性重复".into());
        }
        s = tail;
    }
    Ok(values)
}
impl History {
    fn parse(lines: &[(usize, &str)]) -> Result<Self> {
        let mut graph = Self {
            branches: vec![Branch {
                name: "main".into(),
                head: None,
                order: 0,
            }],
            current: 0,
            commits: vec![],
        };
        for &(n, text) in lines {
            graph.apply(text).map_err(|e| format!("第 {n} 行{e}"))?;
        }
        if graph.commits.is_empty() {
            return Err("请至少添加一次 commit".into());
        }
        Ok(graph)
    }
    fn apply(&mut self, text: &str) -> Result<()> {
        let (cmd, mut rest) = text.split_once(char::is_whitespace).unwrap_or((text, ""));
        let head = self.branches[self.current].head;
        let mut parents: Vec<_> = head.into_iter().collect();
        match cmd {
            "commit" | "cherry-pick" => {}
            "branch" | "checkout" | "switch" | "merge" => {
                let (name, tail) = token(rest)?;
                let index = self.branches.iter().position(|b| b.name == name);
                if cmd == "branch" {
                    if index.is_some() {
                        return Err("分支已存在".into());
                    }
                    if self.branches.len() >= 16 {
                        return Err("最多支持 16 个分支".into());
                    }
                    let order = if tail.is_empty() {
                        0
                    } else {
                        tail.strip_prefix("order:")
                            .and_then(|v| v.trim().parse().ok())
                            .ok_or("分支顺序需要非负整数")?
                    };
                    self.current = self.branches.len();
                    self.branches.push(Branch {
                        name: name.into(),
                        head,
                        order,
                    });
                    return Ok(());
                }
                let index = index.ok_or("找不到该分支")?;
                if cmd != "merge" {
                    if !tail.is_empty() {
                        return Err("切换分支后有多余的内容".into());
                    }
                    self.current = index;
                    return Ok(());
                }
                if index == self.current {
                    return Err("不能合并当前分支自身".into());
                }
                let other = self.branches[index].head.ok_or("被合并的分支还没有提交")?;
                if head.is_none() || head == Some(other) {
                    return Err("合并需要两个不同的提交".into());
                }
                parents.push(other);
                rest = tail;
            }
            _ => return Err("不支持此 Git 图命令".into()),
        }
        if self.commits.len() >= 96 {
            return Err("最多支持 96 个提交".into());
        }
        let [id, tag, kind, parent] = options(rest)?;
        let serial = (self.commits.len() + 1..)
            .map(|i| format!("C{i}"))
            .find(|s| self.commits.iter().all(|c| c.id != *s))
            .unwrap();
        let mut name = id.unwrap_or(&serial);
        let mut badge = tag.map(str::to_owned);
        if cmd == "cherry-pick" {
            let source_id = self
                .commits
                .iter()
                .position(|c| Some(c.id.as_str()) == id)
                .ok_or("请指定已有的提交 id")?;
            let source = &self.commits[source_id];
            if head.is_none() || source.branch == self.current {
                return Err("请在已有提交的另一分支上摘取".into());
            }
            let mut inherited = parents.clone();
            let mut seen = vec![false; self.commits.len()];
            while let Some(p) = inherited.pop() {
                if p == source_id {
                    return Err("当前分支已包含这个提交".into());
                }
                if !seen[p] {
                    seen[p] = true;
                    inherited.extend_from_slice(&self.commits[p].parents);
                }
            }
            if source.parents.len() == 2 {
                if !source
                    .parents
                    .iter()
                    .any(|&i| Some(self.commits[i].id.as_str()) == parent)
                {
                    return Err("请指定合并提交的直接 parent".into());
                }
            } else if parent.is_some() {
                return Err("只有合并提交需要 parent".into());
            }
            if tag.is_some() || kind.is_some() {
                return Err("摘取提交只接受 id 和 parent".into());
            }
            badge = Some(format!("↳ {}", source.id));
            name = &serial;
        } else if parent.is_some() {
            return Err("parent 仅适用于 cherry-pick".into());
        }
        if self.commits.iter().any(|c| c.id == name) {
            return Err("提交 id 重复".into());
        }
        let kind = kind.unwrap_or("NORMAL");
        if !matches!(kind, "NORMAL" | "REVERSE" | "HIGHLIGHT") {
            return Err("请使用 NORMAL、REVERSE 或 HIGHLIGHT".into());
        }
        self.branches[self.current].head = Some(self.commits.len());
        self.commits.push(Commit {
            id: name.into(),
            label: chart_label(name, 128)?,
            tag: badge.map(|s| chart_label(&s, 125)).transpose()?,
            branch: self.current,
            parents,
            kind: kind.into(),
        });
        Ok(())
    }
}

fn badge(out: &mut String, name: &Label, x: i32, y: i32, color: &str) {
    let (w, h) = (name.width + 24, name.height + 12);
    write!(out,r#"<rect x="{}" y="{}" width="{w}" height="{h}" rx="7" stroke="{color}" fill="{color}" fill-opacity=".12"/>"#,x-w/2,y-h/2).unwrap();
    name.draw(out, x, y);
}

pub(super) fn render(lines: &[(usize, &str)], dir: &str) -> Result<String> {
    let vertical = dir != "LR";
    let History {
        branches, commits, ..
    } = History::parse(lines)?;
    let names = branches
        .iter()
        .map(|b| chart_label(&b.name, 126))
        .collect::<Result<Vec<_>>>()?;
    let along = |s: &Label| if vertical { s.height } else { s.width };
    let across = |s: &Label| if vertical { s.width } else { s.height };
    let start = names.iter().map(along).max().unwrap() + 56;
    let mut time = start;
    let mut times = vec![];
    let mut lanes = vec![0; branches.len()];
    let mut before = vec![20; branches.len()];
    let mut after = before.clone();
    for c in &commits {
        let i = c.branch;
        let size = along(&c.label).max(c.tag.as_ref().map_or(0, along)).max(28) + 54;
        times.push(time + size / 2);
        time += size;
        after[i] = after[i].max(25 + across(&c.label));
        if let Some(tag) = &c.tag {
            before[i] = before[i].max(38 + across(tag));
        }
    }
    let mut order = (0..branches.len()).collect::<Vec<_>>();
    order.sort_by_key(|&i| branches[i].order);
    let mut span = 4;
    for i in order {
        let half = across(&names[i]) / 2 + 16;
        span += before[i].max(half) + 8;
        lanes[i] = span;
        span += after[i].max(half) + 8;
    }
    let pos = |t: i32, l: i32| match dir {
        "BT" => (l, time - t),
        "TB" => (l, t),
        _ => (t, l),
    };
    let mut out = String::new();
    for (i, name) in names.iter().enumerate() {
        let color = accent(i);
        let (x, y) = pos((start - 12) / 2, lanes[i]);
        out.push_str(r#"<g class="git-branch" font-weight="600">"#);
        badge(&mut out, name, x, y, color);
        let (x, y) = pos(start - 10, lanes[i]);
        let (ex, ey) = pos(time - 12, lanes[i]);
        write!(out,r#"<path d="M{x} {y}L{ex} {ey}" fill="none" stroke="{color}" stroke-opacity=".56" stroke-dasharray="4 5"/></g>"#).unwrap();
    }
    for (i, c) in commits.iter().enumerate() {
        let dest = lanes[c.branch];
        let (ex, ey) = pos(times[i], dest);
        for (which, &p) in c.parents.iter().enumerate() {
            let from = commits[p].branch;
            let src = lanes[from];
            let color = accent(if which == 1 { from } else { c.branch });
            let (sx, sy) = pos(times[p], src);
            // Reserve a column between commit labels for all branch crossings.
            let pivot = if which == 1 { i - 1 } else { p };
            let left = &commits[pivot];
            let gap = times[pivot]
                + along(&left.label)
                    .max(left.tag.as_ref().map_or(0, along))
                    .max(28)
                    / 2
                + 27;
            let (a, b) = pos(gap - 19, src);
            let (u, v) = pos(gap, src);
            let (w, h) = pos(gap, dest);
            let (d, e) = pos(gap + 19, dest);
            write!(out,r#"<path class="git-parent" d="M{sx} {sy}L{a} {b}C{u} {v} {w} {h} {d} {e}L{ex} {ey}" stroke="{color}" stroke-width="3" fill="none"/>"#).unwrap();
        }
    }
    for (i, c) in commits.iter().enumerate() {
        let t = times[i];
        let lane = lanes[c.branch];
        let (x, y) = pos(t, lane);
        let color = accent(c.branch);
        write!(out, r#"<g class="git-commit" fill="{color}">"#).unwrap();
        if c.kind == "HIGHLIGHT" {
            write!(
                out,
                r#"<rect x="{}" y="{}" width="20" height="20" rx="3"/>"#,
                x - 10,
                y - 10
            )
            .unwrap();
        } else {
            write!(out, r#"<circle cx="{x}" cy="{y}" r="10"/>"#).unwrap();
        }
        if c.parents.len() == 2 {
            write!(out,r#"<circle class="git-merge" cx="{x}" cy="{y}" r="14" stroke="{color}" fill="none" stroke-width="2"/>"#).unwrap();
        }
        if c.kind == "REVERSE" {
            write!(
                out,
                r#"<path d="M{} {}l9 9m0 -9l-9 9" stroke="white" stroke-width="2"/>"#,
                x - 4,
                y - 4
            )
            .unwrap();
        }
        let (x, y) = pos(t, lane + 22 + across(&c.label) / 2);
        c.label.draw(&mut out, x, y);
        if let Some(tag) = &c.tag {
            let (x, y) = pos(t, lane - 33 - across(tag) / 2);
            out.push_str(r#"<g class="git-tag">"#);
            badge(&mut out, tag, x, y, color);
            out.push_str("</g>");
        }
        out.push_str("</g>");
    }
    let (w, h) = if vertical { (span, time) } else { (time, span) };
    svg(w, h, "git", "Git 提交图", &out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn switching_and_merging_connect_branch_heads_not_adjacent_rows() {
        let h = History::parse(&[
            (1, "commit id: a"),
            (2, "branch dev"),
            (3, "commit id:b"),
            (4, "switch main"),
            (5, "commit id: c"),
            (6, "merge dev id:d"),
            (7, "checkout dev"),
            (8, "cherry-pick id:d parent:b"),
        ])
        .unwrap();
        assert_eq!(h.commits[2].parents, [0]);
        assert_eq!(h.commits[3].parents, [2, 1]);
        assert_eq!(h.commits[4].parents, [1]);
        assert_eq!(h.branches[1].head, Some(4));
    }
    #[test]
    fn reject_invalid_commands_or_relationships_and_escape_text() {
        let draw =
            |s: &str| crate::diagrams::render("mermaid", &format!("gitGraph\ncommit id:a\n{s}"));
        for bad in [
            "merge main",
            "branch main",
            "switch miss",
            "merge miss",
            "commit id:a",
            "commit type:no",
            "commit tag:",
            "cherry-pick id:a",
            "branch b\ncommit\ncherry-pick id:a",
            "branch b\nmerge main",
            "click a",
            "commit id:\"unclosed",
        ] {
            assert!(draw(bad).is_err(), "{bad}");
        }
        let img = draw("branch \"<image href='x'/>\"\ncommit tag:\"测试\"").unwrap();
        assert!(!img.contains("<image") && img.contains("&lt;image"));
        assert!(draw(&"commit\n".repeat(96)).is_err());
    }
}
