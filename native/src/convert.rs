//! Explicit desktop conversions. No shell, filters, network resources, document
//! paths, or user-specified formats are passed to the external executable.
mod epub;
mod figures;
mod options;
mod output;
mod pictures;
mod program;
mod reveal;
pub use epub::cover::CoverBitmap;
pub use figures::DiagramBitmap;
pub use options::ExportSettings;
pub use output::Output;
#[derive(Default, Debug)]
pub struct ExportMedia {
    pub diagrams: Vec<DiagramBitmap>,
    pub cover: Option<CoverBitmap>,
}
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

const MIB: usize = 1024 * 1024;
const INPUT_LIMIT: usize = 16 * MIB;
const TEXT_LIMIT: usize = 2 * MIB;
const TREE_LIMIT: usize = 16 * MIB;
const MAX_TIME: Duration = Duration::from_secs(25);

const READERS: &[(&str, &str)] = &[
    ("docx", "docx"),
    ("odt", "odt"),
    ("epub", "epub"),
    ("rtf", "rtf"),
    ("tex", "latex"),
    ("ltx", "latex"),
    ("latex", "latex"),
    ("rst", "rst"),
    ("rest", "rst"),
    ("org", "org"),
    ("wiki", "mediawiki"),
    ("mediawiki", "mediawiki"),
    ("dokuwiki", "dokuwiki"),
    ("textile", "textile"),
    ("opml", "opml"),
];

pub fn import_extensions() -> Vec<&'static str> {
    READERS.iter().map(|pair| pair.0).collect()
}

fn reader(path: &Path) -> io::Result<&'static str> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    READERS
        .iter()
        .find(|(name, _)| ext.eq_ignore_ascii_case(name))
        .map(|pair| pair.1)
        .ok_or_else(|| {
            io::Error::other("不支持导入此类型，请选择 Word、RTF、TeX 或其他列表内的文档")
        })
}

fn input_bytes(path: &Path, format: &str) -> io::Result<Vec<u8>> {
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > INPUT_LIMIT as u64 {
        return Err(io::Error::other("请选择非空的本地文稿，最大 16 MiB"));
    }
    let mut data = Vec::new();
    fs::File::open(path)?
        .take(INPUT_LIMIT as u64 + 1)
        .read_to_end(&mut data)?;
    validate_input(&data, format)?;
    Ok(data)
}

fn validate_input(data: &[u8], format: &str) -> io::Result<()> {
    let valid = match format {
        "docx" | "odt" | "epub" | "pptx" => data.starts_with(b"PK\x03\x04"),
        "rtf" => data.starts_with(b"{\\rtf"),
        _ => !data.contains(&0) && std::str::from_utf8(data).is_ok(),
    };
    if !valid || data.is_empty() || data.len() > INPUT_LIMIT {
        return Err(io::Error::other(
            "文稿格式与扩展名不符、内容损坏或文本不是 UTF-8",
        ));
    }
    Ok(())
}

#[derive(Debug)]
pub struct Imported {
    pub name: String,
    pub text: String,
    pub simplified: usize,
}

#[derive(Debug, Clone)]
pub struct Pandoc(PathBuf, Option<crate::document::Stamp>);

fn system_locations() -> Vec<PathBuf> {
    // Finder-launched apps usually lack the Homebrew path. Do not search
    // the current directory, the selected folder or the shell's PATH.
    #[cfg(target_os = "macos")]
    return [
        "/opt/homebrew/bin/pandoc",
        "/usr/local/bin/pandoc",
        "/usr/bin/pandoc",
    ]
    .into_iter()
    .map(PathBuf::from)
    .collect();
    #[cfg(target_os = "windows")]
    return ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .map(|p| p.join("Pandoc").join("pandoc.exe"))
        .collect();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    return ["/usr/bin/pandoc", "/usr/local/bin/pandoc"]
        .into_iter()
        .map(PathBuf::from)
        .collect();
}

fn find_program(candidates: impl IntoIterator<Item = PathBuf>) -> io::Result<Pandoc> {
    candidates
        .into_iter()
        .find(|path| path.is_absolute() && path.is_file())
        .map(Pandoc::fixed)
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::NotFound,
                "未找到 Pandoc，请安装后重试，或在导出菜单的“Pandoc 安装位置”中选择。本机 Markdown 打开与保存不受影响。",
            )
        })
}

impl Pandoc {
    fn fixed(path: PathBuf) -> Self {
        Self(path, None)
    }

