//! Keep bounded undo and redo operations across the save. Earlier versions
//! are projected against the immutable replacement, never written to the
//! staged file, never put in a recovery draft and never read from another path.
use super::{LiveSave, Patch, remap};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

const MAX_STEPS: usize = 12;
const BUDGET: usize = 2 * 1024 * 1024;

impl LiveSave {
    /// Each branch starts from the submitted snapshot. A broken optional
    /// history must never invalidate the file being written. Both branches
    /// share one byte and step budget, even for a malformed client request.
    pub fn with_history(mut self, undo: Vec<Vec<Patch>>, redo: Vec<Vec<Patch>>) -> Self {
        if !self.file.next.is_paged() {
            return self;
        }
        let mut budget = Budget {
            input: BUDGET,
            output: BUDGET,
        };
        // Each projected state is cumulative. An older undo can cost many
        // more output pages than its input and crowd out the very next redo.
        // Alternate from the checkpoint outwards, just like pendingHistory.
        let mut branches = VecDeque::from([
            (false, undo.into_iter(), BTreeMap::new()),
            (true, redo.into_iter(), BTreeMap::new()),
        ]);
        let mut steps = MAX_STEPS;
        while let Some((forward, mut pending, mut cumulative)) = branches.pop_front() {
            let Some(group) = pending.next() else {
                continue;
            };
            if steps == 0 {
                break;
            }
            steps -= 1;
            let Some(state) = self.project_step(group, &mut cumulative, &mut budget) else {
                // Never skip a missing step and replay an older edit in its
                // place. The other branch can still use the remaining space.
                continue;
            };
            if forward {
                self.redo.push(state);
            } else {
                self.history.push(state);
            }
            branches.push_back((forward, pending, cumulative));
        }
        self
    }

    #[cfg(test)]
    fn with_undo(self, undo: Vec<Vec<Patch>>) -> Self {
        self.with_history(undo, Vec::new())
    }

    fn project_step(
        &mut self,
        group: Vec<Patch>,
        cumulative: &mut BTreeMap<u64, Patch>,
        budget: &mut Budget,
    ) -> Option<Vec<remap::EditedPage>> {
        if group.is_empty() || group.len() > 32 {
            return None;
        }
        budget.input = remaining(budget.input, group.iter())?;
        let mut unique = BTreeSet::new();
        for edit in group {
            if !unique.insert(edit.page) {
                return None;
            }
            if let Some(later) = cumulative.get_mut(&edit.page) {
                if later.text != edit.original {
                    return None;
                }
                later.text = edit.text;
            } else {
                cumulative.insert(edit.page, edit);
            }
        }
        // Even a page that reverted to its original bytes is verified.
        // Projecting only differing pages after validation avoids
        // assigning unmodified text to a neighbouring new page.
        let file = &mut self.file;
        let mut project = |patches| {
            file.layout.project(
                &mut file.input,
                self.source.size,
                file.temp.as_file_mut(),
                file.next.size,
                patches,
                None,
            )
        };
        let mut state = project(cumulative.values().cloned().collect()).ok()?;
        if cumulative.values().any(|p| p.original == p.text) {
            let different = cumulative
                .values()
                .filter(|p| p.original != p.text)
                .cloned()
                .collect();
            state = project(different).ok()?;
        }
        // Charge the complete state or none of it. A discarded partial
        // state must not consume bytes needed by the opposite branch.
        budget.output = remaining(budget.output, state.patches.iter().map(|page| &page.patch))?;
        Some(state.patches)
    }
}

fn remaining<'a>(bytes: usize, mut patches: impl Iterator<Item = &'a Patch>) -> Option<usize> {
    patches.try_fold(bytes, |left, patch| {
        left.checked_sub(patch.original.len())?
            .checked_sub(patch.text.len())
    })
}

struct Budget {
    input: usize,
    output: usize,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{Document, PAGE};
    use std::fs;

