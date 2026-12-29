//! Fullscreen belongs to the host window, never to a particular document.
use serde::Deserialize;
use serde_json::{Value, json};
use tao::window::{Fullscreen, Window};

#[derive(Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Toggle,
    Exit,
}

impl Action {
    fn next(self, active: bool) -> bool {
        self == Self::Toggle && !active
    }
}

#[derive(Default)]
pub struct State(bool);

impl State {
    fn report(&mut self, active: bool) -> Value {
        self.0 = active;
        json!({"type":"fullscreen","active":active})
    }

    // OS controls such as the green macOS titlebar button bypass the
    // WebView. Ordinary window resizes should not generate editor messages.
    pub fn changed(&mut self, active: bool) -> Option<Value> {
        (active != self.0).then(|| self.report(active))
    }

    pub fn apply(&mut self, window: &Window, action: Action) -> Value {
        let current = window.fullscreen().is_some();
        let target = action.next(current);
        if target != current {
            window.set_fullscreen(target.then_some(Fullscreen::Borderless(None)));
        }
        self.report(window.fullscreen().is_some())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fullscreen_exit_is_idempotent_and_toggle_follows_the_actual_window() {
        assert!(Action::Toggle.next(false));
        assert!(!Action::Toggle.next(true));
        for active in [true, false] {
            assert!(!Action::Exit.next(active));
        }
        let mut state = State::default();
        assert!(state.changed(false).is_none());
        assert_eq!(
            state.changed(true).unwrap(),
            json!({"type":"fullscreen","active":true})
        );
        assert!(state.changed(true).is_none());
        assert_eq!(state.changed(false).unwrap()["active"], false);
    }
    #[test]
    fn fullscreen_messages_are_window_scoped_and_cannot_select_a_display_or_video_mode() {
        let value =
            crate::decode_ipc(r#"{"op":"fullscreen","action":"toggle","documentId":99}"#).unwrap();
        assert!(matches!(
            value,
            crate::Request::Fullscreen {
                action: Action::Toggle
            }
        ));
        for msg in [
            r#"{"op":"fullscreen"}"#,
            r#"{"op":"fullscreen","action":"exclusive"}"#,
        ] {
            assert!(crate::decode_ipc(msg).is_err());
        }
    }
}
