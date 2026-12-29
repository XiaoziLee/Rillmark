//! Keep optional program selection private to one native window. Neither
//! program paths nor command lines belong to renderer or document settings.
use crate::folder::locate::display;
use rfd::{FileDialog, MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
use rillmark_native::convert::Pandoc;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{io, path::Path};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Action {
    Read,
    Choose,
    Reset,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    id: u64,
    action: Action,
}

#[derive(Default)]
pub(super) struct Choice(Option<Pandoc>);

impl Choice {
    pub(super) fn engine(&self) -> io::Result<Pandoc> {
        match &self.0 {
            Some(approved) => {
                approved.verify()?;
                Ok(approved.clone())
            }
            None => Pandoc::locate(),
        }
    }

    fn select(&mut self, path: &Path, confirm: impl FnOnce(&str) -> bool) -> io::Result<bool> {
        let selected = Pandoc::selected(path)?;
        if !confirm(&display(selected.executable())?) {
            return Ok(false);
        }
        selected.verify()?;
        self.0 = Some(selected);
        Ok(true)
    }

    fn pick(&mut self) -> io::Result<bool> {
        let picker = FileDialog::new().set_title("选择本机安装的 Pandoc 程序");
        #[cfg(windows)]
        let picker = picker.add_filter("Pandoc", &["exe"]);
        let Some(path) = picker.pick_file() else {
            return Ok(false);
        };
        self.select(&path, |program| {
            MessageDialog::new()
                .set_title("在此窗口使用所选 Pandoc 程序？")
                .set_description(format!(
                    "{program}\n\n请确认这是你信任的本机程序。手动导入或导出时，它会以你的权限运行并接收文稿内容。关闭此窗口后恢复自动查找。"
                ))
                .set_level(MessageLevel::Warning)
                .set_buttons(MessageButtons::YesNo)
                .show() == MessageDialogResult::Yes
        })
    }

    pub(super) fn handle(&mut self, req: Request, busy: bool) -> Value {
        let mut reply = json!({"type":"pandocTool","id":req.id});
        if busy && !matches!(req.action, Action::Read) {
            reply["message"] = "请等待上一项任务结束，再更改 Pandoc 安装位置。".into();
        } else {
            match req.action {
                Action::Read => (),
                Action::Reset => self.0 = None,
                Action::Choose => match self.pick() {
                    Ok(false) => reply["cancelled"] = true.into(),
                    Ok(true) => (),
                    Err(error) => reply["message"] = error.to_string().into(),
                },
            }
        }
        // Inspect paths only. Reading the setting never executes the tool.
        reply["custom"] = self.0.is_some().into();
        reply["available"] = self.engine().is_ok().into();
        reply
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, io::Read, path::PathBuf};

    fn fixture(root: &Path) -> PathBuf {
        let path = root.join(if cfg!(windows) {
            "pandoc.exe"
        } else {
            "pandoc"
        });
        // A tiny header suffices to exercise selection. Never execute the fixture.
        let mut header = [0; 8];
        fs::File::open(std::env::current_exe().unwrap())
            .unwrap()
            .read_exact(&mut header)
            .unwrap();
        fs::write(&path, header).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        }
        path
    }

    #[test]
    fn ipc_accepts_only_explicit_actions_never_paths_or_arguments() {
        for action in ["read", "choose", "reset"] {
            let mut message = json!({"op":"pandocTool","id":1,"documentId":87,"action":action});
            assert!(matches!(
                crate::decode_ipc(&message.to_string()).unwrap(),
                crate::Request::Scoped { id: 87, .. }
            ));
            for field in ["path", "program", "args", "command", "url"] {
                message[field] = "../pandoc".into();
                assert!(crate::decode_ipc(&message.to_string()).is_err());
                message.as_object_mut().unwrap().remove(field);
            }
        }
        assert!(crate::decode_ipc(r#"{"op":"pandocTool","id":12,"action":"run"}"#).is_err());
    }

    #[test]
    fn cancelled_or_invalid_selections_do_not_mutate_another_choice_or_another_window() {
        let dir = tempfile::tempdir().unwrap();
        let first = fixture(dir.path());
        let other = tempfile::tempdir().unwrap();
        let second = fixture(other.path());
        let mut choice = Choice::default();
        assert!(
            choice
                .select(&first, |label| {
                    assert_eq!(label, display(&first.canonicalize().unwrap()).unwrap());
                    true
                })
                .unwrap()
        );
        assert!(!choice.select(&second, |_| false).unwrap());
        assert!(
            choice
                .select(dir.path(), |_| panic!("invalid path"))
                .is_err()
        );
        let read = || Request {
            id: 9,
            action: Action::Read,
        };
        assert_eq!(Choice::default().handle(read(), false)["custom"], false);
        let expected = json!({"type":"pandocTool","id":9,"custom":true,"available":true});
        assert_eq!(choice.handle(read(), false), expected);
        assert_eq!(
            choice.engine().unwrap().executable(),
            first.canonicalize().unwrap()
        );
        for action in [Action::Choose, Action::Reset] {
            let refused = choice.handle(Request { id: 9, action }, true);
            assert!(refused["message"].is_string());
            assert_eq!(choice.handle(read(), false), expected);
        }
        assert_eq!(
            choice.handle(
                Request {
                    id: 11,
                    action: Action::Reset
                },
                false
            )["custom"],
            false
        );
    }

    #[test]
    fn approval_and_each_conversion_recheck_the_chosen_file_without_falling_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = fixture(dir.path());
        let mut choice = Choice::default();
        assert!(
            choice
                .select(&file, |_| {
                    fs::write(&file, "changed").unwrap();
                    true
                })
                .is_err()
        );
        assert!(choice.0.is_none());
        let file = fixture(dir.path());
        assert!(choice.select(&file, |_| true).unwrap());
        let pending = choice.engine().unwrap();
        fs::remove_file(&file).unwrap();
        let reply = choice.handle(
            Request {
                id: 1,
                action: Action::Read,
            },
            false,
        );
        assert_eq!(reply["custom"], true);
        assert_eq!(reply["available"], false);
        assert!(choice.engine().is_err());
        let sample = dir.path().join("file.tex");
        fs::write(&sample, "Sample").unwrap();
        assert!(
            pending
                .import(&sample)
                .unwrap_err()
                .to_string()
                .contains("变化")
        );
    }

    #[test]
    #[ignore = "requires system Pandoc with --sandbox support"]
    fn approved_installed_binary_round_trips_docx_and_tex() {
        use rillmark_native::convert::Output;
        let installed = Pandoc::locate().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let mut choice = Choice::default();
        assert!(choice.select(installed.executable(), |_| true).unwrap());
        for output in [Output::Docx, Output::Latex] {
            let file = dir.path().join(format!("文稿.{}", output.extension()));
            choice
                .engine()
                .unwrap()
                .export(output, "# Test\n\nVerified local choice", &file)
                .unwrap();
            let text = choice.engine().unwrap().import(&file).unwrap().text;
            assert!(text.contains("Verified local choice"), "{text}");
        }
    }
}
