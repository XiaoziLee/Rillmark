//! Local document history. Keep full paths in a private native file.
//! The editor sees only the names, parent labels and ephemeral identifiers.
pub(crate) mod closed;
mod labels;
use super::drafts::{private_root, safe_file};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs, io,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

const LIMIT: usize = 30;
const MAX: u64 = 512 * 1024;

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
struct Entry {
    path: PathBuf,
    folder: bool,
    pinned: bool,
}

#[derive(Default, Serialize, Deserialize, Debug, PartialEq, Eq)]
enum Launch {
    #[default]
    Blank,
    Folder,
    Both,
    Fixed(PathBuf),
}

#[derive(Serialize, Deserialize, Default)]
struct History {
    #[serde(default)]
    closed: Vec<closed::Ticket>,
    #[serde(default)]
    serial: u64,
    #[serde(default)]
    launch: Launch,
    paused: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    mac_recent: bool,
    entries: Vec<Entry>,
}

#[derive(Default)]
pub struct Recent {
    dir: Option<PathBuf>,
    generation: u64,
    shown: HashMap<String, Entry>,
}

impl History {
    // A fixed folder remains an explicit member of the user's recent list.
    // Removing it or clearing that list also removes the startup path.
    fn prune_launch(&mut self) {
        self.closed
            .retain(|t| self.entries.iter().any(|e| !e.folder && e.path == t.path));
        if let Launch::Fixed(path) = &self.launch
            && !self.entries.iter().any(|e| e.folder && e.path == *path)
        {
            self.launch = Launch::Blank;
        }
    }
}

#[derive(Debug, Default, PartialEq)]
pub struct Restore {
    pub file: Option<PathBuf>,
    pub folder: Option<PathBuf>,
    pub resume: Option<closed::Ticket>,
}

fn expired() -> io::Error {
    io::Error::other("最近记录已变化，请重新打开列表")
}

impl Recent {
    #[cfg(test)]
    pub fn at(dir: &Path) -> Self {
        Self {
            dir: Some(dir.join("History")),
            ..Self::default()
        }
    }
    #[cfg(not(test))]
    pub fn local() -> Self {
        Self {
            dir: dirs::data_local_dir()
                .filter(|path| path.is_absolute())
                .map(|p| p.join("local.rillmark.editor/Recents")),
            ..Self::default()
        }
    }

