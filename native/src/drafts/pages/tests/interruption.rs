//! Exit the current test executable without unwinding any Rust guards,
//! then recover in the parent using only the files the child left behind.
use super::*;
use std::{
    env,
    process::{self, Command},
};

const POINT: &str = "RILLMARK_TEST_INTERRUPTION";
const STOP: i32 = 87;
const SUBMITTED: &str = "写入磁盘\r\n";
const LATER: &str = "写入磁盘\r\n后续输入🪐";

fn interrupt(phase: &str) -> ! {
    let dir = env::current_dir().unwrap();
    let source = dir.join("本机原件.md");
    assert_eq!(fs::read_to_string(dir.join("test-phase")).unwrap(), phase);
    let doc = Document::open(&source).unwrap();
    let mut old = Drafts::at(&dir);
    let current = if phase == "copy" { SUBMITTED } else { LATER };
    assert!(write(
        &mut old,
        &doc,
        32,
        &[32],
        vec![edit(&doc, 32, current)]
    ));
    if phase == "copy" {
        let _ = doc.stage_live_until(32, vec![edit(&doc, 32, SUBMITTED)], || {
            // Wait for a real, partial output file, not just creation.
            for entry in fs::read_dir(&dir).unwrap() {
                let entry = entry.unwrap();
                let meta = entry.metadata().unwrap();
                if entry.path() != source
                    && meta.is_file()
                    && meta.len() >= PAGE
                    && meta.len() < doc.size()
                {
                    let bytes = fs::read(entry.path()).unwrap();
                    assert!(fs::read(&source).unwrap().starts_with(&bytes));
                    assert!(bytes.len() >= PAGE as usize);
                    process::exit(STOP);
                }
            }
            false
        });
        panic!("never observed a partial copy");
    }
    let ready = staged(&doc);
    let (snapshot, page, patches) = ready.draft().unwrap();
    let checkpoint = Journal::stage(&dir.join("Drafts"), snapshot, page, patches).unwrap();
    if phase == "renamed" {
        ready.commit().unwrap();
    } else {
        assert_eq!(phase, "staged");
    }
    assert!(checkpoint.lease.data().exists());
    process::exit(STOP);
}

#[test]
fn abrupt_exit_keeps_one_whole_generation_and_the_acknowledged_draft() {
    if let Ok(phase) = env::var(POINT) {
        interrupt(&phase);
    }
    for phase in ["copy", "staged", "renamed"] {
        let (dir, source, _) = fixture();
        let initial = fs::read(&source).unwrap();
        fs::write(dir.path().join("test-phase"), phase).unwrap();
        let output = Command::new(env::current_exe().unwrap())
            .current_dir(dir.path())
            .args(["--exact","drafts::pages::tests::interruption::abrupt_exit_keeps_one_whole_generation_and_the_acknowledged_draft","--nocapture"])
            .env(POINT,phase)
            .output().unwrap();
        assert_eq!(output.status.code(), Some(STOP), "{phase} {output:?}");
        let mut committed = initial[..LIMIT as usize].to_vec();
        committed.extend_from_slice(SUBMITTED.as_bytes());
        let expected = if phase == "renamed" {
            &committed
        } else {
            &initial
        };
        assert_eq!(
            fs::read(&source).unwrap().as_slice(),
            expected.as_slice(),
            "{phase}"
        );
        let mut recovery = Drafts::at(dir.path());
        let Some(Recovered::Pages(record)) =
            recovery.recover_any(|_, _| Decision::Recover).unwrap()
        else {
            panic!("missing {phase} draft")
        };
        let (reopened, message) = *record;
        assert_eq!(message["recovered"], true);
        let changes: Vec<Patch> = serde_json::from_value(message["patches"].clone()).unwrap();
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].page, 32);
        assert!(
            reopened
                .save_recovered_pages(&source, 32, changes.clone())
                .is_err()
        );
        let path = dir.path().join("恢复副本.md");
        reopened.save_recovered_pages(&path, 32, changes).unwrap();
        let mut latest = initial[..LIMIT as usize].to_vec();
        latest.extend_from_slice(if phase == "copy" { SUBMITTED } else { LATER }.as_bytes());
        assert_eq!(fs::read(path).unwrap(), latest, "{phase} recovered");
        assert_eq!(fs::read(source).unwrap(), *expected, "{phase} original");
        println!(
            "interruption {phase} disk={} recovered={}",
            expected.len(),
            latest.len()
        );
    }
}
