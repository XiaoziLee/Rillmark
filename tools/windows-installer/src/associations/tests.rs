use super::*;
use std::collections::BTreeMap;

const EXE: &str = r"C:\用户 甲\Programs\Rillmark\Rillmark.exe";
const TAG: &str = "0123456789abcdef0123456789abcdef";
fn markdown(machine: bool) -> Options {
    Options {
        machine,
        open_with: true,
        new_markdown: true,
        ..Default::default()
    }
}
fn folder(machine: bool) -> Options {
    Options {
        machine,
        folder_menu: true,
        ..Default::default()
    }
}
type Store = BTreeMap<(bool, String), BTreeMap<String, String>>;

#[derive(Default)]
struct Memory {
    keys: Store,
    fail_at: Option<usize>,
    writes: usize,
}
impl Memory {
    fn set(&mut self, machine: bool, key: &str, name: &str, text: &str) {
        self.keys
            .entry((machine, key.to_owned()))
            .or_default()
            .insert(name.to_owned(), text.to_owned());
    }
    fn read(&self, machine: bool, key: &str, name: &str) -> Option<&str> {
        self.keys
            .get(&(machine, key.to_owned()))?
            .get(name)
            .map(String::as_str)
    }
    fn populated(&self) -> Store {
        self.keys
            .iter()
            .filter(|(_, values)| !values.is_empty())
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()
    }
}
impl Registry for Memory {
    fn exists(&self, machine: bool, key: &str) -> io::Result<bool> {
        Ok(self.keys.contains_key(&(machine, key.to_owned())))
    }
    fn matches(&self, machine: bool, v: &Value) -> io::Result<Option<bool>> {
        Ok(self.read(machine, &v.key, &v.name).map(|s| s == v.text))
    }
    fn add(&mut self, machine: bool, v: &Value, fresh: bool) -> io::Result<()> {
        self.writes += 1;
        if self.fail_at == Some(self.writes)
            || fresh && self.exists(machine, &v.key)?
            || self.matches(machine, v)?.is_some()
        {
            return Err(io::Error::other("conflict"));
        }
        self.set(machine, &v.key, &v.name, &v.text);
        Ok(())
    }
    fn remove_exact(&mut self, machine: bool, v: &Value) -> io::Result<()> {
        if self.matches(machine, v)? == Some(true) {
            self.keys
                .get_mut(&(machine, v.key.clone()))
                .unwrap()
                .remove(&v.name);
        }
        Ok(())
    }
    fn remove_empty(&mut self, machine: bool, key: &str) -> io::Result<()> {
        let path = (machine, key.to_owned());
        if self.keys.get(&path).is_some_and(|v| v.is_empty()) {
            self.keys.remove(&path);
        }
        Ok(())
    }
}

