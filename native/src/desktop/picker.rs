//! Window switching operates on live native handles only. A stale choice
//! cannot create another editor or reopen a file with the same name.
use super::{Editors, Id};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Action {
    List {
        serial: u64,
    },
    Focus {
        key: String,
    },
    Cycle {
        backward: bool,
    },
    #[cfg(target_os = "macos")]
    Tab {
        backward: bool,
    },
    #[cfg(target_os = "macos")]
    MergeTabs,
    #[cfg(target_os = "macos")]
    SplitTab,
}

fn choose(order: &[Id], owner: Id, action: &Action) -> Option<Id> {
    let index = order.iter().position(|id| *id == owner)?;
    match action {
        Action::Focus { key } => order.iter().copied().find(|id| &id.key() == key),
        Action::Cycle { backward } => {
            let n = order.len();
            Some(order[(index + if *backward { n - 1 } else { 1 }) % n])
        }
        Action::List { .. } => None,
        #[cfg(target_os = "macos")]
        Action::MergeTabs | Action::SplitTab => None,
        #[cfg(target_os = "macos")]
        Action::Tab { backward } => choose(
            order,
            owner,
            &Action::Cycle {
                backward: *backward,
            },
        ),
    }
}

fn respond(editors: &mut Editors, owner: Id, info: Value) {
    if let Some(editor) = editors.get_mut(owner) {
        let _ = editor
            .view
            .evaluate_script(&format!("window.rillWindows?.({info})"));
    }
}

pub(super) fn handle(editors: &mut Editors, owner: Id, document: u64, action: &Action) {
    if editors
        .get_mut(owner)
        .is_none_or(|e| e.session.document_id() != document)
    {
        return;
    }
    if let Action::List { serial } = action {
        let rows=editors.active_first().map(|(id,e)|{
            let label=e.session.document_label().unwrap_or_else(||"未命名.md".into());
            json!({"key":id.key(),"name":label,"active":id==owner,"dirty":e.session.dirty,"saving":e.session.saving()})
        }).collect::<Vec<_>>();
        respond(editors, owner, json!({"serial":serial,"rows":rows}));
        return;
    }
    #[cfg(target_os = "macos")]
    if matches!(action, Action::MergeTabs | Action::SplitTab) {
        let result = if matches!(action, Action::MergeTabs) {
            super::tabs::merge(editors, owner)
        } else {
            super::tabs::split(editors, owner)
        };
        return match result {
            Ok(()) => focus(editors, owner),
            Err(message) => respond(editors, owner, json!({"message":message})),
        };
    }
    // MRU order changes at each focus event. Keyboard traversal instead
    // follows creation order, allowing repeated steps to reach every window.
    let mut order = editors.active_first().map(|(id, _)| id).collect::<Vec<_>>();
    order.sort_unstable();
    #[cfg(target_os = "macos")]
    if matches!(action, Action::Tab { .. }) {
        order = super::tabs::order(editors, owner);
        if order.len() < 2 {
            return respond(editors, owner, json!({"message":"当前窗口只有一个标签页"}));
        }
    }
    let Some(next) = choose(&order, owner, action) else {
        return respond(editors, owner, json!({"message":"所选窗口已关闭"}));
    };
    if next == owner {
        return;
    }
    focus(editors, next);
}

fn focus(editors: &mut Editors, next: Id) {
    let Some(next) = editors.get_mut(next) else {
        return;
    };
    next.window.set_minimized(false);
    #[cfg(target_os = "macos")]
    super::tabs::reveal(next);
    next.window.set_focus();
    let _ = next.view.focus();
    #[cfg(target_os = "macos")]
    {
        let handle = next.window.id();
        editors.activate(&handle);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Request, decode_ipc, surfaces::Routes};
    #[cfg(target_os = "macos")]
    #[test]
    fn group_operations_require_a_scoped_native_message() {
        for (text, merge) in [("mergeTabs", true), ("splitTab", false)] {
            let body = format!(r#"{{"op":"switchWindow","action":"{text}","documentId":23}}"#);
            let Request::Scoped { id: 23, request } = decode_ipc(&body).unwrap() else {
                panic!("incorrect document")
            };
            assert!(matches!(*request, Request::SwitchWindow(Action::MergeTabs)) == merge);
            assert!(matches!(*request, Request::SwitchWindow(Action::SplitTab)) != merge);
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn tabs_follow_drag_order_and_do_not_visit_other_windows() {
        let mut windows = Routes::new();
        let ids: Vec<_> = (0..4)
            .map(|k| windows.add(|_| Ok((k, ()))).unwrap())
            .collect();
        let order = [ids[2], ids[0], ids[3]];
        let next = Action::Tab { backward: false };
        let prev = Action::Tab { backward: true };
        assert_eq!(choose(&order, ids[2], &next), Some(ids[0]));
        assert_eq!(choose(&order, ids[2], &prev), Some(ids[3]));
        assert_eq!(choose(&order, ids[3], &next), Some(ids[2]));
        assert_eq!(choose(&order, ids[1], &prev), None);
        assert_eq!(choose(&[], ids[0], &next), None);
    }

    #[test]
    fn window_picker_cycles_in_both_directions_and_never_resolves_reused_handles() {
        let mut windows = Routes::new();
        let mut ids = Vec::new();
        for key in [1, 2, 3] {
            ids.push(windows.add(|_| Ok((key, "同名"))).unwrap());
        }
        let next = Action::Cycle { backward: false };
        let back = Action::Cycle { backward: true };
        assert_eq!(choose(&ids, ids[2], &next), Some(ids[0]));
        assert_eq!(choose(&ids, ids[0], &back), Some(ids[2]));
        assert_eq!(choose(&ids, ids[0], &next), Some(ids[1]));
        let select = Action::Focus { key: ids[1].key() };
        assert_eq!(choose(&ids, ids[0], &select), Some(ids[1]));
        windows.remove(ids[1]);
        ids[1] = windows.add(|_| Ok((2, "同名"))).unwrap();
        assert_eq!(choose(&ids, ids[0], &select), None);
        assert!(choose(&[], ids[0], &back).is_none());
        let cmd = decode_ipc(r#"{"op":"switchWindow","action":"list","serial":9,"documentId":5}"#)
            .unwrap();
        assert!(
            matches!(cmd, Request::Scoped{id:5,request} if matches!(*request,Request::SwitchWindow(Action::List{serial:9})))
        );
    }
}
