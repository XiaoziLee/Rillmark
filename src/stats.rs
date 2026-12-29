//! Count source characters separately from visible words. URLs and style
//! delimiters are excluded from words. Chinese ideographs count individually.
use pulldown_cmark::{Event, Parser};
use serde::Serialize;
use unicode_segmentation::UnicodeSegmentation;

/// UTF-16 range of a user-perceived character for WebViews without a
/// segmenter. A position inside a surrogate pair belongs to that cluster.
pub(crate) fn grapheme_at(text: &str, index: usize) -> Option<[usize; 2]> {
    let mut start = 0;
    for cluster in text.graphemes(true) {
        let end = start + cluster.encode_utf16().count();
        if index < end {
            return Some([start, end]);
        }
        start = end;
    }
    None
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Stats {
    pub words: usize,
    pub characters: usize,
    pub lines: usize,
    pub bytes: usize,
    pub graphemes: usize,
    pub visible: usize,
}

fn ideograph(c: char) -> bool {
    matches!(c as u32, 0x3400..=0x4dbf|0x4e00..=0x9fff|0xf900..=0xfaff|0x20000..=0x2fa1f|0x30000..=0x323af)
}

pub fn count(text: &str) -> Stats {
    let (source, options) = crate::markup::prepare(text);
    let mut words = 0;
    let mut inside = false;
    let mut visible = 0;
    let mut run = String::new();
    // Join adjacent inline text before segmentation. A formatting boundary
    // need not be a character boundary, e.g. an accent following emphasis.
    let flush = |run: &mut String| {
        let count = run
            .graphemes(true)
            .filter(|g| !matches!(*g, "\n" | "\r" | "\r\n"))
            .count();
        run.clear();
        count
    };
    for ev in Parser::new_ext(&source, options) {
        match ev {
            Event::Text(s) | Event::Code(s) => {
                run.push_str(&s);
                for ch in s.chars() {
                    if ideograph(ch) {
                        words += 1;
                        inside = false
                    } else if ch.is_alphanumeric() {
                        if !inside {
                            words += 1
                        }
                        inside = true
                    } else if !matches!(ch, '\'' | '’' | '\u{0300}'..='\u{036f}') {
                        inside = false
                    }
                }
            }
            Event::SoftBreak
            | Event::HardBreak
            | Event::Rule
            | Event::Start(
                pulldown_cmark::Tag::Paragraph
                | pulldown_cmark::Tag::Item
                | pulldown_cmark::Tag::Heading { .. }
                | pulldown_cmark::Tag::TableCell
                | pulldown_cmark::Tag::CodeBlock(_),
            ) => {
                inside = false;
                visible += flush(&mut run);
            }
            _ => {}
        }
    }
    Stats {
        words,
        characters: text.chars().count(),
        lines: 1 + text.bytes().filter(|c| *c == b'\n').count(),
        bytes: text.len(),
        graphemes: text.graphemes(true).count(),
        visible: visible + flush(&mut run),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combining_marks_and_emoji_share_one_deletion_range() {
        for token in ["👨‍👩‍👧‍👦", "e\u{301}", "👨🏽‍💻", "🇨🇳", "1️⃣"]
        {
            let text = format!("头{token}尾");
            let end = 1 + token.encode_utf16().count();
            for i in 1..end {
                assert_eq!(grapheme_at(&text, i), Some([1, end]));
            }
            assert_eq!(grapheme_at(&text, end), Some([end, end + 1]));
            assert_eq!(grapheme_at(&text, end + 1), None);
        }
    }
    #[test]
    fn source_fragment_seam_keeps_the_ascii_neighbour_of_a_joined_emoji() {
        let head = "x".repeat(4096);
        let text = format!("{head}👩🏽‍💻{}", "y".repeat(4096));
        assert_eq!(grapheme_at(&text, 4095), Some([4095, 4096]));
        for at in 4096..4103 {
            assert_eq!(grapheme_at(&text, at), Some([4096, 4103]));
        }
        assert_eq!(grapheme_at(&text, 4103), Some([4103, 4104]));
    }

    #[test]
    fn count_source_scalars_separately() {
        assert_eq!(
            count("中文🧪\n"),
            Stats {
                words: 2,
                characters: 4,
                lines: 2,
                bytes: 11,
                graphemes: 4,
                visible: 3,
            }
        );
        assert_eq!(
            count("[**星河**](https://example.com) 和 don't stop").words,
            5
        );
        assert_eq!(count("我是𠮷").words, 3);
    }
    #[test]
    fn marks_family_links_and_code_have_distinct_source_and_visible_totals() {
        let text = "👨‍👩‍👧‍👦e\u{301}\n[甲](https://example.org) **乙** \x60x\x60";
        let stats = count(text);
        assert_eq!(stats.visible, 7);
        assert_eq!(stats.characters, stats.graphemes + 7);
        assert_eq!(stats.bytes, text.len());
        assert_eq!(stats.words, 4);
        assert_eq!(count("**e**\u{301}").visible, 1);
        assert_eq!(count("~~~js\nlet x\n~~~").visible, 5);
    }
    #[test]
    fn ignores_delimiters_and_resets_at_cell_boundaries() {
        assert_eq!(count("|ab|cd|\n|---|---|\n|1|2|").words, 4);
        assert_eq!(count("一 **word**\n\n- [x] OK").words, 3);
        assert_eq!(count("").words, 0);
    }
}
