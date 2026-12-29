//! Some local speech engines truncate long utterances. Bound each request in
//! UTF-16 units while preserving the exact selection and whole graphemes.
use unicode_segmentation::UnicodeSegmentation;

const LIMIT: usize = 180;

pub fn parts(mut text: &str) -> Result<Vec<&str>, &'static str> {
    if text.len() > 256 * 1024 {
        return Err("请选择 256 KiB 以内的内容朗读");
    }
    let mut result = Vec::new();
    while !text.is_empty() {
        let (mut end, mut units, mut sentence, mut word) = (0, 0, 0, 0);
        for (pos, cluster) in text.grapheme_indices(true) {
            units += cluster.encode_utf16().count();
            if units > LIMIT {
                break;
            }
            end = pos + cluster.len();
            if matches!(
                cluster,
                "。" | "！" | "？" | "!" | "?" | "…" | "\r\n" | "\n" | "\r"
            ) || (cluster == "." && text[end..].starts_with(char::is_whitespace))
            {
                sentence = end;
            } else if cluster.starts_with(char::is_whitespace)
                || matches!(cluster, "，" | "、" | "," | "；" | ";")
            {
                word = end;
            }
        }
        if end == 0 {
            return Err("选区内有过长的组合字符，请调整选区");
        }
        if end != text.len() {
            if sentence != 0 {
                end = sentence;
            } else if word != 0 {
                end = word;
            }
        }
        let (part, rest) = text.split_at(end);
        result.push(part);
        text = rest;
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pauses_at_sentence_boundaries_before_words() {
        let input = format!(
            "价格 2.45 元。{}，三 个{}",
            "文".repeat(100),
            "字".repeat(100)
        );
        let out = parts(&input).unwrap();
        assert_eq!(out[0], "价格 2.45 元。");
        assert!(out[1].ends_with("三 "));
        assert_eq!(out.concat(), input);
    }

    #[test]
    fn never_separates_crlf_accents_or_family_emoji() {
        for cluster in ["\r\n", "e\u{301}", "👩🏽‍👩🏻‍👧‍👦", "🇨🇳"] {
            let input = format!("{}{}尾", "文".repeat(LIMIT - 1), cluster);
            let out = parts(&input).unwrap();
            assert_eq!(out.len(), 2);
            assert!(out[1].starts_with(cluster));
            assert_eq!(out.concat(), input);
        }
        let input = "😀".repeat(4000);
        assert!(
            parts(&input)
                .unwrap()
                .iter()
                .all(|p| p.encode_utf16().count() <= LIMIT)
        );
    }

    #[test]
    fn rejects_oversize_without_a_partial_utterance() {
        assert!(parts("").unwrap().is_empty());
        assert!(parts(&"\u{301}".repeat(LIMIT + 1)).is_err());
        assert!(parts(&"a".repeat(256 * 1024 + 1)).is_err());
    }
}
