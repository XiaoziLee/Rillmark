//! Add candidate handlers without choosing an editor on the user's behalf.
//! All paths below are relative to Software\Classes in one explicit hive.
use crate::install::Options;
use std::io;

const NEW: &str = r".md\ShellNew";
const FOLDER: &str = r"Directory\shell\Rillmark.OpenFolder";
const OWNER: &str = "RillmarkInstaller";
const MARKDOWN: &[&str] = &["md", "markdown", "mdown", "mkd", "mdwn", "mkdn", "mkdown"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Value {
    pub key: String,
    pub name: String,
    pub text: String,
}

impl Value {
    fn new(key: &str, name: &str, text: &str) -> Self {
        Self {
            key: key.to_owned(),
            name: name.to_owned(),
            text: text.to_owned(),
        }
    }
}

pub trait Registry {
    fn exists(&self, machine: bool, key: &str) -> io::Result<bool>;
    /// None means absent, Some(true) means exactly the requested REG_SZ.
    fn matches(&self, machine: bool, value: &Value) -> io::Result<Option<bool>>;
    fn add(&mut self, machine: bool, value: &Value, fresh_key: bool) -> io::Result<()>;
    fn remove_exact(&mut self, machine: bool, value: &Value) -> io::Result<()>;
    fn remove_empty(&mut self, machine: bool, key: &str) -> io::Result<()>;
}

struct Group {
    values: Vec<Value>,
    // Leaf first. Shared extension and OpenWithProgids keys are never deleted.
    private_keys: Vec<String>,
}

impl Group {
    fn open(machine: bool, exe: &str, token: &str) -> Self {
        let scope = if machine { "Machine" } else { "User" };
        let id = format!("Rillmark.{scope}.Markdown");
        let command = format!(r"{id}\shell\open\command");
        let icon = format!(r"{id}\DefaultIcon");
        let mut values = vec![
            Value::new(&id, OWNER, &format!("{exe}|{token}")),
            Value::new(&command, "", &format!(r#""{exe}" "%1""#)),
            Value::new(&id, "AppUserModelID", crate::identity::app_id(machine)),
            Value::new(&id, "", "Markdown 文档"),
            Value::new(&icon, "", &format!(r#""{exe}",0"#)),
        ];
        for ext in MARKDOWN {
            values.push(Value::new(&format!(r".{ext}\OpenWithProgids"), &id, ""));
        }
        Self {
            values,
            private_keys: vec![
                command,
                format!(r"{id}\shell\open"),
                format!(r"{id}\shell"),
                icon,
                id,
            ],
        }
    }

    fn new_markdown(exe: &str, token: &str) -> Self {
        Self {
            values: vec![
                Value::new(NEW, OWNER, &format!("{exe}|{token}")),
                Value::new(NEW, "NullFile", ""),
            ],
            private_keys: vec![NEW.into()],
        }
    }

    fn folder(exe: &str, token: &str) -> Self {
        // A single physical folder, never the folder background or a
        // global file handler. Do not touch the Directory default verb.
        let command = format!(r"{FOLDER}\command");
        Self {
            values: vec![
                Value::new(FOLDER, OWNER, &format!("{exe}|{token}")),
                Value::new(&command, "", &format!(r#""{exe}" -- "%1""#)),
                Value::new(FOLDER, "", "用 Rillmark 打开文件夹"),
                Value::new(FOLDER, "Icon", &format!(r#""{exe}",0"#)),
                Value::new(FOLDER, "MultiSelectModel", "Single"),
                Value::new(FOLDER, "NeverDefault", ""),
            ],
            private_keys: vec![command, FOLDER.into()],
        }
    }

    fn available(&self, registry: &impl Registry, machine: bool) -> io::Result<bool> {
        let key = &self.values[0].key;
        // The shell merges per-user and machine classes. An existing template
        // or handler must not be shadowed even if it belongs to the other hive.
        if registry.exists(machine, key)? || registry.exists(!machine, key)? {
            return Ok(false);
        }
        for value in self
            .values
            .iter()
            .filter(|v| v.key.ends_with(r"\OpenWithProgids"))
        {
            if registry.matches(machine, value)?.is_some()
                || registry.matches(!machine, value)?.is_some()
            {
                return Ok(false);
            }
        }
        Ok(true)
    }

    fn rollback(
        &self,
        registry: &mut impl Registry,
        machine: bool,
        count: usize,
    ) -> io::Result<()> {
        if count == 0 {
            return Ok(());
        }
        for value in self.values[..count].iter().rev() {
            registry.remove_exact(machine, value)?;
        }
        for key in &self.private_keys {
            registry.remove_empty(machine, key)?;
        }
        Ok(())
    }

    fn uninstall(&self, registry: &mut impl Registry, machine: bool) -> io::Result<()> {
        // The marker must point to this installation. If a new command has
        // replaced ours, preserve that registration as a whole.
        if registry.matches(machine, &self.values[0])? != Some(true)
            || registry.matches(machine, &self.values[1])? == Some(false)
        {
            return Ok(());
        }
        self.rollback(registry, machine, self.values.len())
    }
}

pub fn register(
    registry: &mut impl Registry,
    options: &Options,
    exe: &str,
    token: &str,
) -> io::Result<bool> {
    let machine = options.machine;
    let mut plan = Vec::new();
    let mut skipped = false;
    for (wanted, group) in [
        (options.open_with, Group::open(machine, exe, token)),
        (options.new_markdown, Group::new_markdown(exe, token)),
        (options.folder_menu, Group::folder(exe, token)),
    ] {
        if wanted {
            if group.available(registry, machine)? {
                plan.push(group);
            } else {
                skipped = true;
            }
        }
    }
    for (i, group) in plan.iter().enumerate() {
        for (n, value) in group.values.iter().enumerate() {
            if let Err(error) = registry.add(machine, value, n == 0) {
                let mut clean = group.rollback(registry, machine, n).is_ok();
                for prior in plan[..i].iter().rev() {
                    clean &= prior
                        .rollback(registry, machine, prior.values.len())
                        .is_ok();
                }
                if !clean {
                    return Err(io::Error::other(format!(
                        "关联写入失败，部分设置未能恢复。{error}"
                    )));
                }
                return Err(error);
            }
        }
    }
    Ok(skipped)
}

pub fn unregister(
    registry: &mut impl Registry,
    machine: bool,
    exe: &str,
    token: &str,
) -> io::Result<()> {
    Group::open(machine, exe, token).uninstall(registry, machine)?;
    Group::new_markdown(exe, token).uninstall(registry, machine)?;
    Group::folder(exe, token).uninstall(registry, machine)
}

#[cfg(test)]
mod tests;
