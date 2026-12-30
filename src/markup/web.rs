//! Markdown URLs remain inert while rendered. Handle bare links inside
//! ordinary text events only, without attaching nested links or auto-fetching.
use super::{Syntax, decorate, escape};
use regex::Regex;
use std::sync::OnceLock;

pub(super) fn candidate(dest: &str) -> bool {
    let Some((scheme, rest)) = dest.split_once("://") else {
        return false;
    };
    if !(scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https"))
        || dest.len() > 8192
        || dest
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || matches!(c, '\\' | '"' | '<' | '>'))
    {
        return false;
    }
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    !host.is_empty() && !host.contains('@')
}

pub(super) fn bare(text: &str, syntax: Syntax) -> Option<String> {
    let mut start = 0;
    let mut result = String::new();
    let prose = |s: &str| decorate(s, syntax).unwrap_or_else(|| escape(s));
    visit_bare(text, |range| {
        result.push_str(&prose(&text[start..range.start]));
        start = range.end;
        let url = escape(&text[range]);
        result.push_str(&format!(
            r#"<a title="{url}" data-external="{url}">{url}</a>"#
        ));
    });
    if start == 0 {
        return None;
    }
    result.push_str(&prose(&text[start..]));
    Some(result)
}

/// Share the reader's exact URL boundaries with in-place text editing.
pub(crate) fn visit_bare(text: &str, mut visit: impl FnMut(std::ops::Range<usize>)) {
    if !text.contains("://") {
        return;
    }
    static WEB: OnceLock<Regex> = OnceLock::new();
    let web = WEB.get_or_init(|| {
        Regex::new(r#"(?i)https?://[^\s<>"\\，。；、！？“”‘’（）【】《》]+"#).unwrap()
    });
    for hit in web.find_iter(text) {
        if text[..hit.start()]
            .ends_with(|c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '/' | '@' | '-'))
        {
            continue;
        }
        let mut address = hit
            .as_str()
            .trim_end_matches(['.', ',', ';', ':', '?', '!', '\'']);
        let mut count = address
            .matches(')')
            .count()
            .saturating_sub(address.matches('(').count());
        while count > 0 && address.ends_with(')') {
            address = &address[..address.len() - 1];
            count -= 1;
        }
        if !candidate(address) {
            continue;
        }
        visit(hit.start()..hit.start() + address.len());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::render;
    #[test]
    fn external_destinations_keep_titles_references_and_source_inert() {
        let text = "[正文](https://a.invalid/?x=1&y=2 \"说明\") [完整][短] [短] <https://a.invalid> (https://a.invalid/wiki/a(b))，另见https://b.invalid。 \n\n[短]: http://c.invalid";
        let html = &render(text, false)[0].html;
        assert_eq!(html.matches("data-external=").count(), 6, "{html}");
        assert!(html.contains(r#"title="说明" data-external="https://a.invalid/?x=1&amp;y=2""#));
        assert!(html.contains("wiki/a(b)</a>)，"));
        assert!(!html.contains("href="));
    }
    #[test]
    fn external_links_skip_code_and_never_nest_or_accept_ambiguous_schemes() {
        let html=&render("`https://c.invalid` [https://label.invalid](https://real.invalid) fakehttp://a.invalid",false)[0].html;
        assert_eq!(html.matches("data-external=").count(), 1, "{html}");
        for raw in [
            "file:///path",
            "javascript:evil",
            "https:host",
            "https://a@b.invalid",
            "http:///bad",
            "https://a.invalid\\x",
            "http://a.invalid\n",
        ] {
            assert!(!candidate(raw));
        }
    }
}
