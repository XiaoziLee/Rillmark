//! No recursive deletion, implicit elevation or self-update.
//! A previous installation is never overwritten by the install action.
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Options {
    pub machine: bool,
    pub quiet: bool,
    pub remove: bool,
    pub open_with: bool,
    pub new_markdown: bool,
    pub folder_menu: bool,
}

impl Options {
    pub fn has_associations(&self) -> bool {
        self.open_with || self.new_markdown || self.folder_menu
    }

    pub fn parse(args: impl Iterator<Item = String>) -> io::Result<Self> {
        let mut flags = Self::default();
        let mut scope = false;
        for arg in args {
            match arg.to_ascii_lowercase().as_str() {
                "/s" if !flags.quiet => flags.quiet = true,
                "/uninstall" if !flags.remove => flags.remove = true,
                "/openwith" if !flags.open_with => flags.open_with = true,
                "/newmarkdown" if !flags.new_markdown => flags.new_markdown = true,
                "/foldermenu" if !flags.folder_menu => flags.folder_menu = true,
                "/currentuser" | "/allusers" if !scope => {
                    flags.machine = arg.eq_ignore_ascii_case("/allusers");
                    scope = true;
                }
                _ => {
                    return Err(io::Error::other(
                        "可用参数为 [/CurrentUser 或 /AllUsers] [/S] [/OpenWith] [/NewMarkdown] [/FolderMenu] 或 [/Uninstall]",
                    ));
                }
            }
        }
        if flags.remove && flags.has_associations() {
            return Err(io::Error::other("卸载时无需指定文件关联或菜单选项。"));
        }
        Ok(flags)
    }
}

pub struct Destination {
    pub folder: PathBuf,
    pub shortcut: PathBuf,
}

type Payload<'a> = &'a [(&'a str, &'a [u8])];
const LINK_COPY: &str = "start-menu.original";
pub const SHELL_RECEIPT: &str = "rillmark-shell.id";
const LIMIT: u64 = 1024 * 1024;

fn regular(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return false;
        } // FILE_ATTRIBUTE_REPARSE_POINT
    }
    !meta.file_type().is_symlink()
}

fn absent(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Ok(_) => Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "目标目录或开始菜单快捷方式已存在，未覆盖。",
        )),
        Err(e) => Err(e),
    }
}

fn write_new(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut out = fs::File::create_new(path)?;
    let result = out.write_all(data).and_then(|_| out.sync_all());
    drop(out);
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result
}

fn read_link_copy(path: &Path) -> io::Result<Vec<u8>> {
    let meta = fs::symlink_metadata(path)?;
    if !regular(&meta) || !meta.is_file() || !(76..=LIMIT).contains(&meta.len()) {
        return Err(io::Error::other("快捷方式已更改，保留现有文件。"));
    }
    fs::read(path)
}

fn discard(folder: &Path, files: Payload) -> io::Result<()> {
    for (name, _) in files {
        fs::remove_file(folder.join(name))?;
    }
    fs::remove_file(folder.join(LINK_COPY))?;
    fs::remove_dir(folder)
}

