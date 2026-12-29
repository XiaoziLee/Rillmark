//! Project aliases into Unicode in plain text events, keeping Markdown offsets.
//! The single-file app may be copied without the other release notices.
use std::sync::OnceLock;

const DATA: &str = concat!(
    include_str!("../../assets/emoji/LICENSE"),
    "\n",
    include_str!("../../assets/emoji/aliases.tsv")
);
const MAX_NAME: usize = 48;
type Entry = (&'static str, &'static str);

fn dictionary() -> &'static [Entry] {
    static INDEX: OnceLock<Vec<Entry>> = OnceLock::new();
    INDEX.get_or_init(|| {
        DATA.lines()
            .filter_map(|row| row.split_once('\t'))
            .collect()
    })
}

fn valid(b: u8) -> bool {
    b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'+' | b'-' | b'_')
}

// Chinese prose does not normally separate words with spaces. Reject ASCII word
// interiors and paths, while allowing punctuation and adjacent :one::two:.
fn boundary(b: u8) -> bool {
    !b.is_ascii_alphanumeric() && !matches!(b, b'_' | b'/' | b'\\' | b'@')
}

/// Called only while typing an alias. An unfinished code span or formula may
/// not yet be recognized by Markdown, so also check the open delimiters.
pub(crate) fn suggestions(prefix: &str) -> Vec<Entry> {
    if prefix.len() > 131_072 {
        return vec![];
    }
    let Some((left, word)) = prefix.rsplit_once(':') else {
        return vec![];
    };
    if !(1..=MAX_NAME).contains(&word.len())
        || !word.bytes().all(valid)
        || left.as_bytes().last().is_some_and(|&b| !boundary(b))
        || !crate::smart::plain(left)
        || left
            .rsplit(char::is_whitespace)
            .next()
            .is_some_and(|token| token.contains("://"))
        || ["---\n", "+++\n", "$$", "\\["]
            .iter()
            .any(|s| left.trim_start().starts_with(s))
    {
        return vec![];
    }
    // Containers such as quoted, indented or tilde-fenced code can still be
    // part of an active paragraph while the user is building a new block.
    let parser = pulldown_cmark::Parser::new_ext(prefix, pulldown_cmark::Options::ENABLE_TABLES);
    for (event, span) in parser.into_offset_iter() {
        if span.end == prefix.len()
            && matches!(
                event,
                pulldown_cmark::Event::Start(
                    pulldown_cmark::Tag::CodeBlock(_)
                        | pulldown_cmark::Tag::HtmlBlock
                        | pulldown_cmark::Tag::Image { .. }
                )
            )
        {
            return vec![];
        }
    }
    let index = dictionary();
    let start = index.partition_point(|&(name, _)| name < word);
    let mut hits: Vec<_> = index[start..]
        .iter()
        .copied()
        .take_while(|&(name, _)| name.starts_with(word))
        .collect();
    // Prefer an exact spelling first, then familiar short names. Avoid
    // filling a narrow menu with several spellings for one symbol.
    let common = [
        "smile",
        "heart",
        "joy",
        "thumbsup",
        "thumbsdown",
        "wave",
        "tada",
        "rocket",
        "fire",
        "sparkles",
        "laughing",
        "grin",
        "ok_hand",
        "warning",
        "white_check_mark",
        "pray",
        "100",
    ];
    hits.sort_unstable_by_key(|&(name, _)| {
        (
            name != word,
            common
                .iter()
                .position(|&key| key == name)
                .unwrap_or(common.len()),
            name.len(),
            name,
        )
    });
    let mut result = Vec::new();
    for entry in hits {
        if !result.iter().any(|&(_, glyph)| glyph == entry.1) {
            result.push(entry);
            if result.len() == 8 {
                break;
            }
        }
    }
    result
}

