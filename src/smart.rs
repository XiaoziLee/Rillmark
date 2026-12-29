//! Suggest a localized edit for one explicit ASCII keystroke in prose.
//! A partial code span, formula, link or tag may have no closing delimiter yet.
use serde::Serialize;

#[derive(Debug, Serialize, PartialEq)]
pub struct Suggestion {
    remove: usize,
    insert: char,
}

pub(crate) fn plain(prefix: &str) -> bool {
    let mut code = 0;
    let mut math = false;
    let mut tex = false;
    let mut tag = false;
    let mut destination = 0;
    let mut prior = ' ';
    let mut chars = prefix.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '`' {
            let mut n = 1;
            while chars.next_if_eq(&'`').is_some() {
                n += 1
            }
            if code == 0 {
                code = n
            } else if n == code {
                code = 0
            }
        } else if code == 0 {
            match ch {
                '\\' => match chars.next() {
                    Some('(' | '[') => tex = true,
                    Some(')' | ']') => tex = false,
                    None => return false,
                    _ => {}
                },
                '$' if !tex => math = !math,
                '<' if !math && !tex => tag = true,
                '>' => tag = false,
                '(' if prior == ']' || destination > 0 => destination += 1,
                ')' if destination > 0 => destination -= 1,
                _ => {}
            }
        }
        prior = ch;
    }
    code == 0 && !math && !tex && !tag && destination == 0
}

pub fn suggest(prefix: &str, key: &str) -> Option<Suggestion> {
    let line = prefix.rsplit('\n').next()?;
    if prefix.len() > 131072
        || ["---\n", "+++\n", "~~~", "```", "$$", "\\["]
            .iter()
            .any(|s| prefix.starts_with(*s))
    {
        return None;
    }
    if line
        .split_whitespace()
        .next_back()
        .is_some_and(|last| last.contains("://"))
        && !line.ends_with(char::is_whitespace)
    {
        return None;
    }
    let (remove, insert) = match key {
        "'" | "\"" => {
            let opening = line
                .chars()
                .next_back()
                .is_none_or(|ch| ch.is_whitespace() || "([{（【“‘：:，、。！？<《—–".contains(ch));
            (
                0,
                match (key, opening) {
                    ("'", true) => '‘',
                    ("'", false) => '’',
                    (_, true) => '“',
                    _ => '”',
                },
            )
        }
        "." if line.ends_with("..") && !line.ends_with("...") => (2, '…'),
        "-" if line.ends_with('–') => (1, '—'),
        "-" if line.ends_with('-') && !line.ends_with("--") => {
            let before = &line[..line.len() - 1];
            if before
                .trim_matches(|c: char| c.is_whitespace() || matches!(c, '-' | '|' | ':' | '>'))
                .is_empty()
                || before.trim_end().ends_with(['|', ':'])
                || before.ends_with("  ")
            {
                return None;
            }
            (1, '–')
        }
        _ => return None,
    };
    plain(prefix).then_some(Suggestion { remove, insert })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn suggest_only_typographic_input_in_prose() {
        for (left, key, result) in [
            ("🙂 ", "\"", '“'),
            ("他说：“来", "\"", '”'),
            ("don", "'", '’'),
            ("one-", "-", '–'),
            ("one–", "-", '—'),
            ("x..", ".", '…'),
        ] {
            assert_eq!(suggest(left, key).unwrap().insert, result);
        }
        for left in [
            "---\ntitle: ",
            "a `x",
            "$$\n",
            "$a + ",
            "\\( x + ",
            "[网址](folder/",
            "<img src=",
            "\\",
            "https://example.org/",
            "~~~rust\n",
        ] {
            assert_eq!(suggest(left, "\""), None, "{left}");
        }
        for left in ["-", "   -", "| :-", "|---| -", "> -", "首段\n-"] {
            assert_eq!(suggest(left, "-"), None, "{left}");
        }
        assert_eq!(suggest("`code` $a$ 后面..", ".").unwrap().remove, 2);
    }
}
