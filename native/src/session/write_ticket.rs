//! Ordinary and locked paged saves share the desktop event stream with
//! unrelated dialogs and workers. Tag the matching response, including
//! failures, without changing how untagged callers receive io::Errors.
use super::{Request, Session, Value, io, json};

impl Session {
    pub fn dispatch(
        &mut self,
        req: Request,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> io::Result<Option<Value>> {
        let Request::TrackedWrite { ticket, request } = req else {
            return self.dispatch_inner(req, complete);
        };
        let busy = self.saving();
        let result = self.dispatch_inner(*request, move |reply| {
            complete(Request::TrackedWrite {
                ticket,
                request: Box::new(reply),
            })
        });
        let mut msg = match result {
            Ok(Some(reply)) => reply,
            Ok(None) if !busy && self.saving() => return Ok(None), // PagesSaved follows
            Ok(None) => json!({"type":"error","message":"保存未开始，请等待当前操作结束后重试"}),
            Err(error) => json!({"type":"error","message":error.to_string()}),
        };
        msg["writeTicket"] = ticket.into();
        Ok(Some(msg))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{decode_ipc, document::LIMIT, drafts::Drafts};
    use std::{fs, sync::mpsc::channel, time::Duration};

    #[test]
    fn only_actual_save_requests_can_supply_a_safe_ticket() {
        for raw in [
            r#"{"op":"trackedWrite","ticket":4,"request":{"op":"save","text":"x"}}"#,
            r#"{"op":"save","text":"x","writeTicket":0}"#,
            r#"{"op":"save","text":"x","writeTicket":9007199254740992}"#,
            r#"{"op":"new","writeTicket":1}"#,
            r#"{"op":"print","writeTicket":1}"#,
        ] {
            assert!(decode_ipc(raw).is_err(), "{raw}");
        }
        assert!(matches!(
            decode_ipc(r#"{"op":"saveAs","text":"ok","writeTicket":23}"#).unwrap(),
            Request::TrackedWrite { ticket: 23, .. }
        ));
    }

    #[test]
    fn ordinary_success_conflict_and_stale_reply_each_keep_their_own_ticket() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("正文.md");
        fs::write(&path, "原稿").unwrap();
        let mut s = Session {
            incoming: Some(path.clone()),
            drafts: Drafts::at(dir.path()),
            ..Session::default()
        };
        s.handle(Request::Ready).unwrap();
        let id = s.document_id();
        let save = |s: &mut Session, document: u64, ticket: u64| {
            let packet =
                json!({"op":"save","text":"新稿","documentId":document,"writeTicket":ticket});
            let result = s
                .handle(decode_ipc(&packet.to_string()).unwrap())
                .unwrap()
                .unwrap();
            assert_eq!(result["writeTicket"], ticket);
            result["type"].clone()
        };
        assert_eq!(save(&mut s, id + 1, 1), "staleDocument");
        assert_eq!(fs::read_to_string(&path).unwrap(), "原稿");
        assert_eq!(save(&mut s, id, 2), "saved");
        assert_eq!(fs::read_to_string(&path).unwrap(), "新稿");
        fs::write(&path, "外改").unwrap();
        assert_eq!(save(&mut s, id, 3), "error");
        assert_eq!(fs::read_to_string(&path).unwrap(), "外改");
    }

    #[test]
    fn deferred_page_writes_retain_ticket_for_success_and_failure() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("长稿.md");
        fs::write(&path, vec![b'a'; LIMIT as usize + 7]).unwrap();
        let mut s = Session {
            incoming: Some(path.clone()),
            drafts: Drafts::at(dir.path()),
            ..Session::default()
        };
        s.handle(Request::Ready).unwrap();
        for (ticket, expected) in [(41u64, "opened"), (42, "error")] {
            let msg = json!({"op":"savePages","documentId":s.document_id(),"writeTicket":ticket,"asNew":false,
                "page":32,"patches":[{"page":32,"original":"aaaaaaa","text":"已改写"}]});
            let (tx, rx) = channel();
            assert!(
                s.dispatch(decode_ipc(&msg.to_string()).unwrap(), move |v| tx
                    .send(v)
                    .unwrap())
                    .unwrap()
                    .is_none()
            );
            assert!(s.saving());
            let response = s
                .handle(rx.recv_timeout(Duration::from_secs(15)).unwrap())
                .unwrap()
                .unwrap();
            assert_eq!(response["writeTicket"], ticket);
            assert_eq!(response["type"], expected);
            assert!(!s.saving());
            assert!(fs::read(&path).unwrap().ends_with("已改写".as_bytes()));
        }
    }
}
