//! Parceled Markdown can refer to definitions outside the current slice.
//! Resolve only names requested by the parser, without adding a synthetic
//! source appendix that would corrupt byte ranges, open fences or TeX slots.
use pulldown_cmark::{BrokenLink, BrokenLinkCallback, CowStr, Event};
use std::collections::HashMap;

pub(crate) type Definitions = HashMap<String, (String, String)>;

/// Only skip a remote lookup when every opening bracket belongs to a
/// verbatim code span or a parsed formula. The source and parser values
/// can differ, so a mismatch conservatively leaves indexing enabled.
pub(super) fn literal_brackets(source: &str, events: &[Event<'_>]) -> bool {
    let opened = source.matches('[').count();
    opened != 0
        && events
            .iter()
            .map(|event| match event {
                Event::InlineMath(raw) | Event::Code(raw) => raw.matches('[').count(),
                _ => 0,
            })
            .sum::<usize>()
            == opened
}

pub(super) struct Resolve<'a> {
    map: &'a Definitions,
    remaining: usize,
}
impl<'a> Resolve<'a> {
    pub(super) fn new(map: &'a Definitions) -> Option<Self> {
        (!map.is_empty()).then_some(Self {
            map,
            remaining: 2 * 1024 * 1024,
        })
    }
}
impl<'input> BrokenLinkCallback<'input> for Resolve<'_> {
    fn handle_broken_link(
        &mut self,
        link: BrokenLink<'input>,
    ) -> Option<(CowStr<'input>, CowStr<'input>)> {
        if link.reference.starts_with('^') {
            return None;
        }
        let key = link.reference.to_lowercase();
        let (dest, title) = self.map.get(&key)?;
        self.remaining = self.remaining.checked_sub(dest.len() + title.len() + 16)?;
        Some((dest.clone().into(), title.clone().into()))
    }
}
#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    fn call(q: Value) -> Value {
        serde_json::from_slice::<Value>(&crate::exchange(q.to_string().as_bytes())).unwrap()["ok"]
            .clone()
    }
    #[test]
    fn collapsed_forms_include_both_brackets_in_source_commands() {
        for local in [false, true] {
            let text = "🌙 [bay][] [] ![bay][] [bay] [bay](one.md)[]";
            let text = if local {
                format!("{text}\n\n[bay]: #harbor")
            } else {
                text.into()
            };
            let refs = json!({"bay":["#harbor",""]});
            let units: Vec<_> = text.encode_utf16().collect();
            let select = |pos: usize| {
                let range =
                    call(json!({"op":"inlineTab","text":text,"start":pos,"references":refs}));
                let a = range[0].as_u64().unwrap() as usize;
                let b = range[1].as_u64().unwrap() as usize;
                String::from_utf16(&units[a..b]).unwrap()
            };
            let begin = |part: &str| text[..text.find(part).unwrap()].encode_utf16().count();
            assert_eq!(select(5), "[bay][]");
            assert_eq!(select(9), "[bay][]");
            assert_eq!(select(begin("![bay]") + 3), "![bay][]");
            assert_eq!(select(begin("[bay] ") + 2), "[bay]");
            assert_eq!(select(begin("[bay](") + 2), "[bay](one.md)");
            let images =
                call(json!({"op":"imageRanges","action":"display","text":text,"references":refs}));
            let start = begin("![bay]");
            assert_eq!(images, json!([[start, start + 8]]));
        }
    }

    #[test]
    fn literal_brackets_are_only_hints_for_fully_protected_fragments() {
        for (text, inline, literal) in [
            ("示例 🦀 `a[1]`", false, true),
            (r"行内 $\sqrt[3]{8}$", true, true),
            (r"行内 \(\sqrt[3]{8}\)", true, true),
            (r"行内 $\sqrt[3]{8}$", false, false),
            ("示例 `a[1]` 与 [真][ref]", true, false),
            ("[`a[1]`][ref]", true, false),
            (r"公式 $\sqrt[3]{8}$，![图][ref]", true, false),
            ("[1]", true, false),
            ("正文", false, false),
        ] {
            let rows =
                call(json!({"op":"render","text":text,"inline":inline,"syntax":{"fragment":true}}));
            let normal = call(json!({"op":"render","text":text,"inline":inline}));
            assert_eq!(rows[0]["literalBrackets"] == true, literal, "{text} {rows}");
            assert!(normal[0].get("literalBrackets").is_none());
            assert_eq!(normal[0]["html"], rows[0]["html"]);
            assert_eq!(rows[0]["end"], text.encode_utf16().count());
        }
    }
    #[test]
    fn resolves_full_collapsed_and_shortcut_links_with_no_offset_drift() {
        let text = "🌙 [**出处**][Ab]，[AB][]，[ab]。`[ab]` [未设]";
        let rows =
            call(json!({"op":"render","text":text,"references":{"ab":["notes/一.md","标题"]}}));
        let html = rows[0]["html"].as_str().unwrap();
        assert_eq!(
            html.matches("data-document=\"notes/一.md\"").count(),
            3,
            "{html}"
        );
        assert!(
            html.contains("<strong>出处</strong>")
                && html.contains("<code>[ab]</code>")
                && html.contains("[未设]")
        );
        assert_eq!(rows[0]["end"], text.encode_utf16().count());
        assert_eq!(rows.as_array().unwrap().len(), 1);
        assert!(
            !call(json!({"op":"render","text":text}))[0]["html"]
                .as_str()
                .unwrap()
                .contains("<a ")
        );
    }
    #[test]
    fn precedence_math_and_escaped_image_targets() {
        let text = "[看][a] $x^2$ ![例][b]\n\n[a]: #标题";
        let rows = call(
            json!({"op":"mathRuns","inline":true,"math":{"runs":[text],"references":{"a":["overridden.md",""],"b":["图.png","引用"]}}}),
        );
        let html = rows[0][0]["html"].as_str().unwrap();
        assert!(
            html.contains("data-heading=\"标题\"")
                && html.contains("<math")
                && html.contains("图.png"),
            "{html}"
        );
        assert!(!html.contains("overridden") && !html.contains(" src="));
    }
    #[test]
    fn untrusted_fragment_never_creates_browser_navigation() {
        let value = call(
            json!({"op":"render","text":"[bad] [^bad]","references":{"bad":["javascript:alert(1)","\" onfocus=\"bad"],"^bad":["https://example.org",""]}}),
        );
        let html = value[0]["html"].as_str().unwrap();
        assert!(
            !html.contains(" href=")
                && !html.contains(" onfocus=\"")
                && !html.contains("data-external")
                && html.contains("[^bad]"),
            "{html}"
        );
    }
}
