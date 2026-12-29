//! WebView2's EXE-adjacent default is unwritable under Program Files.
//! Only reuse an existing, writable profile alongside an old portable copy.
use crate::drafts::private_root;
use std::{
    io,
    path::{Path, PathBuf},
};

#[cfg(windows)]
pub fn local() -> io::Result<PathBuf> {
    select(&std::env::current_exe()?, dirs::data_local_dir().as_deref())
}

fn select(exe: &Path, local: Option<&Path>) -> io::Result<PathBuf> {
    let mut adjacent = exe.as_os_str().to_owned();
    adjacent.push(".WebView2");
    let adjacent = PathBuf::from(adjacent);
    let marker = exe.with_file_name("start-menu.original");
    if matches!(marker.symlink_metadata(), Err(e) if e.kind() == io::ErrorKind::NotFound)
        && private_root(&adjacent, false).is_ok()
        && private_root(&adjacent.join("EBWebView"), false).is_ok()
        && tempfile::tempfile_in(&adjacent).is_ok()
    {
        return Ok(adjacent);
    }
    let app = local
        .filter(|path| path.is_absolute())
        .ok_or_else(|| io::Error::other("无法定位本地用户目录"))?
        .join("local.rillmark.editor");
    private_root(&app, true)?;
    let profile = app.join("WebView2");
    private_root(&profile, true)?;
    Ok(profile)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fresh_profile_is_per_user_and_outside_program_files() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let exe = root.join("Program Files/Rillmark/Rillmark.exe");
        let first = root.join("用户 一");
        let second = root.join("用户 二");
        let profile = select(&exe, Some(&first)).unwrap();
        assert_eq!(profile, first.join("local.rillmark.editor/WebView2"));
        assert!(profile.is_dir());
        assert_eq!(select(&exe, Some(&first)).unwrap(), profile);
        assert_ne!(select(&exe, Some(&second)).unwrap(), profile);
        assert!(!root.join("Program Files").exists());
        assert!(select(&exe, None).is_err());
        assert!(select(&exe, Some(Path::new("relative"))).is_err());
    }

    #[test]
    fn keep_existing_portable_preferences_but_isolate_installed_copy() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let exe = root.join("Notes 旧版.exe");
        let adjacent = root.join("Notes 旧版.exe.WebView2");
        let old = adjacent.join("EBWebView");
        private_root(&old, true).unwrap();
        let settings = old.join("Preferences");
        std::fs::write(&settings, "keep").unwrap();
        assert_eq!(select(&exe, None).unwrap(), adjacent);
        std::fs::write(root.join("start-menu.original"), b"link").unwrap();
        assert_eq!(
            select(&exe, Some(root)).unwrap(),
            root.join("local.rillmark.editor/WebView2")
        );
        assert_eq!(std::fs::read(&settings).unwrap(), b"keep");
    }

    #[cfg(unix)]
    #[test]
    fn never_use_linked_portable_or_local_profile() {
        use std::os::unix::fs::symlink;
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let other = root.join("other");
        private_root(&other.join("EBWebView"), true).unwrap();
        symlink(&other, root.join("Rillmark.exe.WebView2")).unwrap();
        symlink(&other, root.join("local.rillmark.editor")).unwrap();
        assert!(select(&root.join("Rillmark.exe"), Some(root)).is_err());
        assert!(!other.join("WebView2").exists());
    }
}
