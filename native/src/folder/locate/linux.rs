//! FileManager1 selects the actual item. If no suitable file manager
//! replies, the old xdg-open command may only open a verified directory.
use super::{
    super::relocate::{Identity, identity},
    denied,
};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

pub(super) struct Selection {
    path: PathBuf,
    folder: bool,
    entry: Identity,
    directory: Identity,
    uri: String,
}

fn checked(path: &Path, folder: bool) -> io::Result<Identity> {
    let meta = fs::symlink_metadata(path)?;
    if !(if folder {
        meta.is_dir()
    } else {
        meta.is_file()
    }) || path.canonicalize()? != path
    {
        return Err(denied());
    }
    identity(path)
}

impl Selection {
    pub(super) fn new(path: &Path, folder: bool) -> io::Result<Self> {
        let directory = if folder {
            path
        } else {
            path.parent().ok_or_else(denied)?
        };
        Ok(Self {
            path: path.to_owned(),
            folder,
            entry: checked(path, folder)?,
            directory: checked(directory, true)?,
            uri: url::Url::from_file_path(path).map_err(|_| denied())?.into(),
        })
    }

    fn current(&self) -> bool {
        let dir = if self.folder {
            self.path.as_path()
        } else {
            let Some(dir) = self.path.parent() else {
                return false;
            };
            dir
        };
        checked(&self.path, self.folder).is_ok_and(|now| self.entry.same_node(&now))
            && checked(dir, true).is_ok_and(|now| self.directory.same_node(&now))
    }

    pub(super) fn dispatch(
        self,
        show: impl FnOnce(&str) -> bool,
        fallback: impl FnOnce() -> bool,
    ) -> bool {
        self.current() && (show(&self.uri) || (self.current() && fallback()))
    }
}

#[cfg(target_os = "linux")]
const SERVICE: &str = "org.freedesktop.FileManager1";
#[cfg(target_os = "linux")]
const OBJECT: &str = "/org/freedesktop/FileManager1";

#[cfg(target_os = "linux")]
fn session() -> Option<gio::DBusConnection> {
    use gio::{Cancellable, DBusConnection, DBusConnectionFlags as Flags};
    // Respect the existing local session. Never autolaunch a bus or
    // switch a shared application's exit-on-close policy.
    let address = std::env::var("DBUS_SESSION_BUS_ADDRESS").ok()?;
    if !address.starts_with("unix:") || address.contains(';') {
        return None;
    }
    let bus = DBusConnection::for_address_sync(
        &address,
        Flags::AUTHENTICATION_CLIENT | Flags::MESSAGE_BUS_CONNECTION,
        None,
        Cancellable::NONE,
    )
    .ok()?;
    bus.set_exit_on_close(false);
    Some(bus)
}

