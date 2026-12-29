//! A manually requested, single-word NSSpellChecker query. Do not learn,
//! ignore, change language settings, or reuse an AppKit document tag.
use crate::spelling_language::language;
use objc2::MainThreadMarker;
use objc2_app_kit::NSSpellChecker;
use objc2_foundation::{NSNotFound, NSRange, NSString};
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::LazyLock;

#[derive(Deserialize)]
pub(crate) struct Lookup {
    serial: u32,
    word: String,
    lang: String,
}

impl std::fmt::Debug for Lookup {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Lookup")
            .field("serial", &self.serial)
            .finish_non_exhaustive()
    }
}

fn valid(s: &str) -> bool {
    static WORD: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"\A\p{Latin}[\p{Latin}\p{M}]*(?:['’]\p{Latin}[\p{Latin}\p{M}]*)*\z").unwrap()
    });
    s.len() <= 128 && s.encode_utf16().count() <= 64 && WORD.is_match(s)
}

fn candidates(word: &str, items: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut accepted = Vec::new();
    for item in items.into_iter().take(40) {
        if item != word && valid(&item) && !accepted.contains(&item) {
            accepted.push(item);
            if accepted.len() == 7 {
                break;
            }
        }
    }
    accepted
}

pub(crate) fn answer(request: Lookup, document_id: u64) -> Value {
    let mut reply = json!({"type":"spellWord","serial":request.serial,"documentId":document_id,
        "status":"invalid","suggestions":[]});
    if !valid(&request.word) {
        return reply;
    }
    reply["status"] = json!("unavailable");
    if MainThreadMarker::new().is_none() {
        return reply;
    }
    let checker = NSSpellChecker::sharedSpellChecker();
    let installed: Vec<_> = checker
        .availableLanguages()
        .iter()
        .map(|s| s.to_string())
        .collect();
    let Some(lang) = language(&request.lang, &checker.language().to_string(), &installed) else {
        return reply;
    };
    reply["language"] = json!(lang.replace('_', "-"));
    let native_lang = NSString::from_str(lang);
    let word = NSString::from_str(&request.word);
    let tag = NSSpellChecker::uniqueSpellDocumentTag();
    // SAFETY: Starting at offset zero always lies in this non-empty NSString.
    // The optional word count output is omitted (a null pointer).
    let range = unsafe {
        checker.checkSpellingOfString_startingAt_language_wrap_inSpellDocumentWithTag_wordCount(
            &word,
            0,
            Some(&native_lang),
            false,
            tag,
            std::ptr::null_mut(),
        )
    };
    if range.location == NSNotFound as usize {
        reply["status"] = json!("ok");
    } else if range == NSRange::new(0, request.word.encode_utf16().count()) {
        reply["status"] = json!("issue");
        if let Some(rows) = checker.guessesForWordRange_inString_language_inSpellDocumentWithTag(
            range,
            &word,
            Some(&native_lang),
            tag,
        ) {
            reply["suggestions"] = json!(candidates(
                &request.word,
                rows.iter().map(|item| item.to_string())
            ));
        }
    } else {
        // Never expand a suggestion for only part of an apostrophized word.
        reply["status"] = json!("partial");
    }
    checker.closeSpellDocumentWithTag(tag);
    reply
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_one_editable_latin_word_can_reach_the_service() {
        for s in ["L’été", "can't", "e\u{301}te\u{301}", "Straße"] {
            assert!(valid(s), "{s}")
        }
        for s in [
            "",
            "two words",
            "word\n",
            "'hi",
            "中文",
            "<i>",
            "foo@example.org",
            "foo/md",
            "a1",
            "abc_",
            "word–test",
        ] {
            let r = answer(
                Lookup {
                    serial: 6,
                    word: s.into(),
                    lang: "auto".into(),
                },
                12,
            );
            assert_eq!(
                r,
                json!({"type":"spellWord","serial":6,"documentId":12,"status":"invalid","suggestions":[]})
            );
        }
        assert!(valid(&"é".repeat(64)));
        assert!(!valid(&"x".repeat(65)));
    }
    #[test]
    fn respect_requested_and_installed_locales() {
        let installed = ["en", "en_US", "en_GB", "pt_PT", "fr"].map(String::from);
        assert_eq!(language("auto", "en-GB", &installed), Some("en_GB"));
        assert_eq!(language("en-US", "fr", &installed), Some("en_US"));
        assert_eq!(language("en-US", "fr", &installed[..1]), Some("en"));
        assert_eq!(language("en-GB", "fr", &installed[..1]), None);
        assert_eq!(language("fr-FR", "en", &installed), Some("fr"));
        assert_eq!(language("pt-BR", "en", &installed), None);
        assert_eq!(language("arbitrary", "fr", &installed), None);
    }
    #[test]
    fn suggestions_are_literal_bounded_replacements() {
        let samples = [
            "test",
            "tEst",
            "test",
            "two words",
            "</script>",
            "test1",
            "text",
            "text",
            "test'",
        ];
        assert_eq!(
            candidates("test", samples.map(String::from)),
            ["tEst", "text"]
        );
        assert_eq!(
            candidates("test", ('a'..='z').map(|ch| ch.to_string())).len(),
            7
        );
    }
}