    fn patch(page: u64, after: &str, before: &str) -> Patch {
        Patch {
            page,
            original: after.into(),
            text: before.into(),
        }
    }
    fn overlay(saved: &str, pages: &serde_json::Value) -> String {
        let mut s = saved.to_owned();
        for row in pages.as_array().unwrap().iter().rev() {
            let a = row["offset"].as_u64().unwrap() as usize;
            let b = row["next"].as_u64().unwrap() as usize;
            assert_eq!(&s[a..b], row["original"].as_str().unwrap());
            s.replace_range(a..b, row["text"].as_str().unwrap());
        }
        s
    }
    #[test]
    fn undo_groups_stay_separate_after_growth_repagination_and_late_edits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("撤销.md");
        let full = "x".repeat(PAGE as usize);
        let suffix = "🌕末行\r\n".repeat(230000);
        let source = format!("{full}{full}{suffix}");
        fs::write(&path, &source).unwrap();
        let doc = Document::open(&path).unwrap();
        let one = format!("\u{feff}🌿{full}\r\n");
        let two = format!("{one}第二次");
        let third = format!("开头{full}");
        let save = doc
            .stage_live(1, vec![patch(0, &full, &two), patch(1, &full, &third)])
            .unwrap()
            .with_undo(vec![
                vec![patch(1, &third, &full)],
                vec![patch(0, &two, &one)],
                vec![patch(0, &one, &full)],
                vec![patch(0, "陈旧状态", "不可用")],
                vec![patch(1, &full, "不应越过历史缺口")],
            ]);
        let ready = save.prepare(20, vec![patch(0, &two, "保存中")]).unwrap();
        let (_, msg) = ready.commit().unwrap();
        let saved = fs::read_to_string(path).unwrap();
        assert_eq!(saved, format!("{two}{third}{suffix}"));
        let history = msg["live"]["history"].as_array().unwrap();
        assert_eq!(history.len(), 3);
        assert_eq!(overlay(&saved, &history[0]), format!("{two}{full}{suffix}"));
        assert_eq!(overlay(&saved, &history[1]), format!("{one}{full}{suffix}"));
        assert_eq!(overlay(&saved, &history[2]), source);
        assert_eq!(
            overlay(&saved, &msg["live"]["patches"]),
            format!("保存中{third}{suffix}")
        );
    }
    #[test]
    fn redo_returns_only_valid_future_snapshots_and_never_writes_them() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("重做.md");
        let full = "x".repeat(PAGE as usize);
        let tail = full.repeat(34);
        let one = format!("🌕{full}\r\n");
        let two = format!("{one}第二稿");
        for late in [false, true] {
            fs::write(&path, format!("{full}{tail}")).unwrap();
            let doc = Document::open(&path).unwrap();
            let ready = doc
                .stage_live(0, vec![patch(0, &full, &one)])
                .unwrap()
                .with_history(
                    vec![vec![patch(0, &one, &full)]],
                    vec![
                        vec![patch(0, &one, &two)],
                        vec![patch(0, &two, "第三稿")],
                        vec![patch(0, "不存在", "陈旧")],
                        vec![patch(0, "第三稿", "不可用")],
                    ],
                )
                .prepare(
                    0,
                    if late {
                        vec![patch(0, &one, "新分支")]
                    } else {
                        vec![]
                    },
                )
                .unwrap();
            assert_eq!(ready.draft().is_some(), late);
            let (_, msg) = ready.commit().unwrap();
            let saved = fs::read_to_string(&path).unwrap();
            assert_eq!(saved, format!("{one}{tail}"));
            assert_eq!(
                overlay(&saved, &msg["live"]["history"][0]),
                format!("{full}{tail}")
            );
            if late {
                assert!(msg["live"].get("redo").is_none());
            } else {
                let future = msg["live"]["redo"].as_array().unwrap();
                assert_eq!(future.len(), 2);
                assert_eq!(overlay(&saved, &future[0]), format!("{two}{tail}"));
                assert_eq!(overlay(&saved, &future[1]), format!("第三稿{tail}"));
            }
        }
    }
    #[test]
    fn repagination_keeps_nearby_redo_when_older_undo_would_exhaust_the_byte_budget() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("回滚保存.md");
        let full = "x".repeat(PAGE as usize);
        let short = &full[1..];
        let source = full.repeat(38);
        fs::write(&path, &source).unwrap();
        let doc = Document::open(&path).unwrap();
        // Shorten the first page by one byte. Each previous edit now spans
        // two pages, costing 2 + 4 + 6 + 8 output pages for four inputs.
        let undo = [4, 8, 12, 16]
            .into_iter()
            .map(|page| vec![patch(page, &full, &"a".repeat(full.len()))])
            .collect();
        // Each redo needs a single page. The fourth undo will not fit,
        // but it must leave the last page available to the fourth redo.
        let forward = ["x", "b", "c", "d", "e"].map(|token| token.repeat(short.len()));
        let redo = forward
            .windows(2)
            .map(|pair| vec![patch(0, &pair[0], &pair[1])])
            .collect();
        let save = doc
            .stage_live(0, vec![patch(0, &full, short)])
            .unwrap()
            .with_history(undo, redo);
        assert_eq!(save.redo.len(), 4);
        assert_eq!(save.history.len(), 3);
        let used: usize = save
            .history
            .iter()
            .chain(&save.redo)
            .flatten()
            .map(|entry| entry.patch.original.len() + entry.patch.text.len())
            .sum();
        assert!(used <= BUDGET);
        let (_, reply) = save.prepare(0, vec![]).unwrap().commit().unwrap();
        let saved = fs::read_to_string(path).unwrap();
        assert_eq!(saved, &source[1..]);
        for (i, label) in forward[1..].iter().enumerate() {
            assert_eq!(
                overlay(&saved, &reply["live"]["redo"][i]),
                format!("{label}{}", &source[full.len()..])
            );
        }
    }
    #[test]
    fn both_directions_share_the_step_limit() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("长稿.md");
        let full = "x".repeat(PAGE as usize);
        fs::write(&path, full.repeat(34)).unwrap();
        let doc = Document::open(&path).unwrap();
        let steps = |dir: i32| {
            (0..10)
                .map(|i| {
                    vec![patch(
                        0,
                        &(i * dir).to_string(),
                        &((i + 1) * dir).to_string(),
                    )]
                })
                .collect()
        };
        let save = doc
            .stage_live(0, vec![patch(0, &full, "0")])
            .unwrap()
            .with_history(steps(-1), steps(1));
        assert_eq!(save.history.len(), MAX_STEPS / 2);
        assert_eq!(save.redo.len(), MAX_STEPS / 2);
    }
    #[test]
    fn malformed_or_oversize_undo_never_changes_saved_bytes_or_invents_a_draft() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("保存.md");
        let page = "x".repeat(PAGE as usize);
        let source = page.repeat(38);
        let back = patch(0, "已写", &page);
        for invalid in [
            vec![back.clone(), back.clone()],
            vec![patch(0, "错误", &page)],
            vec![patch(0, "已写", &"t".repeat(BUDGET))],
            vec![patch(999, "", "")],
        ] {
            fs::write(&path, &source).unwrap();
            let doc = Document::open(&path).unwrap();
            let ready = doc
                .stage_live(0, vec![patch(0, &page, "已写")])
                .unwrap()
                .with_undo(vec![invalid, vec![back.clone()]])
                .prepare(0, vec![])
                .unwrap();
            assert!(ready.draft().is_none());
            let (_, msg) = ready.commit().unwrap();
            assert!(msg["live"].get("history").is_none());
            assert_eq!(
                fs::read_to_string(&path).unwrap(),
                format!("已写{}", &source[page.len()..])
            );
        }
    }
}
