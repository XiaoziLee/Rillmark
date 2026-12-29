use super::install::{Destination, Options, SHELL_RECEIPT};
use super::{associations, registry::Classes};
use std::{
    io,
    path::{Path, PathBuf},
    process::ExitCode,
};
use windows::{
    Win32::{
        System::Com::*,
        UI::{Shell::*, WindowsAndMessaging::*},
    },
    core::{GUID, HSTRING, Interface},
};

macro_rules! package {
    ($($file:literal),+)=>{&[$(($file,include_bytes!(concat!(env!("RILLMARK_PAYLOAD"),"/",$file)) as &[u8])),+]};
}
const CONTENTS: &[(&str, &[u8])] = package!(
    "Rillmark.exe",
    "WebView2Loader.dll",
    "libunwind.dll",
    "LICENSE-LLVM.txt",
    "THIRD-PARTY-NOTICES.txt",
    "README.txt"
);

fn known(id: &GUID) -> io::Result<PathBuf> {
    // SHGetKnownFolderPath returns a COM-allocated, nul-terminated path.
    unsafe {
        let path = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).map_err(io::Error::other)?;
        let result = path.to_string();
        CoTaskMemFree(Some(path.0.cast()));
        Ok(PathBuf::from(result.map_err(io::Error::other)?))
    }
}

fn shortcut(target: &Path, dest: &Path, id: &str) -> io::Result<()> {
    let file = HSTRING::from(target.as_os_str());
    let parent = HSTRING::from(target.parent().unwrap().as_os_str());
    let path = HSTRING::from(dest.as_os_str());
    unsafe {
        let link: IShellLinkW =
            CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).map_err(io::Error::other)?;
        link.SetPath(&file).map_err(io::Error::other)?;
        link.SetWorkingDirectory(&parent)
            .map_err(io::Error::other)?;
        crate::property::set(
            &link,
            &windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID,
            id,
        )
        .map_err(io::Error::other)?;
        let persist: IPersistFile = link.cast().map_err(io::Error::other)?;
        persist.Save(&path, true).map_err(io::Error::other)
    }
}

fn alert(text: &str, flags: MESSAGEBOX_STYLE) -> MESSAGEBOX_RESULT {
    unsafe {
        MessageBoxW(
            None,
            &HSTRING::from(text),
            &HSTRING::from("Rillmark"),
            flags,
        )
    }
}

fn clear_tasks(id: &str) -> windows::core::Result<()> {
    // DeleteList acts only in the requesting account. Never impersonate
    // another user or remove other shell history from an all-users install.
    unsafe {
        let list: ICustomDestinationList =
            CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
        list.DeleteList(&HSTRING::from(id))
    }
}

