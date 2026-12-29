//! AppKit needs real responder-chain actions for Command+C, V and X.
//! Command+A goes through the active editor before WebKit's normal Select All.
//! Keep Quit and Close on our confirmation path, not NSApp.terminate:.
use muda::{
    Menu, MenuEvent, MenuItem, PredefinedMenuItem as System, Submenu,
    accelerator::{Accelerator, Code, Modifiers},
};
use std::sync::Arc;

fn command(key: Code) -> Option<Accelerator> {
    Some(Accelerator::new(Modifiers::META, key))
}

fn shifted(key: Code) -> Option<Accelerator> {
    Some(Accelerator::new(Modifiers::META | Modifiers::SHIFT, key))
}
fn option_command(key: Code) -> Option<Accelerator> {
    Some(Accelerator::new(Modifiers::META | Modifiers::ALT, key))
}
type Action = (&'static str, &'static str, Option<Accelerator>);
fn app_actions() -> Vec<Action> {
    vec![
        ("help-about", "关于 Rillmark", None),
        ("preferences", "设置…", command(Code::Comma)),
    ]
}
fn help_actions() -> Vec<Action> {
    vec![
        ("help-start", "Rillmark 帮助", None),
        ("help-keys", "写作快捷键", None),
        ("help-markdown", "Markdown 语法", None),
        ("help-formula", "数学公式", None),
        ("help-table", "表格", None),
        ("help-picture", "图片与图表", None),
        ("help-large", "大文件", None),
        ("help-export", "导出", None),
        ("help-privacy", "隐私与工具", None),
    ]
}
fn file_actions() -> Vec<Action> {
    vec![
        ("new", "新建文稿", command(Code::KeyN)),
        ("new-tab", "新建标签页", command(Code::KeyT)),
        ("new-window", "新建窗口", shifted(Code::KeyN)),
        ("open", "打开…", command(Code::KeyO)),
        ("open-folder", "打开文件夹…", None),
        ("quick", "快速打开…", shifted(Code::KeyO)),
        ("", "", None),
        ("mac-file-info", "显示文稿信息…", None),
        ("mac-reveal", "在 Finder 中显示", None),
        ("mac-open-parent", "打开文稿所在文件夹", None),
        ("mac-disk", "检查磁盘更改…", None),
        ("versions", "本机历史版本…", None),
        ("recents", "最近使用…", None),
        ("reopen-closed", "重新打开已关闭的文稿", shifted(Code::KeyT)),
        ("", "", None),
        ("save", "保存", command(Code::KeyS)),
        ("save-as", "另存为…", shifted(Code::KeyS)),
        ("mac-import", "导入文稿…", None),
        ("export", "导入与导出…", shifted(Code::KeyE)),
        ("share-file", "分享已保存的文件…", None),
        ("share-selection", "分享选中文字…", None),
        ("print", "打印…", command(Code::KeyP)),
    ]
}
fn export_actions() -> Vec<Action> {
    vec![
        ("mac-pdf", "PDF 与打印设置…", None),
        ("mac-html", "HTML 网页…", None),
        ("mac-plain-html", "HTML（无样式）…", None),
        ("mac-image", "图片（PNG / JPEG）…", None),
        ("mac-text", "纯文本…", None),
        ("", "", None),
        ("mac-convert-docx", "Word…", None),
        ("mac-convert-odt", "OpenDocument…", None),
        ("mac-convert-rtf", "富文本…", None),
        ("mac-convert-epub", "EPUB 电子书…", None),
        ("mac-convert-pptx", "PowerPoint…", None),
        ("mac-convert-revealjs", "Reveal.js 演示…", None),
        ("mac-convert-latex", "LaTeX…", None),
        ("mac-convert-opml", "OPML 大纲…", None),
        ("mac-convert-gfm", "GitHub Markdown…", None),
        ("mac-convert-commonmark", "CommonMark…", None),
        ("mac-convert-markdown", "Pandoc Markdown…", None),
        ("mac-other", "更多格式…", None),
        ("", "", None),
        ("mac-presets", "导出预设…", None),
        ("mac-location", "导出位置与结果…", None),
        ("mac-pandoc", "Pandoc 安装位置…", None),
    ]
}
fn selection_actions() -> Vec<Action> {
    vec![
        ("select-all", "全选", command(Code::KeyA)),
        (
            "select-cell",
            "选中样式范围或表格单元格",
            command(Code::KeyE),
        ),
    ]
}
fn tab_actions() -> Vec<Action> {
    vec![
        ("tab-next", "下一个标签页", shifted(Code::BracketRight)),
        ("tab-prev", "上一个标签页", shifted(Code::BracketLeft)),
        ("merge-tabs", "合并文稿窗口", None),
        ("split-tab", "将标签页移到新窗口", None),
    ]
}
fn range_actions() -> Vec<Action> {
    vec![
        ("jump-selection", "回到选区或光标", command(Code::KeyJ)),
        (
            "select-context",
            "选中句子、行或表格行",
            command(Code::KeyL),
        ),
        ("select-sentence", "选中句子", None),
        ("select-line", "选中逻辑行", shifted(Code::KeyL)),
        ("select-word", "选中词语", command(Code::KeyD)),
        ("select-block", "选中整块", None),
        ("", "", None),
        // WebKit resolves Shift-Command-D after user-defined bindings.
        ("delete-word", "删除词语", None),
        (
            "delete-context",
            "删除当前句子或行",
            shifted(Code::Backspace),
        ),
        ("move-line-up", "上移逻辑行", option_command(Code::ArrowUp)),
        (
            "move-line-down",
            "下移逻辑行",
            option_command(Code::ArrowDown),
        ),
        (
            "edit-commands",
            "按范围编辑…",
            Some(Accelerator::new(Modifiers::empty(), Code::F7)),
        ),
    ]
}
fn search_actions() -> Vec<Action> {
    vec![
        ("find", "查找与替换…", command(Code::KeyF)),
        ("spell-word", "检查当前单词拼写…", None),
        ("check-grammar", "检查选区语法…", None),
        ("system-phrase", "用系统短语替换选区…", None),
        ("lookup-definition", "查询所选词的本地释义…", None),
        ("speech", "朗读选区…", None),
        ("web-search", "在网上搜索选中文字…", None),
        ("folder-search", "在文件夹中查找…", shifted(Code::KeyF)),
        ("count", "文档统计与跳转到行…", None),
    ]
}
fn paragraph_actions() -> Vec<Action> {
    vec![
        ("h0", "正文", command(Code::Digit0)),
        ("h1", "一级标题", command(Code::Digit1)),
        ("h2", "二级标题", command(Code::Digit2)),
        ("h3", "三级标题", command(Code::Digit3)),
        ("h4", "四级标题", command(Code::Digit4)),
        ("h5", "五级标题", command(Code::Digit5)),
        ("h6", "六级标题", command(Code::Digit6)),
        ("promote", "标题提升一级", command(Code::Equal)),
        ("demote", "标题降低一级", command(Code::Minus)),
        ("", "", None),
        ("numbers", "有序列表", shifted(Code::Digit7)),
        ("bullets", "无序列表", option_command(Code::KeyU)),
        ("tasks", "任务列表", shifted(Code::Digit9)),
        ("toggleTasks", "切换任务完成状态", None),
        ("quote", "引用", option_command(Code::KeyQ)),
        ("", "", None),
        ("alert-note", "注意块", None),
        ("alert-tip", "提示块", None),
        ("alert-important", "重要提示块", None),
        ("alert-warning", "警告块", None),
        ("alert-caution", "当心提示块", None),
        ("alert-plain", "改为普通引用", None),
        ("", "", None),
        ("insert-table", "表格…", option_command(Code::KeyT)),
        ("formula", "公式块", None),
        ("code-block", "代码块", option_command(Code::KeyC)),
        ("rule", "水平分隔线", None),
        ("insert-toc", "目录", None),
        ("reference-link", "引用链接与定义…", None),
        ("footnote", "插入脚注…", None),
        ("frontmatter", "YAML 文首信息", None),
        ("insert-before", "在前面插入段落", None),
        ("insert-after", "在后面插入段落", None),
    ]
}
fn format_actions() -> Vec<Action> {
    vec![
        ("bold", "加粗", command(Code::KeyB)),
        ("italic", "斜体", command(Code::KeyI)),
        ("underline", "下划线", command(Code::KeyU)),
        (
            "strike",
            "删除线",
            Some(Accelerator::new(
                Modifiers::CONTROL | Modifiers::SHIFT,
                Code::Backquote,
            )),
        ),
        ("mark", "高亮", shifted(Code::KeyH)),
        ("sup", "上标", None),
        ("sub", "下标", None),
        ("", "", None),
        ("code", "行内代码", shifted(Code::Backquote)),
        ("kbd", "键盘按键", None),
        ("inlineMath", "行内公式", None),
        ("link", "链接", command(Code::KeyK)),
        ("insert-image", "插入本地图片…", None),
        (
            "insert-image-link",
            "按地址插入图片…",
            Some(Accelerator::new(
                Modifiers::CONTROL | Modifiers::META,
                Code::KeyI,
            )),
        ),
        ("comment", "注释", None),
        ("clear-format", "清除行内格式", command(Code::Backslash)),
    ]
}
fn theme_actions() -> Vec<Action> {
    vec![
        ("mac-system", "跟随系统深浅色", None),
        ("", "", None),
        ("mac-white", "素白", None),
        ("mac-paper", "暖纸", None),
        ("mac-mint", "青瓷", None),
        ("", "", None),
        ("mac-ink", "墨黑", None),
        ("mac-wood", "栗木", None),
        ("mac-ocean", "深海", None),
        ("", "", None),
        ("mac-local-themes", "管理本地主题…", None),
    ]
}
fn view_actions() -> Vec<Action> {
    vec![
        ("mac-toolbar", "切换顶部工具栏", None),
        ("mac-format-bar", "切换底部格式栏", None),
        ("mac-word-count", "字数统计浮层", None),
        ("", "", None),
        (
            "mac-sidebar",
            "切换侧栏",
            Some(Accelerator::new(
                Modifiers::META | Modifiers::CONTROL,
                Code::KeyS,
            )),
        ),
        ("mac-outline", "文档大纲", None),
        ("mac-articles", "文章列表", None),
        ("mac-tree", "文件树", None),
        ("mac-search", "搜索文件夹内容", None),
        ("mac-outline-popover", "大纲浮层", None),
        ("", "", None),
        ("source", "源码模式", command(Code::Slash)),
        ("focus-mode", "专注模式", None),
        ("typewriter-mode", "打字机模式", None),
        ("readonly-mode", "只读模式", None),
        (
            "fullscreen",
            "切换全屏",
            Some(Accelerator::new(
                Modifiers::META | Modifiers::CONTROL,
                Code::KeyF,
            )),
        ),
        ("mac-zoom-gestures", "切换触控板缩放", None),
        ("mac-zoom-reset", "实际大小", shifted(Code::Digit0)),
        ("mac-zoom-in", "放大", shifted(Code::Equal)),
        ("mac-zoom-out", "缩小", shifted(Code::Minus)),
        ("", "", None),
        ("window-pin", "切换窗口置顶", None),
        ("view", "外观与 Markdown 设置…", None),
    ]
}
fn append(menu: &Submenu, items: Vec<Action>) -> muda::Result<()> {
    for (id, label, keys) in items {
        if id.is_empty() {
            menu.append(&System::separator())?
        } else {
            menu.append(&MenuItem::with_id(id, label, true, keys))?
        }
    }
    Ok(())
}
fn submenu(title: &str, items: Vec<Action>) -> muda::Result<Submenu> {
    let menu = Submenu::new(title, true);
    append(&menu, items)?;
    Ok(menu)
}

