//! Real disk failures, in private directories. A copy must not overwrite
//! unrelated bytes, return a usable Markdown link, or leave partial files.
#![cfg(unix)]
use base64::{Engine, engine::general_purpose::STANDARD};
use rillmark_native::document::{Document, ImageCopy};
use rustix::process::{Resource, Rlimit, getrlimit, setrlimit};
use serde_json::{Value, json};
use std::{env, fs, os::unix::fs::PermissionsExt, path::Path, process::Command};

const PNG: &[u8] = include_bytes!("../../docs/media/Rillmark.png");

fn copy(doc: &Document) -> Value {
    serde_json::from_value::<ImageCopy>(json!({
        "id":7, "name":"插图.png", "folder":"图片", "absolute":true,
        "data":format!("data:image/png;base64,{}", STANDARD.encode(PNG))
    }))
    .unwrap()
    .copy(Some(doc), |_| panic!("unexpected picker"))
}

fn check_failure_and_retry(fail: impl FnOnce(&Path, &Document) -> Value) {
    let dir = tempfile::tempdir().unwrap();
    let md = dir.path().join("初稿.md");
    let folder = dir.path().join("图片");
    fs::create_dir(&folder).unwrap();
    let existing = folder.join("插图.png");
    let text = "\u{feff}题注\r\n![原图](./图片/插图.png)\n";
    fs::write(&md, text).unwrap();
    fs::write(&existing, b"existing").unwrap();
    let doc = Document::open(&md).unwrap();
    let error = fail(&folder, &doc);
    assert_eq!(error["id"], 7);
    assert!(error["message"].as_str().unwrap().contains("无法写入"));
    for field in ["name", "absolute", "relative"] {
        assert!(error.get(field).is_none());
    }
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
    assert_eq!(fs::read(&existing).unwrap(), b"existing");
    assert_eq!(fs::read(&md).unwrap(), text.as_bytes());

    let retry = copy(&doc);
    assert_eq!(retry["relative"], "./图片/插图-2.png");
    assert_eq!(fs::read(folder.join("插图-2.png")).unwrap(), PNG);
    assert_eq!(fs::read_dir(folder).unwrap().count(), 2);
    assert_eq!(fs::read(existing).unwrap(), b"existing");
    assert_eq!(fs::read(md).unwrap(), text.as_bytes());
}

#[test]
fn read_only_folder_never_creates_an_image_or_a_dangling_link() {
    if rustix::process::geteuid().is_root() {
        eprintln!("requires an unprivileged uid to exercise directory denial");
        return;
    }
    check_failure_and_retry(|folder, doc| {
        let saved = fs::metadata(folder).unwrap().permissions();
        fs::set_permissions(folder, fs::Permissions::from_mode(0o500)).unwrap();
        let error = copy(doc);
        fs::set_permissions(folder, saved).unwrap();
        error
    });
}

#[test]
fn interrupted_image_write_removes_partial_bytes_before_retry() {
    const CHILD: &str = "RILLMARK_INTERRUPTED_IMAGE_CHILD";
    if env::var_os(CHILD).is_none() {
        let output = Command::new("/bin/sh")
            .args(["-c", "trap '' XFSZ; exec \"$@\"", "rillmark-images"])
            .arg(env::current_exe().unwrap())
            .args([
                "--exact",
                "interrupted_image_write_removes_partial_bytes_before_retry",
                "--nocapture",
            ])
            .env(CHILD, "1")
            .output()
            .unwrap();
        assert!(
            output.status.success()
                && String::from_utf8_lossy(&output.stdout).contains("IMAGE_RETRY_OK"),
            "{output:?}"
        );
        return;
    }
    check_failure_and_retry(|_, doc| {
        let prior = getrlimit(Resource::Fsize);
        setrlimit(
            Resource::Fsize,
            Rlimit {
                current: Some(PNG.len() as u64 / 2),
                ..prior
            },
        )
        .unwrap();
        let error = copy(doc);
        setrlimit(Resource::Fsize, prior).unwrap();
        error
    });
    println!("IMAGE_RETRY_OK");
}
