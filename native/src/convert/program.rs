//! Validate a path selected in the system dialog without running it. Only a
//! trusted user can identify an installed copy. File checks catch accidental
//! choices and replacements, they do not authenticate the publisher.
use super::Pandoc;
use crate::document::Stamp;
use std::{
    fs,
    io::{self, Read},
    path::Path,
};

fn named_program(path: &Path) -> bool {
    if !path.is_absolute()
        || path
            .to_str()
            .is_none_or(|name| name.chars().any(char::is_control))
    {
        return false;
    }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        matches!(path.components().next(), Some(Component::Prefix(p))
            if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
            && path
                .file_name()
                .is_some_and(|n| n.eq_ignore_ascii_case("pandoc.exe"))
    }
    #[cfg(unix)]
    {
        path.file_name().is_some_and(|n| n == "pandoc")
    }
}

fn binary(bytes: [u8; 4]) -> bool {
    #[cfg(windows)]
    return bytes.starts_with(b"MZ");
    #[cfg(target_os = "macos")]
    return matches!(
        u32::from_be_bytes(bytes),
        0xcffaedfe | 0xfeedfacf | 0xcafebabe | 0xcafebabf | 0xbebafeca | 0xbfbafeca
    );
    #[cfg(not(any(windows, target_os = "macos")))]
    return &bytes == b"\x7fELF";
}

fn invalid() -> io::Error {
    io::Error::other(
        "请选择本机安装的 pandoc 可执行程序（Windows 为 pandoc.exe），不支持脚本或快捷方式。",
    )
}

impl Pandoc {
    pub fn selected(path: &Path) -> io::Result<Self> {
        if !named_program(path) {
            return Err(invalid());
        }
        // Resolve common package manager links, then keep using the exact
        // absolute path shown at confirmation, even if the alias changes.
        let path = path.canonicalize().map_err(|_| invalid())?;
        if !named_program(&path) {
            return Err(invalid());
        }
        let meta = path.symlink_metadata().map_err(|_| invalid())?;
        if !meta.is_file() || meta.modified().is_err() {
            return Err(invalid());
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if meta.permissions().mode() & 0o111 == 0 {
                return Err(invalid());
            }
        }
        let mut header = [0; 4];
        fs::File::open(&path)
            .and_then(|mut file| file.read_exact(&mut header))
            .map_err(|_| invalid())?;
        if !binary(header) {
            return Err(invalid());
        }
        Ok(Self(path, Some(Stamp::of(&meta))))
    }

    pub fn executable(&self) -> &Path {
        &self.0
    }

    pub fn verify(&self) -> io::Result<()> {
        if let Some(expected) = &self.1
            && !(self.0.canonicalize().is_ok_and(|p| p == self.0)
                && self
                    .0
                    .symlink_metadata()
                    .is_ok_and(|m| m.is_file() && Stamp::of(&m) == *expected))
        {
            return Err(io::Error::other(
                "选定的 Pandoc 程序已变化或被移走，请在导出菜单中重新选择安装位置。",
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selection_rejects_relative_paths_other_names_non_executables_and_scripts() {
        let dir = tempfile::tempdir().unwrap();
        let name = if cfg!(windows) {
            "pandoc.exe"
        } else {
            "pandoc"
        };
        assert!(Pandoc::selected(Path::new(name)).is_err());
        assert!(Pandoc::selected(&std::env::current_exe().unwrap()).is_err());
        let file = dir.path().join(name);
        assert!(Pandoc::selected(&file).is_err());
        fs::write(&file, "#!/bin/sh\necho test").unwrap();
        assert!(Pandoc::selected(&file).is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
            assert!(Pandoc::selected(&file).is_err());
            fs::remove_file(&file).unwrap();
            std::os::unix::fs::symlink(std::env::current_exe().unwrap(), &file).unwrap();
            assert!(Pandoc::selected(&file).is_err());
        }
    }
}
