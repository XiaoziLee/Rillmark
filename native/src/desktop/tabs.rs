//! AppKit owns group membership. Each editor keeps its Tao window, WebView
//! and session throughout grouping, including user drags on the tab strip.
mod button;
pub(super) use button::Button;

use super::{Editor, Editors, Id, WindowBuilder};
use objc2_app_kit::{NSWindow, NSWindowTabGroup, NSWindowTabbingMode};
use objc2_foundation::NSString;
use tao::platform::macos::{WindowBuilderExtMacOS, WindowExtMacOS};

pub(super) fn independent(builder: WindowBuilder, id: Id) -> WindowBuilder {
    // A unique initial identifier keeps "New Window" independent even with
    // the system preference "Always". Never change the app-wide preference.
    builder
        .with_titlebar_transparent(true)
        .with_tabbing_identifier(&identifier(id))
}

fn identifier(id: Id) -> String {
    format!("local.rillmark.editor.{}", id.key())
}

fn native(editor: &Editor) -> &NSWindow {
    // SAFETY: used only from Tao's main-thread event loop. The live editor
    // owns the NSWindow for at least the lifetime of this borrow.
    unsafe { &*editor.window.ns_window().cast::<NSWindow>() }
}

fn find(editors: &Editors, id: Id) -> Option<&NSWindow> {
    editors
        .active_first()
        .find(|(key, _)| *key == id)
        .map(|(_, e)| native(e))
}

fn member(group: &NSWindowTabGroup, window: &NSWindow) -> bool {
    group.windows().iter().any(|w| std::ptr::eq(&*w, window))
}

// The actual AppKit order changes when a user drags a tab. Re-query it on
// each command and ignore windows that have already left the editor routes.
pub(super) fn order(editors: &Editors, owner: Id) -> Vec<Id> {
    let Some(group) = find(editors, owner).and_then(NSWindow::tabGroup) else {
        return Vec::new();
    };
    group
        .windows()
        .iter()
        .filter_map(|w| {
            editors
                .active_first()
                .find(|(_, e)| std::ptr::eq(native(e), &*w))
                .map(|(id, _)| id)
        })
        .collect()
}

pub(super) fn reveal(editor: &Editor) {
    let target = native(editor);
    if let Some(group) = target.tabGroup()
        && group.windows().len() > 1
        && member(&group, target)
    {
        group.setSelectedWindow(Some(target));
    }
}

fn prepare(window: &NSWindow) {
    let name = NSString::from_str("local.rillmark.editor.tabs");
    if *window.tabbingIdentifier() != *name {
        window.setTabbingIdentifier(&name);
    }
    window.setTabbingMode(NSWindowTabbingMode::Automatic);
}

pub(super) fn attach(editors: &Editors, parent: Id, child: Id) {
    let (Some(host), Some(tab)) = (find(editors, parent), find(editors, child)) else {
        return;
    };
    if host.isMiniaturized() || host.attachedSheet().is_some() || parent == child {
        return;
    }
    prepare(host);
    prepare(tab);
    let Some(group) = host.tabGroup() else { return };
    if !member(&group, tab) {
        group.addWindow(tab);
    }
    if member(&group, tab) {
        group.setSelectedWindow(Some(tab));
    }
}

fn movable(editor: &Editor) -> bool {
    let w = native(editor);
    !w.isMiniaturized()
        && !w.isSheet()
        && w.attachedSheet().is_none()
        && editor.window.fullscreen().is_none()
}

fn host(editors: &Editors, owner: Id) -> Result<&NSWindow, &'static str> {
    let (_, editor) = editors
        .active_first()
        .find(|(key, _)| *key == owner)
        .ok_or("窗口已关闭")?;
    if !movable(editor) {
        return Err("请先退出全屏、还原窗口并关闭对话框");
    }
    Ok(native(editor))
}

pub(super) fn merge(editors: &Editors, owner: Id) -> Result<(), &'static str> {
    let host = host(editors, owner)?;
    prepare(host);
    let group = host.tabGroup().ok_or("系统不支持标签页")?;
    // Collect only live document windows. Never use NSApp.windows(), which
    // can include sheets, other controls and WebKit's auxiliary windows.
    let mut others: Vec<_> = editors
        .active_first()
        .filter(|(id, e)| *id != owner && movable(e) && !member(&group, native(e)))
        .collect();
    others.sort_unstable_by_key(|(id, _)| *id);
    if others.is_empty() {
        return Err("没有可以合并的其他窗口");
    }
    let mut complete = true;
    for (_, editor) in others {
        let tab = native(editor);
        prepare(tab);
        if !member(&group, tab) {
            group.addWindow(tab);
        }
        complete &= member(&group, tab);
    }
    if member(&group, host) {
        group.setSelectedWindow(Some(host));
    }
    if complete {
        Ok(())
    } else {
        Err("部分文稿仍在独立窗口中")
    }
}

pub(super) fn split(editors: &Editors, owner: Id) -> Result<(), &'static str> {
    let tab = host(editors, owner)?;
    let group = tab.tabGroup().ok_or("系统不支持标签页")?;
    if group.windows().len() < 2 || !member(&group, tab) {
        return Err("当前窗口只有一个标签页");
    }
    let visible = group.windows().iter().any(|w| w.isVisible());
    group.removeWindow(tab);
    if member(&group, tab) {
        return Err("未能将标签页移到独立窗口");
    }
    tab.setTabbingIdentifier(&NSString::from_str(&identifier(owner)));
    // Tao's set_focus() skips a hidden NSWindow. If detachment ordered it
    // out, restore it explicitly, but never unhide a hidden application.
    if visible && !tab.isVisible() {
        tab.orderFront(None);
    }
    Ok(())
}