fn bind_services_menu() {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSMenu, NSMenuItem};
    use objc2_foundation::NSString;
    let mtm = MainThreadMarker::new().expect("AppKit main thread");
    let app = NSApplication::sharedApplication(mtm);
    let Some(section) = app
        .mainMenu()
        .and_then(|menu| menu.itemAtIndex(0))
        .and_then(|item| item.submenu())
    else {
        return;
    };
    let title = NSString::from_str("服务");
    let services = NSMenu::new(mtm);
    services.setTitle(&title);
    let item = NSMenuItem::new(mtm);
    item.setTitle(&title);
    item.setSubmenu(Some(&services));
    section.insertItem_atIndex(&item, 2);
    app.setServicesMenu(Some(&services));
}

pub fn install(send: impl Fn(String) + Send + Sync + 'static) -> muda::Result<Menu> {
    let app = submenu("Rillmark", app_actions())?;
    app.append_items(&[
        &System::separator(),
        &System::hide(Some("隐藏 Rillmark")),
        &System::hide_others(Some("隐藏其他")),
        &System::show_all(Some("显示全部")),
        &System::separator(),
        &MenuItem::with_id("quit", "退出 Rillmark", true, command(Code::KeyQ)),
    ])?;
    let edit = Submenu::with_items(
        "编辑",
        true,
        &[
            &MenuItem::with_id("undo", "撤销", true, None),
            &MenuItem::with_id("redo", "重做", true, None),
            &System::separator(),
            &System::cut(Some("剪切")),
            &System::copy(Some("复制")),
            &System::paste(Some("粘贴")),
            &MenuItem::with_id("paste-picture-files", "粘贴 Finder 图片", true, None),
            &System::paste_and_match_style(Some("粘贴并匹配样式")),
            &System::separator(),
        ],
    )?;
    append(&edit, selection_actions())?;
    append(&edit, range_actions())?;
    edit.append(&System::separator())?;
    append(&edit, search_actions())?;
    let file = submenu("文件", file_actions())?;
    let position = file_actions()
        .iter()
        .position(|(id, _, _)| *id == "export")
        .unwrap();
    file.insert(&submenu("导出为", export_actions())?, position)?;
    let paragraph = submenu("段落", paragraph_actions())?;
    let format = submenu("格式", format_actions())?;
    let view = submenu("视图", view_actions())?;
    let themes = submenu("主题", theme_actions())?;
    let window = Submenu::with_items(
        "窗口",
        true,
        &[
            &System::minimize(Some("最小化")),
            &MenuItem::with_id("windows", "切换窗口…", true, None),
            &MenuItem::with_id("window-next", "下一个窗口", true, None),
            &MenuItem::with_id("window-prev", "上一个窗口", true, None),
            &System::separator(),
        ],
    )?;
    append(&window, tab_actions())?;
    window.append(&System::separator())?;
    window.append(&MenuItem::with_id(
        "close",
        "关闭当前文稿窗口或标签页",
        true,
        command(Code::KeyW),
    ))?;
    let help = submenu("帮助", help_actions())?;
    let menu = Menu::with_items(&[
        &app, &file, &edit, &paragraph, &format, &view, &themes, &window, &help,
    ])?;
    menu.init_for_nsapp();
    // Muda builds more than one NSMenu for a submenu. AppKit must populate
    // the instance attached to the visible main menu, not the staging copy.
    bind_services_menu();
    MenuEvent::set_event_handler(Some(Arc::new(move |event| send(event.id.0))));
    Ok(menu)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mac_theme_and_zoom_menu_entries_are_independent_of_heading_keys() {
        let commands = theme_actions();
        for name in [
            "system",
            "white",
            "paper",
            "mint",
            "ink",
            "wood",
            "ocean",
            "local-themes",
        ] {
            assert!(
                commands
                    .iter()
                    .any(|(id, _, _)| *id == format!("mac-{name}"))
            );
        }
        for (name, code) in [
            ("mac-zoom-reset", Code::Digit0),
            ("mac-zoom-in", Code::Equal),
            ("mac-zoom-out", Code::Minus),
        ] {
            let (_, _, Some(keys)) = view_actions()
                .into_iter()
                .find(|(id, _, _)| *id == name)
                .unwrap()
            else {
                panic!()
            };
            assert!(keys.matches(Modifiers::META | Modifiers::SHIFT, code));
            assert!(!keys.matches(Modifiers::META, code));
            let heading = match code {
                Code::Equal => "promote",
                Code::Minus => "demote",
                _ => "h0",
            };
            assert!(paragraph_actions().iter().any(|(action, _, keys)| {
                *action == heading
                    && keys
                        .as_ref()
                        .is_some_and(|k| k.matches(Modifiers::META, code))
            }));
        }
    }

    #[test]
    fn mac_sidebar_commands_have_distinct_targets_and_do_not_shadow_save() {
        let actions = view_actions();
        for id in [
            "mac-sidebar",
            "mac-outline",
            "mac-articles",
            "mac-tree",
            "mac-search",
            "mac-outline-popover",
        ] {
            assert_eq!(actions.iter().filter(|(key, _, _)| *key == id).count(), 1);
        }
        let (_, _, Some(keys)) = actions
            .into_iter()
            .find(|(id, _, _)| *id == "mac-sidebar")
            .unwrap()
        else {
            panic!()
        };
        assert!(keys.matches(Modifiers::META | Modifiers::CONTROL, Code::KeyS));
        assert!(!keys.matches(Modifiers::META, Code::KeyS));
        assert!(!keys.matches(Modifiers::META | Modifiers::SHIFT, Code::KeyS));
    }

    #[test]
    fn native_export_writers_match_the_formats_offered_by_the_editor() {
        let actions = export_actions();
        let options = include_str!("../../ui/export-convert.js");
        let mut count = 0;
        for (command, _, _) in actions {
            if let Some(format) = command.strip_prefix("mac-convert-") {
                assert!(options.contains(&format!("['{format}',")), "{format}");
                count += 1;
            }
        }
        assert_eq!(count, 11);
    }

    #[test]
    fn preferences_uses_command_comma() {
        let [("help-about", _, None), (id, _, Some(keys))] = app_actions()[..] else {
            panic!()
        };
        assert_eq!(id, "preferences");
        assert!(keys.matches(Modifiers::META, Code::Comma));
    }

    #[test]
    fn menu_ids_are_distinct_and_native_only() {
        let mut ids = std::collections::HashSet::new();
        for (id, title, _) in [
            app_actions(),
            help_actions(),
            file_actions(),
            export_actions(),
            selection_actions(),
            range_actions(),
            search_actions(),
            paragraph_actions(),
            format_actions(),
            view_actions(),
            theme_actions(),
            tab_actions(),
        ]
        .into_iter()
        .flatten()
        {
            if !id.is_empty() {
                assert!(!title.is_empty() && ids.insert(id));
            }
        }
        for command in [
            "alert-note",
            "alert-tip",
            "alert-important",
            "alert-warning",
            "alert-caution",
            "alert-plain",
        ] {
            assert!(ids.contains(command));
        }
        assert!(
            ids.contains("mac-word-count")
                && ids.contains("mac-toolbar")
                && ids.contains("mac-format-bar")
                && ids.contains("help-keys")
                && ids.contains("help-formula")
                && ids.contains("help-privacy")
                && ids.contains("versions")
                && ids.contains("share-file")
                && ids.contains("share-selection")
                && ids.contains("clear-format")
                && ids.contains("reference-link")
                && ids.contains("footnote")
                && ids.contains("frontmatter")
                && ids.contains("formula")
                && ids.contains("insert-before")
                && ids.contains("insert-after")
                && ids.contains("folder-search")
                && ids.contains("web-search")
                && ids.contains("speech")
                && ids.contains("spell-word")
                && ids.contains("check-grammar")
                && ids.contains("system-phrase")
                && ids.contains("lookup-definition")
                && ids.contains("save-as")
        );
        assert!(super::super::decode_ipc(r#"{"op":"menu","command":"open"}"#).is_err());
        assert!(
            shifted(Code::KeyF)
                .unwrap()
                .matches(Modifiers::META | Modifiers::SHIFT, Code::KeyF)
        );
    }

    #[test]
    fn tab_shortcuts_do_not_shadow_indentation() {
        for (id, key) in [
            ("tab-prev", Code::BracketLeft),
            ("tab-next", Code::BracketRight),
        ] {
            let (_, _, keys) = tab_actions()
                .into_iter()
                .find(|(name, _, _)| *name == id)
                .unwrap();
            let keys = keys.unwrap();
            assert!(keys.matches(Modifiers::META | Modifiers::SHIFT, key));
            assert!(!keys.matches(Modifiers::META, key));
        }
    }

    #[test]
    fn separate_new_tab_from_reopening_a_document() {
        for (id, modifier) in [
            ("new-tab", Modifiers::META),
            ("reopen-closed", Modifiers::META | Modifiers::SHIFT),
        ] {
            let (_, _, keys) = file_actions()
                .into_iter()
                .find(|(key, _, _)| *key == id)
                .unwrap();
            assert!(keys.unwrap().matches(modifier, Code::KeyT));
        }
    }

    #[test]
    fn fullscreen_does_not_shadow_find_or_folder_search() {
        let (_, _, shortcut) = view_actions()
            .into_iter()
            .find(|(id, _, _)| *id == "fullscreen")
            .unwrap();
        let shortcut = shortcut.unwrap();
        assert!(shortcut.matches(Modifiers::META | Modifiers::CONTROL, Code::KeyF));
        assert!(!shortcut.matches(Modifiers::META, Code::KeyF));
        assert!(!shortcut.matches(Modifiers::META | Modifiers::SHIFT, Code::KeyF));
    }

    #[test]
    fn select_all_reaches_the_active_webkit_editor() {
        let [(id, _, keys), (cell, _, shortcut)] = selection_actions()[..] else {
            panic!("missing selection command")
        };
        assert_eq!(cell, "select-cell");
        assert!(shortcut.unwrap().matches(Modifiers::META, Code::KeyE));
        assert_eq!(id, "select-all");
        assert!(keys.unwrap().matches(Modifiers::META, Code::KeyA));
    }

    #[test]
    fn image_chord_does_not_steal_italics() {
        assert!(format_actions().iter().any(|(id, _, combo)| {
            *id == "insert-image-link"
                && combo
                    .as_ref()
                    .is_some_and(|c| c.matches(Modifiers::CONTROL | Modifiers::META, Code::KeyI))
        }));
    }

    #[test]
    fn strike_uses_control_instead_of_command() {
        assert!(format_actions().iter().any(|(id, _, combo)| *id == "strike"
            && combo.as_ref().is_some_and(|c| {
                c.matches(Modifiers::CONTROL | Modifiers::SHIFT, Code::Backquote)
            })));
    }

    #[test]
    fn inline_code_uses_shift_command_backquote() {
        assert!(format_actions().iter().any(|(id, _, combo)| {
            *id == "code"
                && combo
                    .as_ref()
                    .is_some_and(|c| c.matches(Modifiers::META | Modifiers::SHIFT, Code::Backquote))
        }));
    }

    #[test]
    fn paragraph_shortcuts_leave_user_bindings_to_webkit() {
        let items = paragraph_actions();
        for (action, key) in [
            ("code-block", Code::KeyC),
            ("insert-table", Code::KeyT),
            ("quote", Code::KeyQ),
            ("bullets", Code::KeyU),
        ] {
            assert!(items.iter().any(|(id, _, combo)| {
                *id == action
                    && combo
                        .as_ref()
                        .is_some_and(|c| c.matches(Modifiers::META | Modifiers::ALT, key))
            }));
        }
        assert!(
            items
                .iter()
                .any(|(id, _, combo)| *id == "formula" && combo.is_none())
        );
    }

    #[test]
    fn text_commands_have_distinct_context_sensitive_shortcuts() {
        let commands = range_actions();
        for (id, modifiers, key) in [
            ("select-word", Modifiers::META, Code::KeyD),
            ("select-context", Modifiers::META, Code::KeyL),
            ("jump-selection", Modifiers::META, Code::KeyJ),
            (
                "delete-context",
                Modifiers::META | Modifiers::SHIFT,
                Code::Backspace,
            ),
            (
                "select-line",
                Modifiers::META | Modifiers::SHIFT,
                Code::KeyL,
            ),
            (
                "move-line-up",
                Modifiers::META | Modifiers::ALT,
                Code::ArrowUp,
            ),
            (
                "move-line-down",
                Modifiers::META | Modifiers::ALT,
                Code::ArrowDown,
            ),
            ("edit-commands", Modifiers::empty(), Code::F7),
        ] {
            assert!(commands.iter().any(|(name, _, shortcut)| *name == id
                && shortcut.as_ref().is_some_and(|s| s.matches(modifiers, key))));
        }
    }

    #[test]
    fn close_and_quit_use_command_on_mac() {
        for key in [Code::KeyW, Code::KeyQ] {
            assert!(command(key).unwrap().matches(Modifiers::META, key));
        }
    }
}