fn visit(text: &str, mut found: impl FnMut(usize, usize, &'static str)) {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        // i may be on a continuation byte. Only slice at ASCII colons.
        if bytes[i] != b':' || (i != 0 && !boundary(bytes[i - 1])) {
            i += 1;
            continue;
        }
        let start = i + 1;
        i = start;
        while i < bytes.len() && valid(bytes[i]) {
            i += 1;
        }
        if !(1..=MAX_NAME).contains(&(i - start))
            || bytes.get(i) != Some(&b':')
            || bytes.get(i + 1).is_some_and(|&b| !boundary(b))
        {
            continue;
        }
        let name = &text[start..i];
        let entries = dictionary();
        if let Ok(pos) = entries.binary_search_by_key(&name, |&(key, _)| key) {
            found(start - 1, i + 1, entries[pos].1);
            i += 1;
        }
    }
}

pub(super) fn expand(text: &str) -> Option<String> {
    let mut last = 0;
    let mut result = String::new();
    visit(text, |start, end, glyph| {
        result.push_str(&text[last..start]);
        result.push_str(glyph);
        last = end;
    });
    if last == 0 {
        return None;
    }
    result.push_str(&text[last..]);
    Some(result)
}

/// Reconstruct the substitutions in one clicked block on demand. Source spans
/// are in UTF-16 and never split an alias, even for a joined emoji sequence.
pub(crate) fn locations(text: &str, inline: bool) -> Vec<(usize, usize, &'static str)> {
    use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
    let mut locations = Vec::new();
    let (source, mut options) = super::prepare(text);
    options.set(Options::ENABLE_MATH, inline);
    let (mut last, mut units) = (0, 0);
    let mut append = |start: usize, end: usize, glyph: &'static str| {
        if start < last {
            return;
        }
        units += text[last..start].encode_utf16().count();
        let begin = units;
        units += end - start; // All matched spellings are ASCII.
        locations.push((begin, units, glyph));
        last = end;
    };
    let mut literal = 0;
    for (event, span) in Parser::new_ext(&source, options).into_offset_iter() {
        match event {
            Event::Start(Tag::CodeBlock(_) | Tag::Image { .. } | Tag::MetadataBlock(_)) => {
                literal += 1
            }
            Event::End(TagEnd::CodeBlock | TagEnd::Image | TagEnd::MetadataBlock(_)) => {
                literal -= 1
            }
            Event::Text(value)
                if literal == 0 && value.contains(':') && value.as_ref() == &text[span.clone()] =>
            {
                let escaped = value.starts_with(':')
                    && text[..span.start]
                        .bytes()
                        .rev()
                        .take_while(|b| *b == b'\\')
                        .count()
                        % 2
                        == 1;
                if escaped {
                    append(span.start - 1, span.start + 1, ":");
                }
                let base = span.start + usize::from(escaped);
                visit(&text[base..span.end], |start, end, glyph| {
                    append(base + start, base + end, glyph)
                });
            }
            _ => {}
        }
    }
    locations
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::{Syntax, render, render_with};
    use math_core::TaggingStrategy;

    #[test]
    fn bundled_rows_are_bounded_sorted_and_inert() {
        let rows = dictionary();
        assert_eq!(rows.len(), 2472);
        assert!(rows.windows(2).all(|pair| pair[0].0 < pair[1].0));
        for &(name, emoji) in rows {
            assert!((1..=MAX_NAME).contains(&name.len()) && name.bytes().all(valid));
            assert!(
                !emoji.is_empty()
                    && emoji.chars().all(|c| !c.is_control()
                        && (!c.is_ascii() || c.is_ascii_digit() || matches!(c, '#' | '*'))),
                "{name}"
            );
        }
    }

    #[test]
    fn completion_respects_incomplete_code_math_and_url_contexts() {
        for prefix in [
            "\x60:smi",
            "~~~rust\n:smi",
            "> ~~~\n> :smi",
            "    :smi",
            "---\ntitle: :smi",
            r"\:smi",
            r"\( :smi",
            r"$\text{:smi",
            "[图](./:smi",
            "https://x?q=:smi",
            "name:smi",
            "12:30",
            ":smile:",
        ] {
            assert!(suggestions(prefix).is_empty(), "{prefix}");
        }
        for prefix in [
            "你好:smi",
            "😄:smi",
            "\x60代码\x60 :smi",
            "$x$ :smi",
            ":joy::smi",
        ] {
            assert_eq!(suggestions(prefix)[0], ("smile", "😄"));
        }
    }

    #[test]
    fn completion_is_bounded_unique_and_exact_first() {
        assert_eq!(suggestions(":heart")[0].0, "heart");
        assert_eq!(suggestions("好:+")[0], ("+1", "👍"));
        let found = suggestions(":s");
        assert_eq!(found.len(), 8);
        for (i, &(name, glyph)) in found.iter().enumerate() {
            assert!(name.starts_with('s'));
            assert!(!found[..i].iter().any(|item| item.1 == glyph));
        }
    }

    #[test]
    fn clicked_prose_locations_skip_literal_aliases_and_use_utf16() {
        let source =
            "😄:joy: \x60:joy:\x60 $:joy:$ :woman_technologist: \\:heart: ![:joy:](/img.png)";
        let result = locations(source, true);
        let utf16: Vec<_> = source.encode_utf16().collect();
        let spans: Vec<_> = result
            .iter()
            .map(|&(from, to, glyph)| (String::from_utf16(&utf16[from..to]).unwrap(), glyph))
            .collect();
        assert_eq!(
            spans,
            vec![
                (":joy:".to_string(), "😂"),
                (":woman_technologist:".to_string(), "👩‍💻"),
                ("\\:".to_string(), ":")
            ]
        );
    }

    #[test]
    fn chinese_neighbors_compound_names_and_source_ranges() {
        let s = "😆今天:smile:好:heart_eyes::+1:，:woman_technologist:！ :cn: :not_an_alias:";
        let result = render(s, false);
        assert_eq!(
            result[0].html,
            "<p>😆今天😄好😍👍，👩‍💻！ 🇨🇳 :not_an_alias:</p>\n"
        );
        assert_eq!(result[0].end, s.encode_utf16().count());
        let disabled = render_with(
            s,
            false,
            TaggingStrategy::None,
            Syntax {
                emoji: Some(false),
                ..Syntax::default()
            },
        );
        assert_eq!(disabled[0].html, format!("<p>{s}</p>\n"));
        assert_eq!(
            expand("20:30 A:smile:B :100:kg file/:rocket: http://x/:smile:"),
            None
        );
    }

    #[test]
    fn only_prose_projects_aliases() {
        let source = "---\ntitle: :smile:\n---\n\n\\:smile: :smile: \x60:smile:\x60 $\\text{:smile:}$ ![:smile:](./:smile:.jpg)\n\n~~~js\n:smile:\n~~~\n\n$$\n\\text{:smile:}\n$$";
        let blocks = render(source, true);
        assert_eq!(blocks.len(), 4);
        assert!(blocks[0].html.contains("title: :smile:"));
        let html = &blocks[1].html;
        assert!(
            html.starts_with("<p>:smile: 😄 <code>:smile:</code>"),
            "{html}"
        );
        assert_eq!(html.matches('😄').count(), 1);
        assert!(html.contains("data-path=\"./:smile:.jpg\" alt=\":smile:\""));
        assert!(blocks[2].html.contains(":smile:"));
        assert!(!blocks[3].html.contains('😄'));
    }

    #[test]
    fn safe_composition_with_existing_formats() {
        let result = render_with(
            "**:heart:** ==:joy:== & <script>:fire:</script> [点击:rocket:](./:rocket:.md)",
            false,
            TaggingStrategy::None,
            Syntax {
                highlight: true,
                ..Syntax::default()
            },
        );
        let html = &result[0].html;
        assert!(
            html.contains(
                "<strong>❤️</strong> <mark>😂</mark> &amp; &lt;script&gt;🔥&lt;/script&gt;"
            ),
            "{html}"
        );
        assert!(html.contains("title=\"./:rocket:.md\""));
        assert!(html.contains("点击🚀</a>"));
    }
}