fn apply(mut flags: Options) -> io::Result<ExitCode> {
    let (parent, programs, scope) = if flags.machine {
        (
            known(&FOLDERID_ProgramFiles)?,
            known(&FOLDERID_CommonPrograms)?,
            "所有用户（需要管理员权限）",
        )
    } else {
        (
            known(&FOLDERID_LocalAppData)?.join("Programs"),
            known(&FOLDERID_Programs)?,
            "当前用户",
        )
    };
    let dest = Destination {
        folder: parent.join("Rillmark"),
        shortcut: programs.join("Rillmark.lnk"),
    };
    let action = if flags.remove { "卸载" } else { "安装" };
    if !flags.quiet {
        let note = if flags.remove {
            "仅移除匹配的文件、快捷方式、Rillmark 文件关联和目录菜单，以及当前账户的任务栏任务。"
        } else {
            "将创建开始菜单快捷方式。首次运行后提供新建文稿和窗口的任务栏入口。运行需要系统已安装 Microsoft Edge WebView2。"
        };
        let mut extras = String::new();
        if flags.open_with {
            extras.push_str("\n添加到 Markdown 的“打开方式”。");
        }
        if flags.new_markdown {
            extras.push_str("\n添加资源管理器的“新建 Markdown”选项。");
        }
        if flags.folder_menu {
            extras.push_str("\n添加文件夹右键菜单“用 Rillmark 打开文件夹”。");
        }
        if alert(
            &format!(
                "{action} Rillmark · {scope}\n\n{}\n\n{note}{extras}\n文稿、偏好与草稿将保留。",
                dest.folder.display()
            ),
            MB_OKCANCEL | MB_ICONQUESTION,
        ) != IDOK
        {
            return Ok(ExitCode::from(2));
        }
        if !flags.remove && !flags.has_associations() {
            for (choice, question) in [
                (
                    &mut flags.open_with,
                    "要把 Rillmark 添加到 Markdown 文件的“打开方式”吗？\n现有默认程序不变。",
                ),
                (
                    &mut flags.new_markdown,
                    "要在资源管理器的“新建”菜单添加空白 Markdown 文件吗？\n保留已有模板。若 .md 尚无文件类型，可能需先选择默认应用。",
                ),
                (
                    &mut flags.folder_menu,
                    "要在资源管理器的文件夹右键菜单中添加“用 Rillmark 打开文件夹”吗？\n双击文件夹的原有行为不变。",
                ),
            ] {
                match alert(
                    &format!("{scope}\n\n{question}\n\n选“否”跳过此项，选“取消”退出安装。"),
                    MB_YESNOCANCEL | MB_ICONQUESTION | MB_DEFBUTTON2,
                ) {
                    IDYES => *choice = true,
                    IDNO => {}
                    _ => return Ok(ExitCode::from(2)),
                }
            }
        }
    }
    let exe = dest.folder.join("Rillmark.exe");
    let exe = exe
        .to_str()
        .ok_or_else(|| io::Error::other("安装路径不是有效的 Unicode 文本。"))?;
    let mut skipped = false;
    let token = if flags.remove {
        dest.shell_receipt()?
    } else if flags.has_associations() {
        Some(format!(
            "{:032x}",
            unsafe { CoCreateGuid() }
                .map_err(io::Error::other)?
                .to_u128()
        ))
    } else {
        None
    };
    let mut files = CONTENTS.to_vec();
    let id = crate::identity::app_id(flags.machine);
    files.push((crate::identity::MARKER, id.as_bytes()));
    if let Some(id) = &token {
        files.push((SHELL_RECEIPT, id.as_bytes()));
    }
    if flags.remove {
        dest.uninstall_with(&files, || {
            if let Some(id) = &token {
                associations::unregister(&mut Classes, flags.machine, exe, id)?;
            }
            Ok(())
        })?;
    } else {
        dest.install(&files, |target, path| shortcut(target, path, id))?;
        if let Some(id) = &token {
            match associations::register(&mut Classes, &flags, exe, id) {
                Ok(conflict) => skipped = conflict,
                Err(error) => {
                    dest.uninstall(&files)?;
                    return Err(error);
                }
            }
        }
    }
    let tasks_failed = flags.remove && clear_tasks(id).is_err();
    if token.is_some() {
        unsafe {
            SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
        }
    }
    if !flags.quiet {
        let note = if tasks_failed {
            "\nWindows 未确认清理当前账户的任务栏任务。"
        } else if skipped {
            "\n部分关联、模板或文件夹菜单已存在，已跳过相应选项。"
        } else {
            ""
        };
        alert(&format!("{action}完成。{note}"), MB_OK | MB_ICONINFORMATION);
    }
    Ok(ExitCode::SUCCESS)
}

pub fn run() -> ExitCode {
    let quiet = std::env::args().any(|arg| arg.eq_ignore_ascii_case("/s"));
    let result = Options::parse(std::env::args().skip(1)).and_then(|flags| {
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED)
                .ok()
                .map_err(io::Error::other)?;
        }
        let result = apply(flags);
        unsafe {
            CoUninitialize();
        }
        result
    });
    result.unwrap_or_else(|e| {
        if !quiet {
            alert(
                &format!("操作未完成，请关闭 Rillmark 并检查目标与权限。\n\n{e}"),
                MB_OK | MB_ICONERROR,
            );
        }
        ExitCode::FAILURE
    })
}
