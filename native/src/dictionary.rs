//! Manual, exact-selection lookup. Only a short validated term is passed
//! on stdin to a fresh, network-denied child. No Look Up UI or URL scheme.
use crate::Request;
use objc2::rc::{Retained, autoreleasepool};
use objc2_foundation::NSString;
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    ffi::{c_char, c_void},
    fmt,
    io::{self, Read, Write},
    process::{Command, Stdio},
    sync::{
        LazyLock,
        atomic::{AtomicUsize, Ordering},
    },
    time::{Duration, Instant},
};

const WORKER: &str = "--local-definition-worker";
const MAX_INPUT: usize = 256;
const MAX_OUTPUT: usize = 4096;
const DEADLINE: Duration = Duration::from_secs(5);
static ACTIVE: AtomicUsize = AtomicUsize::new(0);

#[derive(Deserialize)]
pub(crate) struct Query {
    serial: u32,
    term: String,
}

pub(crate) struct Reply {
    serial: u32,
    document_id: u64,
    result: Definition,
}

enum Definition {
    Text(String),
    Missing,
    Invalid,
    Restricted,
    Busy,
    Unavailable,
}

// Neither the incoming selection nor the result belongs in a diagnostic.
impl fmt::Debug for Query {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("DictionaryQuery")
            .field("serial", &self.serial)
            .finish_non_exhaustive()
    }
}
impl fmt::Debug for Reply {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("DictionaryReply")
            .field("serial", &self.serial)
            .finish_non_exhaustive()
    }
}

impl Reply {
    pub(crate) fn current(self, id: u64) -> Option<Value> {
        if self.document_id != id {
            return None;
        }
        let (status, text) = match self.result {
            Definition::Text(text) => ("ok", text),
            Definition::Missing => ("missing", String::new()),
            Definition::Invalid => ("invalid", String::new()),
            Definition::Restricted => ("restricted", String::new()),
            Definition::Busy => ("busy", String::new()),
            Definition::Unavailable => ("unavailable", String::new()),
        };
        Some(
            json!({"type":"definition","documentId":id,"serial":self.serial,"status":status,"text":text}),
        )
    }
}

fn valid(term: &str) -> bool {
    static WORD: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"\A\p{L}[\p{L}\p{M}]*(?:['’-]\p{L}[\p{L}\p{M}]*)*\z").unwrap()
    });
    term.len() <= MAX_INPUT
        && term.encode_utf16().count() <= 64
        && term.split(' ').count() <= 8
        && term.split(' ').all(|part| WORD.is_match(part))
}

struct Slot;
impl Drop for Slot {
    fn drop(&mut self) {
        ACTIVE.fetch_sub(1, Ordering::Relaxed);
    }
}

pub(crate) fn dispatch(
    query: Query,
    document_id: u64,
    complete: impl FnOnce(Request) + Send + 'static,
) -> Option<Value> {
    let serial = query.serial;
    let reply = move |result| Reply {
        serial,
        document_id,
        result,
    };
    if !valid(&query.term) {
        return reply(Definition::Invalid).current(document_id);
    }
    let count = ACTIVE.fetch_add(1, Ordering::Relaxed);
    let slot = Slot;
    if count >= 2 {
        return reply(Definition::Busy).current(document_id);
    }
    let thread = std::thread::Builder::new()
        .name("local-definition".into())
        .spawn(move || {
            let result = std::env::current_exe()
                .and_then(|exe| run(exe, &query.term))
                .unwrap_or(Definition::Unavailable);
            drop(slot);
            complete(Request::DefinitionReady(reply(result)));
        });
    if thread.is_err() {
        reply(Definition::Unavailable).current(document_id)
    } else {
        None
    }
}

