//! Streaming literal search. The renderer and this scanner use the same
//! anchors, normalized line endings and UTF-16 coordinates within a page.
use crate::document::{Document, PAGE, Patch, ScanWindow};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::HashMap, io};

#[derive(Debug, Deserialize)]
pub struct Find {
    pub id: u64,
    pub query: String,
    pub page: u64,
    pub start: usize,
    pub reverse: bool,
    pub patches: Vec<Patch>,
}

fn units(s: &str) -> usize {
    s.encode_utf16().count()
}
fn byte_at(s: &str, offset: usize) -> usize {
    let mut position = 0;
    for (at, ch) in s.char_indices() {
        if position >= offset {
            return at;
        }
        position += ch.len_utf16();
    }
    s.len()
}

pub fn find(doc: &Document, q: Find) -> io::Result<Value> {
    find_until(doc, q, || false)
}

pub fn find_until(doc: &Document, q: Find, cancelled: impl Fn() -> bool) -> io::Result<Value> {
    let check = || {
        if cancelled() {
            Err(io::Error::new(io::ErrorKind::Interrupted, "已取消查找"))
        } else {
            Ok(())
        }
    };
    check()?;
    let count = doc.size().div_ceil(PAGE);
    if !doc.is_paged() || q.page >= count || q.query.is_empty() || q.query.len() > 4096 {
        return Err(io::Error::other("请输入 1 至 4096 字节的查找内容"));
    }
    let mut edits = HashMap::new();
    for patch in q.patches {
        check()?;
        if patch.page >= count || edits.insert(patch.page, patch).is_some() {
            return Err(io::Error::other("无效的修改页"));
        }
    }
    let needle = q.query.as_str();
    let mut window = ScanWindow::new(doc)?;
    let finder = memchr::memmem::Finder::new(needle.as_bytes());
    let fast = !needle.contains(['\r', '\n']);
    let mut read = |page: u64, extend: bool| -> io::Result<String> {
        check()?;
        let raw = window.page(page)?;
        // No match wholly inside this page, and no possible start in
        // the suffix. Do not allocate or normalize a page we can skip.
        if fast
            && !extend
            && !edits.contains_key(&page)
            && finder.find(raw).is_none()
            && !raw[raw.len().saturating_sub(needle.len() - 1)..].contains(&needle.as_bytes()[0])
        {
            return Ok(String::new());
        }
        let raw =
            std::str::from_utf8(raw).map_err(|_| io::Error::other("该页不是有效的 UTF-8 文本"))?;
        let actual = if let Some(edit) = edits.get(&page) {
            if edit.original != raw {
                return Err(io::Error::other("文件内容已改变"));
            }
            edit.text.as_str()
        } else {
            raw
        };
        let s = if page == 0 {
            actual.strip_prefix('\u{feff}').unwrap_or(actual)
        } else {
            actual
        };
        Ok(if s.contains('\r') {
            s.replace("\r\n", "\n").replace('\r', "\n")
        } else {
            s.to_string()
        })
    };
    // Visit the starting page once on each side of the caret. Never match
    // the end of the physical file against its beginning.

    for step in 0..=count {
        let page = if q.reverse {
            (count + q.page - step) % count
        } else {
            (q.page + step) % count
        };
        let mut text = read(page, false)?;
        if text.is_empty() {
            continue;
        }
        let limit = text.len();
        let pivot = if page == q.page {
            byte_at(&text, q.start)
        } else {
            0
        };
        let mut begin = 0;
        let mut end = limit;
        if (step == 0 && !q.reverse) || (step == count && q.reverse) {
            begin = pivot
        }
        if (step == 0 && q.reverse) || (step == count && !q.reverse) {
            end = pivot
        }
        if begin >= end {
            continue;
        }
        // At most query.len()-1 extra bytes are needed from later pages.
        // Even a page emptied by an edit must not break a match.
        let mut segments = vec![(page, limit)];
        let mut next = page + 1;
        if needle.len() > 1
            && limit - end < needle.len() - 1
            && text.as_bytes()[limit.saturating_sub(needle.len() - 1)..]
                .contains(&needle.as_bytes()[0])
        {
            let goal = end + needle.len() - 1;
            while text.len() < goal && next < count {
                let following = read(next, true)?;
                let mut n = following.len().min(goal - text.len());
                while !following.is_char_boundary(n) {
                    n += 1
                }
                if n != 0 {
                    text.push_str(&following[..n]);
                    segments.push((next, text.len()));
                }
                next += 1;
            }
        }
        let mut right = (end + needle.len() - 1).min(text.len());
        while !text.is_char_boundary(right) {
            right -= 1
        }
        let region = &text[begin..right];
        let at = if q.reverse {
            region.rfind(needle)
        } else {
            region.find(needle)
        };
        if let Some(offset) = at {
            let i = begin + offset;
            let mut base = 0;
            for (end_page, edge) in segments {
                if i + needle.len() <= edge {
                    let wrapped = step == count
                        || if q.reverse {
                            page > q.page
                        } else {
                            page < q.page
                        };
                    window.verify()?;
                    return Ok(
                        json!({"type":"findResult","id":q.id,"wrapped":wrapped,"hit":{
                        "page":page,"start":units(&text[..i]),"endPage":end_page,
                        "end":units(&text[base..i+needle.len()])}}),
                    );
                }
                base = edge;
            }
        }
    }
    window.verify()?;
    Ok(json!({"type":"findResult","id":q.id,"hit":null}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    fn query(s: &str, page: u64, start: usize, reverse: bool) -> Find {
        Find {
            id: 1,
            query: s.into(),
            page,
            start,
            reverse,
            patches: Vec::new(),
        }
    }
    #[test]
    fn cancellation_stops_before_searching_later_pages() {
        let file = tempfile::NamedTempFile::new().unwrap();
        file.as_file().set_len(PAGE * 128).unwrap();
        let doc = Document::open(file.path()).unwrap();
        let checks = std::cell::Cell::new(0);
        let error = find_until(&doc, query("missing", 0, 0, false), || {
            checks.set(checks.get() + 1);
            checks.get() > 3
        })
        .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::Interrupted);
        assert_eq!(checks.get(), 4);
    }
    #[test]
    fn cross_page_emoji_and_crlf() {
        let file = tempfile::NamedTempFile::new().unwrap();
        let input = "a".repeat(PAGE as usize - 1) + "甲🙂\r\n乙" + &"z".repeat(2 * 1024 * 1024);
        fs::write(file.path(), input).unwrap();
        let d = Document::open(file.path()).unwrap();
        for reverse in [false, true] {
            let res = find(&d, query("a甲🙂\n乙", 1, 4, reverse)).unwrap();
            assert_eq!(res["wrapped"], !reverse);
            assert_eq!(
                res["hit"],
                json!({"page":0,"start":PAGE-2,"endPage":1,"end":5})
            );
        }
        assert!(find(&d, query("za", 1, 0, false)).unwrap()["hit"].is_null());
    }
    #[test]
    fn patch_changes_search_and_empty_intermediate_pages() {
        let file = tempfile::NamedTempFile::new().unwrap();
        fs::write(file.path(), "a".repeat(2200000)).unwrap();
        let d = Document::open(file.path()).unwrap();
        let mut q = query("猫a", 0, 0, false);
        for (page, s) in ["\u{feff}星球猫", ""].iter().enumerate() {
            q.patches.push(Patch {
                page: page as u64,
                original: "a".repeat(PAGE as usize),
                text: s.to_string(),
            });
        }
        assert_eq!(
            find(&d, q).unwrap()["hit"],
            json!({"page":0,"start":2,"endPage":2,"end":1})
        );
        assert_eq!(
            find(&d, query("aa", 0, 3, true)).unwrap()["hit"]["start"],
            2
        );
        assert!(find(&d, query("", 0, 0, false)).is_err());
    }
}
