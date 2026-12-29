//! Lightweight lexical colours for fenced code. The source never becomes HTML.
//! Ranges use UTF-16 code units so the same spans work in desktop and web views.

mod fence;
pub(crate) mod tex;
pub use fence::{edit, fragment};

type Span = (usize, usize, &'static str);

#[derive(Clone, Copy, PartialEq, Eq)]
enum Language {
    Rust,
    Js,
    Ts,
    Python,
    Go,
    Swift,
    Java,
    Kotlin,
    C,
    Cpp,
    CSharp,
    Shell,
    Sql,
    Json,
    Yaml,
    Markup,
    Css,
}

use Language::*;

impl Language {
    fn parse(name: &str) -> Option<Self> {
        if name.len() > 32 {
            return None;
        }
        Some(match name.to_ascii_lowercase().as_str() {
            "rust" | "rs" => Rust,
            "js" | "javascript" | "jsx" | "mjs" | "cjs" => Js,
            "ts" | "typescript" | "tsx" => Ts,
            "py" | "python" | "python3" => Python,
            "go" | "golang" => Go,
            "swift" => Swift,
            "java" => Java,
            "kotlin" | "kt" => Kotlin,
            "c" | "h" => C,
            "c++" | "cpp" | "cxx" | "hpp" => Cpp,
            "cs" | "c#" | "csharp" => CSharp,
            "bash" | "sh" | "zsh" | "shell" => Shell,
            "sql" | "mysql" | "postgresql" | "sqlite" => Sql,
            "json" => Json,
            "yaml" | "yml" => Yaml,
            "html" | "xml" | "svg" => Markup,
            "css" => Css,
            _ => return None,
        })
    }

    fn keyword(self, word: &str) -> bool {
        let common = match self {
            Js | Ts => {
                "as async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while yield"
            }
            C | Cpp | CSharp | Java => {
                "abstract bool break case char const continue default do double else enum float for if int long return short static struct switch void volatile while"
            }
            _ => "",
        };
        let keywords = match self {
            Rust => {
                "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while yield"
            }
            Ts => {
                "abstract any boolean declare enum implements interface keyof namespace never number private protected public readonly string type unknown"
            }
            Python => {
                "and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield"
            }
            Go => {
                "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var"
            }
            Swift => {
                "as associatedtype async await break case catch class continue default defer do else enum extension fileprivate final for func guard if import in init let open override private protocol public return self static struct switch throw throws try typealias var where while"
            }
            Java => {
                "boolean byte catch class extends final finally implements import instanceof interface new package private protected public super synchronized this throw throws try"
            }
            Kotlin => {
                "as break by catch class companion continue do else finally for fun if import in interface is object package private public return sealed suspend this throw try typealias val var when while"
            }
            C => "auto extern goto inline register signed sizeof typedef union unsigned",
            Cpp => {
                "auto catch class constexpr delete explicit extern friend inline namespace new operator override private protected public signed sizeof template this throw try typedef typename union unsigned using virtual"
            }
            CSharp => {
                "async await base byte catch class decimal event finally foreach in interface internal namespace new object out override private protected public readonly ref sealed string this throw try using var virtual yield"
            }
            Shell => {
                "alias break case cd continue do done echo elif else esac exit export fi for function if in local printf read return set source then until while"
            }
            Sql => {
                "all alter and as asc begin between by case commit create database delete desc distinct drop else end exists from group having in index inner insert into is join left like limit not offset on or order outer primary right rollback select set table then union unique update values when where with"
            }
            _ => "",
        };
        common
            .split_ascii_whitespace()
            .chain(keywords.split_ascii_whitespace())
            .any(|kw| {
                if self == Sql {
                    word.eq_ignore_ascii_case(kw)
                } else {
                    word == kw
                }
            })
    }
}

fn word_len(s: &str) -> usize {
    s.bytes()
        .take_while(|b| b.is_ascii_alphanumeric() || *b == b'_' || *b >= 128)
        .count()
}

fn quoted(s: &str, lang: Language) -> usize {
    let bytes = s.as_bytes();
    let quote = bytes[0];
    let triple = lang == Python && bytes.starts_with(&[quote; 3]);
    let mut i = if triple { 3 } else { 1 };
    while i < bytes.len() {
        let c = bytes[i];
        if triple && bytes[i..].starts_with(&[quote; 3]) {
            return i + 3;
        }
        if !triple && c == quote {
            if lang == Sql && bytes.get(i + 1) == Some(&quote) {
                i += 2;
                continue;
            }
            return i + 1;
        }
        if c == b'\n' && !triple && quote != b'`' && !matches!(lang, Sql | Shell | Rust) {
            return i;
        }
        i += if c == b'\\' { 2 } else { 1 };
    }
    s.len()
}

fn markup(s: &str) -> (usize, &'static str) {
    if let Some(rest) = s.strip_prefix("<!--") {
        return (rest.find("-->").map_or(s.len(), |i| i + 7), "comment");
    }
    if !s.starts_with('<') {
        return (s.find('<').unwrap_or(s.len()), "");
    }
    let mut quote = None;
    for (i, c) in s.bytes().enumerate() {
        match (quote, c) {
            (None, b'>') => return (i + 1, "keyword"),
            (None, b'\'' | b'"') => quote = Some(c),
            (Some(q), _) if q == c => quote = None,
            _ => {}
        }
    }
    (s.len(), "keyword")
}

fn block_comment(s: &str, nested: bool) -> usize {
    let b = s.as_bytes();
    let (mut i, mut depth) = (2, 1);
    while i + 1 < b.len() {
        if b[i..].starts_with(b"*/") {
            depth -= 1;
            if depth == 0 {
                return i + 2;
            }
            i += 2;
        } else if nested && b[i..].starts_with(b"/*") {
            depth += 1;
            i += 2;
        } else {
            i += 1;
        }
    }
    s.len()
}

fn scan(s: &str, lang: Language) -> (usize, &'static str) {
    if lang == Markup {
        return markup(s);
    }
    let first = s.as_bytes()[0];
    if first.is_ascii_whitespace() {
        return (s.len() - s.trim_ascii_start().len(), "");
    }
    let hash = matches!(lang, Python | Shell | Yaml);
    let slash = !hash && !matches!(lang, Json | Sql | Css);
    if (first == b'#' && hash)
        || (lang == Sql && s.starts_with("--"))
        || (slash && s.starts_with("//"))
    {
        return (s.find('\n').unwrap_or(s.len()), "comment");
    }
    if !hash && lang != Json && s.starts_with("/*") {
        return (block_comment(s, lang == Rust), "comment");
    }
    if lang == Rust {
        if let Some(rest) = s.strip_prefix('r') {
            let hashes = rest.bytes().take_while(|&b| b == b'#').count();
            if rest.as_bytes().get(hashes) == Some(&b'"') {
                let end = format!("\"{}", &rest[..hashes]);
                return (
                    rest[hashes + 1..]
                        .find(&end)
                        .map_or(s.len(), |p| p + hashes * 2 + 3),
                    "string",
                );
            }
        }
        if let Some(rest) = s.strip_prefix('\'') {
            let n = word_len(rest);
            if n > 0 && rest.as_bytes().get(n) != Some(&b'\'') {
                return (n + 1, "key"); // lifetime or label
            }
        }
    }
    if matches!(first, b'"' | b'\'' | b'`') {
        let len = quoted(s, lang);
        let key = matches!(lang, Json | Yaml | Js | Ts) && s[len..].trim_start().starts_with(':');
        return (len, if key { "key" } else { "string" });
    }
    if first.is_ascii_digit() {
        let mut n = 0;
        let mut dot = false;
        let mut exp = false;
        for b in s.bytes() {
            match b {
                b'0'..=b'9' | b'_' => {}
                b'.' if !dot && !exp && s.as_bytes().get(n + 1).is_some_and(u8::is_ascii_digit) => {
                    dot = true
                }
                b'e' | b'E' if !exp && !s.starts_with("0x") && !s.starts_with("0X") => exp = true,
                b'-' | b'+' if exp && matches!(s.as_bytes()[n - 1], b'E' | b'e') => {}
                _ if b.is_ascii_alphanumeric() => {}
                _ => break,
            }
            n += 1;
        }
        return (n, "number");
    }
    if (lang == Shell && first == b'$') || (matches!(lang, C | Cpp) && first == b'#') {
        return (word_len(&s[1..]) + 1, "key");
    }
    let mut n = word_len(s);
    if n == 0 {
        return (1, "");
    } // Non-ASCII bytes always belong to a word.
    if matches!(lang, Css | Yaml) {
        while s.as_bytes().get(n) == Some(&b'-') {
            n += 1 + word_len(&s[n + 1..]);
        }
    }
    let word = &s[..n];
    let rest = s[n..].trim_start();
    let kind = if matches!(lang, Js | Ts | Yaml | Css) && rest.starts_with(':') {
        "key"
    } else if matches!(
        word,
        "true" | "false" | "null" | "nil" | "undefined" | "True" | "False" | "None"
    ) || (lang == Sql && word.eq_ignore_ascii_case("NULL"))
    {
        "literal"
    } else if lang.keyword(word) {
        "keyword"
    } else if !matches!(lang, Json | Yaml | Shell)
        && (rest.starts_with('(') || (lang == Rust && rest.starts_with('!')))
    {
        "call"
    } else {
        ""
    };
    (n, kind)
}

/// No inferred language. On excessive input return plain text rather than
/// generating thousands of nodes or stopping mid-token.
pub fn spans(name: &str, text: &str) -> Vec<Span> {
    let Some(lang) = Language::parse(name) else {
        return vec![];
    };
    if text.len() > 64 * 1024 {
        return vec![];
    }
    let mut out = Vec::new();
    let mut rest = text;
    let mut start = 0;
    let mut declaration = false;
    while !rest.is_empty() {
        let (len, mut kind) = scan(rest, lang);
        let (token, next) = rest.split_at(len);
        if declaration && kind.is_empty() && word_len(token) > 0 {
            kind = "call";
        }
        if kind != "comment" && !token.as_bytes()[0].is_ascii_whitespace() {
            declaration =
                kind == "keyword" && matches!(token, "fn" | "def" | "func" | "function" | "fun");
        }
        let end = start + token.encode_utf16().count();
        if !kind.is_empty() {
            if out.len() == 2048 {
                return vec![];
            }
            out.push((start, end, kind));
        }
        start = end;
        rest = next;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tokens(lang: &str, text: &str) -> Vec<(String, &'static str)> {
        let utf16: Vec<_> = text.encode_utf16().collect();
        let mut previous = 0;
        spans(lang, text)
            .into_iter()
            .map(|(start, end, kind)| {
                assert!(start >= previous && start < end);
                previous = end;
                (String::from_utf16(&utf16[start..end]).unwrap(), kind)
            })
            .collect()
    }

    #[test]
    fn rust_comments_raw_strings_lifetimes_and_utf16_offsets() {
        let code = "🦀 fn f<'a>() { let s = r#\"// \\\" 🪐\"#; /* x /* y */ z */ }";
        let spans = spans("RS", code);
        assert_eq!(spans[0], (3, 5, "keyword"));
        let words = tokens("rust", code);
        assert_eq!(
            words,
            [
                ("fn".into(), "keyword"),
                ("f".into(), "call"),
                ("'a".into(), "key"),
                ("let".into(), "keyword"),
                ("r#\"// \\\" 🪐\"#".into(), "string"),
                ("/* x /* y */ z */".into(), "comment")
            ]
        );
    }

    #[test]
    fn language_specific_strings_and_comments_do_not_nest() {
        for (lang, code, string, comment) in [
            (
                "python",
                "def a():\n  x = '''# a\nb''' # end",
                "'''# a\nb'''",
                "# end",
            ),
            (
                "JS",
                "const x = \"a\\\"//\"; // let",
                "\"a\\\"//\"",
                "// let",
            ),
            (
                "sql",
                "SELECT 'it''s -- not' -- end",
                "'it''s -- not'",
                "-- end",
            ),
            ("bash", "echo \"# yes\" # done", "\"# yes\"", "# done"),
        ] {
            let parts = tokens(lang, code);
            assert_eq!(parts[0].1, "keyword");
            assert!(parts.contains(&(string.into(), "string")));
            assert_eq!(parts.last().unwrap(), &(comment.into(), "comment"));
        }
    }

    #[test]
    fn keys_numbers_tags_and_unfinished_code() {
        assert_eq!(
            tokens("json", r#"{"标题🪐":1.23e-4, "ok":true}"#),
            [
                ("\"标题🪐\"".into(), "key"),
                ("1.23e-4".into(), "number"),
                ("\"ok\"".into(), "key"),
                ("true".into(), "literal")
            ]
        );
        let html = "<img title='a > b'>🪐<!-- <script> --></img>";
        assert_eq!(
            tokens("html", html),
            [
                ("<img title='a > b'>".into(), "keyword"),
                ("<!-- <script> -->".into(), "comment"),
                ("</img>".into(), "keyword")
            ]
        );
        assert_eq!(tokens("rs", "r###\"🪐"), [("r###\"🪐".into(), "string")]);
        assert_eq!(tokens("cpp", "/*🪐"), [("/*🪐".into(), "comment")]);
        assert_eq!(tokens("py", "'\\🪐\\"), [("'\\🪐\\".into(), "string")]);
    }

    #[test]
    fn aliases_and_limits() {
        for (lang, word) in [
            ("TS", "interface"),
            ("c++", "namespace"),
            ("cs", "using"),
            ("kt", "fun"),
            ("go", "package"),
            ("swift", "guard"),
            ("Java", "public"),
            ("h", "typedef"),
        ] {
            assert_eq!(tokens(lang, word), [(word.into(), "keyword")]);
        }
        assert!(spans("unknown", "return 42").is_empty());
        assert!(spans("py", &"return ".repeat(2049)).is_empty());
        assert!(spans("js", &format!("let {}", "x".repeat(65536))).is_empty());
    }
}