    // Serialize short local updates from different windows. Never walk
    // remembered paths or contact a disconnected volume to build the menu.
    fn access<T>(&self, edit: impl FnOnce(&mut History) -> io::Result<(T, bool)>) -> io::Result<T> {
        let dir = self
            .dir
            .as_ref()
            .ok_or_else(|| io::Error::other("此窗口未启用本地文稿记录"))?;
        private_root(dir, true)?;
        let lock_path = dir.join("update.lock");
        if !lock_path.try_exists()? {
            let _ = NamedTempFile::new_in(dir)?.persist_noclobber(&lock_path);
        }
        safe_file(&lock_path)?;
        let lock = fs::File::options().read(true).write(true).open(lock_path)?;
        lock.try_lock()?;
        let path = dir.join("recent.json");
        let mut history = match safe_file(&path) {
            Ok(meta) if meta.len() <= MAX => serde_json::from_slice::<History>(&fs::read(&path)?)?,
            Ok(_) => return Err(expired()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => History::default(),
            Err(e) => return Err(e),
        };
        let (result, changed) = edit(&mut history)?;
        if changed {
            let mut temp = NamedTempFile::new_in(dir)?;
            serde_json::to_writer(temp.as_file_mut(), &history)?;
            if temp.as_file().metadata()?.len() > MAX {
                return Err(expired());
            }
            temp.persist(&path).map_err(|err| err.error)?;
        }
        Ok(result)
    }

    pub fn restore(&self, reopen: bool) -> Restore {
        self.access(|h| {
            let mode = if reopen { &Launch::Both } else { &h.launch };
            if h.paused || *mode == Launch::Blank {
                return Ok((Restore::default(), false));
            }
            let first = |folder| {
                h.entries
                    .iter()
                    .find(|e| e.folder == folder && e.path.is_absolute())
                    .map(|e| e.path.clone())
            };
            let folder = match mode {
                Launch::Fixed(path) => h
                    .entries
                    .iter()
                    .find(|e| e.folder && &e.path == path && path.is_absolute())
                    .map(|e| e.path.clone()),
                _ => first(true),
            };
            let file = if *mode == Launch::Both {
                first(false)
            } else {
                None
            };
            // The most recently closed window need not contain the most
            // recently used file. Match both in one locked history snapshot.
            let resume = file
                .as_ref()
                .and_then(|path| h.closed.iter().rev().find(|t| t.path == *path).cloned());
            Ok((
                Restore {
                    file,
                    folder,
                    resume,
                },
                false,
            ))
        })
        .unwrap_or_default()
    }

    pub fn record(&self, path: &Path, folder: bool) {
        // Only a successful opt-in record can reach AppKit. Do not hold
        // the history lock across a call into the main event loop.
        let notify = self.record_local(path, folder);
        #[cfg(target_os = "macos")]
        if notify {
            use objc2::MainThreadMarker;
            use objc2_app_kit::NSDocumentController;
            use objc2_foundation::NSURL;
            if let Some(main) = MainThreadMarker::new()
                && let Some(url) = NSURL::from_file_path(path)
            {
                NSDocumentController::sharedDocumentController(main).noteNewRecentDocumentURL(&url);
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = notify;
    }

    fn record_local(&self, path: &Path, folder: bool) -> bool {
        if self.dir.is_none() || !path.is_absolute() || path.to_str().is_none() {
            return false;
        }
        // Never fail an open or save because recording its name failed.
        self.access(|history| {
            if history.paused {
                return Ok((false, false));
            }
            let notify = cfg!(target_os = "macos") && history.mac_recent && !folder;
            let entries = &mut history.entries;
            let count = history.closed.len();
            history.closed.retain(|c| c.path != path);
            let index = entries.iter().position(|e| e.path == path);
            if index == Some(0) && entries[0].folder == folder {
                return Ok((notify, count != history.closed.len()));
            }
            let pinned = folder && index.is_some_and(|i| entries[i].pinned);
            entries.retain(|e| e.path != path);
            entries.insert(
                0,
                Entry {
                    path: path.into(),
                    folder,
                    pinned,
                },
            );
            let mut regular = 0;
            entries.retain(|e| {
                if e.pinned {
                    return true;
                }
                regular += 1;
                regular <= LIMIT
            });
            history.prune_launch();
            Ok((notify, true))
        })
        .unwrap_or(false)
    }

    pub fn relocate(&self, from: &Path, to: &Path) {
        let _ = self.access(|history| {
            let mut changed = false;
            for entry in &mut history.entries {
                if let Ok(tail) = entry.path.strip_prefix(from) {
                    entry.path = if tail.as_os_str().is_empty() {
                        to.to_path_buf()
                    } else {
                        to.join(tail)
                    };
                    changed = true;
                }
            }
            let mut seen = std::collections::HashSet::new();
            if changed {
                if let Launch::Fixed(path) = &mut history.launch
                    && let Ok(tail) = path.strip_prefix(from)
                {
                    *path = if tail.as_os_str().is_empty() {
                        to.to_owned()
                    } else {
                        to.join(tail)
                    };
                }
                history.entries.retain(|e| seen.insert(e.path.clone()));
                seen.clear();
                history.closed.retain_mut(|t| {
                    if let Ok(tail) = t.path.strip_prefix(from) {
                        t.path = if tail.as_os_str().is_empty() {
                            to.to_owned()
                        } else {
                            to.join(tail)
                        };
                    }
                    seen.insert(t.path.clone())
                });
                history.prune_launch();
            }
            Ok(((), changed))
        });
    }

    pub fn target(&self, key: &str, folder: bool) -> io::Result<PathBuf> {
        let entry = self
            .shown
            .get(key)
            .filter(|e| e.folder == folder)
            .ok_or_else(expired)?;
        self.access(|h| {
            if !h.entries.contains(entry) || !entry.path.is_absolute() {
                return Err(expired());
            }
            Ok((entry.path.clone(), false))
        })
    }

    #[cfg(test)]
    pub fn update(&mut self, action: &str, key: Option<&str>) -> io::Result<Value> {
        self.update_in(action, key, None)
    }

    pub fn update_in(
        &mut self,
        action: &str,
        key: Option<&str>,
        workspace: Option<&Path>,
    ) -> io::Result<Value> {
        let chosen = key.and_then(|k| self.shown.get(k));
        let (paused, mac_recent, startup, fixed, can_reopen, mut entries) = self.access(|h| {
            match action {
                "list" => {}
                "startupBlank" => h.launch = Launch::Blank,
                "startupFolder" => h.launch = Launch::Folder,
                "startupBoth" => h.launch = Launch::Both,
                "startupFixed" => {
                    let e = chosen
                        .filter(|e| e.folder && h.entries.contains(e))
                        .ok_or_else(expired)?;
                    h.launch = Launch::Fixed(e.path.clone());
                }
                "clear" => h.entries.retain(|e| e.pinned),
                "clearAll" => h.entries.clear(),
                "pause" => h.paused = true,
                "resume" => h.paused = false,
                #[cfg(target_os = "macos")]
                "macRecentOn" if !h.paused => h.mac_recent = true,
                #[cfg(target_os = "macos")]
                "macRecentOff" => h.mac_recent = false,
                "remove" | "pin" | "unpin" => {
                    let item = chosen.ok_or_else(expired)?;
                    let at = h
                        .entries
                        .iter()
                        .position(|e| e == item)
                        .ok_or_else(expired)?;
                    if action == "remove" {
                        h.entries.remove(at);
                    } else {
                        if !item.folder {
                            return Err(expired());
                        }
                        if action == "pin"
                            && !item.pinned
                            && h.entries.iter().filter(|e| e.pinned).count() >= LIMIT
                        {
                            return Err(io::Error::other("最多固定 30 个文件夹"));
                        }
                        h.entries[at].pinned = action == "pin";
                    }
                }
                _ => return Err(expired()),
            }
            h.prune_launch();
            let (mode, fixed) = match &h.launch {
                Launch::Blank => ("startupBlank", None),
                Launch::Folder => ("startupFolder", None),
                Launch::Both => ("startupBoth", None),
                Launch::Fixed(path) => ("startupFixed", Some(path.clone())),
            };
            Ok((
                (
                    h.paused,
                    h.mac_recent,
                    mode,
                    fixed,
                    !h.paused && !h.closed.is_empty(),
                    h.entries.clone(),
                ),
                action != "list",
            ))
        })?;
        self.generation += 1;
        self.shown.clear();
        entries.sort_by_key(|e| !e.pinned);
        let parents = labels::parents(&entries);
        let rows=entries.into_iter().zip(parents).enumerate().map(|(i,(e,parent))|{
            let key=format!("h{}n{i}",self.generation);
            let name=e.path.file_name().unwrap_or(e.path.as_os_str()).to_string_lossy();
            let mut row=json!({"name":name,"parent":parent,"key":key,"folder":e.folder,"pinned":e.pinned,"startup":fixed.as_ref()==Some(&e.path)});
            if let Some(relative)=workspace.and_then(|root|labels::relative(&e.path,root)){
                row["relative"]=relative.into();
            }
            self.shown.insert(key,e);row
        }).collect::<Vec<_>>();
        let mut result = json!({"type":"recents","startup":startup,"paused":paused,"rows":rows,"canReopen":can_reopen});
        if cfg!(target_os = "macos") {
            result["macRecent"] = mac_recent.into();
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn scoped(path: &Path) -> Recent {
        Recent {
            dir: Some(path.join("History")),
            ..Recent::default()
        }
    }
    fn list(recent: &mut Recent) -> Vec<Value> {
        recent.update("list", None).unwrap()["rows"]
            .as_array()
            .unwrap()
            .clone()
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn mac_recent_requires_opt_in_and_a_current_unpaused_local_record() {
        // Observe the decision at the AppKit boundary. Never publish fixtures
        // to the logged-in user's system document history.
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("未发布的文稿 %🦀.md");
        let mut first = scoped(dir.path());
        let mut other = scoped(dir.path());
        assert!(!first.record_local(&doc, false));
        assert_eq!(first.update("list", None).unwrap()["macRecent"], false);
        assert_eq!(
            first.update("macRecentOn", None).unwrap()["macRecent"],
            true
        );
        assert!(!other.record_local(dir.path(), true));
        assert!(!other.record_local(Path::new("relative.md"), false));
        assert!(other.record_local(&doc, false));
        assert!(other.record_local(&doc, false));
        first.update("pause", None).unwrap();
        assert!(!other.record_local(&doc, false));
        assert!(other.update("macRecentOn", None).is_err());
        other.update("macRecentOff", None).unwrap();
        first.update("resume", None).unwrap();
        assert!(!first.record_local(&doc, false));
        other.update("macRecentOn", None).unwrap();
        let file = dir.path().join("History/recent.json");
        fs::write(&file, b"truncated").unwrap();
        assert!(!first.record_local(&doc, false));
        assert_eq!(fs::read(file).unwrap(), b"truncated");
    }

    #[test]
    fn resume_is_opt_in_tracks_folders_and_forgets_removed_choices() {
        let dir = tempfile::tempdir().unwrap();
        let mut h = scoped(dir.path());
        let a = dir.path().join("甲");
        let b = dir.path().join("乙");
        let file = b.join("稿.md");
        h.record(&a, true);
        h.record(&file, false);
        assert_eq!(h.restore(false), Restore::default());
        let first = list(&mut h);
        assert!(h.update("startupFixed", first[0]["key"].as_str()).is_err());
        let menu = h.update("startupFixed", first[1]["key"].as_str()).unwrap();
        assert_eq!(menu["rows"][1]["startup"], true);
        assert!(!menu.to_string().contains(dir.path().to_str().unwrap()));
        h.record(&b, true);
        assert_eq!(
            h.restore(false),
            Restore {
                folder: Some(a.clone()),
                file: None,
                resume: None,
            }
        );
        let new = dir.path().join("丙");
        h.relocate(&a, &new);
        assert_eq!(h.restore(false).folder, Some(new));
        h.update("startupBoth", None).unwrap();
        assert_eq!(
            scoped(dir.path()).restore(false),
            Restore {
                folder: Some(b.clone()),
                file: Some(file.clone()),
                resume: None,
            }
        );
        h.update("pause", None).unwrap();
        assert_eq!(h.restore(true), Restore::default());
        h.update("resume", None).unwrap();
        h.update("startupFolder", None).unwrap();
        assert_eq!(
            h.restore(false),
            Restore {
                folder: Some(b),
                file: None,
                resume: None,
            }
        );
        assert_eq!(h.restore(true).file, Some(file));
        let rows = list(&mut h);
        h.update("startupFixed", rows[0]["key"].as_str()).unwrap();
        assert_eq!(
            h.update("clearAll", None).unwrap()["startup"],
            "startupBlank"
        );
        assert_eq!(h.restore(false), Restore::default());
    }
    #[test]
    fn two_windows_never_confuse_opaque_keys_after_delete_or_reorder() {
        let dir = tempfile::tempdir().unwrap();
        let mut a = scoped(dir.path());
        let mut b = scoped(dir.path());
        let first = dir.path().join("甲/同名.md");
        a.record(&first, false);
        let old = list(&mut a);
        let key = old[0]["key"].as_str().unwrap();
        b.record(&dir.path().join("乙/同名.md"), false);
        let rows = list(&mut b);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["parent"], "乙");
        assert!(
            !json!(rows)
                .to_string()
                .contains(dir.path().to_str().unwrap())
        );
        assert_eq!(a.target(key, false).unwrap(), first);
        assert!(a.target(key, true).is_err());
        assert!(a.target(first.to_str().unwrap(), false).is_err());
        b.update("remove", rows[1]["key"].as_str()).unwrap();
        assert!(a.target(key, false).is_err());
        assert!(a.update("remove", Some(key)).is_err());
        assert_eq!(list(&mut a)[0]["parent"], "乙");
    }

    #[test]
    fn workspace_match_uses_the_known_absolute_location_without_opening_a_volume() {
        let dir = tempfile::tempdir().unwrap();
        let mut recent = scoped(dir.path());
        let root = dir.path().join("书架");
        let inner = root.join("甲/草稿/同名.md");
        let other = dir.path().join("书架2/乙/草稿/同名.md");
        let unrelated = dir.path().join("无关/其他/另一份.md");
        for path in [&inner, &other, &unrelated] {
            recent.record(path, false)
        }
        let response = recent.update_in("list", None, Some(&root)).unwrap();
        let rows = response["rows"].as_array().unwrap();
        assert_eq!(rows[0]["parent"], "其他");
        assert_eq!(rows[1]["parent"], "乙/草稿");
        assert_eq!(rows[2]["parent"], "甲/草稿");
        assert!(rows[0].get("relative").is_none());
        assert!(rows[1].get("relative").is_none());
        assert_eq!(rows[2]["relative"], "甲/草稿/同名.md");
        assert_eq!(
            recent
                .target(rows[2]["key"].as_str().unwrap(), false)
                .unwrap(),
            inner
        );
        assert!(!response.to_string().contains(dir.path().to_str().unwrap()));
        assert!(!root.exists());
        assert!(
            list(&mut recent)
                .iter()
                .all(|row| row.get("relative").is_none())
        );
    }
    #[test]
    fn preserve_pins_through_capacity_pause_and_clear() {
        let dir = tempfile::tempdir().unwrap();
        let mut h = scoped(dir.path());
        h.record(dir.path(), true);
        let row = list(&mut h).pop().unwrap();
        h.update("pin", row["key"].as_str()).unwrap();
        for i in 0..35 {
            h.record(&dir.path().join(format!("{i}.md")), false);
        }
        h.record(&dir.path().join("32.md"), false);
        let rows = list(&mut h);
        assert_eq!(rows.len(), LIMIT + 1);
        assert_eq!(rows[0]["pinned"], true);
        assert_eq!(rows[1]["name"], "32.md");
        h.update("pause", None).unwrap();
        h.record(&dir.path().join("隐私.md"), false);
        assert_eq!(list(&mut h)[1]["name"], "32.md");
        h.update("clear", None).unwrap();
        let mut b = scoped(dir.path());
        assert_eq!(list(&mut b).len(), 1);
        b.update("clearAll", None).unwrap();
        assert!(list(&mut h).is_empty());
        b.update("resume", None).unwrap();
        h.record(&dir.path().join("ok.md"), false);
        assert_eq!(list(&mut b)[0]["name"], "ok.md");
    }
}
