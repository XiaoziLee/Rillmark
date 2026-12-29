//! Approved publication fields are plain Pandoc MetaString values. Never
//! merge source YAML, raw blocks, file references or arbitrary OPF tags.
use serde_json::{Value, json};
use std::io;

#[derive(Clone, Default, serde::Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(in crate::convert) struct Publication {
    title: String,
    subtitle: String,
    author: String,
    publisher: String,
    identifier: String,
    language: String,
    date: String,
    subject: String,
    description: String,
    rights: String,
}

impl std::fmt::Debug for Publication {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Publication").finish_non_exhaustive()
    }
}

fn valid_language(value: &str) -> bool {
    let mut parts = value.split('-');
    let lang = parts.next().unwrap_or_default();
    value.len() <= 35
        && (2..=8).contains(&lang.len())
        && lang.bytes().all(|c| c.is_ascii_alphabetic())
        && parts.all(|s| (1..=8).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_alphanumeric()))
}

fn valid_date(value: &str) -> bool {
    if value.len() != 10 || !value.is_ascii() || &value[4..5] != "-" || &value[7..8] != "-" {
        return false;
    }
    let part = |s: &str| {
        if s.bytes().all(|b| b.is_ascii_digit()) {
            s.parse::<u32>().unwrap_or_default()
        } else {
            0
        }
    };
    let (year, month, day) = (part(&value[..4]), part(&value[5..7]), part(&value[8..]));
    let leap = year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400));
    let days = match month {
        2 => 28 + u32::from(leap),
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => 0,
    };
    year > 0 && (1..=days).contains(&day)
}

impl Publication {
    fn fields(&self) -> [(&'static str, &str); 10] {
        [
            ("title", &self.title),
            ("subtitle", &self.subtitle),
            ("author", &self.author),
            ("publisher", &self.publisher),
            ("identifier", &self.identifier),
            ("lang", &self.language),
            ("date", &self.date),
            ("subject", &self.subject),
            ("description", &self.description),
            ("rights", &self.rights),
        ]
    }

    pub(in crate::convert) fn validate(&self) -> io::Result<()> {
        for (key, value) in self.fields() {
            if value.encode_utf16().count() > 512
                || value
                    .chars()
                    .any(|c| c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}'))
            {
                return Err(io::Error::other(
                    "电子书信息请使用不超过 512 个字符的单行文字",
                ));
            }
            let value = value.trim();
            if !value.is_empty() {
                if key == "lang" && !valid_language(value) {
                    return Err(io::Error::other(
                        "请检查电子书语言标签，例如 zh-Hans 或 en-US",
                    ));
                }
                if key == "date" && !valid_date(value) {
                    return Err(io::Error::other("请按 YYYY-MM-DD 填写有效的出版日期"));
                }
            }
        }
        Ok(())
    }

    pub(in crate::convert) fn apply(&self, metadata: &mut Value) {
        for (key, value) in self.fields() {
            let text = value.trim();
            if !text.is_empty() {
                metadata[key] = json!({"t":"MetaString","c":text});
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::convert::{ExportSettings, Output, Pandoc};
    use std::io::Read;

    #[test]
    fn publication_rejects_other_formats_unknown_fields_and_invalid_values() {
        let settings = |epub| serde_json::from_value::<ExportSettings>(json!({"epub":epub}));
        for invalid in [
            json!({"cover-image":"secret.png"}),
            json!({"include-before-body":"header"}),
            json!({"author":["A","B"]}),
            json!({"publisher":"\u{fffe}"}),
            json!({"identifier":"one\ntwo"}),
            json!({"language":"zh/../other"}),
            json!({"language":"zh--CN"}),
            json!({"date":"2025-02-29"}),
            json!({"date":"2024-04-31"}),
            json!({"date":"2024-+1-04"}),
            json!({"description":"😀".repeat(257)}),
        ] {
            assert!(!settings(invalid).is_ok_and(|s| s.validate(Output::Epub).is_ok()));
        }
        let good = settings(
            json!({"language":"zh-Hant-TW","author":"secret","date":"2024-02-29",
            "title":"😀".repeat(256)}),
        )
        .unwrap();
        assert!(good.validate(Output::Epub).is_ok());
        assert!(good.validate(Output::Docx).is_err());
        assert!(!format!("{good:?}").contains("secret"));
    }

    #[test]
    fn blank_title_keeps_the_visible_heading_and_all_values_are_literal() {
        let book = Publication {
            title: "  ".into(),
            author: " <script>&  ".into(),
            ..Default::default()
        };
        let mut meta = json!({"title":{"t":"MetaString","c":"标题"}});
        book.apply(&mut meta);
        assert_eq!(
            meta,
            json!({"title":{"t":"MetaString","c":"标题"},"author":{"t":"MetaString","c":"<script>&"}})
        );
    }

    #[test]
    #[ignore = "requires system Pandoc with --sandbox support"]
    fn real_epub_has_reviewed_metadata_and_no_implicit_source_fields() {
        let dir = tempfile::tempdir().unwrap();
        let book = dir.path().join("验证 副本.epub");
        let settings: ExportSettings = serde_json::from_value(json!({"tocDepth":2,"epub":{
            "title":"春 & <雪>","subtitle":"副标题","publisher":"新园出版社",
            "language":"zh-Hans-CN","author":"王 <b> & 赵","identifier":"urn:isbn:9780306406157",
            "date":"2024-02-29","subject":"自然","description":"简介","rights":"保留权利"
        }}))
        .unwrap();
        let text = "---\ntitle: SecretTitle\nauthor: SecretName\ncover-image: hidden.png\n---\n\n# 首章\n\n正文\n\n## 次节\n";
        Pandoc::locate()
            .unwrap()
            .export_with(Output::Epub, text, &book, settings, None)
            .unwrap();
        let mut archive = zip::ZipArchive::new(std::fs::File::open(book).unwrap()).unwrap();
        let mut read = |name: &str| {
            let mut data = String::new();
            archive
                .by_name(name)
                .unwrap()
                .read_to_string(&mut data)
                .unwrap();
            data
        };
        let opf = read("EPUB/content.opf");
        for (tag, text) in [
            ("title", "春 &amp; &lt;雪&gt;"),
            ("creator", "王 &lt;b&gt; &amp; 赵"),
            ("identifier", "urn:isbn:9780306406157"),
            ("publisher", "新园出版社"),
            ("date", "2024-02-29"),
            ("language", "zh-Hans-CN"),
            ("subject", "自然"),
            ("description", "简介"),
            ("rights", "保留权利"),
        ] {
            assert!(opf.contains(&format!(">{text}</dc:{tag}>")), "{tag}");
        }
        let title = read("EPUB/text/title_page.xhtml");
        assert!(title.contains("副标题") && !title.contains("<b>"));
        assert!(
            !opf.contains("Secret") && !title.contains("Secret") && !opf.contains("hidden.png")
        );
        let nav = read("EPUB/nav.xhtml");
        assert!(nav.contains("首章") && nav.contains("次节"));
        assert!(read("EPUB/text/ch001.xhtml").contains("正文"));
    }
}
