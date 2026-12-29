//! Resolve only items from the active catalog. The display spelling is not
//! used for any write, and is sent to the editor only after "copy full path".
use super::{Workspace, denied};
use serde_json::{Value, json};
use std::{io, path::Path};

pub(crate) fn display(path: &Path) -> io::Result<String> {
    let text = path.to_str().ok_or_else(denied)?;
    #[cfg(windows)]
    {
        if let Some(network) = text.strip_prefix(r"\\?\UNC\") {
            return Ok(format!(r"\\{network}"));
        }
        Ok(text.strip_prefix(r"\\?\").unwrap_or(text).to_owned())
    }
    #[cfg(not(windows))]
    Ok(text.to_owned())
}

use std::process::{Command, Stdio};

#[cfg(any(target_os = "linux", all(test, unix)))]
mod linux;

pub(crate) struct Reveal {
    command: Command,
    #[cfg(target_os = "linux")]
    selection: linux::Selection,
}

impl Reveal {
    // D-Bus activation and external commands always run off the UI thread.
    pub(crate) fn run(self) -> bool {
        let launch = move || {
            let mut command = self.command;
            command.status().is_ok_and(|s| s.success())
        };
        #[cfg(target_os = "linux")]
        {
            self.selection.dispatch(linux::show_item, launch)
        }
        #[cfg(not(target_os = "linux"))]
        {
            launch()
        }
    }
}

pub(crate) fn reveal_command(path: &Path, folder: bool) -> io::Result<Reveal> {
    #[cfg(target_os = "macos")]
    let mut command = {
        let _ = folder;
        let mut cmd = Command::new("/usr/bin/open");
        cmd.arg("-R").arg(path);
        cmd
    };
    #[cfg(windows)]
    let mut command = {
        let _ = folder;
        let root = std::env::var_os("SystemRoot")
            .map(std::path::PathBuf::from)
            .filter(|p| p.is_absolute())
            .ok_or_else(denied)?;
        let mut cmd = Command::new(root.join("explorer.exe"));
        cmd.arg("/select,").arg(display(path)?);
        cmd
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut command = {
        let mut cmd = Command::new("/usr/bin/xdg-open");
        cmd.arg(if folder {
            path
        } else {
            path.parent().ok_or_else(denied)?
        });
        cmd
    };
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    Ok(Reveal {
        command,
        #[cfg(target_os = "linux")]
        selection: linux::Selection::new(path, folder)?,
    })
}

impl Workspace {
    fn reveal_target(&self, key: &str) -> io::Result<Reveal> {
        let item = self.by_key.get(key).ok_or_else(denied)?;
        reveal_command(&item.checked()?, item.folder)
    }

    pub fn reveal(&self, key: &str, failed: impl FnOnce() + Send + 'static) -> io::Result<()> {
        let command = self.reveal_target(key)?;
        std::thread::Builder::new()
            .name("show-entry".into())
            .spawn(move || {
                if !command.run() {
                    failed();
                }
            })?;
        Ok(())
    }

    fn checked_entry(&self, key: &str) -> io::Result<std::path::PathBuf> {
        self.by_key.get(key).ok_or_else(denied)?.checked()
    }
    pub fn full_path(&self, key: &str, id: u64) -> Value {
        match self.checked_entry(key).and_then(|p| display(&p)) {
            Ok(path) => json!({"type":"entryPath","id":id,"path":path}),
            Err(_) => {
                json!({"type":"entryPath","id":id,"message":"无法定位该项目，请刷新目录后重试"})
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reveal_uses_literal_arguments_and_never_launches_the_document() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("-1, A & 文稿.md");
        std::fs::write(&file, "原文").unwrap();
        let mut w = Workspace::default();
        let job = w.choose(dir.path().into()).execute();
        let listing = w.accept(job).unwrap();
        let key = listing["entries"][0]["key"].as_str().unwrap();
        let cmd = w.reveal_target(key).unwrap();
        let args = cmd.command.get_args().collect::<Vec<_>>();
        #[cfg(any(windows, target_os = "macos"))]
        {
            assert_eq!(args.len(), 2);
            assert_eq!(args[0], if cfg!(windows) { "/select," } else { "-R" });
            assert_eq!(
                args[1].to_str(),
                Some(display(&file.canonicalize().unwrap()).unwrap().as_str())
            );
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        assert_eq!(args, vec![dir.path().canonicalize().unwrap().as_os_str()]);
        assert!(w.reveal_target(file.to_str().unwrap()).is_err());
        std::fs::remove_file(file).unwrap();
        assert!(w.reveal_target(key).is_err());
    }
    #[test]
    fn paths_are_only_disclosed_for_existing_items_of_the_current_tree() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("节 & 一.md");
        std::fs::write(&file, "原文").unwrap();
        let mut w = Workspace::default();
        let job = w.choose(dir.path().into()).execute();
        let listing = w.accept(job).unwrap();
        let key = listing["entries"][0]["key"].as_str().unwrap();
        let root = listing["key"].as_str().unwrap();
        let text = display(&file.canonicalize().unwrap()).unwrap();
        assert_eq!(
            w.full_path(key, 8),
            json!({"type":"entryPath","id":8,"path":text})
        );
        assert!(w.full_path(&text, 8)["path"].is_null());
        std::fs::remove_file(file).unwrap();
        assert!(w.full_path(key, 9)["path"].is_null());
        assert!(w.full_path(root, 10)["path"].is_string());
        w.choose(dir.path().into());
        assert!(w.full_path(root, 11)["path"].is_null());
    }
}
