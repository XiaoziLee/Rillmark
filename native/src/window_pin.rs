//! A window-level request cannot address another window or edit a document.
use serde_json::{Value, json};
use tao::window::Window;

fn change(active: bool, requested: bool, fullscreen: bool) -> Option<bool> {
    // Never change presentation level while the OS owns the display.
    (!fullscreen && requested != active).then_some(requested)
}

pub fn apply(window: &Window, requested: bool) -> Value {
    let current = window.is_always_on_top();
    let full = window.fullscreen().is_some();
    // Linux posts the request to the GTK queue. A rapid second action can
    // arrive before the manager acknowledges the previous state.
    if let Some(target) = change(current, requested, full)
        .or_else(|| (cfg!(target_os = "linux") && !full).then_some(requested))
    {
        window.set_always_on_top(target);
    }
    let active = if cfg!(target_os = "linux") && !full {
        requested
    } else {
        window.is_always_on_top()
    };
    json!({"type":"windowPin","active":active,"fullscreen":full})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_requests_are_idempotent_and_fullscreen_is_left_alone() {
        for on in [false, true] {
            assert_eq!(change(on, on, false), None);
            assert_eq!(change(on, !on, true), None);
            assert_eq!(change(on, !on, false), Some(!on));
        }
    }

    #[test]
    fn pinning_targets_the_ipc_host_even_with_a_document_id() {
        let msg = crate::decode_ipc(r#"{"op":"windowPin","documentId":22,"active":true}"#).unwrap();
        assert!(matches!(msg, crate::Request::WindowPin { active: true }));
        for raw in [
            r#"{"op":"windowPin"}"#,
            r#"{"op":"windowPin","active":"false"}"#,
            r#"{"op":"windowPin","active":1}"#,
        ] {
            assert!(crate::decode_ipc(raw).is_err());
        }
    }
}
