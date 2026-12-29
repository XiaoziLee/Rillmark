use super::{ExportMedia, ExportSettings, MIB, Pandoc, TEXT_LIMIT, epub::cover, reveal};
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

const OUTPUT_LIMIT: usize = 32 * MIB;

/// Closed list of built-in writers. In particular no PDF engines, custom Lua
/// writers or CDN-hosted HTML slide decks are reachable from an IPC request.
#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Output {
    Docx,
    Odt,
    Epub,
    Rtf,
    Latex,
    Rst,
    Org,
    Mediawiki,
    Dokuwiki,
    Textile,
    Opml,
    Gfm,
    Commonmark,
    Markdown,
    Plain,
    Pptx,
    RevealJs,
}

impl Output {
    fn writer(self) -> &'static str {
        match self {
            Self::Docx => "docx",
            Self::Odt => "odt",
            Self::Epub => "epub",
            Self::Rtf => "rtf",
            Self::Latex => "latex",
            Self::Rst => "rst",
            Self::Org => "org",
            Self::Mediawiki => "mediawiki",
            Self::Dokuwiki => "dokuwiki",
            Self::Textile => "textile",
            Self::Opml => "opml",
            Self::Gfm => "gfm-raw_html",
            Self::Commonmark => "commonmark-raw_html",
            Self::Markdown => "markdown-raw_html-raw_tex",
            Self::Plain => "plain",
            Self::Pptx => "pptx",
            Self::RevealJs => "revealjs",
        }
    }
    pub fn extension(self) -> &'static str {
        match self {
            Self::Latex => "tex",
            Self::Mediawiki => "wiki",
            Self::Gfm | Self::Commonmark | Self::Markdown => "md",
            Self::Plain => "txt",
            Self::RevealJs => "html",
            _ => self.writer(),
        }
    }
    fn standalone(self) -> bool {
        matches!(
            self,
            Self::Docx | Self::Odt | Self::Epub | Self::Rtf | Self::Latex | Self::Opml | Self::Pptx
        )
    }
    fn valid(self, data: &[u8]) -> bool {
        match self {
            Self::Docx | Self::Odt | Self::Epub | Self::Pptx => data.starts_with(b"PK\x03\x04"),
            Self::Rtf => data.starts_with(b"{\\rtf"),
            Self::RevealJs => reveal::valid(data),
            _ => std::str::from_utf8(data).is_ok_and(|s| !s.trim().is_empty() && !s.contains('\0')),
        }
    }
    pub fn check_target(self, path: &Path) -> io::Result<()> {
        if !path
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.eq_ignore_ascii_case(self.extension()))
        {
            return Err(io::Error::other(format!(
                "所选格式需要 .{} 扩展名",
                self.extension()
            )));
        }
        match fs::symlink_metadata(path) {
            Ok(_) => Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "文件已存在，请使用新文件名。原文件未修改。",
            )),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e),
        }
    }
    fn publish(self, path: &Path, data: &[u8]) -> io::Result<()> {
        self.check_target(path)?;
        if !self.valid(data) || data.len() > OUTPUT_LIMIT {
            return Err(io::Error::other("Pandoc 输出为空、格式无效或超过 32 MiB"));
        }
        let parent = path
            .parent()
            .ok_or_else(|| io::Error::other("导出目录无效"))?;
        let mut file = tempfile::NamedTempFile::new_in(parent)?;
        file.write_all(data)?;
        file.as_file().sync_all()?;
        file.persist_noclobber(path).map_err(|e| e.error)?;
        Ok(())
    }
}

impl Pandoc {
    pub fn export(&self, format: Output, text: &str, path: &Path) -> io::Result<usize> {
        self.export_with(format, text, path, ExportSettings::default(), None)
    }

