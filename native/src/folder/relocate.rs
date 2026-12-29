//! Same-workspace moves use the OS exclusive rename primitive. Never
//! emulate it by checking existence before a replacing rename.
use super::{Workspace, create, denied};
use serde::Deserialize;
use std::{
    io,
    path::{Path, PathBuf},
};

#[derive(Debug, Deserialize)]
pub struct Relocate {
    pub id: u64,
    pub key: String,
    pub name: String,
    pub destination: Option<String>,
    pub undo: Option<u64>,
}

#[cfg(unix)]
pub(super) fn exclusive(old: &Path, new: &Path) -> io::Result<()> {
    use rustix::fs::{CWD, RenameFlags, renameat_with};
    renameat_with(CWD, old, CWD, new, RenameFlags::NOREPLACE).map_err(Into::into)
}
#[cfg(windows)]
pub(super) fn exclusive(old: &Path, new: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::MoveFileW;
    let wide = |p: &Path| {
        p.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>()
    };
    let (a, b) = (wide(old), wide(new));
    // SAFETY: Both paths are checked OS directory entries or a validated
    // leaf, NUL-terminated and owned for the full synchronous call.
    if unsafe { MoveFileW(a.as_ptr(), b.as_ptr()) } == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[derive(Debug, PartialEq)]
pub(super) struct Identity {
    length: u64,
    modified: std::time::SystemTime,
    #[cfg(unix)]
    node: (u64, u64, i64, i64),
    #[cfg(windows)]
    created: u64,
}
impl Identity {
    #[cfg(any(target_os = "linux", all(test, unix)))]
    pub(super) fn node_number(&self) -> u64 {
        self.node.1
    }
    pub(super) fn same_node(&self, other: &Self) -> bool {
        #[cfg(unix)]
        {
            (self.node.0, self.node.1) == (other.node.0, other.node.1)
        }
        #[cfg(windows)]
        {
            self.created == other.created
        }
    }
    pub(super) fn same_moved(&self, other: &Self) -> bool {
        self.same_node(other) && self.length == other.length && self.modified == other.modified
    }
}
pub(super) fn identity(path: &Path) -> io::Result<Identity> {
    let m = std::fs::symlink_metadata(path)?;
    #[cfg(unix)]
    use std::os::unix::fs::MetadataExt;
    #[cfg(windows)]
    use std::os::windows::fs::MetadataExt;
    Ok(Identity {
        length: m.len(),
        modified: m.modified()?,
        #[cfg(unix)]
        node: (m.dev(), m.ino(), m.ctime(), m.ctime_nsec()),
        #[cfg(windows)]
        created: m.creation_time(),
    })
}
pub(super) struct Undo {
    token: u64,
    original: PathBuf,
    current: PathBuf,
    identity: Identity,
}
pub struct Plan {
    from: PathBuf,
    to: PathBuf,
    pub old: PathBuf,
    pub new: PathBuf,
    pub folder: bool,
    undo: bool,
}
impl Workspace {
    pub fn undo_ticket(&self) -> Option<u64> {
        self.last_move.as_ref().map(|u| u.token)
    }
    pub fn relocation(&self, request: &Relocate) -> io::Result<Plan> {
        let source = self.by_key.get(&request.key).ok_or_else(denied)?;
        if source.rel.as_os_str().is_empty() || !create::valid(&request.name, source.folder) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let origin = source.checked()?;
        let parent = match &request.destination {
            Some(key) => self
                .by_key
                .get(key)
                .filter(|d| d.folder && d.root == source.root)
                .ok_or_else(denied)?
                .clone(),
            None => {
                let mut d = source.clone();
                d.rel.pop();
                d.folder = true;
                d
            }
        };
        let dir = parent.checked()?;
        let target = dir.join(&request.name);
        let rel = parent.rel.join(&request.name);
        if target.parent() != Some(dir.as_path()) || parent.rel.starts_with(&source.rel) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        if self.by_rel.contains_key(&rel) {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        if let Some(token) = request.undo {
            let undo = self.last_move.as_ref().ok_or_else(denied)?;
            if token != undo.token
                || undo.current != origin
                || undo.original != target
                || identity(&origin)? != undo.identity
            {
                return Err(denied());
            }
        }
        Ok(Plan {
            undo: request.undo.is_some(),
            from: source.rel.clone(),
            to: rel,
            old: origin,
            new: target,
            folder: source.folder,
        })
    }
    pub fn relocate(&mut self, plan: &Plan) -> io::Result<()> {
        let changed: Vec<_> = self
            .by_key
            .iter()
            .filter_map(|(key, node)| {
                let tail = node.rel.strip_prefix(&plan.from).ok()?;
                let next = if tail.as_os_str().is_empty() {
                    plan.to.clone()
                } else {
                    plan.to.join(tail)
                };
                Some((key.clone(), next))
            })
            .collect();
        if changed.iter().any(|(_, p)| self.by_rel.contains_key(p)) {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        exclusive(&plan.old, &plan.new)?;
        self.file_request += 1;
        self.last_create = None;
        self.last_trash = None;
        self.last_move = if plan.undo {
            None
        } else {
            identity(&plan.new).ok().map(|identity| Undo {
                token: self.file_request,
                original: plan.old.clone(),
                current: plan.new.clone(),
                identity,
            })
        };
        self.stop_search();
        self.latest.clear();
        for (key, next) in changed {
            let location = self.by_key.get_mut(&key).expect("known workspace key");
            self.by_rel.remove(&location.rel);
            location.rel = next.clone();
            self.by_rel.insert(next, key);
        }
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn rename_preserves_child_keys_and_refuses_even_unlisted_conflicts() {
        let base = tempfile::tempdir().unwrap();
        let base_path = base.path();
        fs::create_dir(base_path.join("one")).unwrap();
        fs::write(base_path.join("one/a.md"), "α").unwrap();
        let mut w = Workspace::default();
        let list = w.choose(base_path.into()).execute();
        let root = w.accept(list).unwrap();
        let key = root["entries"][0]["key"].as_str().unwrap().to_owned();
        let list = w.list(key.clone()).unwrap().execute();
        let entries = w.accept(list).unwrap();
        let file = entries["entries"][0]["key"].as_str().unwrap().to_owned();
        let op = |key: &str, name: &str, destination: Option<String>| Relocate {
            undo: None,
            id: 42,
            key: key.into(),
            name: name.into(),
            destination,
        };
        assert!(w.relocation(&op(&key, "two", Some(key.clone()))).is_err());
        assert!(w.relocation(&op(&key, "../outside", None)).is_err());
        let plan = w.relocation(&op(&key, "two", None)).unwrap();
        w.relocate(&plan).unwrap();
        let dst = base_path.canonicalize().unwrap().join("two/a.md");
        assert_eq!(w.for_window(&file).unwrap().file().unwrap(), dst);
        let plan = w.relocation(&op(&file, "b.md", None)).unwrap();
        fs::write(dst.with_file_name("b.md"), "existing").unwrap();
        assert!(w.relocate(&plan).is_err());
        assert_eq!(
            fs::read_to_string(dst.with_file_name("b.md")).unwrap(),
            "existing"
        );
        assert_eq!(fs::read_to_string(&dst).unwrap(), "α");
        let move_to = w
            .relocation(&op(
                &file,
                "moved.md",
                Some(root["key"].as_str().unwrap().into()),
            ))
            .unwrap();
        w.relocate(&move_to).unwrap();
        assert_eq!(fs::read_to_string(base_path.join("moved.md")).unwrap(), "α");
        assert!(!dst.exists());
    }
}
