//! Return only editable prose. Candidates retain their exact UTF-16 spans so
//! applying a correction never reserializes Markdown or changes its escapes.
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};
use regex::Regex;
use std::sync::LazyLock;

static WORDS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"[\p{Latin}][\p{Latin}\p{M}]*(?:['’][\p{Latin}][\p{Latin}\p{M}]*)*").unwrap()
});
static SKIP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i)(?:[a-z][a-z0-9+.-]*://|www\.)[^\s<>]+|[\w+.-]+@[\w.-]+|:[a-z0-9_+-]{1,48}:|\\\([^\r\n]*?\\\)|\$[^$\r\n]+\$"
).unwrap()
});

pub(crate) fn words(text: &str) -> Result<Vec<[usize; 2]>, String> {
    if text.len() > 256 * 1024 {
        return Err("请选取较短的段落校对".into());
    }
    let (source, mut options) = crate::markup::prepare(text);
    options.insert(Options::ENABLE_MATH);
    let mut ranges = Vec::new();
    let mut blocked = SKIP.find_iter(text).peekable();
    let (mut cursor, mut units, mut literal) = (0, 0, 0);
    let mut links = Vec::new();
    for (event, span) in Parser::new_ext(&source, options).into_offset_iter() {
        match event {
            Event::Start(
                Tag::CodeBlock(_)
                | Tag::Image { .. }
                | Tag::MetadataBlock(_)
                | Tag::HtmlBlock
                | Tag::Table(_),
            ) => literal += 1,
            Event::End(
                TagEnd::CodeBlock
                | TagEnd::Image
                | TagEnd::MetadataBlock(_)
                | TagEnd::HtmlBlock
                | TagEnd::Table,
            ) => literal -= 1,
            Event::Start(Tag::Link { link_type, .. }) => {
                let skip = matches!(link_type, LinkType::Autolink | LinkType::Email);
                links.push(skip);
                literal += i32::from(skip)
            }
            Event::End(TagEnd::Link) => literal -= i32::from(links.pop().unwrap_or(false)),
            Event::Text(t) if literal == 0 && text.get(span.clone()) == Some(t.as_ref()) => {
                for w in WORDS.find_iter(&t) {
                    let start = span.start + w.start();
                    let end = span.start + w.end();
                    if start < cursor || end - start > 128 {
                        continue;
                    }
                    while blocked.peek().is_some_and(|r| r.end() <= start) {
                        blocked.next();
                    }
                    if blocked.peek().is_some_and(|r| r.start() < end) {
                        continue;
                    }
                    if [
                        text[..start].chars().next_back(),
                        text[end..].chars().next(),
                    ]
                    .into_iter()
                    .flatten()
                    .any(|c| c.is_ascii_digit() || matches!(c, '_' | '\\'))
                    {
                        continue;
                    }
                    units += text[cursor..start].encode_utf16().count();
                    cursor = end;
                    let a = units;
                    units += w.as_str().encode_utf16().count();
                    ranges.push([a, units]);
                }
            }
            _ => {}
        }
    }
    Ok(ranges)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn read(s: &str) -> Vec<String> {
        let utf = s.encode_utf16().collect::<Vec<_>>();
        words(s)
            .unwrap()
            .iter()
            .map(|&[a, z]| String::from_utf16(&utf[a..z]).unwrap())
            .collect()
    }
    #[test]
    fn prose_spans_follow_unicode_and_markdown() {
        let sample =
            "🦀我是**Rillmark**的 [writer](docs/today.md \"title\") and can't have e\u{301}lève’s.";
        assert_eq!(
            read(sample),
            [
                "Rillmark",
                "writer",
                "and",
                "can't",
                "have",
                "e\u{301}lève’s"
            ]
        );
        assert_eq!(words(sample).unwrap()[0], [6, 14]);
    }
    #[test]
    fn skips_literals_destinations_and_both_tex_delimiters() {
        let s = "---\nauthor: Somebody\n---\n\n# Yes\n\n~~~txt\nwrld\n~~~\n\n:smile: `hello` $\\text{alpha}$ \\(\\left[beta\\right]\\) ![alt](img.jpg)\n\n$$\ngamma\n$$\n\n<https://url.test> https://new.site/a_b x@y.io www.mail.com ok\n\n| header |\n|---|\n| table |";
        assert_eq!(read(s), ["Yes", "ok"]);
    }
    #[test]
    fn limited_to_bounded_paragraphs() {
        assert!(words(&"x".repeat(256 * 1024 + 1)).is_err());
        assert!(read("中文123 v1 2day foo_bar").is_empty());
    }
}