impl Destination {
    pub fn shell_receipt(&self) -> io::Result<Option<String>> {
        let path = self.folder.join(SHELL_RECEIPT);
        let meta = match fs::symlink_metadata(&path) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            other => other?,
        };
        if regular(&meta) && meta.is_file() && meta.len() == 32 {
            let token = fs::read_to_string(path)?;
            if token.len() == 32 && token.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Ok(Some(token));
            }
        }
        Err(io::Error::other("安装关联记录已更改，保留现有设置。"))
    }

    fn validate(&self) -> io::Result<()> {
        for file in [&self.folder, &self.shortcut] {
            let parent = file
                .parent()
                .ok_or_else(|| io::Error::other("目标目录无效"))?;
            let meta = fs::symlink_metadata(parent)?;
            if !meta.is_dir() || !regular(&meta) {
                return Err(io::Error::other("目标目录不能是链接。"));
            }
        }
        Ok(())
    }

    pub fn install(
        &self,
        files: Payload,
        make_shortcut: impl FnOnce(&Path, &Path) -> io::Result<()>,
    ) -> io::Result<()> {
        absent(&self.folder)?;
        absent(&self.shortcut)?;
        let parent = self
            .folder
            .parent()
            .ok_or_else(|| io::Error::other("目标目录无效"))?;
        fs::create_dir_all(parent)?;
        self.validate()?;
        let staging = parent.join(format!(".rillmark-stage-{}", std::process::id()));
        fs::create_dir(&staging)?;
        let link = staging.join("Rillmark.lnk");
        let mut created = Vec::new();
        let result = (|| {
            for (name, data) in files {
                let target = staging.join(name);
                write_new(&target, data)?;
                created.push(target);
            }
            make_shortcut(&self.folder.join("Rillmark.exe"), &link)?;
            let bytes = read_link_copy(&link)?;
            let reference = staging.join(LINK_COPY);
            fs::rename(&link, &reference)?;
            created.push(reference);
            absent(&self.folder)?;
            fs::rename(&staging, &self.folder)?;
            if let Err(error) = write_new(&self.shortcut, &bytes) {
                let _ = discard(&self.folder, files);
                return Err(error);
            }
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(link);
            for path in created {
                let _ = fs::remove_file(path);
            }
            let _ = fs::remove_dir(staging);
        }
        result
    }

    pub fn uninstall(&self, files: Payload) -> io::Result<()> {
        self.uninstall_with(files, || Ok(()))
    }

    pub fn uninstall_with(
        &self,
        files: Payload,
        cleanup: impl FnOnce() -> io::Result<()>,
    ) -> io::Result<()> {
        self.validate()?;
        let meta = fs::symlink_metadata(&self.folder)?;
        if !meta.is_dir()
            || !regular(&meta)
            || fs::read_dir(&self.folder)?.count() != files.len() + 1
        {
            return Err(io::Error::other("安装目录有额外文件或结构已更改，未卸载。"));
        }
        for (name, data) in files {
            let path = self.folder.join(name);
            let meta = fs::symlink_metadata(&path)?;
            if !regular(&meta)
                || !meta.is_file()
                || meta.len() != data.len() as u64
                || fs::read(path)? != *data
            {
                return Err(io::Error::other(
                    "程序文件与本安装包不一致，请使用原版本安装器。",
                ));
            }
        }
        let original = read_link_copy(&self.folder.join(LINK_COPY))?;
        // Only a byte-identical, ordinary shortcut belongs to this installation.
        let remove_link = read_link_copy(&self.shortcut).is_ok_and(|current| current == original);
        let staging = self
            .folder
            .with_file_name(format!(".rillmark-remove-{}", std::process::id()));
        absent(&staging)?;
        fs::rename(&self.folder, &staging)?;
        if let Err(e) = cleanup() {
            fs::rename(&staging, &self.folder)?;
            return Err(e);
        }
        if remove_link && let Err(e) = fs::remove_file(&self.shortcut) {
            let _ = fs::rename(&staging, &self.folder);
            return Err(e);
        }
        discard(&staging, files)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    const FILES: Payload = &[("Rillmark.exe", b"program"), ("README.txt", b"local notes")];
    const LINK: &[u8] = &[42; 150];
    fn shortcut(target: &Path, link: &Path) -> io::Result<()> {
        assert!(target.ends_with("Rillmark.exe"));
        assert!(!target.exists());
        fs::write(link, LINK)
    }

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            static ID: AtomicUsize = AtomicUsize::new(1);
            let folder = std::env::temp_dir().join(format!(
                "rillmark-install-{}-{}",
                std::process::id(),
                ID.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&folder).unwrap();
            fs::create_dir(folder.join("开始 菜单")).unwrap();
            Self(folder)
        }
        fn dest(&self) -> Destination {
            Destination {
                folder: self.0.join("Programs/Rillmark"),
                shortcut: self.0.join("开始 菜单/Rillmark.lnk"),
            }
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[test]
    fn uninstall_never_cleans_up_another_scope_or_a_modified_marker() {
        let temp = Fixture::new();
        let dest = temp.dest();
        let mut files = FILES.to_vec();
        files.push((
            crate::identity::MARKER,
            crate::identity::app_id(false).as_bytes(),
        ));
        dest.install(&files, shortcut).unwrap();
        let marker = dest.folder.join(crate::identity::MARKER);
        fs::write(&marker, crate::identity::app_id(true)).unwrap();
        assert!(
            dest.uninstall_with(&files, || panic!("foreign task list"))
                .is_err()
        );
        assert!(dest.shortcut.is_file());
        fs::write(&marker, crate::identity::app_id(false)).unwrap();
        dest.uninstall(&files).unwrap();
        assert!(!marker.exists());
    }

    #[test]
    fn explicit_scope_and_silent_flags() {
        let parse = |arg: &str| Options::parse(arg.split_whitespace().map(String::from));
        assert_eq!(parse("").unwrap(), Options::default());
        assert_eq!(parse("/currentuser").unwrap(), Options::default());
        assert_eq!(
            parse("/ALLusers /s /Uninstall").unwrap(),
            Options {
                machine: true,
                quiet: true,
                remove: true,
                ..Default::default()
            }
        );
        assert_eq!(
            parse("/CurrentUser /OPENWITH /NewMarkdown /S").unwrap(),
            Options {
                quiet: true,
                open_with: true,
                new_markdown: true,
                ..Default::default()
            }
        );
        let single = parse("/AllUsers /S /FOLDERMENU").unwrap();
        assert!(single.machine && single.quiet && single.folder_menu);
        assert!(!single.new_markdown && !single.open_with);
        assert!(
            parse("/OpenWith /FolderMenu /NewMarkdown")
                .unwrap()
                .folder_menu
        );
        assert!(!parse("/S").unwrap().has_associations());
        for invalid in [
            "/S /S",
            "/AllUsers /CurrentUser",
            "/D=C:\\test",
            "--force",
            "/Uninstall /Uninstall",
            "/NewMarkdown /newmarkdown",
            "/Uninstall /openwith",
            "/newmarkdown /uninstall",
            "/openwith /openwith",
            "/FolderMenu /foldermenu",
            "/Uninstall /FolderMenu",
            "/FolderMenu /UNINSTALL",
            "/FolderMenu=C:\\test",
        ] {
            assert!(parse(invalid).is_err());
        }
    }

    #[test]
    fn cleanup_only_runs_after_validation_and_can_abort_removal() {
        let fixture = Fixture::new();
        let dest = fixture.dest();
        dest.install(FILES, shortcut).unwrap();
        let extra = dest.folder.join("draft.md");
        fs::write(&extra, b"keep").unwrap();
        assert!(
            dest.uninstall_with(FILES, || panic!("invalid install"))
                .is_err()
        );
        fs::remove_file(&extra).unwrap();
        assert!(
            dest.uninstall_with(FILES, || Err(io::Error::other("registry access denied")))
                .is_err()
        );
        assert_eq!(fs::read(&dest.shortcut).unwrap(), LINK);
        assert_eq!(
            fs::read(dest.folder.join("Rillmark.exe")).unwrap(),
            b"program"
        );
        dest.uninstall(FILES).unwrap();
    }

    #[test]
    fn shell_receipt_is_optional_and_validated() {
        let fixture = Fixture::new();
        let dest = fixture.dest();
        assert!(dest.shell_receipt().unwrap().is_none());
        let token = "0123456789abcdef0123456789abcdef";
        let mut files = FILES.to_vec();
        files.push((SHELL_RECEIPT, token.as_bytes()));
        dest.install(&files, shortcut).unwrap();
        assert_eq!(dest.shell_receipt().unwrap().as_deref(), Some(token));
        fs::write(dest.folder.join(SHELL_RECEIPT), b"bad").unwrap();
        assert!(dest.shell_receipt().is_err());
        assert!(dest.uninstall(&files).is_err());
        assert!(dest.shortcut.exists());
    }

    #[test]
    fn install_and_remove_exact_payload_and_link_only() {
        let fixture = Fixture::new();
        let dest = fixture.dest();
        let unrelated = fixture.0.join("草稿.md");
        fs::write(&unrelated, b"notes").unwrap();
        dest.install(FILES, shortcut).unwrap();
        for (name, content) in FILES {
            assert_eq!(fs::read(dest.folder.join(name)).unwrap(), *content);
        }
        assert_eq!(fs::read(&dest.shortcut).unwrap(), LINK);
        assert!(dest.install(FILES, shortcut).is_err());
        dest.uninstall(FILES).unwrap();
        assert!(!dest.folder.exists() && !dest.shortcut.exists());
        assert_eq!(fs::read(unrelated).unwrap(), b"notes");
    }

    #[test]
    fn preexisting_dir_or_late_shortcut_conflict_never_overwritten() {
        let fixture = Fixture::new();
        let dest = fixture.dest();
        fs::create_dir_all(&dest.folder).unwrap();
        assert!(dest.install(FILES, shortcut).is_err());
        fs::remove_dir(&dest.folder).unwrap();
        let before_publish = |target: &Path, link: &Path| {
            fs::write(&dest.shortcut, b"existing")?;
            shortcut(target, link)
        };
        assert!(dest.install(FILES, before_publish).is_err());
        assert!(!dest.folder.exists());
        assert!(dest.install(FILES, shortcut).is_err());
        assert_eq!(fs::read(&dest.shortcut).unwrap(), b"existing");
    }

    #[test]
    fn partial_shortcut_failure_rolls_back_stage() {
        let fixture = Fixture::new();
        let dest = fixture.dest();
        assert!(
            dest.install(FILES, |_, link| {
                fs::write(link, b"partial")?;
                Err(io::Error::other("write failed"))
            })
            .is_err()
        );
        assert!(!dest.shortcut.exists());
        assert_eq!(
            fs::read_dir(dest.folder.parent().unwrap()).unwrap().count(),
            0
        );
    }

    #[test]
    fn abort_uninstall_on_changed_payload_or_user_files() {
        let fixture = Fixture::new();
        let dest = fixture.dest();
        dest.install(FILES, shortcut).unwrap();
        let custom = dest.folder.join("my file.md");
        fs::write(&custom, b"keep").unwrap();
        assert!(dest.uninstall(FILES).is_err());
        assert_eq!(fs::read(&custom).unwrap(), b"keep");
        fs::remove_file(custom).unwrap();
        fs::write(dest.folder.join("Rillmark.exe"), b"changed").unwrap();
        assert!(dest.uninstall(FILES).is_err());
        assert_eq!(
            fs::read(dest.folder.join("Rillmark.exe")).unwrap(),
            b"changed"
        );
        assert_eq!(fs::read(&dest.shortcut).unwrap(), LINK);
    }

    #[test]
    fn uninstaller_preserves_edited_shortcut() {
        let fixture = Fixture::new();
        let dest = fixture.dest();
        dest.install(FILES, shortcut).unwrap();
        fs::write(&dest.shortcut, [9; 150]).unwrap();
        dest.uninstall(FILES).unwrap();
        assert_eq!(fs::read(&dest.shortcut).unwrap(), [9; 150]);
        assert!(!dest.folder.exists());
    }

    #[cfg(unix)]
    #[test]
    fn reject_redirected_parent_and_payload() {
        use std::os::unix::fs::symlink;
        let fixture = Fixture::new();
        let dest = fixture.dest();
        let program_dir = dest.folder.parent().unwrap();
        symlink(&fixture.0, program_dir).unwrap();
        assert!(dest.install(FILES, shortcut).is_err());
        fs::remove_file(program_dir).unwrap();
        dest.install(FILES, shortcut).unwrap();
        let outside = fixture.0.join("untouched");
        fs::write(&outside, FILES[0].1).unwrap();
        let exe = dest.folder.join("Rillmark.exe");
        fs::remove_file(&exe).unwrap();
        symlink(&outside, exe).unwrap();
        assert!(dest.uninstall(FILES).is_err());
        assert_eq!(fs::read(outside).unwrap(), FILES[0].1);
        assert!(dest.shortcut.exists());
    }
}
