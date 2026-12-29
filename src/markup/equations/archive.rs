//! One bounded TeX document for the two passes of a streamed export. It is
//! separate from the live editor. The second pass must match each source
//! and display mode exactly before borrowing any prepared result.
use super::{
    Equations, InteractiveDocument, MathWindow, TaggingStrategy, builtin_macros, config, snippet,
    update,
};
use crate::markup::{Syntax, parse_blocks};
use serde_json::{Value, json};
use std::cell::RefCell;

struct Archive {
    id: u64,
    doc: InteractiveDocument,
    // Only snippets rewritten for optional arguments differ from doc.source.
    originals: std::collections::BTreeMap<usize, (String, bool)>,
    inline: bool,
    syntax: Syntax,
}
thread_local! {
    static EXPORT:RefCell<Option<Archive>>=const {RefCell::new(None)};
}

// Only publish labels that actually survived typesetting. Position is the
// ordinal in the formula list, not an offset into a concatenated manuscript.
fn targets(doc: &InteractiveDocument) -> std::collections::BTreeMap<String, usize> {
    let mut seen = std::collections::BTreeMap::<&str, Option<usize>>::new();
    for i in 0..doc.len() {
        let Some(Ok(result)) = doc.get(i) else {
            continue;
        };
        if !result.mathml.contains(" id=\"rm-eq-")
            || result
                .mathml
                .replace("href=\"#rm-eq-", "")
                .contains("href=")
        {
            continue;
        }
        for part in result.mathml.split(" id=\"rm-eq-").skip(1) {
            let Some((id, _)) = part.split_once('"') else {
                continue;
            };
            if !id.is_empty()
                && id.len() <= 1024
                && id
                    .chars()
                    .all(|c| c.is_alphanumeric() || "-_.:".contains(c))
            {
                seen.entry(id)
                    .and_modify(|entry| *entry = None)
                    .or_insert(Some(i));
            }
        }
    }

    seen.into_iter()
        .filter_map(|(id, index)| index.map(|i| (format!("rm-eq-{id}"), i)))
        .collect()
}

