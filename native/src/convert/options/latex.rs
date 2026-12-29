//! Select the class and page layout of a .tex source document.
//! Only fixed writer arguments are generated. No TeX process runs here.
use super::Output;
use serde::Deserialize;
use std::{io, process::Command};

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Layout {
    class: Class,
    paper: Paper,
    font_size: u8,
    number_sections: bool,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Class {
    Article,
    Report,
    Book,
    Ctexart,
    Ctexrep,
    Ctexbook,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Paper {
    Default,
    A4,
    A5,
    Letter,
    Legal,
}

impl Layout {
    pub(super) fn validate(self, format: Output) -> io::Result<()> {
        if !matches!(format, Output::Latex) {
            return Err(io::Error::other("文档类和纸张设置只适用于 LaTeX 源文件"));
        }
        if !(10..=12).contains(&self.font_size) {
            return Err(io::Error::other("LaTeX 正文字号必须是 10、11 或 12 磅"));
        }
        Ok(())
    }
    pub(super) fn apply(self, cmd: &mut Command) {
        let (class, level) = match self.class {
            Class::Article => ("article", "section"),
            Class::Report => ("report", "chapter"),
            Class::Book => ("book", "chapter"),
            Class::Ctexart => ("ctexart", "section"),
            Class::Ctexrep => ("ctexrep", "chapter"),
            Class::Ctexbook => ("ctexbook", "chapter"),
        };
        cmd.arg(format!("--variable=documentclass:{class}"))
            .arg(format!("--top-level-division={level}"))
            .arg(format!("--variable=fontsize:{}pt", self.font_size));
        if class.starts_with("ctex") {
            // Use the same TeX Live font family across operating systems.
            cmd.arg("--variable=classoption:fontset=fandol");
        }
        if self.number_sections {
            cmd.arg("--number-sections");
        }
        let page = match self.paper {
            Paper::Default => return,
            Paper::A4 => "a4",
            Paper::A5 => "a5",
            Paper::Letter => "letter",
            Paper::Legal => "legal",
        };
        cmd.arg(format!("--variable=papersize:{page}"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::convert::{ExportSettings, Pandoc};
    use serde_json::json;

    fn settings(class: &str, paper: &str, points: u8, number: bool) -> ExportSettings {
        serde_json::from_value(
            json!({"latex":{"class":class,"paper":paper,"fontSize":points,"numberSections":number},
            "tocDepth":2}),
        )
        .unwrap()
    }

    #[test]
    fn only_fixed_latex_arguments_and_compatible_formats() {
        let dir = tempfile::tempdir().unwrap();
        for (class, level) in [
            ("article", "section"),
            ("report", "chapter"),
            ("book", "chapter"),
            ("ctexart", "section"),
            ("ctexrep", "chapter"),
            ("ctexbook", "chapter"),
        ] {
            for page in ["default", "a4", "a5", "letter", "legal"] {
                for points in [10, 11, 12] {
                    for number in [true, false] {
                        let config = settings(class, page, points, number);
                        config.validate(Output::Latex).unwrap();
                        assert!(config.validate(Output::Docx).is_err());
                        let mut cmd = Command::new("unused");
                        config
                            .apply(Output::Latex, &mut cmd, dir.path(), None)
                            .unwrap();
                        let mut expected = vec![
                            format!("--variable=documentclass:{class}"),
                            format!("--top-level-division={level}"),
                            format!("--variable=fontsize:{points}pt"),
                        ];
                        if class.starts_with("ctex") {
                            expected.push("--variable=classoption:fontset=fandol".into());
                        }
                        if number {
                            expected.push("--number-sections".into());
                        }
                        if page != "default" {
                            expected.push(format!("--variable=papersize:{page}"));
                        }
                        expected.extend(["--toc".into(), "--toc-depth=2".into()]);
                        assert_eq!(
                            cmd.get_args()
                                .map(|v| v.to_str().unwrap())
                                .collect::<Vec<_>>(),
                            expected
                        );
                    }
                }
            }
        }
        for size in [0, 9, 13, 255] {
            assert!(
                settings("article", "default", size, false)
                    .validate(Output::Latex)
                    .is_err()
            );
        }
        for (field, value) in [
            ("class", json!("custom")),
            ("paper", json!("a4paper")),
            ("numberSections", json!(1)),
            ("engine", json!("arbitrary")),
            ("fontSize", json!("11pt")),
        ] {
            let mut data =
                json!({"class":"article","paper":"a4","fontSize":11,"numberSections":false});
            data[field] = value;
            assert!(serde_json::from_value::<ExportSettings>(json!({"latex":data})).is_err());
        }
    }

    #[test]
    #[ignore = "requires local Pandoc with standalone LaTeX support"]
    fn real_latex_writer_respects_layout_math_and_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Pandoc::locate().unwrap();
        let sample = "# Intro\n\n## Sub\n\n$x^2$ and **text**.\n\n$$\n\\frac{1}{2}\n$$";
        for (class, command, number) in [
            ("article", "section", false),
            ("report", "chapter", true),
            ("book", "chapter", true),
            ("ctexart", "section", false),
            ("ctexrep", "chapter", true),
            ("ctexbook", "chapter", true),
        ] {
            let path = dir.path().join(format!("导出 样稿 {class}.tex"));
            let config = settings(class, "a4", 12, number);
            engine
                .export_with(Output::Latex, sample, &path, config.clone(), None)
                .unwrap();
            let text = std::fs::read_to_string(&path).unwrap();
            for fragment in [
                "12pt",
                "a4paper",
                "\\tableofcontents",
                "\\(x^2\\)",
                "\\frac{1}{2}",
                &format!("]{{{class}}}"),
                &format!("\\{command}{{Intro}}"),
            ] {
                assert!(text.contains(fragment), "{class} missing {fragment}");
            }
            assert_eq!(text.contains("fontset=fandol"), class.starts_with("ctex"));
            assert_eq!(text.contains("\\setcounter{secnumdepth}{5}"), number);
            assert!(
                engine
                    .export_with(Output::Latex, "changed", &path, config, None)
                    .is_err()
            );
            assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        }
    }

    #[test]
    #[ignore = "requires Pandoc, XeLaTeX + ctex and Fandol, and pdftotext"]
    fn ctex_typesets_chinese_headings_body_and_toc_twice() {
        // Only this constant synthetic sample is ever compiled, in a fresh
        // directory. The editor exports source and never launches TeX.
        let sample = "# 中文排版\n\n## 图表与公式\n\n正文 $x^2$\n\n$$\n\\frac{1}{2}\n$$";
        let engine = Pandoc::locate().unwrap();
        for class in ["ctexart", "ctexrep", "ctexbook"] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("sample.tex");
            engine
                .export_with(
                    Output::Latex,
                    sample,
                    &path,
                    settings(class, "a5", 12, true),
                    None,
                )
                .unwrap();
            for _ in 0..2 {
                let result = Command::new("xelatex")
                    .args([
                        "-no-shell-escape",
                        "-interaction=nonstopmode",
                        "-halt-on-error",
                        "sample.tex",
                    ])
                    .current_dir(dir.path())
                    .output()
                    .unwrap();
                let output = String::from_utf8_lossy(&result.stdout);
                assert!(result.status.success(), "{class}: {output}");
                assert!(!output.contains("Missing character:"), "{class}: {output}");
            }
            let pdf = Command::new("pdftotext")
                .args(["sample.pdf", "-"])
                .current_dir(dir.path())
                .output()
                .unwrap();
            assert!(pdf.status.success());
            let text = String::from_utf8(pdf.stdout).unwrap();
            assert!(
                text.contains("目录") && text.contains("正文"),
                "{class}: {text}"
            );
            for title in ["中文排版", "图表与公式"] {
                assert!(text.matches(title).count() >= 2, "{class}: {text}");
            }
            assert_eq!(text.contains("第一章"), class != "ctexart");
            assert!(!text.contains('\u{fffd}'));
        }
    }
}
