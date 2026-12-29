//! Derive display-only labels from stored paths, without probing individual
//! files. Only the active workspace may contribute a relative identity.
use super::Entry;
use std::{
    collections::HashMap,
    path::{Component, Path},
};

pub(super) fn relative(path: &Path, root: &Path) -> Option<String> {
    let mut parts = Vec::new();
    for component in path.strip_prefix(root).ok()?.components() {
        let Component::Normal(name) = component else {
            return None;
        };
        let part = name.to_str()?;
        if part.contains(['\\', ':']) || part.chars().any(char::is_control) {
            return None;
        }
        parts.push(part);
    }
    Some(parts.join("/"))
}

pub(super) fn parents(entries: &[Entry]) -> Vec<String> {
    // Disclose extra directory names only for collisions. Limit the suffix
    // and use a display ordinal for identical trailing paths on other volumes.
    let paths: Vec<_> = entries
        .iter()
        .map(|entry| {
            entry
                .path
                .ancestors()
                .skip(1)
                .filter_map(Path::file_name)
                .take(3)
                .map(|s| s.to_string_lossy())
                .collect::<Vec<_>>()
        })
        .collect();
    let mut result = vec![String::new(); entries.len()];
    let mut unresolved = (0..entries.len()).collect::<Vec<_>>();
    for depth in 1..=3 {
        let mut collisions = HashMap::new();
        for i in unresolved.drain(..) {
            let labels = &paths[i];
            let label = labels
                .iter()
                .take(depth)
                .rev()
                .map(|s| s.as_ref())
                .collect::<Vec<_>>()
                .join("/");
            collisions
                .entry((entries[i].path.file_name(), label))
                .or_insert_with(Vec::new)
                .push(i);
        }
        for ((_, label), indices) in collisions {
            if indices.len() == 1 {
                result[indices[0]] = label;
            } else if depth == 3 {
                for (n, i) in indices.into_iter().enumerate() {
                    result[i] = format!("{label} · {}", n + 1);
                }
            } else {
                unresolved.extend(indices)
            }
        }
        if unresolved.is_empty() {
            break;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn indistinguishable_trailing_paths_do_not_expose_volume_roots() {
        let entries = ["私人一号", "私人二号"].map(|ancestor| Entry {
            path: Path::new(ancestor).join("藏书/随记/草稿/内容.md"),
            folder: false,
            pinned: false,
        });
        let labels = parents(&entries);
        assert_eq!(labels, ["藏书/随记/草稿 · 1", "藏书/随记/草稿 · 2"]);
        for path in ["藏书/../外部.md", "藏书/不合法\n.md", "藏书二/其他.md"] {
            assert!(relative(Path::new(path), Path::new("藏书")).is_none());
        }
        assert_eq!(
            relative(&entries[0].path, Path::new("私人一号/藏书")).as_deref(),
            Some("随记/草稿/内容.md")
        );
    }
}
