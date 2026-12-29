mod latex;
use super::{Output, input_bytes};
use std::{fs, io, path::Path, process::Command};

/// UI preferences only. The reference file itself is picked afresh by the
/// native host and cannot be supplied in a preset, Markdown or IPC message.
#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct ExportSettings {
    pub reference: bool,
    pub toc_depth: Option<u8>,
    markdown: Option<MarkdownSettings>,
    latex: Option<latex::Layout>,
    pub(super) epub: Option<Box<super::epub::Publication>>,
    pub(super) epub_style: Option<super::epub::Style>,
}

#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Wrap {
    None,
    Auto,
    Preserve,
}

#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Ending {
    Native,
    Lf,
    Crlf,
}

#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct MarkdownSettings {
    wrap: Wrap,
    columns: u16,
    tab_stop: u8,
    eol: Ending,
    ascii: bool,
}

impl ExportSettings {
    pub(super) fn wrap(&self) -> &'static str {
        match self.markdown.map(|md| md.wrap) {
            Some(Wrap::Auto) => "--wrap=auto",
            Some(Wrap::Preserve) => "--wrap=preserve",
            _ => "--wrap=none",
        }
    }

    pub fn validate(&self, format: Output) -> io::Result<()> {
        use Output::*;
        if let Some(layout) = self.latex {
            layout.validate(format)?;
        }
        if let Some(style) = &self.epub_style {
            if !matches!(format, Epub) {
                return Err(io::Error::other("电子书样式仅适用于 EPUB"));
            }
            style.render()?;
        }
        if let Some(fields) = &self.epub {
            if !matches!(format, Epub) {
                return Err(io::Error::other("电子书信息仅适用于 EPUB"));
            }
            fields.validate()?;
        }
        if self.reference && !matches!(format, Docx | Odt | Pptx) {
            return Err(io::Error::other("参考样式仅适用于 DOCX、ODT 和 PPTX"));
        }
        if let Some(depth) = self.toc_depth {
            if !matches!(format, Docx | Odt | Epub | Rtf | Latex) {
                return Err(io::Error::other("此格式不支持导出目录"));
            }
            if !(1..=6).contains(&depth) {
                return Err(io::Error::other("目录深度必须在 1 至 6 级之间"));
            }
        }
        if let Some(md) = self.markdown {
            if !matches!(format, Markdown | Gfm | Commonmark) {
                return Err(io::Error::other("换行选项仅适用于 Markdown 导出"));
            }
            if !(20..=240).contains(&md.columns) || !(1..=8).contains(&md.tab_stop) {
                return Err(io::Error::other(
                    "换行宽度应为 20 至 240 列，缩进宽度应为 1 至 8 列",
                ));
            }
        }
        Ok(())
    }

    pub(super) fn apply(
        &self,
        format: Output,
        cmd: &mut Command,
        directory: &Path,
        reference: Option<&Path>,
    ) -> io::Result<()> {
        // The plain EPUB writer falls back to raw TeX for even a square
        // root. Native MathML needs no JavaScript, web fonts or reader URLs.
        if matches!(format, Output::Epub) {
            cmd.arg("--mathml");
        }
        if let Some(layout) = self.latex {
            layout.validate(format)?;
            layout.apply(cmd);
        }
        if let Some(depth) = self.toc_depth {
            cmd.arg("--toc").arg(format!("--toc-depth={depth}"));
        }
        if let Some(md) = self.markdown {
            cmd.arg(format!("--columns={}", md.columns))
                .arg(format!("--tab-stop={}", md.tab_stop))
                .arg(match md.eol {
                    Ending::Native => "--eol=native",
                    Ending::Lf => "--eol=lf",
                    Ending::Crlf => "--eol=crlf",
                });
            if md.ascii {
                cmd.arg("--ascii");
            }
        }
        if let Some(path) = reference {
            let ext = format.extension();
            if !path
                .extension()
                .and_then(|s| s.to_str())
                .is_some_and(|s| s.eq_ignore_ascii_case(ext))
            {
                return Err(io::Error::other(format!("请选择 .{ext} 参考样式文稿")));
            }
            let data = input_bytes(path, ext)
                .map_err(|e| io::Error::other(format!("无法读取参考样式文稿，{e}")))?;
            // The writer gets a bounded local copy with a fixed relative name,
            // never the original path, working directory or adjacent files.
            let file = format!("layout.{ext}");
            fs::write(directory.join(&file), data)?;
            cmd.arg(format!("--reference-doc={file}"));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::convert::Pandoc;
    use serde_json::json;

    #[test]
    fn native_mathml_only_for_epub() {
        let dir = tempfile::tempdir().unwrap();
        for format in [
            Output::Epub,
            Output::Docx,
            Output::Gfm,
            Output::RevealJs,
            Output::Odt,
        ] {
            let mut cmd = Command::new("unused");
            ExportSettings::default()
                .apply(format, &mut cmd, dir.path(), None)
                .unwrap();
            let args = cmd.get_args().collect::<Vec<_>>();
            if matches!(format, Output::Epub) {
                assert_eq!(args, ["--mathml"]);
            } else {
                assert!(args.is_empty());
            }
        }
    }

    #[test]
    #[ignore = "requires system Pandoc with --sandbox support"]
    fn real_epub_keeps_inline_and_display_math_offline() {
        use std::io::Read;
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("math.epub");
        let text = "# 计算\n\n已知 $a=3$，求斜边。\n\n$$\nc=\\sqrt{3^2+4^2}=5\n$$";
        Pandoc::locate()
            .unwrap()
            .export(Output::Epub, text, &path)
            .unwrap();
        let mut book = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
        let mut chapter = String::new();
        book.by_name("EPUB/text/ch001.xhtml")
            .unwrap()
            .read_to_string(&mut chapter)
            .unwrap();
        assert_eq!(chapter.matches("<math ").count(), 2);
        assert_eq!(chapter.matches("<msup>").count(), 2);
        assert!(chapter.contains("<msqrt>"));
        assert!(!chapter.contains("<script") && !chapter.contains("$$"));
        let mut opf = String::new();
        book.by_name("EPUB/content.opf")
            .unwrap()
            .read_to_string(&mut opf)
            .unwrap();
        assert!(
            opf.lines()
                .any(|s| s.contains("ch001.xhtml") && s.contains("mathml"))
        );
    }

    #[test]
    fn dialect_options_are_closed_and_bounded() {
        let md = json!({"wrap":"auto","columns":80,"tabStop":4,"ascii":false,"eol":"native"});
        let decode =
            |settings| serde_json::from_value::<ExportSettings>(json!({"markdown":settings}));
        let options = decode(md.clone()).unwrap();
        assert!(options.validate(Output::Plain).is_err());
        assert!(options.validate(Output::Docx).is_err());
        for (key, value) in [
            ("columns", json!(19)),
            ("columns", json!(241)),
            ("tabStop", json!(0)),
            ("tabStop", json!(9)),
            ("wrap", json!("none --lua-filter=bad")),
            ("eol", json!("cr")),
            ("ascii", json!(0)),
            ("args", json!([])),
        ] {
            let mut altered = md.clone();
            altered[key] = value;
            assert!(!decode(altered).is_ok_and(|s| s.validate(Output::Gfm).is_ok()));
        }
    }

    #[test]
    #[ignore = "requires system Pandoc with --sandbox support"]
    fn real_markdown_variants_control_wrap_eol_and_entities() {
        let engine = Pandoc::locate().unwrap();
        let folder = tempfile::tempdir().unwrap();
        let sample = "Hello world a b c\nD e f g h i j k Chinese 我\n\n1. one\n   - two";
        for format in [Output::Markdown, Output::Commonmark, Output::Gfm] {
            let convert = |wrap: &str, eol: &str, ascii: bool, tab_stop: u8| {
                let path = folder.path().join(format!("{format:?}-{wrap}.md"));
                let options = serde_json::from_value(json!({"markdown":{
                    "wrap":wrap,"columns":21,"tabStop":tab_stop,"eol":eol,"ascii":ascii
                }}))
                .unwrap();
                engine
                    .export_with(format, sample, &path, options, None)
                    .unwrap();
                fs::read_to_string(path).unwrap()
            };
            let auto = convert("auto", "crlf", true, 8);
            assert!(auto.starts_with("Hello world a b c D e\r\n"));
            assert!(auto.contains("&#25105;") && auto.is_ascii());
            assert!(auto.contains("1.      one"));
            assert!(!auto.replace("\r\n", "").contains(['\r', '\n']));
            let preserve = convert("preserve", "lf", false, 4);
            assert!(preserve.starts_with("Hello world a b c\nD e"));
            assert!(
                preserve.contains('我') && !preserve.contains('\r') && preserve.contains("1.  one")
            );
            let none = convert("none", "native", false, 4);
            assert!(none.starts_with("Hello world a b c D e f g h i j k Chinese 我"));
        }
    }

    #[test]
    fn reference_and_toc_are_strict_per_format() {
        use Output::*;
        for data in [
            json!({"reference":"/user/file"}),
            json!({"file":"file.docx"}),
            json!({"engine":"latex"}),
            json!({"args":["--filter=x"]}),
            json!({"tocDepth":-1}),
        ] {
            assert!(serde_json::from_value::<ExportSettings>(data).is_err());
        }
        let settings =
            |depth| serde_json::from_value::<ExportSettings>(json!({"tocDepth":depth})).unwrap();
        for depth in [0, 7, 255] {
            assert!(settings(depth).validate(Epub).is_err());
        }
        for format in [Docx, Odt, Epub, Rtf, Latex] {
            settings(1).validate(format).unwrap();
            settings(6).validate(format).unwrap();
        }
        for format in [Pptx, Markdown, Plain] {
            assert!(settings(1).validate(format).is_err());
        }
        let style = ExportSettings {
            reference: true,
            ..Default::default()
        };
        assert!(style.validate(Epub).is_err());
        let dir = tempfile::tempdir().unwrap();
        let fake = Pandoc::fixed("unused".into());
        let mut cmd = fake.process("json", "docx", dir.path(), &style);
        let reference = dir.path().join("用户 模板.DOCX");
        assert!(
            style
                .apply(Docx, &mut cmd, dir.path(), Some(&reference))
                .is_err()
        );
        fs::write(&reference, b"not a document").unwrap();
        assert!(
            style
                .apply(Docx, &mut cmd, dir.path(), Some(&reference))
                .is_err()
        );
        let data = b"PK\x03\x04test";
        fs::write(&reference, data).unwrap();
        assert!(
            style
                .apply(Odt, &mut cmd, dir.path(), Some(&reference))
                .is_err()
        );
        let mut settings = settings(3);
        settings.reference = true;
        settings
            .apply(Docx, &mut cmd, dir.path(), Some(&reference))
            .unwrap();
        let args = cmd
            .get_args()
            .map(|v| v.to_str().unwrap())
            .collect::<Vec<_>>();
        assert!(args.ends_with(&["--toc", "--toc-depth=3", "--reference-doc=layout.docx"]));
        assert_eq!(fs::read(dir.path().join("layout.docx")).unwrap(), data);
        assert_eq!(fs::read(&reference).unwrap(), data);
        let target = dir.path().join("copy.docx");
        assert!(fake.export_with(Docx, "x", &target, style, None).is_err());
        assert!(
            fake.export_with(Docx, "x", &target, Default::default(), Some(&reference))
                .is_err()
        );
        assert!(!target.exists());
    }

    #[test]
    #[cfg(unix)]
    #[ignore = "requires system Pandoc and Python 3 zipfile for inspecting samples"]
    fn real_reference_styles_and_generated_toc_depth() {
        use Output::*;
        let engine = Pandoc::locate().unwrap();
        let folder = tempfile::tempdir().unwrap();
        let sample = "# First\n\n## Second\n\n### Third\n\n正文";
        let python = |code: &str, path: &Path, part: &str| {
            let result = Command::new("python3")
                .args(["-I", "-B", "-c", code])
                .arg(path)
                .arg(part)
                .output()
                .unwrap();
            assert!(
                result.status.success(),
                "{}",
                String::from_utf8_lossy(&result.stderr)
            );
            String::from_utf8(result.stdout).unwrap()
        };
        let xml = |path: &Path, part: &str| {
            python(
                "import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))",
                path,
                part,
            )
        };
        for (format, part, toc) in [
            (Docx, "word/theme/theme1.xml", Some("word/document.xml")),
            (Odt, "styles.xml", Some("content.xml")),
            (Pptx, "ppt/theme/theme1.xml", None),
        ] {
            let ext = format.extension();
            let reference = folder.path().join(format!("样式 示例.{ext}"));
            let target = folder.path().join(format!("输出 文稿.{ext}"));
            engine.export(format, "OriginalText", &reference).unwrap();
            python(
                r#"
import sys, zipfile, re
path, part = sys.argv[1:]
with zipfile.ZipFile(path) as z:
    files = {n: z.read(n) for n in z.namelist()}
files[part], n = re.subn(rb'(typeface|font-family)="[^"]+"',rb'\1="SampleFace"',files[part])
assert n > 0
with zipfile.ZipFile(path, 'w') as z:
    for n, data in files.items():
        z.writestr(n, data)
"#,
                &reference,
                part,
            );
            let original = fs::read(&reference).unwrap();
            let settings = ExportSettings {
                reference: true,
                toc_depth: toc.map(|_| 2),
                ..Default::default()
            };
            engine
                .export_with(format, sample, &target, settings, Some(&reference))
                .unwrap();
            assert_eq!(fs::read(&reference).unwrap(), original);
            assert!(xml(&target, part).contains("SampleFace"));
            if let Some(body) = toc {
                let result = xml(&target, body);
                assert!(result.contains("First") && !result.contains("OriginalText"));
                assert!(result.contains("1-2") || result.contains("text:outline-level=\"2\""));
            }
        }
        let settings = ExportSettings {
            toc_depth: Some(2),
            ..Default::default()
        };
        let path = folder.path().join("目录.epub");
        engine
            .export_with(Epub, sample, &path, settings.clone(), None)
            .unwrap();
        let nav = xml(&path, "EPUB/nav.xhtml");
        assert!(nav.contains("First") && nav.contains("Second") && !nav.contains("Third"));
        assert!(xml(&path, "EPUB/content.opf").contains(">First</dc:title>"));
        let path = folder.path().join("目录.tex");
        engine
            .export_with(Latex, sample, &path, settings.clone(), None)
            .unwrap();
        assert!(
            fs::read_to_string(path)
                .unwrap()
                .contains("\\setcounter{tocdepth}{2}")
        );
        let path = folder.path().join("目录.rtf");
        engine
            .export_with(Rtf, sample, &path, settings, None)
            .unwrap();
        let rtf = fs::read_to_string(path).unwrap();
        assert!(rtf.matches("Second").count() > rtf.matches("Third").count());
    }
}
