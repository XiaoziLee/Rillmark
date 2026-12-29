//! Stream counts for normalized Markdown source (including link destinations
//! and code). Unlike rendered-word counts this does not allocate a parse tree.
use serde::{Deserialize, Serialize};
use unicode_segmentation::UnicodeSegmentation;

#[derive(Clone, Default, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default)]
pub struct Metrics {
    pub words: u64,
    pub characters: u64,
    pub breaks: u64,
    pub bytes: u64,
    pub graphemes: u64,
    #[serde(rename = "graphemesLimited")]
    pub graphemes_limited: bool,
    #[serde(skip_serializing_if = "String::is_empty")]
    tail: String,
    inside: bool,
}

impl Metrics {
    // Only the last extended cluster can merge with a following piece.
    // Keep the whole cluster (including ZWJ/RI context), never the page.
    // A malicious unbounded combining sequence must not grow checkpoints.
    const MAX_TAIL: usize = 128;

    fn clusters(&mut self, text: &str, characters: u64) {
        if text.is_empty() || self.graphemes_limited {
            return;
        }
        if self.tail.is_ascii() && text.is_ascii() {
            // CRLF pairs have already been counted as a single character.
            self.graphemes = self.graphemes.saturating_add(characters);
            self.tail.clear();
            if let Some(c) = text.chars().next_back().filter(|c| !c.is_ascii_control()) {
                self.tail.push(c);
            }
            return;
        }
        let mut joined = String::new();
        let whole = if self.tail.is_empty() {
            text
        } else {
            joined.reserve(self.tail.len() + text.len());
            joined.push_str(&self.tail);
            joined.push_str(text);
            self.graphemes = self.graphemes.saturating_sub(1);
            &joined
        };
        let mut last = "";
        for cluster in whole.graphemes(true) {
            self.graphemes = self.graphemes.saturating_add(1);
            last = cluster;
        }
        self.tail.clear();
        if last.len() > Self::MAX_TAIL {
            self.graphemes_limited = true;
        } else if !last.ends_with(|c: char| c.is_ascii_control()) {
            // A bare CR at an edited seam and a following LF are two
            // independent editor line breaks. Never re-join them here.
            self.tail.push_str(last);
        }
    }

    /// Physical boundaries never split CRLF. Newly adjacent CR and LF in
    /// separate edited pieces are intentionally two editor line breaks.
    pub fn feed(&mut self, page: u64, raw: &str, lines_only: bool) {
        let text = if page == 0 {
            raw.strip_prefix('\u{feff}').unwrap_or(raw)
        } else {
            raw
        };
        let bytes = text.as_bytes();
        let breaks = if memchr::memchr(b'\r', bytes).is_none() {
            memchr::memchr_iter(b'\n', bytes).count()
        } else {
            memchr::memchr2_iter(b'\r', b'\n', bytes)
                .filter(|&i| bytes[i] != b'\r' || bytes.get(i + 1) != Some(&b'\n'))
                .count()
        };
        self.breaks = self.breaks.saturating_add(breaks as u64);
        if lines_only {
            return;
        }
        self.bytes = self.bytes.saturating_add(raw.len() as u64);
        let mut characters = 0u64;
        let mut words = 0u64;
        let mut cr = false;
        for c in text.chars() {
            if !(cr && c == '\n') {
                characters += 1;
            }
            cr = c == '\r';
            if matches!(c as u32, 0x3400..=0x4dbf|0x4e00..=0x9fff|0xf900..=0xfaff|0x20000..=0x2fa1f|0x30000..=0x323af)
            {
                words += 1;
                self.inside = false;
            } else if c.is_alphanumeric() {
                words += u64::from(!self.inside);
                self.inside = true;
            } else if !matches!(c, '\'' | '’' | '\u{0300}'..='\u{036f}') {
                self.inside = false;
            }
        }
        self.characters = self.characters.saturating_add(characters);
        self.words = self.words.saturating_add(words);
        self.clusters(text, characters);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn streamed_metrics_match_single_pass_even_in_the_middle_of_a_word() {
        let parts = [
            "\u{feff}中don't st",
            "op\r\n😀\r",
            "测试𠮷\ncafe",
            "\u{0301}s",
        ];
        let mut expected = Metrics::default();
        expected.feed(0, &parts.concat(), false);
        assert_eq!((expected.words, expected.breaks), (7, 3));
        assert_eq!(
            expected.characters,
            parts.concat().chars().count() as u64 - 2
        );
        let mut stream = Metrics::default();
        for (page, part) in parts.iter().enumerate() {
            stream.feed(page as u64, part, false);
            stream = serde_json::from_str(&serde_json::to_string(&stream).unwrap()).unwrap();
        }
        assert_eq!(expected, stream);
    }

    #[test]
    fn line_only_lookup_does_not_count_the_document_or_merge_edits() {
        let mut m = Metrics::default();
        m.feed(0, "\u{feff}a\r\nb\rc\nd\r", true);
        m.feed(1, "\n🧪", true);
        assert_eq!((m.breaks, m.words, m.characters), (5, 0, 0));
        assert_eq!((m.bytes, m.graphemes), (0, 0));
    }

    #[test]
    fn serialized_checkpoints_preserve_clusters_at_any_scalar_boundary() {
        let source = "\u{feff}👨‍👩‍👧‍👦🇨🇳🇯🇵a\u{301}क्‍ष👩🏽‍💻\r\nx";
        let mut expected = Metrics::default();
        expected.feed(0, source, false);
        assert_eq!(expected.bytes, source.len() as u64);
        assert_eq!(
            expected.graphemes,
            source[3..].graphemes(true).count() as u64
        );
        let mut stream = Metrics::default();
        for (page, c) in source.replace("\r\n", "\n").chars().enumerate() {
            stream.feed(page as u64, &c.to_string(), false);
            stream = serde_json::from_str(&serde_json::to_string(&stream).unwrap()).unwrap();
        }
        assert_eq!(stream.bytes + 1, expected.bytes);
        assert_eq!(stream.graphemes, expected.graphemes);
        assert_eq!(stream.characters, expected.characters);
        let mut edited = Metrics::default();
        edited.feed(0, "a\r", false);
        edited.feed(1, "\nb", false);
        assert_eq!((edited.graphemes, edited.breaks), (4, 2));
    }

    #[test]
    fn a_pathological_trailing_cluster_does_not_enter_a_checkpoint() {
        let mut m = Metrics::default();
        m.feed(0, &("e".to_owned() + &"\u{301}".repeat(65_536)), false);
        assert!(m.graphemes_limited);
        assert!(m.tail.is_empty());
        m.feed(1, "z", false);
        assert_eq!(m.characters, 65_538);
        assert!(serde_json::to_string(&m).unwrap().len() < 256);
    }
}
