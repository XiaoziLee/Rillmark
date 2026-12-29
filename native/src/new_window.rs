//! Separate-process fallback for unavailable native windows. An entry key
//! is translated on the native side and temporary hidden grants stay local.
use super::{Request, folder::Location};
use std::{
    io,
    path::Path,
    process::{Command, Stdio},
};

fn command(exe: &Path, entry: Option<&Location>) -> io::Result<Command> {
    let mut app = Command::new(exe);
    app.arg("--new-window")
        .env("RILLMARK_SEPARATE_WINDOWS", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(location) = entry {
        app.arg(location.file()?);
    }
    Ok(app)
}

pub fn launch(
    entry: Option<Location>,
    failed: impl FnOnce(Request) + Send + 'static,
) -> io::Result<()> {
    spawn(move |exe| command(exe, entry.as_ref()), failed)
}

/// Only a native OS open or the process argument list may supply this path.
/// The delimiter keeps even a file named like a switch literal.
pub fn open_path(
    path: std::path::PathBuf,
    failed: impl FnOnce(Request) + Send + 'static,
) -> io::Result<()> {
    spawn(
        move |exe| {
            let mut cmd = command(exe, None)?;
            cmd.arg("--").arg(path);
            Ok(cmd)
        },
        failed,
    )
}

fn spawn(
    build: impl FnOnce(&Path) -> io::Result<Command> + Send + 'static,
    failed: impl FnOnce(Request) + Send + 'static,
) -> io::Result<()> {
    std::thread::Builder::new()
        .name("independent-editor".into())
        .spawn(move || {
            let child = std::env::current_exe().and_then(|exe| build(&exe)?.spawn());
            match child {
                Ok(mut process) => {
                    let _ = process.wait();
                }
                Err(_) => failed(Request::WindowLaunchFailed),
            }
        })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folder::Workspace;
    use std::fs;
    #[test]
    fn only_listed_files_are_passed_as_one_literal_argument() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("a & 新文稿.md");
        fs::write(&file, "正文").unwrap();
        let mut workspace = Workspace::default();
        let read = workspace.choose(temp.path().into()).execute();
        let info = workspace.accept(read).unwrap();
        let key = info["entries"][0]["key"].as_str().unwrap();
        let exe = Path::new("editor");
        assert_eq!(command(exe, None).unwrap().get_args().count(), 1);
        let location = workspace.for_window(key).unwrap();
        let cmd = command(exe, Some(&location)).unwrap();
        let args = cmd.get_args().collect::<Vec<_>>();
        assert_eq!(args.len(), 2);
        assert_eq!(args[0], "--new-window");
        assert_eq!(args[1], file.canonicalize().unwrap());
        assert!(workspace.for_window(&file.to_string_lossy()).is_err());
        assert!(workspace.for_window(info["key"].as_str().unwrap()).is_err());
        fs::remove_file(file).unwrap();
        assert!(command(exe, Some(&location)).is_err());
    }
}
