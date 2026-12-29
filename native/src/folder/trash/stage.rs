//! Restore one Shell item into a private, initially empty directory on
//! the destination volume. Only the final exclusive rename publishes it.
//! Never recursively delete that directory, even after cancellation.
use super::exclusive;
use std::{fs, io, path::Path};

fn absent(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(true),
        Ok(_) => Ok(false),
        Err(err) => Err(err),
    }
}

pub(super) fn restore(
    bin: &Path,
    target: &Path,
    move_item: impl FnOnce(&Path) -> bool,
    verify: impl Fn(&Path) -> bool,
) -> io::Result<()> {
    if !absent(target)? {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    let parent = target.parent().ok_or(io::ErrorKind::InvalidInput)?;
    if parent.canonicalize()? != parent || !verify(bin) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    // Shell extensions may ignore the proposed name, add a suffix or
    // report cancellation after moving. Collect only a single identity
    // match. Leave any other item where the Shell put it.
    let dir = tempfile::Builder::new()
        .prefix("Rillmark-Recovery-")
        .tempdir_in(parent)?
        .keep();
    let moved = move_item(&dir);
    let publish = || -> io::Result<()> {
        if !moved || dir.canonicalize()? != dir || !absent(bin)? {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let mut entries = fs::read_dir(&dir)?;
        let file = entries.next().ok_or(io::ErrorKind::NotFound)??;
        if entries.next().is_some() || !file.file_type()?.is_file() || !verify(&file.path()) {
            return Err(io::ErrorKind::InvalidData.into());
        }
        exclusive(&file.path(), target)
    };
    let result = publish();
    let clean = fs::remove_dir(&dir).is_ok();
    if result.is_ok() {
        return Ok(());
    }
    if !clean {
        let name = dir.file_name().unwrap_or_default().to_string_lossy();
        return Err(io::Error::other(format!(
            "原位置未被覆盖。请检查同目录的「{name}」及 Windows 回收站"
        )));
    }
    Err(io::Error::other(
        "无法确认恢复，请检查 Windows 回收站和原位置",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    fn fixture() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let root = tempfile::tempdir().unwrap();
        let parent = root.path().canonicalize().unwrap();
        let bin = parent.join("bin");
        fs::write(&bin, "original").unwrap();
        (root, bin, parent.join("文稿 1.md"))
    }
    fn matches(path: &Path) -> bool {
        fs::read(path).unwrap() == b"original"
    }
    #[test]
    fn only_the_verified_recycled_file_is_published() {
        let (root, bin, target) = fixture();
        restore(
            &bin,
            &target,
            |dir| fs::rename(&bin, dir.join("shell-name")).is_ok(),
            matches,
        )
        .unwrap();
        assert!(matches(&target));
        assert!(!bin.exists());
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
    }
    #[test]
    fn no_shell_call_when_occupied_or_bin_changed() {
        let (_root, bin, target) = fixture();
        restore(&bin, &target, |_| panic!(), |_| false).unwrap_err();
        fs::write(&target, "occupied").unwrap();
        let err = restore(&bin, &target, |_| panic!(), matches).unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::AlreadyExists);
        assert!(matches(&bin));
        assert_eq!(fs::read(&target).unwrap(), b"occupied");
    }
    #[test]
    fn cancellation_does_not_leave_an_empty_directory_or_copy() {
        let (root, bin, target) = fixture();
        restore(&bin, &target, |_| false, matches).unwrap_err();
        assert!(matches(&bin));
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
    }
    #[test]
    fn concurrent_creation_retains_both_versions_and_names_the_recovery_folder() {
        let (_root, bin, target) = fixture();
        let mut rescue = PathBuf::new();
        let err = restore(
            &bin,
            &target,
            |dir| {
                rescue = dir.to_owned();
                fs::rename(&bin, dir.join("a")).unwrap();
                fs::write(&target, "occupied").unwrap();
                true
            },
            matches,
        )
        .unwrap_err();
        assert_eq!(fs::read(&target).unwrap(), b"occupied");
        assert!(matches(&rescue.join("a")));
        assert!(
            err.to_string()
                .contains(rescue.file_name().unwrap().to_str().unwrap())
        );
        assert!(
            !err.to_string()
                .contains(rescue.parent().unwrap().to_str().unwrap())
        );
    }
    #[test]
    fn ambiguous_shell_outcomes_never_publish_or_unlink_staged_data() {
        for mode in ["copied", "replaced", "extra", "aborted"] {
            let (_root, bin, target) = fixture();
            let mut staged = PathBuf::new();
            let err = restore(
                &bin,
                &target,
                |dir| {
                    staged = dir.join("a");
                    if mode == "copied" {
                        fs::copy(&bin, &staged).unwrap();
                    } else {
                        fs::rename(&bin, &staged).unwrap();
                    }
                    if mode == "extra" {
                        fs::write(dir.join("other"), "unrelated").unwrap();
                    }
                    mode != "aborted"
                },
                |path| matches(path) && (path == bin || mode != "replaced"),
            )
            .unwrap_err();
            assert!(err.to_string().contains("Rillmark-Recovery-"));
            assert!(matches(&staged));
            assert!(!target.exists());
        }
    }
}
