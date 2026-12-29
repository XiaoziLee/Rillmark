mod identity;
#[cfg(windows)]
mod property;
#[cfg(windows)]
mod shell;
use identity::{MARKER, app_id};
#[cfg(windows)]
pub use shell::publish;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Task {
    title: &'static str,
    option: &'static str,
}

const TASKS: [Task; 2] = [
    Task {
        title: "新建空白文稿",
        option: "--new",
    },
    Task {
        title: "新建窗口（按启动偏好）",
        option: "--startup-window",
    },
];

// The only shell payloads are the two constants. Do not accept a document or
// a list of recently opened paths as an argument to this transaction.
fn transaction<E>(
    add: impl FnMut(Task) -> Result<(), E>,
    commit: impl FnOnce() -> Result<(), E>,
    abort: impl FnOnce(),
) -> Result<(), E> {
    let result = TASKS.into_iter().try_for_each(add).and_then(|()| commit());
    if result.is_err() {
        abort();
    }
    result
}

fn installation(exe: &Path) -> Option<&'static str> {
    fn regular(meta: &std::fs::Metadata) -> bool {
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 {
                return false;
            }
        }
        meta.is_file()
    }
    if exe.file_name()? != "Rillmark.exe" {
        return None;
    }
    let link = exe
        .with_file_name("start-menu.original")
        .symlink_metadata()
        .ok()?;
    if !regular(&link) || !(76..=1024 * 1024).contains(&link.len()) {
        return None;
    }
    let marker = exe.with_file_name(MARKER);
    let meta = marker.symlink_metadata().ok()?;
    if !regular(&meta) || meta.len() > 128 {
        return None;
    }
    let data = std::fs::read(marker).ok()?;
    [app_id(false), app_id(true)]
        .into_iter()
        .find(|id| id.as_bytes() == data)
}

#[cfg(windows)]
pub fn identify() -> Option<&'static str> {
    use windows::{Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID, core::HSTRING};
    let id = installation(&std::env::current_exe().ok()?)?;
    // Windows groups the process with the matching Start Menu shortcut.
    // No explicit ID is assigned to a portable executable.
    unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(id)).ok()? };
    Some(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn static_tasks_never_take_path_arguments_or_partial_updates() {
        assert_eq!(TASKS.map(|t| t.option), ["--new", "--startup-window"]);
        assert_eq!(
            TASKS.map(|t| t.title),
            ["新建空白文稿", "新建窗口（按启动偏好）"]
        );
        let mut published = Vec::new();
        transaction(
            |task| {
                published.push(task);
                Ok::<_, ()>(())
            },
            || Ok(()),
            || panic!("unexpected abort"),
        )
        .unwrap();
        assert_eq!(published, TASKS);
        for failure in 0..3 {
            let mut added = 0;
            let mut committed = false;
            let mut aborted = false;
            let result = transaction(
                |_| {
                    if added == failure {
                        return Err("failed to add");
                    }
                    added += 1;
                    Ok(())
                },
                || {
                    committed = true;
                    Err("failed to commit")
                },
                || aborted = true,
            );
            assert!(result.is_err() && aborted);
            assert_eq!(added, failure);
            assert_eq!(committed, failure == 2);
        }
    }

    #[test]
    fn only_an_installed_editor_uses_a_known_per_scope_id() {
        let temp = tempfile::tempdir().unwrap();
        let exe = temp.path().join("Rillmark.exe");
        let receipt = exe.with_file_name(MARKER);
        let link = exe.with_file_name("start-menu.original");
        assert_eq!(installation(&exe), None);
        fs::write(&receipt, app_id(false)).unwrap();
        assert_eq!(installation(&exe), None);
        fs::write(&link, [0; 100]).unwrap();
        assert_ne!(app_id(false), app_id(true));
        for id in [app_id(true), app_id(false)] {
            fs::write(&receipt, id).unwrap();
            assert_eq!(installation(&exe), Some(id));
            assert_eq!(installation(&exe.with_file_name("copy.exe")), None);
        }
        for value in [
            "",
            "Other.App",
            "Local.Rillmark.Desktop.User\n",
            "../notes.md",
        ] {
            fs::write(&receipt, value).unwrap();
            assert_eq!(installation(&exe), None);
        }
    }
}
