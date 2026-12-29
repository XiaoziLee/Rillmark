//! Rebuild a small typography stylesheet from structured rules. The native
//! conversion never receives raw CSS, a user filename or a resource URL.
use serde::Deserialize;
use std::io;

const LIMIT: usize = 64 * 1024;
const TARGETS: &[&str] = &[
    "body",
    "p",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "blockquote",
    "pre",
    "pre code",
    "ul",
    "ol",
    "table",
    "table td",
    "table th",
];
const FONTS: &[&str] = &[
    "serif",
    "sans-serif",
    "system-ui",
    "monospace",
    "Georgia",
    "Charter",
    "Arial",
    "Helvetica",
    "\"Times New Roman\"",
    "\"Songti SC\"",
    "STSong",
    "\"PingFang SC\"",
    "SimSun",
    "\"Noto Serif CJK SC\"",
    "\"Noto Sans CJK SC\"",
    "\"Microsoft YaHei\"",
    "Consolas",
    "Menlo",
    "SFMono-Regular",
];

#[derive(Clone, Deserialize)]
#[serde(transparent)]
pub(in crate::convert) struct Style(Vec<Rule>);

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Rule {
    targets: Vec<String>,
    entries: Vec<(String, String)>,
}

impl std::fmt::Debug for Style {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Style")
            .field("rules", &self.0.len())
            .finish()
    }
}

fn scalar(value: &str, unit: &str, min: f32, max: f32) -> bool {
    let Some(raw) = value.strip_suffix(unit) else {
        return false;
    };
    let (whole, frac) = raw.split_once('.').unwrap_or((raw, "0"));
    (1..=4).contains(&whole.len())
        && (1..=3).contains(&frac.len())
        && whole
            .bytes()
            .chain(frac.bytes())
            .all(|b| b.is_ascii_digit())
        && raw.parse::<f32>().is_ok_and(|n| (min..=max).contains(&n))
}

fn allowed(key: &str, value: &str) -> bool {
    match key {
        "color" | "background-color" | "border-color" => {
            value.len() == 7
                && value.starts_with('#')
                && value[1..].bytes().all(|b| b.is_ascii_hexdigit())
        }
        "font-family" => {
            value.split(',').count() <= 6 && value.split(',').all(|name| FONTS.contains(&name))
        }
        "font-style" => matches!(value, "normal" | "italic"),
        "font-weight" => matches!(
            value,
            "normal" | "bold" | "300" | "400" | "500" | "600" | "700" | "800"
        ),
        "font-size" => scalar(value, "em", 0.85, 2.5) || scalar(value, "px", 12., 44.),
        "line-height" => scalar(value, "", 1.2, 2.5),
        "text-align" => matches!(
            value,
            "left" | "right" | "start" | "end" | "center" | "justify"
        ),
        "letter-spacing" => scalar(value, "em", 0., 0.12) || scalar(value, "px", 0., 2.),
        "text-indent" => value == "0" || scalar(value, "em", 0., 4.),
        "margin-top" | "margin-bottom" => {
            value == "0" || scalar(value, "em", 0., 2.) || scalar(value, "px", 0., 48.)
        }
        _ => false,
    }
}

impl Style {
    pub(in crate::convert) fn render(&self) -> io::Result<String> {
        let invalid = || io::Error::other("电子书样式无效，请重新选择支持的静态排版规则");
        if !(1..=120).contains(&self.0.len()) {
            return Err(invalid());
        }
        let mut css = String::new();
        for rule in &self.0 {
            if !(1..=16).contains(&rule.targets.len())
                || !(1..=13).contains(&rule.entries.len())
                || rule.targets.iter().any(|s| !TARGETS.contains(&s.as_str()))
            {
                return Err(invalid());
            }
            css.push_str(&rule.targets.join(","));
            css.push('{');
            for (key, value) in &rule.entries {
                if value.len() > 512 || !allowed(key, value) {
                    return Err(invalid());
                }
                css.push_str(key);
                css.push(':');
                css.push_str(value);
                css.push(';');
            }
            css.push_str("}\n");
            if css.len() > LIMIT {
                return Err(invalid());
            }
        }
        Ok(css)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::convert::{ExportSettings, Output, Pandoc};
    use serde_json::{Value, json};
    use std::io::Read;

    fn settings(rules: Value) -> ExportSettings {
        serde_json::from_value(json!({"epubStyle":rules})).unwrap()
    }

    #[test]
    fn no_paths_resource_functions_at_rules_or_unbounded_dimensions() {
        for (key, value) in [
            ("font-family", "x; src:url(https://invalid.example)"),
            ("font-family", "serif,\"Local Font\""),
            ("color", "#aaaaaa}"),
            ("color", "#aaa;"),
            ("color", "red"),
            ("font-size", "NaNem"),
            ("font-size", "10em"),
            ("font-size", "1e0em"),
            ("font-style", "italic!important"),
            ("position", "fixed"),
            ("background-image", "none"),
            ("letter-spacing", "1em"),
            ("text-indent", "-1em"),
            ("text-indent", "10em"),
        ] {
            assert!(!allowed(key, value), "{key}");
        }
        let valid = json!({"targets":["h1","p"],"entries":[["color","#195b4a"]]});
        for bad in [
            json!([]),
            json!([{"targets":["body > *"],"entries":[["color","#aaaaaa"]]}]),
            json!([{"targets":["h1"],"entries":[]}]),
            json!(vec![valid.clone(); 121]),
        ] {
            assert!(settings(bad).validate(Output::Epub).is_err());
        }
        let s = settings(json!([valid]));
        assert!(s.validate(Output::Docx).is_err());
        assert_eq!(
            s.epub_style.unwrap().render().unwrap(),
            "h1,p{color:#195b4a;}\n"
        );
        let repeated = json!({"targets":["p"],"entries":vec![
            ("font-family", "\"Noto Serif CJK SC\",\"Times New Roman\",\"Microsoft YaHei\""); 13
        ]});
        assert!(
            settings(json!(vec![repeated; 120]))
                .validate(Output::Epub)
                .is_err()
        );
    }

    #[test]
    #[ignore = "requires system Pandoc with --sandbox support"]
    fn real_epub_uses_local_styles_alongside_default_css_and_metadata() {
        let styling = json!([
            {"targets":["h1","h2"],"entries":[["color","#244789"],["font-family","\"Songti SC\",serif"]]},
            {"targets":["p"],"entries":[["line-height","1.8"],["text-indent","2em"]]}
        ]);
        let options =
            serde_json::from_value(json!({"epubStyle":styling,"epub":{"title":"四季"}})).unwrap();
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("排版.epub");
        Pandoc::locate()
            .unwrap()
            .export_with(
                Output::Epub,
                "# 花\n\n正文\n\n# 雨\n\n后记",
                &path,
                options,
                None,
            )
            .unwrap();
        let mut book = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
        let mut part = |name: &str| {
            let mut s = String::new();
            book.by_name(name).unwrap().read_to_string(&mut s).unwrap();
            s
        };
        let sheet = part("EPUB/styles/stylesheet1.css");
        assert!(sheet.contains("\nh1,h2{color:#244789;font-family:\"Songti SC\",serif;}"));
        assert!(sheet.ends_with("p{line-height:1.8;text-indent:2em;}\n"));
        let opf = part("EPUB/content.opf");
        assert!(
            opf.contains("四季")
                && opf.contains("styles/stylesheet1.css")
                && !opf.contains("rillmark-cover")
        );
        for name in ["EPUB/text/ch001.xhtml", "EPUB/text/ch002.xhtml"] {
            assert!(part(name).contains("../styles/stylesheet1.css"));
        }
    }
}
