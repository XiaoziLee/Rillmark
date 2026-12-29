//! Poll one authorized directory at a time. An unchanged directory usually
//! needs one metadata check, not another full listing or any document reads.
use super::{Items, Location, Workspace, denied};
use serde_json::{Value, json};
use std::{collections::HashMap, fs, io, path::Path, time::UNIX_EPOCH};

#[derive(Debug, serde::Deserialize)]
pub struct Watch {
    pub id: u64,
    key: String,
    stamp: Option<String>,
}

#[derive(Debug)]
pub struct Probe {
    request: Watch,
    node: Location,
    revision: (u64, u64, u64),
}

#[derive(Debug)]
pub struct Outcome {
    probe: Probe,
    result: io::Result<Option<Items>>,
}

pub(super) fn stamp(path: &Path) -> Option<String> {
    let modified = fs::symlink_metadata(path).ok()?.modified().ok()?;
    Some(
        modified
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_nanos()
            .to_string(),
    )
}

impl Probe {
    pub fn execute(self) -> Outcome {
        let result = self.node.checked().and_then(|path| {
            if self.request.stamp.is_some() && self.request.stamp == stamp(&path) {
                return Ok(None);
            }
            Items::scan(&self.node).map(Some)
        });
        Outcome {
            probe: self,
            result,
        }
    }
}

// Use a distinct envelope even for errors. An ordinary folderError could
// dismiss the file-opening dialog or settle an unrelated foreground request.
pub fn failure(id: u64) -> Value {
    json!({"type":"folder","watch":id,"failed":true})
}

impl Workspace {
    fn revision(&self) -> (u64, u64, u64) {
        (self.generation, self.sequence, self.file_request)
    }
    pub fn watch(&mut self, request: Watch) -> io::Result<Probe> {
        if self.watching.is_some() || !self.latest.is_empty() {
            return Err(denied());
        }
        let node = self
            .by_key
            .get(&request.key)
            .filter(|node| node.folder)
            .ok_or_else(denied)?
            .clone();
        self.watching = Some(request.id);
        Ok(Probe {
            request,
            node,
            revision: self.revision(),
        })
    }
    pub fn watch_failed(&mut self, id: u64) -> Value {
        if self.watching == Some(id) {
            self.watching = None;
        }
        failure(id)
    }
    pub fn finish_watch(&mut self, update: Outcome) -> Value {
        let Probe {
            request,
            node,
            revision,
        } = update.probe;
        let Watch { id, key, .. } = request;
        let stale = || json!({"type":"folder","watch":id,"stale":true});
        if self.generation != revision.0 || self.watching != Some(id) {
            return stale();
        }
        self.watching = None;
        if revision != self.revision() {
            return stale();
        }
        let items = match update.result {
            Err(_) => return failure(id),
            Ok(None) => return json!({"type":"folder","watch":id,"key":key,"unchanged":true}),
            Ok(Some(items)) => items,
        };
        self.prune(&node, &items);
        let mut reply = self.describe(node, items);
        reply["watch"] = id.into();
        reply
    }
    // Bound the registry under churn and revoke descendants of missing
    // folders. Surviving entries keep their opaque keys even when sorted.
    fn prune(&mut self, node: &Location, items: &Items) {
        let known: HashMap<_, _> = items
            .entries
            .iter()
            .map(|item| (item.name.as_str(), item.folder))
            .collect();
        self.by_rel.retain(|path, key| {
            let Ok(relative) = path.strip_prefix(&node.rel) else {
                return true;
            };
            let mut parts = relative.iter();
            let Some(first) = parts.next().and_then(|s| s.to_str()) else {
                return true;
            };
            let folder = parts.next().is_some() || self.by_key.get(key).is_some_and(|n| n.folder);
            let keep = known.get(first) == Some(&folder);
            if !keep {
                self.by_key.remove(key);
            }
            keep
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn watch(folder: &Value, id: u64) -> Watch {
        Watch {
            id,
            key: folder["key"].as_str().unwrap().into(),
            stamp: None,
        }
    }
    fn list(ws: &mut Workspace, path: &Path) -> Value {
        let listing = ws.choose(path.into()).execute();
        ws.accept(listing).unwrap()
    }
    #[test]
    fn changes_keep_survivors_revoke_deleted_subtrees_and_never_reuse_keys() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir(root.join("一")).unwrap();
        fs::write(root.join("一/a.md"), "text").unwrap();
        fs::write(root.join("a.md"), "first").unwrap();
        let mut ws = Workspace::default();
        let before = list(&mut ws, root);
        let mut request = watch(&before, 1);
        request.stamp = before["stamp"].as_str().map(String::from);
        let job = ws.watch(request).unwrap();
        assert!(ws.watch(watch(&before, 2)).is_err());
        let reply = ws.finish_watch(job.execute());
        if before["stamp"].is_string() {
            assert_eq!(reply["unchanged"], true);
            assert!(reply.get("entries").is_none());
        }
        let folder = &before["entries"][0];
        let file = &before["entries"][1];
        let probe = ws.watch(watch(folder, 3)).unwrap().execute();
        let child = ws.finish_watch(probe);
        let old = child["entries"][0]["key"].as_str().unwrap();
        assert_ne!(file["key"], old);
        fs::rename(root.join("一"), root.join("二")).unwrap();
        fs::write(root.join("new.md"), "new").unwrap();
        let probe = ws.watch(watch(&before, 4)).unwrap().execute();
        let after = ws.finish_watch(probe);
        assert_eq!(after["entries"][1]["key"], file["key"]);
        assert_ne!(after["entries"][0]["key"], folder["key"]);
        assert_eq!(after["entries"][2]["name"], "new.md");
        assert!(ws.for_window(old).is_err());
        assert!(ws.watch(watch(folder, 5)).is_err());
        assert_eq!(ws.by_key.len(), 4);
        assert_eq!(ws.by_key.len(), ws.by_rel.len());
    }
    #[test]
    fn neither_old_root_nor_late_refresh_displaces_a_foreground_request() {
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let mut ws = Workspace::default();
        let a = list(&mut ws, first.path());
        let old = ws.watch(watch(&a, 1)).unwrap().execute();
        let root = list(&mut ws, second.path());
        let newer = ws.watch(watch(&root, 2)).unwrap().execute();
        assert_eq!(ws.finish_watch(old)["stale"], true);
        assert_eq!(ws.watching, Some(2));
        let manual = ws.list(root["key"].as_str().unwrap().into()).unwrap();
        assert_eq!(ws.finish_watch(newer)["stale"], true);
        assert!(ws.accept(manual.execute()).is_some());
        let job = ws.watch(watch(&root, 3)).unwrap();
        drop(job);
        assert_eq!(ws.watch_failed(3), failure(3));
        assert!(ws.watch(watch(&root, 4)).is_ok());
    }
    #[test]
    fn failed_polls_are_isolated_and_do_not_authorize_paths() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("child")).unwrap();
        let mut ws = Workspace::default();
        let root = list(&mut ws, dir.path());
        for key in ["../child", "child", "/tmp"] {
            assert!(
                ws.watch(Watch {
                    key: key.into(),
                    ..watch(&root, 1)
                })
                .is_err()
            );
        }
        let child = &root["entries"][0];
        let mut request = watch(child, 2);
        request.stamp = stamp(&dir.path().join("child"));
        let job = ws.watch(request).unwrap();
        fs::remove_dir(dir.path().join("child")).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.path(), dir.path().join("child")).unwrap();
        assert_eq!(ws.finish_watch(job.execute()), failure(2));
    }
}
