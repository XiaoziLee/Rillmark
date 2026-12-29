//! Bound to the private, existing recent list. Never store discarded contents.
use super::{Deserialize, History, Path, PathBuf, Recent, Serialize, expired, io};
use crate::document::{Document, PAGE};
use serde_json::{Value, json};

#[derive(Serialize, Deserialize, Copy, Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Point {
    page: u64,
    offset: u32,
}

#[derive(Serialize, Deserialize, Copy, Clone, Debug, PartialEq)]
pub(crate) struct Position {
    start: Point,
    end: Point,
    backward: bool,
    raw: bool,
    large: bool,
    #[serde(
        default,
        rename = "readOnly",
        skip_serializing_if = "std::ops::Not::not"
    )]
    read_only: bool,
}

impl Position {
    pub fn valid(&self, doc: &Document) -> bool {
        if self.large != doc.is_paged() || self.start > self.end {
            return false;
        }
        // UTF-16 positions cannot exceed UTF-8 byte lengths. A nominal
        // page boundary may expand for a split CRLF or UTF-8 code point.
        let (pages, bound) = if self.large {
            (doc.size().div_ceil(PAGE), PAGE + 4)
        } else {
            (1, doc.size())
        };
        self.end.page < pages
            && self.end.page - self.start.page < 66
            && u64::from(self.start.offset.max(self.end.offset)) <= bound
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub(crate) struct Bookmark {
    revision: String,
    position: Position,
}

impl Bookmark {
    pub fn capture(doc: &Document, position: Position) -> Option<Self> {
        if !position.valid(doc) {
            return None;
        }
        Some(Self {
            revision: doc.position_revision()?,
            position,
        })
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub(crate) struct Ticket {
    pub path: PathBuf,
    serial: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    bookmark: Option<Bookmark>,
}

impl Ticket {
    pub fn opened(&self, doc: &Document) -> io::Result<Value> {
        let Some(bookmark) = &self.bookmark else {
            return doc.opened(0);
        };
        let pos = bookmark.position;
        if !pos.valid(doc) || doc.position_revision().as_ref() != Some(&bookmark.revision) {
            let mut msg = doc.opened(0)?;
            msg["positionStale"] = true.into();
            if pos.read_only {
                msg["reopenReadOnly"] = true.into();
            }
            return Ok(msg);
        }
        // Even for a selection across many pages, begin at its focus and
        // let the normal bounded selection reader fetch the rest on demand.
        let focus = if pos.backward { pos.start } else { pos.end };
        let mut msg = doc.opened(focus.page * PAGE)?;
        msg["position"] = json!(pos);
        Ok(msg)
    }
}

impl History {
    fn candidate(&self, current: Option<&Path>) -> Option<&Ticket> {
        if self.paused {
            return None;
        }
        self.closed.iter().rev().find(|t| {
            t.path.is_absolute()
                && Some(t.path.as_path()) != current
                && self.entries.iter().any(|e| !e.folder && e.path == t.path)
        })
    }
}

impl Recent {
    pub fn remember_close(&self, path: &Path, bookmark: Option<Bookmark>) {
        let _ = self.access(|h| {
            if h.paused || !h.entries.iter().any(|e| !e.folder && e.path == path) {
                return Ok(((), false));
            }
            h.serial = h.serial.checked_add(1).ok_or_else(expired)?;
            h.closed.retain(|c| c.path != path);
            h.closed.push(Ticket {
                path: path.into(),
                serial: h.serial,
                bookmark,
            });
            Ok(((), true))
        });
    }

    pub fn closed(&self, current: Option<&Path>) -> io::Result<Ticket> {
        self.access(|h| {
            let ticket = h.candidate(current).ok_or_else(|| {
                io::Error::other(if h.paused {
                    "最近使用记录已暂停"
                } else {
                    "没有可重新打开的已保存文稿"
                })
            })?;
            Ok((ticket.clone(), false))
        })
    }

    // Only after a successful read and confirmation. A different window may
    // have reopened, renamed or removed this file in the meantime.
    pub fn take_closed(&self, ticket: &Ticket, current: Option<&Path>) -> io::Result<()> {
        self.access(|h| {
            let t = h.candidate(current).ok_or_else(expired)?;
            if t.serial != ticket.serial || t.path != ticket.path {
                return Err(expired());
            }
            let index = h
                .entries
                .iter()
                .position(|e| !e.folder && e.path == ticket.path)
                .ok_or_else(expired)?;
            let entry = h.entries.remove(index);
            h.entries.insert(0, entry);
            h.closed.retain(|t| t.path != ticket.path);
            Ok(((), true))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn closed_history_tracks_removal_pause_rename_and_other_windows() {
        let dir = tempfile::tempdir().unwrap();
        let mut a = Recent::at(dir.path());
        let b = Recent::at(dir.path());
        let old = dir.path().join("旧");
        let file = old.join("草.md");
        a.remember_close(&file, None);
        assert!(a.closed(None).is_err());
        a.record(&file, false);
        a.remember_close(&file, None);
        let first = a.closed(None).unwrap();
        assert!(a.closed(Some(&file)).is_err());
        b.remember_close(&file, None);
        assert!(a.take_closed(&first, None).is_err());
        a.update("pause", None).unwrap();
        assert!(b.closed(None).is_err());
        a.update("resume", None).unwrap();
        let new = dir.path().join("新");
        b.relocate(&old, &new);
        let moved = a.closed(None).unwrap();
        assert_eq!(moved.path, new.join("草.md"));
        let list = a.update("list", None).unwrap();
        assert_eq!(list["canReopen"], true);
        assert!(!list.to_string().contains(dir.path().to_str().unwrap()));
        a.update("remove", list["rows"][0]["key"].as_str()).unwrap();
        assert!(b.take_closed(&moved, None).is_err());
        b.record(&moved.path, false);
        assert!(a.closed(None).is_err());
        b.remember_close(&moved.path, None);
        b.record(&moved.path, false);
        assert!(a.closed(None).is_err());
        b.remember_close(&moved.path, None);
        a.update("clear", None).unwrap();
        assert!(b.closed(None).is_err());
    }
}