fn run(exe: std::path::PathBuf, term: &str) -> io::Result<Definition> {
    let mut child = Command::new(exe)
        .arg(WORKER)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let started = Instant::now();
    let result = (|| {
        child
            .stdin
            .take()
            .ok_or(io::ErrorKind::BrokenPipe)?
            .write_all(term.as_bytes())?;
        while child.try_wait()?.is_none() {
            if started.elapsed() > DEADLINE {
                return Err(io::ErrorKind::TimedOut.into());
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        Ok(())
    })();
    if let Err(err) = result {
        let _ = child.kill();
        let _ = child.wait();
        return Err(err);
    }
    let output = child.wait_with_output()?;
    Ok(if !output.status.success() {
        Definition::Unavailable
    } else {
        decode(&output.stdout)
    })
}

fn decode(bytes: &[u8]) -> Definition {
    match bytes {
        b"R" => Definition::Restricted,
        b"M" => Definition::Missing,
        b"I" => Definition::Invalid,
        [b'T', body @ ..] if body.len() <= MAX_OUTPUT => match std::str::from_utf8(body) {
            Ok(text) if !text.trim().is_empty() => Definition::Text(text.to_owned()),
            _ => Definition::Unavailable,
        },
        _ => Definition::Unavailable,
    }
}

#[repr(C)]
struct CFRange {
    location: isize,
    length: isize,
}

#[link(name = "CoreServices", kind = "framework")]
unsafe extern "C" {
    fn DCSCopyTextDefinition(
        dictionary: *const c_void,
        text: *const c_void,
        range: CFRange,
    ) -> *mut c_void;
}

#[link(name = "sandbox")]
unsafe extern "C" {
    static kSBXProfileNoNetwork: c_char;
    fn sandbox_init(profile: *const c_char, flags: u64, error: *mut *mut c_char) -> i32;
    fn sandbox_free_error(error: *mut c_char);
}

fn restrict_child() -> bool {
    let mut error = std::ptr::null_mut();
    // SAFETY: This is the system's NUL-terminated named no-network profile.
    // It only applies to this short-lived process, never the parent editor.
    // This legacy API can reject a nested sandbox. Fail closed in that case.
    unsafe {
        let result = sandbox_init(&raw const kSBXProfileNoNetwork, 1, &mut error);
        if !error.is_null() {
            sandbox_free_error(error);
        }
        result == 0
    }
}

fn definition(term: &str) -> Option<String> {
    autoreleasepool(|_| {
        let text = NSString::from_str(term);
        let range = CFRange {
            location: 0,
            length: term.encode_utf16().count() as isize,
        };
        // SAFETY: NSString and CFString are toll-free bridged. The complete
        // UTF-16 range lies within the retained input; Copy returns +1 or NULL.
        let record = unsafe {
            let raw =
                DCSCopyTextDefinition(std::ptr::null(), Retained::as_ptr(&text).cast(), range);
            Retained::from_raw(raw.cast::<NSString>())?
        };
        let mut text = record.to_string();
        if text.len() > MAX_OUTPUT {
            text.truncate(text.floor_char_boundary(MAX_OUTPUT - '…'.len_utf8()));
            text.push('…');
        }
        Some(text)
    })
}

// Called before constructing an application, handling files or opening any
// window. No input is read and no definition is requested without isolation.
pub(crate) fn worker() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new(WORKER)) || args.next().is_some() {
        return false;
    }
    let mut term = String::new();
    let output = if !restrict_child() {
        "R".to_owned()
    } else if io::stdin()
        .take((MAX_INPUT + 1) as u64)
        .read_to_string(&mut term)
        .is_err()
        || !valid(&term)
    {
        "I".to_owned()
    } else {
        definition(&term).map_or_else(|| "M".to_owned(), |value| format!("T{value}"))
    };
    let _ = io::stdout().write_all(output.as_bytes());
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_short_terms_are_accepted() {
        for term in [
            "上海",
            "apple",
            "co-operate",
            "new year",
            "isn't",
            "l’été",
            "e\u{301}cole",
            "𠮷田",
        ] {
            assert!(valid(term), "{term}");
        }
        for term in [
            "",
            "  ",
            " x",
            "a  b",
            "x\n",
            "x\ty",
            "a/b",
            "https://example.org",
            "name@example.org",
            "123",
            "a b c d e f g h i",
            "a\0",
            "<script>",
            "--option",
        ] {
            assert!(!valid(term), "{term}");
        }
        assert!(valid(&"𠮷".repeat(32)));
        assert!(!valid(&"𠮷".repeat(33)));
    }
    #[test]
    fn protocol_is_plain_bounded_redacted_and_document_scoped() {
        assert!(matches!(decode(b"R"), Definition::Restricted));
        assert!(matches!(decode(b"M"), Definition::Missing));
        assert!(matches!(decode(&[b'T', 255]), Definition::Unavailable));
        assert!(matches!(
            decode(&[b'T'; MAX_OUTPUT + 2]),
            Definition::Unavailable
        ));
        let reply = || Reply {
            serial: 12,
            document_id: 3,
            result: decode(b"T<plain secret>"),
        };
        assert!(!format!("{:?}", reply()).contains("secret"));
        assert!(reply().current(2).is_none());
        assert_eq!(
            reply().current(3).unwrap(),
            json!({"type":"definition","documentId":3,"serial":12,
            "status":"ok","text":"<plain secret>"})
        );
        let query = Query {
            serial: 17,
            term: "private/address".into(),
        };
        assert!(!format!("{query:?}").contains("private"));
        let msg = dispatch(query, 9, |_| panic!("no child for invalid input")).unwrap();
        assert_eq!(msg["status"], "invalid");
        assert_eq!(msg["text"], "");
    }
}
