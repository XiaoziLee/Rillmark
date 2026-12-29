//! Explicit, bounded NSSpellChecker grammar check. The service reports
//! UTF-16 ranges relative to a sentence, not the full selection.
use objc2::{MainThreadMarker, runtime::AnyObject};
use objc2_app_kit::NSSpellChecker;
use objc2_foundation::{
    NSArray, NSDictionary, NSGrammarCorrections, NSGrammarRange, NSGrammarUserDescription,
    NSNotFound, NSRange, NSString, NSValue,
};
use serde::Deserialize;
use serde_json::{Value, json};
use unicode_segmentation::UnicodeSegmentation;

#[derive(Deserialize)]
pub(crate) struct Query {
    serial: u32,
    text: String,
    lang: String,
}

impl std::fmt::Debug for Query {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Query")
            .field("serial", &self.serial)
            .finish_non_exhaustive()
    }
}

fn single_line(s: &str, max: usize) -> bool {
    s.encode_utf16().take(max + 1).count() <= max
        && !s.contains(char::is_control)
        && !s.contains(['\u{2028}', '\u{2029}'])
        && !s.trim().is_empty()
}
fn prose(s: &str) -> bool {
    single_line(s, 512)
        && s.contains(char::is_alphabetic)
        && !s.contains([
            '<', '>', '$', '\x60', '\\', '[', ']', '*', '_', '~', '|', '{', '}', '@',
        ])
        && !s.contains("://")
}

fn offsets(text: &str, sentence: NSRange, hint: Option<NSRange>) -> Option<(usize, usize)> {
    let part = hint.unwrap_or(NSRange::new(0, sentence.length));
    if sentence.location.checked_add(sentence.length)? > text.encode_utf16().count()
        || part.length == 0
        || part.location.checked_add(part.length)? > sentence.length
    {
        return None;
    }
    let start = sentence.location + part.location;
    let end = start + part.length;
    let mut offset = 0;
    let mut found = start == 0;
    for grapheme in text.graphemes(true) {
        offset += grapheme.encode_utf16().count();
        found |= offset == start;
        if offset >= end {
            return (found && offset == end).then_some((start, end));
        }
    }
    None
}

type Detail = NSDictionary<NSString, AnyObject>;

fn issue(text: &str, sentence: NSRange, row: &Detail) -> Option<Value> {
    // SAFETY: These immutable Foundation keys are present on every supported
    // macOS target. Treat each returned dictionary value as untyped.
    let (range_key, label_key, choices_key) = unsafe {
        (
            NSGrammarRange,
            NSGrammarUserDescription,
            NSGrammarCorrections,
        )
    };
    let hint = match row.objectForKey(range_key) {
        None => None,
        Some(v) => Some(v.downcast_ref::<NSValue>()?.get_range()?),
    };
    let (start, end) = offsets(text, sentence, hint)?;
    let description = row
        .objectForKey(label_key)
        .and_then(|v| {
            v.downcast_ref::<NSString>()
                .filter(|s| s.length() <= 512)
                .map(|s| s.to_string())
        })
        .filter(|s| single_line(s, 512))
        .unwrap_or_default();
    let mut suggestions = Vec::new();
    if let Some(v) = row.objectForKey(choices_key)
        && let Some(options) = v.downcast_ref::<NSArray>()
    {
        for entry in options.iter().take(20) {
            let Some(word) = entry
                .downcast_ref::<NSString>()
                .filter(|s| s.length() <= 256)
            else {
                continue;
            };
            let value = word.to_string();
            if single_line(&value, 256) && !suggestions.contains(&value) {
                suggestions.push(value);
                if suggestions.len() == 5 {
                    break;
                }
            }
        }
    }
    if description.is_empty() && suggestions.is_empty() {
        return None;
    }
    Some(json!({"start":start,"end":end,"description":description,"suggestions":suggestions}))
}

