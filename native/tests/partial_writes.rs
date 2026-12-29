//! Impose a per-file cap only inside a disposable test child. A real
//! short write must not replace any existing file or mark a draft saved.
#![cfg(unix)]

use rillmark_native::document::{Document, PAGE, Patch};
use rustix::process::{Resource, Rlimit, getrlimit, setrlimit};
use std::{env, fs, io, process::Command};

#[test]
fn short_write_preserves_source_destination_and_retry() {
    const CHILD: &str = "RILLMARK_SHORT_WRITE_CHILD";
    if env::var_os(CHILD).is_none() {
        // Let the kernel return EFBIG to write(2) instead of terminating
        // the test process. No job sharing the test runner gets this limit.
        let result = Command::new("/bin/sh")
            .args(["-c", "trap '' XFSZ; exec \"$@\"", "rillmark-test"])
            .arg(env::current_exe().unwrap())
            .args([
                "--exact",
                "short_write_preserves_source_destination_and_retry",
                "--nocapture",
            ])
            .env(CHILD, "1")
            .output()
            .unwrap();
        assert!(
            result.status.success() && String::from_utf8_lossy(&result.stdout).contains("RETRY_OK"),
            "{result:?}"
        );
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("长稿.md");
    let dest = dir.path().join("已有.md");
    let new = dir.path().join("未创建.md");
    let original = "\u{feff}".to_owned() + &"甲乙🌿\r\n".repeat(260_000);
    let other = "第一版\r\n🌕";
    fs::write(&src, &original).unwrap();
    fs::write(&dest, other).unwrap();
    let doc = Document::open(&src).unwrap();
    let mut small = Document::open(&dest).unwrap();
    let (start, old) = doc.read_page(7 * PAGE).unwrap();
    let changed = format!("变更\n{old}");
    let edits = || {
        vec![Patch {
            page: 7,
            original: old.to_string(),
            text: changed.clone(),
        }]
    };
    let longer = "新版本\n".repeat(120_000);
    let prior = getrlimit(Resource::Fsize);
    // Cut a write inside the replacement page, then in the unchanged tail.
    for limit in [7 * PAGE + 13, 12 * PAGE + 1] {
        setrlimit(
            Resource::Fsize,
            Rlimit {
                current: Some(limit),
                ..prior
            },
        )
        .unwrap();
        let check = |e: io::Error| assert_eq!(e.kind(), io::ErrorKind::FileTooLarge, "{e}");
        check(doc.stage_live(7, edits()).err().unwrap());
        check(doc.save_pages(Some(&dest), 7, edits()).unwrap_err());
        check(doc.save_pages(Some(&new), 7, edits()).unwrap_err());
        check(small.save(longer.clone()).unwrap_err());
        check(Document::save_as(Some(&small), &new, longer.clone()).unwrap_err());
        setrlimit(Resource::Fsize, prior).unwrap();
        assert_eq!(fs::read(&src).unwrap(), original.as_bytes());
        assert_eq!(fs::read(&dest).unwrap(), other.as_bytes());
        assert_eq!(small.saved_text(), Some(other));
        assert_eq!(doc.read_page(7 * PAGE).unwrap().1, old);
        assert!(!new.exists());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }
    let mut expected = original.clone();
    expected.insert_str(start as usize, "变更\n");
    let (saved, _) = doc.save_pages(None, 7, edits()).unwrap();
    assert_eq!(fs::read(&src).unwrap(), expected.as_bytes());
    assert_eq!(saved.size(), expected.len() as u64);
    small.save(longer.clone()).unwrap();
    assert_eq!(fs::read(&dest).unwrap(), longer.as_bytes());
    println!("RETRY_OK");
}