    pub fn export_with(
        &self,
        format: Output,
        text: &str,
        path: &Path,
        settings: ExportSettings,
        reference: Option<&Path>,
    ) -> io::Result<usize> {
        self.export_with_diagrams(format, text, path, settings, reference, Vec::new())
    }
    pub fn export_with_diagrams(
        &self,
        format: Output,
        text: &str,
        path: &Path,
        settings: ExportSettings,
        reference: Option<&Path>,
        diagrams: Vec<super::DiagramBitmap>,
    ) -> io::Result<usize> {
        self.export_with_media(
            format,
            text,
            path,
            settings,
            reference,
            ExportMedia {
                diagrams,
                cover: None,
            },
        )
    }
    pub fn export_with_media(
        &self,
        format: Output,
        text: &str,
        path: &Path,
        settings: ExportSettings,
        reference: Option<&Path>,
        media: ExportMedia,
    ) -> io::Result<usize> {
        if text.trim().is_empty() || text.contains('\0') || text.len() > TEXT_LIMIT {
            return Err(io::Error::other("请选择非空的普通文稿，最大 2 MiB"));
        }
        settings.validate(format)?;
        if settings.reference != reference.is_some() {
            return Err(io::Error::other("请重新选择参考样式文稿"));
        }
        format.check_target(path)?;
        let image = media.cover.map(|c| c.decode(format)).transpose()?;
        let style = settings
            .epub_style
            .as_ref()
            .map(|s| s.render())
            .transpose()?;
        let slides = matches!(format, Output::RevealJs);
        let (tree, count) = self.tree("gfm", text.as_bytes(), Some((format, &settings)))?;
        let tree = super::figures::embed(tree, media.diagrams, format)?;
        let bytes = self.run_configured(
            "json",
            format.writer(),
            &tree,
            OUTPUT_LIMIT,
            format.standalone(),
            Some((format, settings, reference)),
        )?;
        // Pandoc never gets --standalone for slides. Wrap its fragment in
        // the local player after stripping even document-supplied attributes.
        let bytes = if slides {
            reveal::deck(&bytes)?
        } else if image.is_some() || style.is_some() {
            cover::attach(&bytes, image.as_deref(), style.as_deref())?
        } else {
            bytes
        };
        format.publish(path, &bytes)?;
        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slides_have_a_single_offline_target_and_no_custom_options() {
        let format: Output = serde_json::from_str(r#""revealjs""#).unwrap();
        assert_eq!(format.extension(), "html");
        assert_eq!(format.writer(), "revealjs");
        assert!(!format.standalone());
        for bad in [
            r#"{"reference":true}"#,
            r#"{"tocDepth":3}"#,
            r#"{"markdown":{"wrap":"auto"}}"#,
        ] {
            assert!(
                !serde_json::from_str::<ExportSettings>(bad)
                    .is_ok_and(|s| s.validate(format).is_ok())
            );
        }
        let dir = tempfile::tempdir().unwrap();
        assert!(format.check_target(&dir.path().join("deck.md")).is_err());
        let path = dir.path().join("deck.html");
        assert!(
            format
                .publish(&path, b"<section>only a fragment</section>")
                .is_err()
        );
        assert!(!path.exists());
        let bytes = reveal::deck(b"<section>safe</section>").unwrap();
        fs::write(&path, "old").unwrap();
        assert!(format.publish(&path, &bytes).is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "old");
    }

    #[test]
    #[ignore = "requires a system installation of Pandoc with --sandbox support"]
    fn real_reveal_presentation() {
        let dir = tempfile::tempdir().unwrap();
        let local = dir.path().join("private-image.png");
        fs::write(&local, "FAKE_PRIVATE_IMAGE_CONTENT").unwrap();
        let target = std::env::var_os("RILLMARK_TEST_REVEAL_OUTPUT")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| dir.path().join("离线.html"));
        let source = r#"---
title: ignored-title
revealjs-url: https://unavailable.invalid/player
include-in-header: secret.header
filters: [external.lua]
---

# 第一张

中文 **重点** [目的地](https://unavailable.invalid/slide)

![插图说明](<LOCAL_IMAGE>)

<script>window.documentScriptRan=true</script>

# 第二张

| 长度 | 单位 |
|------|------|
| 3 | 米 |

- [x] 完成
- [ ] 待办

---

```html
<script>must_stay_text()</script>
```
"#
        .replace("LOCAL_IMAGE", &local.to_string_lossy().replace('\\', "/"));
        let count = Pandoc::locate()
            .unwrap()
            .export(Output::RevealJs, &source, &target)
            .unwrap();
        assert!(count >= 3);
        let html = fs::read_to_string(&target).unwrap();
        assert!(Output::RevealJs.valid(html.as_bytes()));
        let slides = html
            .split_once("<div class=\"slides\">")
            .unwrap()
            .1
            .split_once("</div></div>")
            .unwrap()
            .0;
        for value in [
            "第一张",
            "<strong>重点</strong>",
            "目的地",
            "插图说明",
            "第二张",
            "<table>",
            "☑",
            "☐",
            "&lt;script&gt;must_stay_text()",
        ] {
            assert!(slides.contains(value), "missing {value}: {slides}");
        }
        assert_eq!(slides.matches("<section>").count(), 3);
        for bad in [
            "unavailable.invalid",
            "ignored-title",
            "secret.header",
            "external.lua",
            "private-image.png",
            "FAKE_PRIVATE_IMAGE_CONTENT",
            "documentScriptRan",
        ] {
            assert!(!html.contains(bad), "{bad} survived");
        }
    }

    #[test]
    fn strict_output_selection_and_atomic_new_file_only() {
        for name in [
            "pdf",
            "html",
            "lua",
            "docx --filter",
            "../test.lua",
            "revealjs --standalone",
            "revealjs+raw_html",
            "slidy",
            "--output=-",
        ] {
            assert!(serde_json::from_value::<Output>(name.into()).is_err());
        }
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("期末报告.md");
        let format = Output::Gfm;
        assert!(Output::Docx.publish(&file, b"PK\x03\x04").is_err());
        assert!(format.publish(&file, b"").is_err());
        assert!(!file.exists());
        fs::write(&file, "原件").unwrap();
        assert_eq!(
            format.publish(&file, b"rewritten").unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), "原件");
        let rtf = dir.path().join("副本.RTF");
        assert!(Output::Rtf.publish(&rtf, b"broken").is_err());
        assert!(!rtf.exists());
        assert!(
            Pandoc::fixed("unused".into())
                .export(
                    format,
                    &"x".repeat(TEXT_LIMIT + 1),
                    &dir.path().join("too.md")
                )
                .is_err()
        );
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    #[ignore = "requires system Pandoc with --sandbox support"]
    fn real_outputs_round_trip_and_strip_publisher_options() {
        use Output::*;
        let pandoc = Pandoc::locate().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let source = "---\ntitle: 隐藏元信息\ncover-image: forbidden-file.png\n---\n\n# 章节\n\n中文测试 **正文**\n\n![图一](forbidden-file.png)\n\n<script>forbidden-code()</script>\n";
        for (i, format) in [
            Docx, Odt, Epub, Rtf, Latex, Rst, Org, Mediawiki, Dokuwiki, Textile, Opml, Gfm,
            Commonmark, Markdown, Plain, Pptx,
        ]
        .into_iter()
        .enumerate()
        {
            let path = dir.path().join(format!("分支 {i}.{}", format.extension()));
            let count = pandoc
                .export(format, source, &path)
                .unwrap_or_else(|e| panic!("export {format:?}: {e}"));
            assert!(count >= 2);
            let bytes = fs::read(&path).unwrap();
            assert!(format.valid(&bytes));
            if matches!(format, Pptx) {
                continue;
            }
            let text = if matches!(format, Gfm | Commonmark | Markdown | Plain) {
                String::from_utf8(bytes).unwrap()
            } else {
                pandoc
                    .import(&path)
                    .unwrap_or_else(|e| panic!("import {format:?}: {e}"))
                    .text
            };
            assert!(
                text.contains("章节") && text.contains("中文测试") && text.contains("图一"),
                "{format:?} {text}"
            );
            assert!(
                !text.contains("forbidden-") && !text.contains("隐藏元信息"),
                "{format:?} {text}"
            );
        }
    }
}