pub(crate) fn answer(query: Query, id: u64) -> Value {
    let mut result = json!({"type":"grammarResult","documentId":id,"serial":query.serial,
        "status":"unavailable","issues":[]});
    if !prose(&query.text) || query.serial == 0 {
        result["status"] = json!("invalid");
        return result;
    }
    if MainThreadMarker::new().is_none() {
        return result;
    }
    let checker = NSSpellChecker::sharedSpellChecker();
    let selected = if query.lang == "auto" {
        None
    } else {
        let installed: Vec<_> = checker
            .availableLanguages()
            .iter()
            .map(|s| s.to_string())
            .collect();
        let Some(name) = crate::spelling_language::language(&query.lang, "", &installed) else {
            return result;
        };
        Some(NSString::from_str(name))
    };
    let tag = NSSpellChecker::uniqueSpellDocumentTag();
    let text = NSString::from_str(&query.text);
    let mut details = None;
    // SAFETY: offset zero belongs to a nonempty NSString. AppKit documents
    // details as an optional NSArray of NSDictionary<NSString *, id>.
    let sentence = unsafe {
        checker.checkGrammarOfString_startingAt_language_wrap_inSpellDocumentWithTag_details(
            &text,
            0,
            selected.as_deref(),
            false,
            tag,
            Some(&mut details),
        )
    };
    checker.closeSpellDocumentWithTag(tag);
    if sentence.location == NSNotFound as usize {
        result["status"] = json!("none");
    } else if let Some(rows) = details {
        let hits: Vec<_> = rows
            .iter()
            .take(24)
            .filter_map(|row| issue(&query.text, sentence, &row))
            .take(6)
            .collect();
        if !hits.is_empty() {
            result["status"] = json!("issues");
            result["issues"] = json!(hits);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relative_ranges_are_bounded_utf16_and_never_split_graphemes() {
        let text = "🪴. I has e\u{301}.";
        let sentence = NSRange::new(4, 9);
        assert_eq!(
            offsets(text, sentence, Some(NSRange::new(2, 3))),
            Some((6, 9))
        );
        assert_eq!(offsets(text, sentence, None), Some((4, 13)));
        for bad in [
            NSRange::new(6, 1),
            NSRange::new(7, 1),
            NSRange::new(20, 1),
            NSRange::new(0, 0),
            NSRange::new(usize::MAX, 2),
        ] {
            assert_eq!(offsets(text, sentence, Some(bad)), None);
        }
        assert_eq!(offsets(text, NSRange::new(1, 2), None), None);
        assert_eq!(offsets(text, NSRange::new(usize::MAX, 2), None), None);
    }

    #[test]
    fn malformed_values_cannot_manufacture_a_sentence_edit() {
        let range = NSValue::new(NSRange::new(2, 3));
        let label = NSString::from_str("Check the verb");
        let first = NSString::from_str("have");
        let other = NSString::from_str("x\ny");
        let options = NSArray::<NSString>::from_slice(&[&first, &other, &first]);
        // SAFETY: Foundation's constant keys are immutable on macOS.
        let keys = unsafe {
            [
                NSGrammarRange,
                NSGrammarUserDescription,
                NSGrammarCorrections,
            ]
        };
        let items: [&AnyObject; 3] = [&range, &label, &options];
        let row = Detail::from_slices(&keys, &items);
        assert_eq!(
            issue("🪴. I has.", NSRange::new(4, 6), &row),
            Some(json!({"start":6,"end":9,"description":"Check the verb","suggestions":["have"]}))
        );
        let row = Detail::from_slices(&keys, &[&label, &label, &options]);
        assert!(issue("I has.", NSRange::new(0, 6), &row).is_none());
    }

    #[test]
    fn invalid_selection_never_calls_the_service_or_logs_text() {
        assert!(prose("He have a cat. 这里是中文。"));
        for text in [
            "",
            " ",
            "a\nb",
            "foo@example.org",
            "$math$",
            "[link]",
            "a|b",
            "a\u{2029}b",
            &"𠀀".repeat(257),
        ] {
            let request = Query {
                serial: 7,
                text: text.into(),
                lang: "auto".into(),
            };
            assert_eq!(
                answer(request, 3),
                json!({"type":"grammarResult","documentId":3,"serial":7,
                "status":"invalid","issues":[]})
            );
        }
        let message = crate::decode_ipc(
            r#"{"op":"checkGrammar","text":"Private sentence.","lang":"auto","serial":2,"documentId":17}"#,
        )
        .unwrap();
        assert!(!format!("{message:?}").contains("Private"));
        let mut session = crate::session::Session::default();
        assert_eq!(
            session.dispatch(message, |_| panic!()).unwrap().unwrap()["type"],
            "staleDocument"
        );
    }
}