    pub fn locate() -> io::Result<Self> {
        find_program(system_locations())
    }

    fn process(
        &self,
        from: &'static str,
        to: &'static str,
        directory: &Path,
        settings: &ExportSettings,
    ) -> Command {
        let mut cmd = Command::new(&self.0);
        cmd.current_dir(directory)
            .env_clear()
            .env("HOME", directory)
            .env("TMPDIR", directory)
            .env("LANG", "en_US.UTF-8")
            .env("LC_ALL", "en_US.UTF-8");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
            cmd.env("TEMP", directory).env("TMP", directory);
            if let Some(system) = std::env::var_os("SystemRoot") {
                cmd.env("SystemRoot", system);
            }
        }
        cmd.args([
            "+RTS",
            "-M512m",
            "-RTS",
            "--sandbox",
            "--data-dir=.",
            "--quiet",
            settings.wrap(),
        ])
        .arg(format!("--from={from}"))
        .arg(format!("--to={to}"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
        cmd
    }

    fn run(
        &self,
        from: &'static str,
        to: &'static str,
        input: &[u8],
        limit: usize,
        standalone: bool,
    ) -> io::Result<Vec<u8>> {
        self.run_configured(from, to, input, limit, standalone, None)
    }

    fn run_configured(
        &self,
        from: &'static str,
        to: &'static str,
        input: &[u8],
        limit: usize,
        standalone: bool,
        export: Option<(Output, ExportSettings, Option<&Path>)>,
    ) -> io::Result<Vec<u8>> {
        let folder = tempfile::tempdir()?;
        let defaults = ExportSettings::default();
        let settings = export
            .as_ref()
            .map(|(_, options, _)| options)
            .unwrap_or(&defaults);
        let mut cmd = self.process(from, to, folder.path(), settings);
        if standalone {
            cmd.arg("--standalone");
        }
        if let Some((format, options, reference)) = export {
            options.apply(format, &mut cmd, folder.path(), reference)?;
        }
        // A conversion can span two launches and a file picker. Recheck the
        // approved executable before each launch, not just at handoff.
        self.verify()?;
        let mut child = cmd
            .spawn()
            .map_err(|_| io::Error::other("无法启动 Pandoc，请检查本机安装与权限"))?;
        let mut stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        // Write and read concurrently to avoid a full pipe. The worker waiting
        // on the child owns the deadline, so blocked pipes cannot stall it.
        thread::scope(|scope| {
            let write = scope.spawn(move || stdin.write_all(input));
            let read = scope.spawn(move || {
                let mut data = Vec::new();
                stdout.take(limit as u64 + 1).read_to_end(&mut data)?;
                Ok::<_, io::Error>(data)
            });
            let start = Instant::now();
            let status = loop {
                match child.try_wait() {
                    Ok(Some(status)) => break status,
                    Ok(None) if start.elapsed() < MAX_TIME => {
                        thread::sleep(Duration::from_millis(15))
                    }
                    _ => {
                        let _ = child.kill();
                        let _ = child.wait();
                        return Err(io::Error::other("Pandoc 转换超时，请缩小文稿后重试"));
                    }
                }
            };
            let result = read
                .join()
                .map_err(|_| io::Error::other("读取转换结果失败"))??;
            if result.len() > limit {
                return Err(io::Error::other(if limit == TEXT_LIMIT {
                    "转换后的 Markdown 超过 2 MiB"
                } else {
                    "转换结果过大，请拆分文稿"
                }));
            }
            if !status.success() || !matches!(write.join(), Ok(Ok(()))) {
                return Err(io::Error::other(
                    "Pandoc 转换失败，请检查文稿和格式，或使用带内置数据和沙盒支持的 Pandoc",
                ));
            }
            Ok(result)
        })
    }

    // A JSON boundary prevents metadata (cover paths, includes, templates)
    // from reaching any standalone writer. Only rebuilt embedded pixels
    // can reach DOCX and EPUB. No writer sees a resource directory.
    fn tree(
        &self,
        from: &'static str,
        input: &[u8],
        export: Option<(Output, &ExportSettings)>,
    ) -> io::Result<(Vec<u8>, usize)> {
        let bytes = self.run(from, "json", input, TREE_LIMIT, false)?;
        let mut doc: Value = serde_json::from_slice(&bytes)
            .map_err(|_| io::Error::other("Pandoc 文稿结构过深或格式无效"))?;
        if !doc["blocks"].is_array() || !doc["pandoc-api-version"].is_array() {
            return Err(io::Error::other("Pandoc 文稿结构无效"));
        }
        doc["meta"] = json!({});
        let format = export.map(|(output, _)| output);
        let n = scrub(
            &mut doc["blocks"],
            !matches!(format, Some(Output::RevealJs)),
            &mut format.and_then(pictures::Pictures::new),
        );
        if let Some((Output::Epub, settings)) = export {
            doc["meta"] = epub::metadata(&doc["blocks"]);
            if let Some(fields) = &settings.epub {
                fields.apply(&mut doc["meta"]);
            }
        }
        let output = serde_json::to_vec(&doc)?;
        if output.len() > TREE_LIMIT {
            return Err(io::Error::other("文稿结构过大，请拆分后重试"));
        }
        Ok((output, n))
    }

    pub fn import(&self, path: &Path) -> io::Result<Imported> {
        let from = reader(path)?;
        let data = input_bytes(path, from)?;
        self.import_data(path, from, &data)
    }

    // A drop is a display name and the selected bytes. Never treat a name
    // supplied by the renderer as a path to open or as a resource directory.
    pub fn import_dropped(&self, name: &str, encoded: &str) -> io::Result<Imported> {
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        if name.is_empty()
            || name.encode_utf16().count() > 255
            || name.contains(['/', '\\', ':'])
            || name.chars().any(char::is_control)
        {
            return Err(io::Error::other("拖入的文稿名称无效"));
        }
        let label = Path::new(name);
        let from = reader(label)?;
        if encoded.is_empty() || encoded.len() > INPUT_LIMIT.div_ceil(3) * 4 {
            return Err(io::Error::other("请拖入非空文稿，最大 16 MiB"));
        }
        let bytes = STANDARD
            .decode(encoded)
            .map_err(|_| io::Error::other("拖入的文稿数据不完整"))?;
        validate_input(&bytes, from)?;
        self.import_data(label, from, &bytes)
    }

    fn import_data(&self, path: &Path, from: &'static str, data: &[u8]) -> io::Result<Imported> {
        let (tree, simplified) = self.tree(from, data, None)?;
        let bytes = self.run("json", "gfm-raw_html", &tree, TEXT_LIMIT, false)?;
        let text = String::from_utf8(bytes).map_err(|_| io::Error::other("转换结果不是 UTF-8"))?;
        if text.trim().is_empty() || text.contains('\0') {
            return Err(io::Error::other("没有可导入的 Markdown 正文"));
        }
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("未命名");
        Ok(Imported {
            name: format!("{stem} · 导入.md"),
            text,
            simplified,
        })
    }
}

fn simplify(v: &mut Value, allow_links: bool) -> usize {
    scrub(v, allow_links, &mut None)
}

fn scrub(v: &mut Value, allow_links: bool, pictures: &mut Option<pictures::Pictures>) -> usize {
    match v {
        Value::Array(items) => items
            .iter_mut()
            .map(|v| scrub(v, allow_links, pictures))
            .sum(),
        Value::Object(node) => {
            let kind = node.get("t").and_then(Value::as_str);
            if kind == Some("Image")
                && let Some(bitmap) = pictures.as_mut()
                && let Some(data) = node.get("c").and_then(|v| bitmap.image(v))
            {
                *v = json!({"t":"Image","c":data});
                return 0;
            }
            match kind {
                Some("RawInline" | "RawBlock") => {
                    *v = if kind == Some("RawBlock") {
                        json!({"t":"Plain","c":[]})
                    } else {
                        json!({"t":"Space"})
                    };
                    return 1;
                }
                Some("Image") | Some("Link")
                    if !allow_links
                        || kind == Some("Image")
                        || !node
                            .get("c")
                            .and_then(|v| v.pointer("/2/0"))
                            .and_then(Value::as_str)
                            .is_some_and(|url| {
                                url.starts_with("https://")
                                    || url.starts_with("http://")
                                    || url.starts_with('#')
                            }) =>
                {
                    let mut label = node
                        .get_mut("c")
                        .and_then(|c| c.get_mut(1))
                        .filter(|s| s.as_array().is_some_and(|a| !a.is_empty()))
                        .map(Value::take)
                        .unwrap_or_else(|| json!([{"t":"Str","c":"[资源]"}]));
                    let count = simplify(&mut label, allow_links);
                    *v = json!({"t":"Span","c":[["",[],[]],label]});
                    return 1 + count;
                }
                _ => {}
            }
            node.values_mut()
                .map(|v| scrub(v, allow_links, pictures))
                .sum()
        }
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dropped_names_are_labels_and_invalid_bytes_never_start_conversion() {
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        let engine = Pandoc::fixed("unused".into());
        for name in [
            "/tmp/good.rtf",
            "../report.rtf",
            r"C:\work\test.rtf",
            "C:x.rtf",
            "bad\r.rtf",
            "sample.lua",
            "photo.png",
        ] {
            let error = engine
                .import_dropped(name, &STANDARD.encode(br"{\rtf1 Hello}"))
                .unwrap_err();
            assert!(!error.to_string().contains("无法启动"), "{name}");
        }
        for (name, data) in [
            ("note.TEX", "".to_string()),
            ("file.rtf", "not base64".to_string()),
            ("bad.docx", STANDARD.encode(b"plain")),
            ("bad.rtf", STANDARD.encode(br"<script>")),
            ("bad.org", STANDARD.encode([0xff, 0])),
            ("big.rst", "A".repeat(INPUT_LIMIT.div_ceil(3) * 4 + 4)),
        ] {
            assert!(
                !engine
                    .import_dropped(name, &data)
                    .unwrap_err()
                    .to_string()
                    .contains("无法启动")
            );
        }
    }

    #[test]
    fn both_import_routes_reject_damaged_input_for_every_picker_extension() {
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        let engine = Pandoc::fixed("unused".into());
        let dir = tempfile::tempdir().unwrap();
        for (ext, format) in READERS {
            let name = format!("坏样例.{ext}");
            let file = dir.path().join(&name);
            let bytes: &[u8] = match *format {
                "docx" | "epub" | "odt" => b"PK\x01\x01",
                "rtf" => br"{\wrong1 data}",
                _ => b"text\xff",
            };
            fs::write(&file, bytes).unwrap();
            let error = engine.import(&file).unwrap_err().to_string();
            assert!(error.contains("损坏"), "{ext}: {error}");
            assert_eq!(
                engine
                    .import_dropped(&name, &STANDARD.encode(bytes))
                    .unwrap_err()
                    .to_string(),
                error
            );
            assert_eq!(fs::read(&file).unwrap(), bytes);
        }
    }

    #[test]
    #[ignore = "requires system Pandoc with --sandbox support"]
    fn dropped_office_rtf_and_text_samples_match_every_picker_extension() {
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        let engine = Pandoc::locate().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let mut checked = Vec::new();
        for output in [
            Output::Docx,
            Output::Odt,
            Output::Rtf,
            Output::Latex,
            Output::Epub,
            Output::Rst,
            Output::Org,
            Output::Mediawiki,
            Output::Dokuwiki,
            Output::Textile,
            Output::Opml,
        ] {
            let export = dir.path().join(format!("原稿.{}", output.extension()));
            engine
                .export(output, "# Chapter\n\nLocal file. 中文", &export)
                .unwrap();
            let format = reader(&export).unwrap();
            let bytes = fs::read(&export).unwrap();
            fs::remove_file(&export).unwrap();
            for &(ext, _) in READERS.iter().filter(|(_, kind)| *kind == format) {
                let name = format!("原稿 示例.{}", ext.to_uppercase());
                let path = dir.path().join(&name);
                fs::write(&path, &bytes).unwrap();
                let picked = engine.import(&path).unwrap();
                assert_eq!(fs::read(&path).unwrap(), bytes);
                fs::remove_file(&path).unwrap();
                let dropped = engine
                    .import_dropped(&name, &STANDARD.encode(&bytes))
                    .unwrap();
                assert_eq!(dropped.name, "原稿 示例 · 导入.md");
                assert_eq!(dropped.text, picked.text);
                assert_eq!(dropped.simplified, picked.simplified);
                assert!(dropped.text.contains("Chapter") && !path.exists());
                assert!(dropped.text.contains("中文"), "{ext}: {}", dropped.text);
                checked.push(ext);
            }
        }
        let mut expected = import_extensions();
        expected.sort_unstable();
        checked.sort_unstable();
        assert_eq!(checked, expected);
    }

    #[test]
    fn only_fixed_local_readers_and_bounded_regular_inputs() {
        for (ext, name) in READERS {
            assert_eq!(
                reader(Path::new(&format!("章节.{}", ext.to_uppercase()))).unwrap(),
                *name
            );
        }
        for name in [
            "x.doc",
            "x.exe",
            "x.lua",
            "x.md",
            "x.json",
            "--filter=custom",
        ] {
            assert!(reader(Path::new(name)).is_err());
        }
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("临时样例.rtf");
        assert!(input_bytes(dir.path(), "rtf").is_err());
        for (format, content) in [
            ("rtf", "text"),
            ("docx", "abc"),
            ("rst", ""),
            ("latex", "a\0b"),
        ] {
            fs::write(&path, content).unwrap();
            assert!(input_bytes(&path, format).is_err());
        }
        fs::File::create(&path)
            .unwrap()
            .set_len(INPUT_LIMIT as u64 + 1)
            .unwrap();
        assert!(input_bytes(&path, "latex").is_err());
        assert_eq!(
            find_program([dir.path().join("missing"), "pandoc".into()])
                .unwrap_err()
                .kind(),
            io::ErrorKind::NotFound
        );
    }

    #[test]
    fn isolated_invocation_and_lossy_nodes_do_not_retain_resource_paths() {
        let dir = tempfile::tempdir().unwrap();
        let cmd = Pandoc::fixed("pandoc".into()).process(
            "latex",
            "json",
            dir.path(),
            &Default::default(),
        );
        let args = cmd
            .get_args()
            .map(|x| x.to_str().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(
            args,
            [
                "+RTS",
                "-M512m",
                "-RTS",
                "--sandbox",
                "--data-dir=.",
                "--quiet",
                "--wrap=none",
                "--from=latex",
                "--to=json"
            ]
        );
        assert_eq!(cmd.get_current_dir(), Some(dir.path()));
        let mut body = json!([
          {"t":"RawInline","c":["html","<script>bad()</script>"]},
          {"t":"RawBlock","c":["tex","\\input{x}"]},
          {"t":"Image","c":[["",[],[]],[{"t":"Str","c":"月亮"}],["https://invalid.test/image",""]]},
          {"t":"Link","c":[["",[],[]],[],["file:///tmp/test",""]]},
          {"t":"Link","c":[["",[],[]],[{"t":"Str","c":"保留"}],["#title",""]]},
          {"t":"Link"}
        ]);
        assert_eq!(simplify(&mut body, true), 5);
        let s = body.to_string();
        assert!(s.contains("月亮") && s.contains("#title"));
        for text in ["<script>", "input", "https:", "file:"] {
            assert!(!s.contains(text));
        }
    }

    #[test]
    #[ignore = "requires a system installation of Pandoc with --sandbox support"]
    fn real_word_odt_epub_latex_and_rtf_imports_leave_sources_untouched() {
        let pandoc = Pandoc::locate().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let document = "# 标题\n\n中文正文 **内容**\n\n- 项目一\n- 项目二\n";
        for (ext, format) in [
            ("docx", "docx"),
            ("odt", "odt"),
            ("epub", "epub"),
            ("tex", "latex"),
            ("rtf", "rtf"),
        ] {
            let bytes = pandoc
                .run("gfm", format, document.as_bytes(), INPUT_LIMIT, true)
                .unwrap();
            let path = dir.path().join(format!("--filter=测试 样本.{ext}"));
            fs::write(&path, &bytes).unwrap();
            let converted = pandoc.import(&path).unwrap();
            assert_eq!(converted.name, "--filter=测试 样本 · 导入.md");
            assert!(
                converted.text.contains("标题")
                    && converted.text.contains("中文正文")
                    && converted.text.contains("项目二"),
                "{format} {:?}",
                converted.text
            );
            assert_eq!(fs::read(&path).unwrap(), bytes);
        }
        let path = dir.path().join("损坏.docx");
        fs::write(&path, b"PK\x03\x04broken").unwrap();
        assert!(pandoc.import(&path).is_err());
    }

    #[test]
    #[ignore = "requires a system installation of Pandoc with --sandbox support"]
    fn real_sandbox_never_expands_local_input() {
        let pandoc = Pandoc::locate().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let secret = dir.path().join("private.tex");
        fs::write(&secret, "PRIVATE-CONTENTS-DO-NOT-EXPAND").unwrap();
        let path = dir.path().join("来源.tex");
        fs::write(
            &path,
            format!("\\section{{示例}}\n\\input{{{}}}\n正文", secret.display()),
        )
        .unwrap();
        if let Ok(imported) = pandoc.import(&path) {
            assert!(!imported.text.contains("PRIVATE-CONTENTS-DO-NOT-EXPAND"));
        }
        assert!(pandoc.run("gfm", "json", b"word", 2, false).is_err());
    }
}
