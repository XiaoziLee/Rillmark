//! A format shortcut acts on a contiguous writing run, not the dictionary
//! word selected by double-click or Command-D. Offsets stay in UTF-16.
use super::{byte, units};
use unicode_segmentation::UnicodeSegmentation;

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Han,
    Word,
}

fn classify(s: &str) -> Option<Kind> {
    let c = s.chars().next()?;
    if s.contains(['\u{200d}', '\u{20e3}']) {
        return None;
    }
    if matches!(c,'\u{3400}'..='\u{4dbf}'|'\u{4e00}'..='\u{9fff}'|'\u{f900}'..='\u{faff}'|'\u{20000}'..='\u{323af}')
    {
        Some(Kind::Han)
    } else if c.is_alphanumeric() || c == '_' {
        Some(Kind::Word)
    } else {
        None
    }
}

pub(crate) fn range(s: &str, at: usize) -> Option<[usize; 2]> {
    let pos = byte(s, at)?;
    let mut runs = s.grapheme_indices(true).peekable();
    let mut previous = None;
    while let Some((from, first)) = runs.next() {
        if pos < from {
            break;
        }
        let Some(kind) = classify(first) else {
            continue;
        };
        while runs
            .next_if(|(_, part)| classify(part) == Some(kind))
            .is_some()
        {}
        let end = runs.peek().map_or(s.len(), |(i, _)| *i);
        if from <= pos && pos <= end {
            let a = units(&s[..from]);
            // At a Han/Latin boundary take the run on the right. At a
            // space or punctuation boundary keep the run on the left.
            previous = Some([a, a + units(&s[from..end])]);
            if pos < end {
                break;
            }
        }
    }
    previous
}

#[cfg(test)]
mod tests {
    use super::*;
    fn marked(marked: &str, expected: Option<&str>) {
        let (left, right) = marked.split_once('|').unwrap();
        let full = format!("{left}{right}");
        let result = range(&full, units(left))
            .map(|[a, b]| &full[byte(&full, a).unwrap()..byte(&full, b).unwrap()]);
        assert_eq!(result, expected, "{marked}");
    }
    #[test]
    fn mac_11418_format_commands() {
        for (input, output) in [
            ("今天看|到晨光", "今天看到晨光"),
            ("题目|", "题目"),
            ("观察 sunr|ise 之后", "sunrise"),
            ("观察 |sunrise", "sunrise"),
            ("观察 sunrise| 之后", "sunrise"),
            ("|sunrise light", "sunrise"),
            ("早晨|ABC123", "ABC123"),
            ("ABC|晨光", "晨光"),
            ("变量 abc_23|-def", "abc_23"),
            ("变量 abc_23-|def", "def"),
            ("下雨了，明天|再看", "明天再看"),
        ] {
            marked(input, Some(output))
        }
        for input in ["|", "光与影。|", "光 | 今天", "题目「晨光」|", "晴🌙|"] {
            marked(input, None)
        }
    }
    #[test]
    fn do_not_split_graphemes_or_take_an_emoji_as_a_number() {
        marked("🍀 e\u{301}cl|air", Some("e\u{301}clair"));
        marked("🌅𠀋|山", Some("𠀋山"));
        marked("1\u{fe0f}\u{20e3}|", None);
        assert_eq!(range("🌅晨光", 1), None);
        assert_eq!(range("word", 8), None);
    }
}
