//! Keep AppKit's document proxy and modified indicator synchronized without
//! exposing paths to the page or setting the URL on every input notification.
use crate::session::Session;
use objc2_app_kit::NSWindow;
use objc2_foundation::NSURL;
use std::path::{Path, PathBuf};
use tao::{platform::macos::WindowExtMacOS, window::Window};

#[derive(Default)]
pub struct Titlebar {
    path: Option<PathBuf>,
    dirty: bool,
}

impl Titlebar {
    fn change(&mut self, path: Option<&Path>, dirty: bool) -> (bool, bool) {
        let update_path = self.path.as_deref() != path;
        let update_dirty = self.dirty != dirty;
        if update_path {
            self.path = path.map(Path::to_path_buf)
        }
        self.dirty = dirty;
        (update_path, update_dirty)
    }
    pub fn refresh(&mut self, window: &Window, session: &Session) {
        let (path, edited) = self.change(session.represented_path(), session.dirty);
        if !path && !edited {
            return;
        }
        // SAFETY: called from Tao's main-thread event loop with a live Window.
        let native = unsafe { &*window.ns_window().cast::<NSWindow>() };
        if path {
            let url = self.path.as_ref().and_then(NSURL::from_file_path);
            native.setRepresentedURL(url.as_deref());
        }
        if edited || path {
            native.setDocumentEdited(self.dirty)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn titlebar_only_changes_for_real_transitions_and_clears_stale_file_icons() {
        let mut state = Titlebar::default();
        let a = Path::new("/tmp/中文 空格%.md");
        let b = Path::new("/tmp/其他/中文 空格%.md");
        assert_eq!(
            NSURL::from_file_path(a).unwrap().to_file_path().as_deref(),
            Some(a)
        );
        assert_eq!(state.change(Some(a), false), (true, false));
        assert_eq!(state.change(Some(a), true), (false, true));
        assert_eq!(state.change(Some(a), true), (false, false));
        assert_eq!(state.change(Some(b), false), (true, true));
        assert_eq!(state.change(None, false), (true, false));
        assert!(state.path.is_none());
    }
}
