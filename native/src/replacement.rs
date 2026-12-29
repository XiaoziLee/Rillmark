//! A single explicitly selected shortcut. Never enumerate system entries or
//! persist the response. Lookup does not modify the system replacement list.
use objc2::MainThreadMarker;
use objc2_app_kit::NSSpellChecker;
use objc2_foundation::{NSDictionary, NSString};
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::LazyLock;

#[derive(Deserialize)]
pub(crate) struct Query {
    serial: u32,
    key: String,
}

impl std::fmt::Debug for Query {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Query")
            .field("serial", &self.serial)
            .finish_non_exhaustive()
    }
}

fn key_valid(key: &str) -> bool {
    static KEY: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\A;?[\p{L}\p{N}][\p{L}\p{N}\p{M}_-]*\z").unwrap());
    key.encode_utf16().take(33).count() <= 32 && KEY.is_match(key)
}

fn candidate(entries: &NSDictionary<NSString, NSString>, key: &str) -> Option<String> {
    let item = entries.objectForKey(&NSString::from_str(key))?;
    if item.length() > 512 {
        return None;
    }
    let value = item.to_string();
    (value != key
        && !value.trim().is_empty()
        && !value.contains(char::is_control)
        && !value.contains(['\u{2028}', '\u{2029}']))
    .then_some(value)
}

fn resolve(query: Query, id: u64, find: impl FnOnce(&str) -> Option<String>) -> Value {
    let mut response = json!({"type":"systemPhrase","documentId":id,"serial":query.serial});
    if query.serial != 0
        && key_valid(&query.key)
        && let Some(value) = find(&query.key)
    {
        response["value"] = json!(value);
    }
    response
}

pub(crate) fn answer(query: Query, id: u64) -> Value {
    resolve(query, id, |key| {
        MainThreadMarker::new()?;
        let entries = NSSpellChecker::sharedSpellChecker().userReplacementsDictionary();
        candidate(&entries, key)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn single_exact_shortcut_from_a_private_fixture_only() {
        let (a, b) = (NSString::from_str("omw"), NSString::from_str("地址"));
        let (av, bv) = (
            NSString::from_str("在路上 🌱"),
            NSString::from_str("不应返回"),
        );
        let entries =
            NSDictionary::<NSString, NSString>::from_slices::<NSString>(&[&a, &b], &[&av, &bv]);
        let reply = resolve(
            Query {
                key: "omw".into(),
                serial: 7,
            },
            15,
            |key| candidate(&entries, key),
        );
        assert_eq!(
            reply,
            json!({"type":"systemPhrase","documentId":15,"serial":7,"value":"在路上 🌱"})
        );
        assert!(candidate(&entries, "OMW").is_none());
        for text in ["omw", "   ", "跨\n行", "a\u{2028}b", &"🌱".repeat(257)] {
            let value = NSString::from_str(text);
            let bad = NSDictionary::<NSString, NSString>::from_slices::<NSString>(&[&a], &[&value]);
            assert!(candidate(&bad, "omw").is_none());
        }
    }

    #[test]
    fn only_bounded_selected_keys_may_query_the_service() {
        for key in [";地址", "xx", "a-1", "ab_cd", &"𠀀".repeat(16)] {
            assert!(key_valid(key));
        }
        for key in [
            "",
            "xx@",
            "two words",
            "a\n",
            "xx/",
            "a.b",
            &"𠀀".repeat(17),
        ] {
            let reply = resolve(
                Query {
                    key: key.into(),
                    serial: 3,
                },
                4,
                |_| panic!("unexpected lookup"),
            );
            assert_eq!(
                reply,
                json!({"type":"systemPhrase","documentId":4,"serial":3})
            );
        }
    }

    #[test]
    fn document_identity_and_debug_output_do_not_disclose_shortcuts() {
        let mut session = crate::session::Session::default();
        let req = crate::decode_ipc(
            r#"{"op":"systemPhrase","documentId":1,"key":"privateword","serial":7}"#,
        )
        .unwrap();
        assert!(!format!("{req:?}").contains("privateword"));
        assert_eq!(
            session
                .dispatch(req, |_| panic!("late response"))
                .unwrap()
                .unwrap()["type"],
            "staleDocument"
        );
    }
}
