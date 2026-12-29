//! Independent AppKit integration probe. Run as an example so NSApplication
//! and the event loop are built on the actual process main thread. No service
//! is invoked. No editor, file or user clipboard is opened.
#[cfg(all(not(test), target_os = "macos"))]
#[path = "../src/menu.rs"]
mod menu;
#[cfg(all(not(test), target_os = "macos"))]
fn main() {
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSApplication;
    use objc2_foundation::NSString;
    use tao::event_loop::EventLoopBuilder;
    let _events = EventLoopBuilder::<String>::with_user_event().build();
    let _menu = menu::install(|_| {}).unwrap();
    let app = NSApplication::sharedApplication(MainThreadMarker::new().unwrap());
    let main = app.mainMenu().unwrap();
    let section = main.itemAtIndex(0).unwrap().submenu().unwrap();
    assert!(
        section
            .itemWithTitle(&NSString::from_str("关于 Rillmark"))
            .is_some()
    );
    let help = main
        .itemWithTitle(&NSString::from_str("帮助"))
        .unwrap()
        .submenu()
        .unwrap();
    for item in ["Markdown 语法", "数学公式", "隐私与工具"] {
        assert!(help.itemWithTitle(&NSString::from_str(item)).is_some());
    }
    let edit = main
        .itemWithTitle(&NSString::from_str("编辑"))
        .unwrap()
        .submenu()
        .unwrap();
    for item in ["粘贴", "粘贴 Finder 图片", "粘贴并匹配样式"] {
        assert!(edit.itemWithTitle(&NSString::from_str(item)).is_some());
    }
    let settings = section.itemWithTitle(&NSString::from_str("设置…")).unwrap();
    assert_eq!(settings.keyEquivalent().to_string(), ",");
    let services = section.itemWithTitle(&NSString::from_str("服务")).unwrap();
    let registered = app.servicesMenu().expect("AppKit Services menu");
    assert_eq!(registered, services.submenu().unwrap());
    let files = main
        .itemWithTitle(&NSString::from_str("文件"))
        .unwrap()
        .submenu()
        .unwrap();
    for title in ["分享已保存的文件…", "分享选中文字…", "本机历史版本…"] {
        assert!(files.itemWithTitle(&NSString::from_str(title)).is_some());
    }
    println!("PASS: AppKit registered paste actions, Services, Share and saved revisions");
}
#[cfg(any(test, not(target_os = "macos")))]
fn main() {}