#[cfg(target_os = "linux")]
pub(super) fn show_item(uri: &str) -> bool {
    use gio::{
        Cancellable, DBusCallFlags,
        glib::{VariantTy, variant::ToVariant},
    };
    let Some(bus) = session() else { return false };
    // The FileManager1 payload is (as,s), i.e. an array of URIs and
    // the optional startup notification ID. No shell or textual parser.
    let params = (vec![uri], "").to_variant();
    let result = bus.call_sync(
        Some(SERVICE),
        OBJECT,
        SERVICE,
        "ShowItems",
        Some(&params),
        Some(VariantTy::UNIT),
        DBusCallFlags::NONE,
        3000,
        Cancellable::NONE,
    );
    let _ = bus.close_sync(Cancellable::NONE);
    result.is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    // Register a recorder on a fresh session bus inside the offline guest.
    // Never direct this test to an interactive desktop's file manager.
    #[cfg(target_os = "linux")]
    #[test]
    #[ignore = "requires an isolated dbus-run-session in the Ubuntu guest"]
    fn private_bus_selects_one_literal_file_and_falls_back_on_error() {
        use gio::{
            Cancellable, DBusCallFlags, DBusNodeInfo,
            glib::{MainContext, variant::ToVariant},
        };
        use std::sync::mpsc;
        assert_eq!(
            std::env::var("RILLMARK_TEST_BUS").as_deref(),
            Ok("disposable")
        );
        assert_eq!(std::env::var("HOME").as_deref(), Ok("/home/probe"));
        let context = MainContext::new();
        context
            .with_thread_default(|| {
                let bus = session().expect("private D-Bus session");
                let result = bus
                    .call_sync(
                        Some("org.freedesktop.DBus"),
                        "/org/freedesktop/DBus",
                        "org.freedesktop.DBus",
                        "RequestName",
                        Some(&(SERVICE, 4u32).to_variant()),
                        None,
                        DBusCallFlags::NONE,
                        3000,
                        Cancellable::NONE,
                    )
                    .unwrap();
                assert_eq!(result.child_get::<u32>(0), 1);
                let spec = DBusNodeInfo::for_xml(
                    r#"<node><interface name="org.freedesktop.FileManager1">
                    <method name="ShowItems"><arg type="as" direction="in"/>
                    <arg type="s" direction="in"/></method></interface></node>"#,
                )
                .unwrap()
                .lookup_interface(SERVICE)
                .unwrap();
                let (tx, rx) = mpsc::channel();
                let id = bus
                    .register_object(OBJECT, &spec)
                    .method_call(move |_, _, _, _, operation, args, reply| {
                        let _ =
                            tx.send((operation.to_owned(), args.get::<(Vec<String>, String)>()));
                        reply.return_value(None);
                    })
                    .build()
                    .unwrap();
                let tmp = tempfile::tempdir().unwrap();
                let dir = tmp.path().canonicalize().unwrap();
                let file = dir.join("-含空格 ＆ %'#?.md");
                fs::write(&file, "untouched").unwrap();
                for path in [&file, &dir] {
                    let request = Selection::new(path, path == &dir).unwrap();
                    assert!(
                        context
                            .block_on(gio::spawn_blocking(
                                move || request.dispatch(show_item, || false)
                            ))
                            .unwrap()
                    );
                    let expected = url::Url::from_file_path(path).unwrap().to_string();
                    assert_eq!(
                        rx.try_recv().unwrap(),
                        ("ShowItems".into(), Some((vec![expected], String::new())))
                    );
                }
                bus.unregister_object(id).unwrap();
                let request = Selection::new(&file, false).unwrap();
                let mut fallback = false;
                assert!(request.dispatch(show_item, || {
                    fallback = true;
                    true
                }));
                assert!(fallback);
                assert!(rx.try_recv().is_err());
                assert_eq!(fs::read(&file).unwrap(), b"untouched");
                bus.close_sync(Cancellable::NONE).unwrap();
            })
            .unwrap();
    }

    #[test]
    fn selection_is_one_local_uri_not_an_open_request() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        let file = dir.join("-A, 中文 ' #?% \".md");
        fs::write(&file, "sample").unwrap();
        for path in [&file, &dir] {
            let item = Selection::new(path, path == &dir).unwrap();
            assert!(item.dispatch(
                |uri| {
                    let url = url::Url::parse(uri).unwrap();
                    assert!(url.query().is_none() && url.fragment().is_none());
                    assert_eq!(url.scheme(), "file");
                    assert_eq!(url.to_file_path().unwrap(), *path);
                    true
                },
                || panic!("successful selection must not launch xdg-open")
            ));
        }
    }

    #[test]
    fn only_one_directory_fallback_and_never_a_replaced_directory() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap().join("目录");
        fs::create_dir(&dir).unwrap();
        let file = dir.join("sample.md");
        fs::write(&file, "sample").unwrap();
        let item = || Selection::new(&file, false).unwrap();
        assert!(item().dispatch(|_| false, || true));
        assert!(!item().dispatch(|_| false, || false));
        let old = dir.with_extension("old");
        assert!(!item().dispatch(
            |_| {
                fs::rename(&dir, &old).unwrap();
                fs::write(&dir, "not a directory").unwrap();
                false
            },
            || panic!("never launch a replacement file")
        ));
        assert!(Selection::new(&dir, true).is_err());
    }

    #[test]
    fn stale_or_redirected_items_do_not_reach_the_desktop() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        let file = dir.join("sample.md");
        fs::write(&file, "sample").unwrap();
        let item = Selection::new(&file, false).unwrap();
        let old = dir.join("changed.md");
        fs::rename(&file, &old).unwrap();
        std::os::unix::fs::symlink(&old, &file).unwrap();
        assert!(!item.dispatch(|_| panic!(), || panic!()));
        assert!(Selection::new(&file, false).is_err());
        assert!(Selection::new(Path::new("relative"), false).is_err());
    }
}
