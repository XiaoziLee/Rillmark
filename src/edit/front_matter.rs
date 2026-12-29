//! Command invoked from any paragraph, including one far from the start.
//! The editor reads a bounded prefix and writes only the insertion, leaving
//! the rest of the file and all pre-existing line endings untouched.
use super::units;
use pulldown_cmark::{Event, Options, Parser, Tag};
use serde::Serialize;

#[derive(Debug, Serialize, PartialEq)]
pub(crate) struct Prefix {
    at: usize,
    insert: &'static str,
    caret: usize,
}

pub(crate) fn plan(source: &str, last: bool) -> Result<Prefix, String> {
    let first = source.split('\n').next().unwrap_or("");
    if first.trim_end_matches([' ', '\t']) == "---" {
        if let Some(body) = source.get(first.len() + 1..) {
            let at = units(first) + 1;
            let mut lines = body.split('\n');
            let line = lines.next().unwrap_or("");
            let close = |s: &str| matches!(s.trim_end_matches(' '), "---" | "...");
            if close(line) || line.is_empty() && lines.next().is_some_and(close) {
                return Ok(Prefix {
                    at,
                    insert: if line.is_empty() {
                        "title: "
                    } else {
                        "title: \n"
                    },
                    caret: at + 7,
                });
            }
            let mut parser = Parser::new_ext(source, Options::ENABLE_YAML_STYLE_METADATA_BLOCKS);
            if matches!(parser.next(), Some(Event::Start(Tag::MetadataBlock(_)))) {
                let value = line
                    .strip_prefix("title:")
                    .map_or(0, |s| line.len() - s.trim_start_matches([' ', '\t']).len());
                return Ok(Prefix {
                    at,
                    insert: "",
                    caret: at + value,
                });
            }
            if body.split('\n').any(close) {
                return Err("请检查文首已有的 YAML 分隔线".into());
            }
        }
        // An unclosed prologue at the end of the prefix might still be a
        // real YAML header. Do not silently create a second one.
        if !last
            || source
                .lines()
                .nth(1)
                .is_some_and(|line| !line.trim().is_empty())
        {
            return Err("请检查文首已有的 --- 是否闭合，或直接编辑文首".into());
        }
    }
    Ok(Prefix {
        at: 0,
        insert: if source.is_empty() && last {
            "---\ntitle: \n---"
        } else {
            "---\ntitle: \n---\n\n"
        },
        caret: 11,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn prepend_and_reopen_without_touching_markdown() {
        for text in ["", "# 题目\n\n正文", "  ---\n\n正文", "---\n\n正文", "---"] {
            let change = plan(text, true).unwrap();
            let mut result = text.to_string();
            result.insert_str(change.at, change.insert);
            assert!(result.ends_with(text));
            assert_eq!(change.caret, 11);
            assert_eq!(crate::markup::render(&result, false)[0].kind, "metadata");
            assert_eq!(
                plan(&result, true).unwrap(),
                Prefix {
                    at: 4,
                    insert: "",
                    caret: 11
                }
            );
        }
    }
    #[test]
    fn existing_title_comments_and_ellipsis_closer_are_preserved() {
        for text in [
            "---\ntitle: '标题'\n...\n\n# 标题",
            "--- \n# 说明\n---\n\n正文",
            "---\ntitle: \n---",
        ] {
            let p = plan(text, false).unwrap();
            assert_eq!(p.insert, "");
            assert_eq!(
                p.caret,
                text.find('\n').unwrap() + 1 + if text.contains("title: ") { 7 } else { 0 }
            );
        }
        assert_eq!(plan("---\n\n---", true).unwrap().insert, "title: ");
        let p = plan("---\n---\n\n正文", true).unwrap();
        assert_eq!((p.at, p.insert, p.caret), (4, "title: \n", 11));
    }
    #[test]
    fn incomplete_headers_never_duplicate() {
        assert!(plan("---\ntitle: 未完成", true).is_err());
        assert!(plan("---\n\n标题", false).is_err());
    }
}
