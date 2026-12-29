//! A reference definition is a single source write even when many image
//! or prose tokens use it. Consider only literal local paths. Moving a link
//! never changes its title, optional angle brackets or heading fragment.
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag};
use serde::Serialize;
use std::collections::BTreeMap;
#[derive(Serialize, Debug)]
pub(crate) struct Usage {
    start: usize,
    end: usize,
    label: String,
    count: usize,
    picture: bool,
}

pub(crate) fn paths(text: &str, inline: bool) -> Result<Vec<Usage>, String> {
    if !text.contains("]:") {
        return Ok(vec![]);
    }
    let (markdown, mut options) = super::prepare(text);
    options.set(Options::ENABLE_MATH, inline);
    let mut events = Parser::new_ext(&markdown, options).into_offset_iter();
    let mut rows = BTreeMap::new();
    while let Some((event, _)) = events.next() {
        let (id, kind, picture) = match event {
            Event::Start(Tag::Image { id, link_type, .. }) => (id, link_type, true),
            Event::Start(Tag::Link { id, link_type, .. }) => (id, link_type, false),
            _ => continue,
        };
        if !matches!(
            kind,
            LinkType::Reference | LinkType::Collapsed | LinkType::Shortcut
        ) {
            continue;
        }
        let Some(def) = events.reference_definitions().get(&id) else {
            continue;
        };
        if rows.len() >= 1024 && !rows.contains_key(&def.span.start) {
            return Err("本文引用定义超过 1,024 项，请手动检查路径".into());
        }
        let row = rows
            .entry(def.span.start)
            .or_insert_with(|| (def.span.end, def.dest.to_string(), 0usize, false, false));
        row.2 += 1;
        row.3 |= picture;
        row.4 |= !picture;
    }
    let mut result = Vec::new();
    let (mut byte, mut units) = (0, 0);
    for (at, (end, dest, count, picture, document)) in rows {
        if at < byte
            || dest.is_empty()
            || dest.len() > 4096
            || dest.starts_with('/')
            || dest.contains([':', '\\', '?'])
            || dest.chars().any(char::is_control)
            || document && !super::document_link(&dest)
            || picture && dest.contains('#')
        {
            continue;
        }
        let path = dest.split('#').next().unwrap_or("");
        if !path
            .rsplit('/')
            .next()
            .is_some_and(|name| name.contains('.'))
        {
            continue;
        }
        let raw = &text[at..end];
        let Some((label, tail)) = raw.strip_prefix('[').and_then(|s| s.split_once("]:")) else {
            continue;
        };
        if label.contains(['\\', '\n', '\r']) {
            continue;
        }
        let tail = tail.trim_start_matches([' ', '\t', '\r', '\n']);
        let angle = tail.starts_with('<');
        let body = tail.strip_prefix('<').unwrap_or(tail);
        let Some(after) = body.strip_prefix(&dest) else {
            continue;
        };
        if angle && !after.starts_with('>')
            || !angle && !after.is_empty() && !after.starts_with(char::is_whitespace)
        {
            continue;
        }
        let from = end - body.len();
        let start = units + text[byte..from].encode_utf16().count();
        units = start + path.encode_utf16().count();
        byte = from + path.len();
        result.push(Usage {
            start,
            end: units,
            label: label.into(),
            count,
            picture,
        });
    }
    Ok(result)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn many_references_share_one_path_but_keep_anchors_and_titles() {
        let raw = "🌏 [出处][A] [A][] [a] ![封面][图] ![图]\n\n[A]: <../笔记 一.md#标题> \"说明\"\n\n[a]: b.md\n\n[图]:\n  ./图.png '标题'\n";
        let rows = paths(raw, true).unwrap();
        let utf = raw.encode_utf16().collect::<Vec<_>>();
        let data = rows
            .iter()
            .map(|r| {
                (
                    String::from_utf16(&utf[r.start..r.end]).unwrap(),
                    r.count,
                    r.picture,
                )
            })
            .collect::<Vec<_>>();
        assert_eq!(
            data,
            vec![
                ("../笔记 一.md".into(), 3, false),
                ("./图.png".into(), 2, true)
            ]
        );
    }
    #[test]
    fn unused_definitions_literals_nonlocal_destinations_and_short_names_are_untouched() {
        let raw = "`[code]` [url] [short] [fragment] ![abs] [html]\n\n[code]: ignored.md\n[url]: https://example.org/\n[short]: page\n[fragment]: #节\n[abs]: /目录/a.png\n[html]: a&amp;b.md\n\n~~~\n[code]\n~~~";
        assert!(paths(raw, false).unwrap().is_empty());
    }
}
