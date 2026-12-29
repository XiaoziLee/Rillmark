//! The browser supplies bytes for an explicitly confirmed file, never a
//! source path. Decode and sync on the existing create-entry worker.
use super::{Location, denied};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

const LIMIT: usize = 8 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Payload {
    size: usize,
    data: String,
}

impl Payload {
    pub(super) fn publish(&self, parent: &Location, target: &Path) -> io::Result<()> {
        let invalid = || io::Error::from(io::ErrorKind::InvalidData);
        if self.size > LIMIT || self.data.len() != self.size.div_ceil(3) * 4 {
            return Err(invalid());
        }
        let bytes = STANDARD.decode(&self.data).map_err(|_| invalid())?;
        if bytes.len() != self.size || bytes.contains(&0) || std::str::from_utf8(&bytes).is_err() {
            return Err(invalid());
        }
        let dir = target.parent().ok_or_else(denied)?;
        if parent.checked()? != dir {
            return Err(denied());
        }
        publish(parent, dir, target, &bytes)
    }
}

// Pin the directory for staging, publication and cleanup. A rename or a
// replacement symlink cannot redirect these writes into another directory.
#[cfg(unix)]
fn publish(parent: &Location, dir: &Path, target: &Path, bytes: &[u8]) -> io::Result<()> {
    use rustix::fs::{AtFlags, Mode, OFlags, RenameFlags, open, openat, renameat_with, unlinkat};
    use std::os::unix::fs::MetadataExt;
    let folder = fs::File::from(open(
        dir,
        OFlags::RDONLY | OFlags::CLOEXEC | OFlags::DIRECTORY | OFlags::NOFOLLOW,
        Mode::empty(),
    )?);
    let pinned = folder.metadata()?;
    let validate = || {
        let current = fs::symlink_metadata(parent.checked()?)?;
        if (pinned.dev(), pinned.ino()) != (current.dev(), current.ino()) {
            return Err(denied());
        }
        Ok(())
    };
    validate()?;
    let leaf = target.file_name().ok_or_else(denied)?;
    let mut file = tempfile::Builder::new()
        .disable_cleanup(true)
        .make_in(dir, |path| {
            let temp = path.file_name().ok_or_else(denied)?;
            Ok(fs::File::from(openat(
                &folder,
                temp,
                OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::CLOEXEC | OFlags::NOFOLLOW,
                Mode::from_raw_mode(0o600),
            )?))
        })?;
    let name = file.path().file_name().ok_or_else(denied)?.to_owned();
    let result = (|| {
        file.write_all(bytes)?;
        file.as_file().sync_all()?;
        validate()?;
        renameat_with(&folder, &name, &folder, leaf, RenameFlags::NOREPLACE)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = unlinkat(&folder, &name, AtFlags::empty());
    }
    result
}

#[cfg(windows)]
fn publish(parent: &Location, dir: &Path, target: &Path, bytes: &[u8]) -> io::Result<()> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ, FILE_SHARE_WRITE,
    };
    // Omit FILE_SHARE_DELETE while the destination is in use.
    let _folder = fs::OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .open(dir)?;
    if parent.checked()? != dir {
        return Err(denied());
    }
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    temp.write_all(bytes)?;
    temp.as_file().sync_all()?;
    if parent.checked()? != dir {
        return Err(denied());
    }
    temp.persist_noclobber(target).map_err(|err| err.error)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folder::{
        Workspace,
        create::{self, Create},
    };
    use serde_json::{Value, json};

    fn prepare(tmp: &Path) -> (Workspace, Value) {
        fs::create_dir(tmp.join("目标")).unwrap();
        let mut tree = Workspace::default();
        let listing = tree.choose(tmp.to_owned()).execute();
        let reply = tree.accept(listing).unwrap();
        (tree, reply["entries"][0]["key"].clone())
    }

    fn request(key: &Value, name: &str, bytes: &[u8]) -> Value {
        json!({"id":17, "key":key,"name":name,"action":"import",
            "payload":{"size":bytes.len(),"data":STANDARD.encode(bytes)}})
    }

    fn run(tree: &mut Workspace, v: Value) -> Value {
        let create: Create = serde_json::from_value(v).unwrap();
        match tree.start_create(create) {
            Err(e) => create::failure(17, e),
            Ok(job) => tree.finish_create(job.execute()),
        }
    }

    #[test]
    fn copy_preserves_bytes_and_rejects_competing_creation() {
        let tmp = tempfile::tempdir().unwrap();
        let (mut tree, key) = prepare(tmp.path());
        let dir = tmp.path().join("目标");
        let bytes = "\u{feff}章节🌿\r\n\r正文\n".as_bytes();
        let copy = request(&key, "文稿.MD", bytes);
        let result = run(&mut tree, copy.clone());
        assert_eq!(result["entry"]["name"], "文稿.MD");
        assert!(result["createdUndo"].is_null());
        assert!(tree.last_create.is_none());
        assert_eq!(fs::read(dir.join("文稿.MD")).unwrap(), bytes);
        assert!(!result.to_string().contains("payload"));
        let file_key = &result["entry"]["key"];
        assert!(run(&mut tree, request(file_key, "x.md", b""))["message"].is_string());
        let job = tree
            .start_create(serde_json::from_value(copy).unwrap())
            .unwrap();
        fs::write(dir.join("文稿.MD"), b"someone else").unwrap();
        let conflict = tree.finish_create(job.execute());
        assert!(conflict["message"].as_str().unwrap().contains("已存在"));
        assert_eq!(fs::read(dir.join("文稿.MD")).unwrap(), b"someone else");
        assert_eq!(fs::read_dir(dir).unwrap().count(), 1);
    }

    #[test]
    fn malformed_or_unauthorized_input_never_creates_a_partial_file() {
        let tmp = tempfile::tempdir().unwrap();
        let (mut tree, key) = prepare(tmp.path());
        let item = request(&key, "文稿.txt", b"abc");
        let mut with_path = item.clone();
        with_path["path"] = json!("/outside");
        assert!(serde_json::from_value::<Create>(with_path).is_err());
        let mut variants = vec![
            request(&key, "../文稿.md", b"never"),
            request(&key, ".private.md", b"never"),
            request(&key, "bad.zip", b"never"),
            request(&key, "a.md", b"\x00x"),
            request(&key, "a.md", b"\xe2\x80"),
            request(&json!("invented"), "a.md", b"never"),
        ];
        for payload in [
            json!({"size":3,"data":"...!"}),
            json!({"size":2,"data":"YWJj"}),
            json!({"size":LIMIT+1,"data":""}),
            Value::Null,
        ] {
            let mut bad = item.clone();
            bad["payload"] = payload;
            variants.push(bad);
        }
        let mut wrong_action = item.clone();
        wrong_action["action"] = json!("file");
        variants.push(wrong_action);
        for bad in variants {
            assert!(run(&mut tree, bad)["message"].is_string());
        }
        assert_eq!(fs::read_dir(tmp.path().join("目标")).unwrap().count(), 0);
        assert!(!tmp.path().join("文稿.md").exists());
        assert!(run(&mut tree, request(&key, "空白.txt", b""))["entry"].is_object());
    }

    #[cfg(unix)]
    #[test]
    fn reject_directory_and_destination_symlinks_after_confirmation() {
        use std::os::unix::fs::symlink;
        let tmp = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let (mut tree, key) = prepare(tmp.path());
        let dir = tmp.path().join("目标");
        let file = outside.path().join("文稿.md");
        fs::write(&file, "original").unwrap();
        symlink(&file, dir.join("文稿.md")).unwrap();
        assert!(run(&mut tree, request(&key, "文稿.md", b"other"))["message"].is_string());
        let drop = request(&key, "new.md", b"other");
        let job = tree
            .start_create(serde_json::from_value(drop).unwrap())
            .unwrap();
        fs::rename(&dir, tmp.path().join("old")).unwrap();
        symlink(outside.path(), dir).unwrap();
        assert!(tree.finish_create(job.execute())["message"].is_string());
        assert_eq!(fs::read(&file).unwrap(), b"original");
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 1);
    }
}
