//! Index reference-style links without rendering their destinations. Offsets
//! are relative to the scan window, including a possible carried literal.
use super::{Context, ranges::carried_fence_bytes};
use crate::markup;
use pulldown_cmark::Parser;
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Definition {
    pub start: usize,
    pub end: usize,
    pub label: String,
    pub dest: String,
    pub title: String,
}
pub fn scan_references(
    text: &str,
    meta: Option<&Context>,
    last: bool,
) -> Result<Vec<Definition>, String> {
    if !text.contains("]:") {
        return Ok(vec![]);
    }
    let skip = carried_fence_bytes(text, meta);
    let (masked, options, open) = markup::prepare_window(&text[skip..]);
    let end = if last {
        masked.len()
    } else {
        open.unwrap_or(masked.len())
    };
    let parser = Parser::new_ext(&masked[..end], options);
    let mut defs = parser.reference_definitions().iter().collect::<Vec<_>>();
    if defs.len() > 16384 {
        return Err("引用链接定义超过容量".into());
    }
    defs.sort_unstable_by_key(|(_, def)| def.span.start);
    let mut result = Vec::with_capacity(defs.len());
    let (mut from, mut units, mut bytes) = (0, 0, 0);
    for (label, def) in defs {
        let span = skip + def.span.start..skip + def.span.end;
        if span.start < from || !last && span.end == text.len() {
            continue;
        }
        let title = def.title.as_deref().unwrap_or_default();
        bytes += label.len() + def.dest.len() + title.len();
        if bytes > 2 * 1024 * 1024 {
            return Err("引用链接定义内容超过 2 MiB".into());
        }
        let start = units + text[from..span.start].encode_utf16().count();
        units = start + text[span.clone()].encode_utf16().count();
        from = span.end;
        result.push(Definition {
            start,
            end: units,
            label: label.into(),
            dest: def.dest.to_string(),
            title: title.into(),
        });
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn first_definition_and_utf16_range_survive_escaped_titles_and_spaces() {
        let s = "🌏[示例][A]\n\n[A]: <../资料 一.md> \"题\\\"名\"\n\n[a]: duplicate.md\n\n[二]: #正文\n";
        let rows = scan_references(s, None, true).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].label, "A");
        assert_eq!(rows[0].dest, "../资料 一.md");
        assert_eq!(rows[0].title, "题\"名");
        assert_eq!(rows[0].start, "🌏[示例][A]\n\n".encode_utf16().count());
        let slice = |r: &Definition| {
            String::from_utf16(&s.encode_utf16().collect::<Vec<_>>()[r.start..r.end]).unwrap()
        };
        assert_eq!(slice(&rows[1]).trim(), "[二]: #正文");
    }
    #[test]
    fn ignore_code_yaml_math_comments_footnotes_and_incomplete_destinations() {
        let s = "---\n[A]: a\n---\n\n~~~md\n[b]: b\n~~~\n\n$$\n[c]: c\n$$\n\n<!--\n[d]: d\n-->\n\n[^e]: e\n\n[f]: partial";
        assert!(scan_references(s, None, false).unwrap().is_empty());
        let rows = scan_references(s, None, true).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].label, "f");
    }
    #[test]
    fn skip_inherited_fences() {
        let s = "[bad]: code\n~~~\n\n[ok]: good.md";
        let context = Context {
            fence: "~".into(),
            fence_length: 3,
            ..Context::default()
        };
        let rows = scan_references(s, Some(&context), true).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].dest, "good.md");
        assert_eq!(rows[0].start, s.find("[ok]").unwrap());
    }
}
