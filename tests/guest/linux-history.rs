//! Two actions before and after saving the reverted revision. Check
//! the old on-disk generation after every shortcut, before sending Save.
pub fn enabled(version: &str) -> bool {
    let parts = version
        .trim()
        .split('.')
        .map(str::parse::<u32>)
        .collect::<Result<Vec<_>, _>>()
        .expect("Ubuntu release version");
    let [major, minor, patch]: [u32; 3] = parts.try_into().expect("three-part version");
    (major, minor, patch) >= (0, 19, 0)
}

pub fn replay(
    original: &str,
    edited: &str,
    mut key: impl FnMut(char, &str),
    mut save: impl FnMut(&str),
) {
    for (shortcut, disk, goal) in [('z', edited, original), ('y', original, edited)] {
        key(shortcut, disk);
        key(shortcut, disk);
        save(goal);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    #[test]
    fn only_packages_that_preserve_both_stacks() {
        assert!(!enabled("0.18.1"));
        assert!(!enabled("0.9.99"));
        assert!(enabled("0.19.0\n"));
        assert!(enabled("1.0.0"));
    }
    #[test]
    fn neither_shortcut_modifies_the_saved_generation() {
        let states = ["x俄e\u{0301}\r\n尾", "x俄\r\n尾", "x俄q\r\n尾"];
        let cursor = std::cell::Cell::new(2usize);
        let disk = RefCell::new(states[2].to_owned());
        let mut writes = Vec::new();
        replay(
            states[0],
            states[2],
            |key, expected| {
                assert_eq!(*disk.borrow(), expected);
                cursor.set(match key {
                    'z' => cursor.get() - 1,
                    'y' => cursor.get() + 1,
                    _ => panic!("unexpected shortcut"),
                });
            },
            |expected| {
                assert_eq!(states[cursor.get()], expected);
                *disk.borrow_mut() = expected.to_owned();
                writes.push(cursor.get());
            },
        );
        assert_eq!(writes, [0, 2]);
        assert_eq!(*disk.borrow(), states[2]);
    }
}
