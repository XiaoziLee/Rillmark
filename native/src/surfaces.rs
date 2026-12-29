//! Give each editor a lifetime distinct from its Tao window handle, file
//! name and session-local document numbers. Bind callbacks at creation time.
use std::{
    error::Error,
    num::NonZeroU64,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Id(NonZeroU64);

impl Id {
    pub fn key(self) -> String {
        format!("w{}", self.0)
    }
}

#[derive(Clone, Default)]
pub struct Focus(Arc<AtomicU64>);

impl Focus {
    /// Snapshot the target at menu invocation, before queuing the command.
    pub fn current(&self) -> Option<Id> {
        NonZeroU64::new(self.0.load(Ordering::Acquire)).map(Id)
    }
}

struct Editor<K, T> {
    key: K,
    id: Id,
    value: T,
}

pub struct Routes<K, T> {
    serial: u64,
    focus: Focus,
    // Few live OS windows, ordered least to most recently active.
    editors: Vec<Editor<K, T>>,
}

impl<K: Eq, T> Routes<K, T> {
    pub fn new() -> Self {
        Self {
            serial: 0,
            focus: Focus::default(),
            editors: Vec::new(),
        }
    }

    pub fn focus(&self) -> Focus {
        self.focus.clone()
    }

    fn publish(&self) {
        let id = self.editors.last().map_or(0, |x| x.id.0.get());
        self.focus.0.store(id, Ordering::Release);
    }

    pub fn add(
        &mut self,
        build: impl FnOnce(Id) -> Result<(K, T), Box<dyn Error>>,
    ) -> Result<Id, Box<dyn Error>> {
        // Even a failed WebView creation can leave a queued callback.
        let next = self
            .serial
            .checked_add(1)
            .and_then(NonZeroU64::new)
            .ok_or("窗口编号已用尽")?;
        self.serial = next.get();
        let id = Id(next);
        let (key, value) = build(id)?;
        if self.owner(&key).is_some() {
            return Err("系统窗口已登记".into());
        }
        self.editors.push(Editor { key, id, value });
        self.publish();
        Ok(id)
    }

    pub fn owner(&self, key: &K) -> Option<Id> {
        self.editors.iter().find(|x| &x.key == key).map(|x| x.id)
    }

    pub fn activate(&mut self, key: &K) -> Option<Id> {
        let index = self.editors.iter().position(|x| &x.key == key)?;
        let id = self.editors[index].id;
        self.editors[index..].rotate_left(1);
        self.publish();
        Some(id)
    }

    pub fn get_mut(&mut self, id: Id) -> Option<&mut T> {
        self.editors
            .iter_mut()
            .find(|x| x.id == id)
            .map(|x| &mut x.value)
    }

    pub fn active_first(&self) -> impl Iterator<Item = (Id, &T)> {
        self.editors.iter().rev().map(|e| (e.id, &e.value))
    }

    pub fn remove(&mut self, id: Id) -> Option<T> {
        let index = self.editors.iter().position(|x| x.id == id)?;
        let item = self.editors.remove(index);
        self.publish();
        Some(item.value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_document_numbers_titles_and_delayed_focus_events_are_independent() {
        let mut routes = Routes::new();
        let menu = routes.focus();
        assert_eq!(menu.current(), None);
        let open = |key| move |_| Ok((key, ("同名.md", 1, String::new())));
        let a = routes.add(open(1)).unwrap();
        let b = routes.add(open(2)).unwrap();
        let queued = menu.current().unwrap();
        assert_eq!(routes.activate(&1), Some(a));
        assert_eq!(menu.current(), Some(a));
        routes.get_mut(queued).unwrap().2.push_str("来自乙");
        assert_eq!(routes.owner(&2), Some(b));
        assert_eq!(routes.get_mut(a).unwrap().2, "");
        assert_eq!(routes.get_mut(b).unwrap().2, "来自乙");
        assert_eq!(routes.activate(&9), None);
        assert_eq!(menu.current(), Some(a));
        routes.remove(a).unwrap();
        assert_eq!(menu.current(), Some(b));
    }

    #[test]
    fn failed_windows_reused_handles_and_late_worker_replies_cannot_cross_over() {
        let mut routes = Routes::new();
        let focus = routes.focus();
        let a = routes.add(|_| Ok((4, 1))).unwrap();
        let mut failed = None;
        assert!(
            routes
                .add(|id| {
                    failed = Some(id);
                    Err("view unavailable".into())
                })
                .is_err()
        );
        assert!(routes.add(|_| Ok((4, 2))).is_err());
        assert_eq!(focus.current(), Some(a));
        assert_eq!(routes.remove(a), Some(1));
        assert_eq!(focus.current(), None);
        let b = routes.add(|_| Ok((4, 3))).unwrap();
        assert_eq!(routes.owner(&4), Some(b));
        for old in [a, failed.unwrap()] {
            assert_eq!(routes.get_mut(old), None);
            assert_eq!(routes.remove(old), None);
        }
        assert_eq!(routes.get_mut(b), Some(&mut 3));
        routes.serial = u64::MAX;
        assert!(
            routes
                .add(|_| panic!("must never recycle an identifier"))
                .is_err()
        );
        assert_eq!(focus.current(), Some(b));
    }
}