impl MathWindow {
    pub(crate) fn archive(
        self,
        action: &str,
        id: u64,
        offset: usize,
        inline: bool,
        tags: TaggingStrategy,
        syntax: Syntax,
    ) -> Result<Value, String> {
        EXPORT.with_borrow_mut(|current| {
            if action == "clear" {
                if current.as_ref().is_some_and(|x| x.id == id) {
                    *current = None;
                }
                return Ok(Value::Null);
            }
            if action == "locate" {
                if self.before.len() > 16384
                    || self.before.iter().map(|(s, _)| s.len()).sum::<usize>() > 8 * 1024 * 1024
                {
                    return Err("公式太多，无法定位引用".into());
                }
                return super::LAST_WINDOW.with_borrow_mut(|slot| {
                    let key = (tags, syntax.physics);
                    if slot.as_ref().is_none_or(|(mode, _)| *mode != key) {
                        let doc =
                            InteractiveDocument::new(config(tags), builtin_macros(syntax.physics))
                                .expect("valid built-in macros");
                        *slot = Some((key, doc));
                    }
                    let doc = &mut slot.as_mut().unwrap().1;
                    update(
                        doc,
                        &self.before.iter().map(snippet).collect::<Vec<_>>(),
                        syntax.physics,
                    );
                    Ok(json!(targets(doc)))
                });
            }
            if action == "prepare" {
                if id == 0
                    || self.before.len() > 16384
                    || self.before.iter().map(|(s, _)| s.len()).sum::<usize>() > 8 * 1024 * 1024
                {
                    return Err("导出的公式过多或过长，请改用分章打印".into());
                }
                let mut doc =
                    InteractiveDocument::new(config(tags), builtin_macros(syntax.physics))
                        .expect("valid built-in macros");
                let defaults = update(
                    &mut doc,
                    &self.before.iter().map(snippet).collect::<Vec<_>>(),
                    syntax.physics,
                );
                let originals = defaults
                    .changed()
                    .map(|i| (i, self.before[i].clone()))
                    .collect();
                *current = Some(Archive {
                    id,
                    doc,
                    originals,
                    inline,
                    syntax,
                });
                return Ok(json!(self.before.len()));
            }
            let archive = current
                .as_ref()
                .filter(|a| a.id == id)
                .ok_or("本次公式导出已失效")?;
            // Read only fixed-prefix IDs produced by successful typesetting.
            // Pass one already knows later equations, including labels created
            // by macros. Duplicate IDs must never pick an arbitrary target.
            if action == "targets" {
                return Ok(json!(targets(&archive.doc).into_keys().collect::<Vec<_>>()));
            }
            if action != "render" || self.runs.len() != 1 {
                return Err("无效的公式导出请求".into());
            }
            let mut equations = Equations::default();
            let mut blocks = parse_blocks(
                &self.runs[0],
                archive.inline,
                &mut equations,
                archive.syntax,
                &self.references,
            );
            let doc = &archive.doc;
            if offset > doc.len()
                || equations.snippets.len() > doc.len() - offset
                || equations.snippets.iter().enumerate().any(|(i, (s, mode))| {
                    let at = i + offset;
                    let old = archive
                        .originals
                        .get(&at)
                        .map(snippet)
                        .or_else(|| doc.source(at));
                    old != Some((s.as_str(), *mode))
                })
            {
                return Err("导出时公式已变化，请重试".into());
            }
            let next = offset + equations.snippets.len();
            equations.fill(
                blocks.iter_mut(),
                (offset..next).map(|i| doc.get(i)),
                &super::optional::Prepared::default(),
                0,
            );
            Ok(json!({"blocks":blocks,"next":next}))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn issue(action: &str, id: u64, at: usize, window: MathWindow) -> Result<Value, String> {
        window.archive(
            action,
            id,
            at,
            true,
            TaggingStrategy::All,
            Syntax {
                fragment: true,
                ..Syntax::default()
            },
        )
    }
    fn project(id: u64, at: usize, source: &str) -> Result<Value, String> {
        issue(
            "render",
            id,
            at,
            MathWindow {
                runs: vec![source.to_owned()],
                ..Default::default()
            },
        )
    }
    #[test]
    fn defaults_in_archive_use_the_first_pass_but_compare_unmodified_sources() {
        let before = vec![
            (r"\newcommand{\pair}[2][x]{#1+#2}".into(), true),
            (r"\pair{a}".into(), false),
            (r"\pair[b]{a}".into(), false),
        ];
        let count = issue(
            "prepare",
            81,
            0,
            MathWindow {
                before,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(count, 3);
        let intro = project(81, 0, r"$$\newcommand{\pair}[2][x]{#1+#2}$$").unwrap();
        assert_eq!(intro["next"], 1);
        let rows = project(81, 1, r"$\pair{a}$、$\pair[b]{a}$").unwrap();
        let html = rows["blocks"][0]["html"].as_str().unwrap();
        assert!(
            html.contains("<mi>x</mi>") && html.contains("<mi>b</mi>"),
            "{html}"
        );
        assert!(!html.contains("rmOptional"));
        assert!(project(81, 0, r"$$\newcommand{\pair}[2][q]{#1+#2}$$").is_err());
        assert!(project(81, 2, r"$\pair[x]{a}$").is_err());
        assert!(project(81, 2, r"$$\pair[b]{a}$$").is_err());
    }

    #[test]
    fn archived_tags_and_forward_references_survive_unrelated_live_rendering() {
        let before = vec![
            (r"\eqref{b}".into(), false),
            (r"\newcommand{\sq}[1]{#1^2}".into(), true),
            (r"\sq{y}\label{b}".into(), true),
            (r"\eqref{b}".into(), false),
        ];
        assert_eq!(
            issue(
                "prepare",
                9,
                0,
                MathWindow {
                    before,
                    ..Default::default()
                }
            )
            .unwrap(),
            4
        );
        assert_eq!(
            issue("targets", 9, 0, MathWindow::default()).unwrap(),
            json!(["rm-eq-b"])
        );
        assert!(issue("targets", 99, 0, MathWindow::default()).is_err());
        let locations = issue(
            "locate",
            0,
            0,
            MathWindow {
                before: vec![
                    (r"\eqref{later}".into(), false),
                    (r"a\label{later}".into(), true),
                    (r"b\label{eq:two}".into(), true),
                    (r"\oops\label{bad}".into(), true),
                ],
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(locations, json!({"rm-eq-later":1,"rm-eq-eq:two":2}));
        let first = project(9, 0, r"参见 $\eqref{b}$").unwrap();
        assert_eq!(first["next"], 1);
        assert!(first["blocks"][0]["html"].as_str().unwrap().contains("(2)"));
        let _ = MathWindow {
            runs: vec![r"$$1\label{b}$$".into()],
            ..Default::default()
        }
        .render(true, TaggingStrategy::All);
        let tail = project(9, 2, "$$\\sq{y}\\label{b}$$\n\n$\\ref{b}$").unwrap();
        assert_eq!(tail["next"], 4);
        assert!(
            tail["blocks"][0]["html"]
                .as_str()
                .unwrap()
                .contains("<msup>")
        );
        assert!(tail["blocks"][1]["html"].as_str().unwrap().contains(">2<"));
        assert!(project(9, 0, r"$$\eqref{b}$$").is_err());
        assert!(project(9, 2, r"$$z$$").is_err());
        assert!(project(9, usize::MAX, "普通文本").is_err());
        assert!(project(8, 0, "文本").is_err());
        issue("clear", 8, 0, MathWindow::default()).unwrap();
        assert_eq!(project(9, 1, "~~~\n$$例$$\n~~~").unwrap()["next"], 1);
        issue("clear", 9, 0, MathWindow::default()).unwrap();
        assert!(project(9, 0, "文本").is_err());
    }
    #[test]
    fn archive_refuses_excess_formulas_before_creating_a_converter() {
        let large = MathWindow {
            before: vec![("x".into(), false); 16385],
            ..Default::default()
        };
        assert!(issue("prepare", 1, 0, large).is_err());
        assert!(issue("prepare", 0, 0, MathWindow::default()).is_err());
    }
}
