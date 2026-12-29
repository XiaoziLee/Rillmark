//! Snapshot every affected editor before presenting discard decisions. Never
//! release an earlier draft when a later window declines an application quit.
use super::{ControlFlow, Editors, EventLoopProxy, Id, Instant, Message, Request};
use rfd::{MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use std::time::Duration;

#[derive(Default)]
pub(super) struct Close {
    serial: u64,
    pending: Option<Batch>,
}

struct Target {
    owner: Id,
    document: u64,
    dirty: Option<bool>,
}
struct Batch {
    targets: Vec<Target>,
    deadline: Instant,
}
#[derive(Debug, PartialEq)]
enum Decision {
    Wait,
    Abort,
    Confirm,
}

impl Batch {
    fn check(&mut self, owner: Id, state: u8) -> Decision {
        let Some(item) = self.targets.iter_mut().find(|x| x.owner == owner) else {
            return Decision::Wait;
        };
        if item.dirty.is_some() {
            return Decision::Wait;
        }
        // Only a locked and generation-matched editor can reply 1 or 2.
        if !matches!(state, 1 | 2) {
            return Decision::Abort;
        }
        item.dirty = Some(state == 2);
        if self.targets.iter().all(|x| x.dirty.is_some()) {
            Decision::Confirm
        } else {
            Decision::Wait
        }
    }

    fn approve(&self, mut allow: impl FnMut(&Target) -> bool) -> bool {
        self.targets
            .iter()
            .all(|item| item.dirty.is_some() && allow(item))
    }
}

impl Close {
    pub fn active(&self) -> bool {
        self.pending.is_some()
    }
    pub fn begin(
        &mut self,
        editors: &mut Editors,
        owner: Id,
        all: bool,
        proxy: &EventLoopProxy<Message>,
    ) {
        if self.pending.is_some() || editors.get_mut(owner).is_none() {
            return;
        }
        let mut targets = Vec::new();
        for (id, editor) in editors.active_first().filter(|(id, _)| all || *id == owner) {
            if editor.session.saving() {
                let _ = editor
                    .view
                    .evaluate_script("notify('保存或导出尚未结束，请稍后再关闭')");
                return;
            }
            targets.push(Target {
                owner: id,
                document: editor.session.document_id(),
                dirty: None,
            });
        }
        self.serial += 1;
        let serial = self.serial;
        let mut failed = false;
        for item in &targets {
            let Some(editor) = editors.get_mut(item.owner) else {
                failed = true;
                break;
            };
            let owner = item.owner;
            let document = item.document;
            let callback = proxy.clone();
            // Development builds with no bundled editor have no input or
            // draft state. A real loaded page must explicitly participate.
            let script = format!(
                "typeof rillPrepareClose==='function'?rillPrepareClose({serial},{document}):1"
            );
            if editor
                .view
                .evaluate_script_with_callback(&script, move |value| {
                    let state = value.parse::<u8>().unwrap_or_default();
                    let _ = callback.send_event(Message {
                        owner,
                        request: Request::CloseReply { serial, state },
                    });
                })
                .is_err()
            {
                failed = true;
                break;
            }
        }
        self.pending = Some(Batch {
            targets,
            deadline: Instant::now() + Duration::from_secs(5),
        });
        if failed {
            self.cancel(editors)
        }
    }

    pub fn cancel(&mut self, editors: &mut Editors) {
        let Some(batch) = self.pending.take() else {
            return;
        };
        for target in batch.targets {
            if let Some(editor) = editors.get_mut(target.owner) {
                let _ = editor
                    .view
                    .evaluate_script(&format!("window.rillResumeClose?.({})", self.serial));
            }
        }
    }

    pub fn tick(&mut self, editors: &mut Editors, flow: &mut ControlFlow) {
        let Some(batch) = &self.pending else { return };
        if Instant::now() >= batch.deadline {
            self.cancel(editors);
        } else if !matches!(flow,ControlFlow::WaitUntil(d) if *d<batch.deadline) {
            *flow = ControlFlow::WaitUntil(batch.deadline);
        }
    }

    pub fn answer(&mut self, editors: &mut Editors, owner: Id, serial: u64, state: u8) {
        if self.serial != serial {
            return;
        }
        let Some(batch) = self.pending.as_mut() else {
            return;
        };
        match batch.check(owner, state) {
            Decision::Wait => return,
            Decision::Abort => return self.cancel(editors),
            Decision::Confirm => {}
        }
        let accepted = batch.approve(|target| {
            let Some(editor) = editors.get_mut(target.owner) else {
                return false;
            };
            let session = &editor.session;
            if session.document_id() != target.document || session.saving() {
                return false;
            }
            if target.dirty != Some(true) && !session.dirty {
                return true;
            }
            editor.window.set_minimized(false);
            #[cfg(target_os = "macos")]
            super::tabs::reveal(editor);
            editor.window.set_focus();
            MessageDialog::new()
                .set_parent(&editor.window)
                .set_title("Rillmark")
                .set_level(MessageLevel::Warning)
                .set_description(format!(
                    "「{}」有未保存的更改。确定放弃这些更改并关闭吗？选择“否”可返回编辑器保存。",
                    session.title()
                ))
                .set_buttons(MessageButtons::YesNo)
                .show()
                == MessageDialogResult::Yes
        });
        if !accepted {
            return self.cancel(editors);
        }
        let Some(batch) = self.pending.take() else {
            return;
        };
        for target in batch.targets.into_iter().rev() {
            if let Some(mut editor) = editors.remove(target.owner) {
                // A UI snapshot may have beaten the dirty notification.
                editor.session.dirty |= target.dirty == Some(true);
                editor.release();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::surfaces::Routes;
    #[test]
    fn all_window_closure_waits_for_every_owner_and_any_cancel_preserves_the_group() {
        let mut editors = Routes::new();
        let a = editors.add(|_| Ok((1, ()))).unwrap();
        let b = editors.add(|_| Ok((2, ()))).unwrap();
        let c = editors.add(|_| Ok((3, ()))).unwrap();
        let batch = || Batch {
            targets: [a, b]
                .map(|owner| Target {
                    owner,
                    document: 1,
                    dirty: None,
                })
                .into(),
            deadline: Instant::now(),
        };
        let mut group = batch();
        assert_eq!(group.check(c, 1), Decision::Wait);
        assert_eq!(group.check(b, 2), Decision::Wait);
        assert_eq!(group.check(b, 1), Decision::Wait);
        assert!(!group.approve(|_| true));
        assert_eq!(group.check(a, 2), Decision::Confirm);
        let mut asked = Vec::new();
        assert!(!group.approve(|entry| {
            asked.push(entry.owner);
            entry.owner == a
        }));
        assert_eq!(asked, [a, b]);
        assert!(group.approve(|entry| entry.dirty == Some(true)));
        assert_eq!(batch().check(a, 0), Decision::Abort);
    }
}
