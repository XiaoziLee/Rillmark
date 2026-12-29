//! Workspace exclusions are evaluated against normalized, root-relative paths.
//! Only *, ?, and standalone ** segments are special. No backtracking engine.
use regex::{RegexSet, RegexSetBuilder};
use std::cell::RefCell;

fn compile(text: &str) -> Result<RegexSet, String> {
    if text.len() > 4096 {
        return Err("过滤规则总长不能超过 4096 字节".into());
    }
    let mut expressions = Vec::new();
    for raw in text.lines().map(str::trim).filter(|s| !s.is_empty()) {
        let path = raw.trim_end_matches('/');
        if path.is_empty()
            || path.contains(['\\', '\0'])
            || path
                .split('/')
                .any(|s| s.is_empty() || matches!(s, "." | ".."))
        {
            return Err(format!("请使用文件夹内的相对路径，如 草稿/**（{raw}）"));
        }
        if raw.len() > 384 || expressions.len() >= 32 {
            return Err("最多 32 条规则，每条最多 384 字节".into());
        }
        let mut out = String::from(if path.contains('/') {
            r"\A"
        } else {
            r"(?:\A|/)"
        });
        let mut iter = path.split('/').peekable();
        while let Some(component) = iter.next() {
            if component == "**" {
                out.push_str(if iter.peek().is_some() {
                    r"(?:[^/]+/)*"
                } else {
                    r".*"
                });
                continue;
            }
            if component.contains("**") {
                return Err("** 需单独作为一级路径，如 项目/**/旧稿*".into());
            }
            for ch in component.chars() {
                match ch {
                    '*' => out.push_str("[^/]*"),
                    '?' => out.push_str("[^/]"),
                    other => out.push_str(&regex::escape(&other.to_string())),
                }
            }
            if iter.peek().is_some() {
                out.push('/')
            }
        }
        if raw.ends_with('/') {
            out.push('/')
        } else if !path.ends_with("/**") {
            out.push_str("/?")
        }
        out.push_str(r"\z");
        expressions.push(out);
    }
    RegexSetBuilder::new(expressions)
        .case_insensitive(true)
        .size_limit(2 << 20)
        .build()
        .map_err(|_| "过滤规则过于复杂，请简化".into())
}

thread_local! {
    static FILTER:RefCell<Option<(String,RegexSet)>> = const { RefCell::new(None) };
}
pub(crate) fn matches(text: &str, paths: &[String]) -> Result<Vec<bool>, String> {
    FILTER.with_borrow_mut(|cached| {
        if !cached.as_ref().is_some_and(|(old, _)| old == text) {
            *cached = Some((text.to_owned(), compile(text)?));
        }
        let (_, set) = cached.as_ref().unwrap();
        Ok(paths.iter().map(|p| set.is_match(p)).collect())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn path_filter_matches_only_whole_segments_and_spans_nested_directories() {
        let filter = "*.TXT\n旧稿/\n文档/**/图?.md\n备份/**\n[1].md";
        let names = [
            "x.txt",
            "多层/笔记.Txt",
            "正文.txt.md",
            "项目/旧稿/",
            "旧稿.md",
            "文档/图一.md",
            "文档/甲/乙/图🦀.md",
            "副本/文档/图一.md",
            "文档/图两张.md",
            "备份/",
            "备份/旧/甲.md",
            "[1].md",
            "1.md",
            "旧稿",
        ];
        assert_eq!(
            matches(filter, &names.map(String::from)).unwrap(),
            [
                true, true, false, true, false, true, true, false, false, true, true, true, false,
                false
            ]
        );
    }
    #[test]
    fn path_filter_rejects_unbounded_or_ambiguous_input_and_recovers() {
        let sample = ["照片.md".to_owned()];
        assert_eq!(matches("*.md", &sample).unwrap(), [true]);
        for bad in ["/", "../文库", "abc**", "a//b", "/绝对路径"] {
            assert!(matches(bad, &sample).is_err());
        }
        assert!(matches(&"a\n".repeat(33), &sample).is_err());
        assert_eq!(matches("", &sample).unwrap(), [false]);
        assert_eq!(matches(" *.md \n", &sample).unwrap(), [true]);
    }
}
