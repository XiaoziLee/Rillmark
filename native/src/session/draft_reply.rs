//! A recovery checkpoint is not a file save. Only acknowledge the matching
//! checkpoint, once its write has completed, without returning any text.
use super::{Value, json};

pub(super) fn receipt(ticket: Option<u64>, success: bool, pages: bool) -> Option<Value> {
    let mut reply = if success {
        ticket?;
        json!({"type":"draftSaved"})
    } else {
        let message = if pages {
            "本机大文档草稿暂存失败，请及时保存文件"
        } else {
            "本机恢复草稿暂存失败，请及时手动保存"
        };
        json!({"type":"draftError","message":message})
    };
    if let Some(id) = ticket {
        reply["draftTicket"] = id.into();
    }
    Some(reply)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        decode_ipc,
        document::{Document, LIMIT},
        drafts::{Decision, Drafts, Recovered},
        session::Session,
    };
    use std::{fs, sync::mpsc, time::Duration};

    #[test]
    fn recovery_and_cleanup_failures_are_not_replies_to_an_active_checkpoint() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = Session {
            drafts: Drafts::at(dir.path()),
            ..Session::default()
        };
        s.drafts.write("私人文稿").unwrap();
        let root = dir.path().join("Drafts");
        let file = fs::read_dir(&root)
            .unwrap()
            .flatten()
            .map(|entry| entry.path())
            .find(|path| path.extension().is_some_and(|ext| ext == "draft"))
            .unwrap();
        let backup = dir.path().join("held");
        fs::rename(&file, &backup).unwrap();
        fs::create_dir(&file).unwrap();
        s.clean();
        let notice = s.take_cleanup_warning().unwrap();
        assert_eq!(notice["type"], "draftNotice");
        assert_eq!(notice["reason"], "cleanup");
        assert!(s.take_cleanup_warning().is_none());
        assert_eq!(fs::read_to_string(&backup).unwrap(), "私人文稿");
        fs::remove_dir(&file).unwrap();
        fs::rename(&backup, &file).unwrap();
        fs::write(&file, [0xff, 0xfe, 0xff]).unwrap();
        let notice = s.recover(|_, _| Decision::Recover).unwrap();
        assert_eq!(notice["type"], "draftNotice");
        assert_eq!(notice["reason"], "recovery");
        assert!(
            !notice
                .to_string()
                .contains(file.file_name().unwrap().to_str().unwrap())
        );
        assert!(!s.dirty);
        assert_eq!(fs::read(&file).unwrap(), [0xff, 0xfe, 0xff]);
    }

    #[test]
    fn ordinary_receipt_confirms_recoverable_bytes_and_never_clears_dirty() {
        let dir = tempfile::tempdir().unwrap();
        let mut session = Session {
            drafts: Drafts::at(dir.path()),
            dirty: true,
            ..Session::default()
        };
        let text = "\u{feff}需恢复的文字🪐\r\n尾部";
        let send = |s: &mut Session, id: u64| {
            let raw = json!({"op":"draft","text":text,"draftTicket":id});
            s.handle(decode_ipc(&raw.to_string()).unwrap())
                .unwrap()
                .unwrap()
        };
        let blocked = dir.path().join("Drafts");
        fs::write(&blocked, "拒绝写入").unwrap();
        let error = send(&mut session, 9);
        assert_eq!(error["draftTicket"], 9);
        assert_eq!(error["type"], "draftError");
        assert!(!error.to_string().contains("需恢复"));
        fs::remove_file(&blocked).unwrap();
        assert_eq!(
            send(&mut session, 10),
            json!({"type":"draftSaved","draftTicket":10})
        );
        assert!(session.dirty);
        drop(session);
        assert_eq!(
            Drafts::at(dir.path())
                .recover(|_, _| Decision::Recover)
                .unwrap()
                .unwrap(),
            text
        );
    }

    #[test]
    fn paged_receipt_follows_worker_completion_and_stale_results_are_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("原稿.md");
        let mut bytes = vec![b'a'; LIMIT as usize];
        bytes.extend_from_slice("末段".as_bytes());
        fs::write(&path, &bytes).unwrap();
        let mut s = Session {
            drafts: Drafts::at(dir.path()),
            dirty: true,
            document_id: 4,
            document: Some(Document::open(&path).unwrap()),
            ..Session::default()
        };
        let issue = |s: &mut Session, id: u64, page: u64| {
            let raw = json!({"op":"draftPages","documentId":4,"draftTicket":id,"page":32,"active":[32],
               "patches":[{"page":page,"original":"末段","text":"续写🌱"}]});
            let (tx, rx) = mpsc::channel();
            assert!(
                s.dispatch(decode_ipc(&raw.to_string()).unwrap(), move |r| tx
                    .send(r)
                    .unwrap())
                    .unwrap()
                    .is_none()
            );
            rx.recv_timeout(Duration::from_secs(10)).unwrap()
        };
        let invalid = issue(&mut s, 11, 1);
        let error = s.handle(invalid).unwrap().unwrap();
        assert_eq!(error["type"], "draftError");
        assert_eq!(error["draftTicket"], 11);
        let valid = issue(&mut s, 12, 32);
        assert_eq!(
            s.handle(valid).unwrap().unwrap(),
            json!({"type":"draftSaved","draftTicket":12})
        );
        let pending = issue(&mut s, 13, 32);
        s.advance_version();
        assert!(s.handle(pending).unwrap().is_none());
        assert!(s.dirty);
        drop(s);
        let Some(Recovered::Pages(data)) = Drafts::at(dir.path())
            .recover_any(|_, _| Decision::Recover)
            .unwrap()
        else {
            panic!("missing draft")
        };
        assert_eq!(data.1["patches"][0]["text"], "续写🌱");
        assert_eq!(fs::read(path).unwrap(), bytes);
    }
}