#[test]
fn both_scopes_only_add_candidates_and_blank_markdown() {
    for machine in [false, true] {
        let mut db = Memory::default();
        db.set(machine, ".md", "", "Other.Default");
        db.set(machine, r".md\OpenWithProgids", "Other.Editor", "");
        let before = db.keys.clone();
        assert!(
            !register(
                &mut db,
                &Options {
                    machine,
                    ..Default::default()
                },
                EXE,
                TAG
            )
            .unwrap()
        );
        assert_eq!(db.keys, before);
        assert!(!register(&mut db, &markdown(machine), EXE, TAG).unwrap());
        assert!(!db.exists(machine, FOLDER).unwrap());
        let id = if machine {
            "Rillmark.Machine.Markdown"
        } else {
            "Rillmark.User.Markdown"
        };
        assert_eq!(
            db.read(machine, &format!(r"{id}\shell\open\command"), ""),
            Some(r#""C:\用户 甲\Programs\Rillmark\Rillmark.exe" "%1""#)
        );
        assert_eq!(db.read(machine, ".md", ""), Some("Other.Default"));
        assert_eq!(
            db.read(machine, id, "AppUserModelID"),
            Some(crate::identity::app_id(machine))
        );
        for ext in MARKDOWN {
            assert_eq!(
                db.read(machine, &format!(r".{ext}\OpenWithProgids"), id),
                Some("")
            );
        }
        assert_eq!(db.read(machine, NEW, "NullFile"), Some(""));
        assert!(
            db.keys
                .keys()
                .all(|(h, k)| *h == machine && !k.contains("UserChoice") && !k.starts_with(".txt"))
        );
        unregister(&mut db, machine, EXE, TAG).unwrap();
        assert_eq!(db.populated(), before);
        assert!(!db.exists(machine, NEW).unwrap());
    }
}

#[test]
fn existing_template_or_open_with_value_survives_either_scope() {
    for hive in [false, true] {
        let mut db = Memory::default();
        db.set(hive, NEW, "FileName", "User-template.md");
        db.set(hive, r".md\OpenWithProgids", "Rillmark.User.Markdown", "");
        let before = db.keys.clone();
        assert!(register(&mut db, &markdown(false), EXE, TAG).unwrap());
        assert_eq!(db.keys, before);
        assert!(register(&mut db, &markdown(true), EXE, TAG).unwrap());
        assert!(db.exists(true, "Rillmark.Machine.Markdown").unwrap());
        assert!(!db.exists(!hive, NEW).unwrap());
        unregister(&mut db, true, EXE, TAG).unwrap();
        assert_eq!(db.populated(), before);
    }
}

#[test]
fn modified_entries_stale_installations_and_other_scope_survive() {
    let mut db = Memory::default();
    register(&mut db, &markdown(false), EXE, TAG).unwrap();
    let installed = db.keys.clone();
    unregister(&mut db, true, EXE, TAG).unwrap();
    unregister(&mut db, false, "Other.exe", TAG).unwrap();
    unregister(&mut db, false, EXE, "new-token").unwrap();
    assert_eq!(db.keys, installed);
    let command = r"Rillmark.User.Markdown\shell\open\command";
    db.set(false, command, "", "Alternative.exe");
    db.set(false, NEW, "NullFile", "user modified");
    let altered = db.keys.clone();
    unregister(&mut db, false, EXE, TAG).unwrap();
    assert_eq!(db.keys, altered);
    db.keys = installed;
    db.set(
        false,
        r".md\OpenWithProgids",
        "Rillmark.User.Markdown",
        "changed",
    );
    db.set(false, NEW, "UserData", "keep");
    unregister(&mut db, false, EXE, TAG).unwrap();
    assert_eq!(
        db.read(false, r".md\OpenWithProgids", "Rillmark.User.Markdown"),
        Some("changed")
    );
    assert_eq!(db.read(false, NEW, "UserData"), Some("keep"));
    assert_eq!(db.read(false, NEW, "NullFile"), None);
}

#[test]
fn every_failed_write_rolls_back_only_this_attempt() {
    let total = Group::open(false, EXE, TAG).values.len()
        + Group::new_markdown(EXE, TAG).values.len()
        + Group::folder(EXE, TAG).values.len();
    for index in 1..=total {
        let mut db = Memory {
            fail_at: Some(index),
            ..Default::default()
        };
        db.set(false, ".md", "", "Default.Editor");
        db.set(false, r".md\OpenWithProgids", "Before", "");
        let before = db.keys.clone();
        let flags = Options {
            folder_menu: true,
            ..markdown(false)
        };
        assert!(register(&mut db, &flags, EXE, TAG).is_err());
        assert_eq!(db.populated(), before, "write {index}");
        assert!(!db.exists(false, NEW).unwrap());
        assert!(!db.exists(false, "Rillmark.User.Markdown").unwrap());
        assert!(!db.exists(false, FOLDER).unwrap());
    }
}

#[test]
fn optional_folder_menu_is_a_literal_single_selection_and_does_not_change_defaults() {
    for machine in [false, true] {
        let mut db = Memory::default();
        db.set(machine, r"Directory\shell", "", "open");
        db.set(machine, r"Directory\shell\AnotherApp\command", "", "other");
        db.set(machine, ".md", "", "Other.Default");
        let before = db.keys.clone();
        assert!(!register(&mut db, &folder(machine), EXE, TAG).unwrap());
        assert_eq!(db.read(machine, FOLDER, ""), Some("用 Rillmark 打开文件夹"));
        assert_eq!(db.read(machine, FOLDER, "MultiSelectModel"), Some("Single"));
        assert_eq!(db.read(machine, FOLDER, "NeverDefault"), Some(""));
        assert_eq!(
            db.read(machine, &format!(r"{FOLDER}\command"), ""),
            Some(r#""C:\用户 甲\Programs\Rillmark\Rillmark.exe" -- "%1""#)
        );
        assert_eq!(db.read(machine, r"Directory\shell", ""), Some("open"));
        assert_eq!(db.read(machine, ".md", ""), Some("Other.Default"));
        assert_eq!(db.keys.len(), before.len() + 2);
        unregister(&mut db, machine, EXE, TAG).unwrap();
        assert_eq!(db.keys, before);
    }
}

#[test]
fn folder_menu_skips_conflicts_and_preserves_modified_commands_and_foreign_scopes() {
    for machine in [false, true] {
        let mut db = Memory::default();
        db.set(machine, FOLDER, "", "Owned by someone else");
        let before = db.keys.clone();
        assert!(register(&mut db, &folder(machine), EXE, TAG).unwrap());
        assert!(register(&mut db, &folder(!machine), EXE, TAG).unwrap());
        unregister(&mut db, machine, EXE, TAG).unwrap();
        assert_eq!(db.keys, before);

        let mut db = Memory::default();
        assert!(!register(&mut db, &folder(machine), EXE, TAG).unwrap());
        let installed = db.keys.clone();
        assert!(register(&mut db, &folder(!machine), EXE, "alternate").unwrap());
        unregister(&mut db, !machine, EXE, TAG).unwrap();
        unregister(&mut db, machine, EXE, "another").unwrap();
        unregister(&mut db, machine, "Other.exe", TAG).unwrap();
        assert_eq!(db.keys, installed);
        db.set(machine, &format!(r"{FOLDER}\command"), "", "updated");
        let edited = db.keys.clone();
        unregister(&mut db, machine, EXE, TAG).unwrap();
        assert_eq!(db.keys, edited);

        db.keys = installed;
        db.set(machine, FOLDER, "OtherValue", "preserve");
        unregister(&mut db, machine, EXE, TAG).unwrap();
        assert_eq!(db.read(machine, FOLDER, "OtherValue"), Some("preserve"));
        assert_eq!(db.read(machine, FOLDER, OWNER), None);
    }
}
