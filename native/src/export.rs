//! Only a native user-selected destination may receive exported files.
use crate::export_location::{Kind, Locations, Stamp};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use rfd::FileDialog;
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

#[cfg(test)]
fn write_html(path: &Path, html: &str) -> io::Result<()> {
    write_html_checked(path, html, None)
}

fn write_html_checked(path: &Path, html: &str, expected: Option<&Stamp>) -> io::Result<()> {
    if !path
        .extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("html") || s.eq_ignore_ascii_case("htm"))
    {
        return Err(io::Error::other("请将网页保存为 .html 文件"));
    }
    if html.is_empty() || html.len() > 32 * 1024 * 1024 {
        return Err(io::Error::other("导出内容为空或超过 32 MiB"));
    }
    write_export(path, html.as_bytes(), expected)
}

fn write_export(path: &Path, bytes: &[u8], expected: Option<&Stamp>) -> io::Result<()> {
    let existing = match fs::symlink_metadata(path) {
        Ok(m) if !m.is_file() || m.permissions().readonly() => {
            return Err(io::Error::other("导出目标不可写"));
        }
        Ok(m) => Some(m),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    if let Some(before) = expected
        && existing.as_ref().map(Stamp::from).transpose()?.as_ref() != Some(before)
    {
        return Err(io::Error::other(
            "上次导出结果在确认后已变化，请重新选择文件",
        ));
    }
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::other("导出位置无效"))?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    if let Some(meta) = existing {
        let now = fs::symlink_metadata(path)?;
        if Stamp::from(&now)? != Stamp::from(&meta)? {
            return Err(io::Error::other("导出目标已修改，请重试"));
        }
        tmp.as_file().set_permissions(meta.permissions())?;
        tmp.persist(path).map_err(|e| e.error)?;
    } else {
        tmp.persist_noclobber(path).map_err(|e| e.error)?;
    }
    Ok(())
}

#[derive(Debug, serde::Deserialize)]
#[serde(tag = "format", rename_all = "lowercase")]
pub enum Diagram {
    #[cfg(target_os = "macos")]
    Clipboard {
        data: String,
    },
    Svg {
        language: String,
        source: String,
        #[serde(rename = "diagramStyle")]
        style: Option<crate::diagrams::Style>,
    },
    Png {
        data: String,
    },
    Jpeg {
        data: String,
    },
}

// Document images use the same bounded, atomic raster writer as diagrams.
// They can never provide SVG, HTML or a filesystem destination by IPC.
#[derive(Debug, serde::Deserialize)]
#[serde(tag = "format", rename_all = "lowercase")]
pub enum PageImage {
    Png { data: String },
    Jpeg { data: String },
}

impl From<PageImage> for Diagram {
    fn from(value: PageImage) -> Self {
        match value {
            PageImage::Png { data } => Self::Png { data },
            PageImage::Jpeg { data } => Self::Jpeg { data },
        }
    }
}

impl Diagram {
    fn extensions(&self) -> &'static [&'static str] {
        match self {
            #[cfg(target_os = "macos")]
            Self::Clipboard { .. } => &[],
            Self::Svg { .. } => &["svg"],
            Self::Png { .. } => &["png"],
            Self::Jpeg { .. } => &["jpg", "jpeg"],
        }
    }
    fn encode(&self) -> io::Result<Vec<u8>> {
        // Re-render SVG from the data language, never accept arbitrary XML.
        let data = match self {
            #[cfg(target_os = "macos")]
            Self::Clipboard { .. } => return Err(io::Error::other("剪贴板内容不能直接写入文件")),
            Self::Svg {
                language,
                source,
                style,
            } => {
                return match style {
                    Some(options) => crate::diagrams::render_with_style(language, source, *options),
                    None => crate::diagrams::render(language, source),
                }
                .map(String::into_bytes)
                .map_err(io::Error::other);
            }
            Self::Png { data } | Self::Jpeg { data } => data,
        };
        if data.len() > 16 * 1024 * 1024 {
            return Err(io::Error::other("图片编码超过 16 MiB"));
        }
        let bytes = STANDARD
            .decode(data)
            .map_err(|_| io::Error::other("图片编码无效"))?;
        let valid = match self {
            Self::Png { .. } => {
                bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
                    && bytes.ends_with(b"IEND\xaeB\x60\x82")
            }
            Self::Jpeg { .. } => {
                bytes.starts_with(&[255, 216, 255]) && bytes.ends_with(&[255, 217])
            }
            _ => false,
        };
        if !valid {
            return Err(io::Error::other("图片格式与内容不匹配"));
        }
        Ok(bytes)
    }
    #[cfg(test)]
    fn write(&self, path: &Path) -> io::Result<()> {
        self.write_checked(path, None)
    }
    fn write_checked(&self, path: &Path, expected: Option<&Stamp>) -> io::Result<()> {
        let suffix = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or_default();
        if !self
            .extensions()
            .iter()
            .any(|ext| ext.eq_ignore_ascii_case(suffix))
        {
            return Err(io::Error::other("图片扩展名与选择的格式不匹配"));
        }
        write_export(path, &self.encode()?, expected)
    }
}

pub fn save_diagram(item: Diagram, places: &mut Locations) -> io::Result<Option<Value>> {
    #[cfg(target_os = "macos")]
    if let Diagram::Clipboard { data } = item {
        let message = match clipboard_png(data).and_then(write_clipboard) {
            Ok(()) => "已复制图表图片".into(),
            Err(e) => format!("无法复制图表 · {e}"),
        };
        return Ok(Some(json!({"type":"diagramClipboard","message":message})));
    }
    save_visual(item, "图表", Kind::Diagram, places)
}

// Only the diagram action can supply a PNG to the pasteboard. Avoid decoding
// untrusted raster data into an image object in the native process.
#[cfg(any(target_os = "macos", test))]
fn clipboard_png(data: String) -> io::Result<Vec<u8>> {
    let bytes = Diagram::Png { data }.encode()?;
    if bytes.len() < 67 || !matches!(&bytes[24..29], [8, 2 | 6, 0, 0, 0]) {
        return Err(io::Error::other("图表 PNG 头无效"));
    }
    let width = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
    let height = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
    if !(1..=8192).contains(&width) || !(1..=8192).contains(&height) || width * height > 12_000_000
    {
        return Err(io::Error::other("图表像素过多，请另存 SVG"));
    }
    Ok(bytes)
}

#[cfg(target_os = "macos")]
fn write_clipboard(bytes: Vec<u8>) -> io::Result<()> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypePNG};
    use objc2_foundation::NSData;
    let data = NSData::with_bytes(&bytes);
    let board = NSPasteboard::generalPasteboard();
    board.clearContents();
    // SAFETY: AppKit exports this immutable public PNG type for all supported
    // macOS versions. The data is owned and remains alive during the call.
    if board.setData_forType(Some(&data), unsafe { NSPasteboardTypePNG }) {
        Ok(())
    } else {
        Err(io::Error::other("系统剪贴板不可用，请另存 PNG"))
    }
}

pub fn save_image(item: PageImage, places: &mut Locations) -> io::Result<Option<Value>> {
    let kind = match item {
        PageImage::Png { .. } => Kind::Png,
        PageImage::Jpeg { .. } => Kind::Jpeg,
    };
    save_visual(item.into(), "文稿图片", kind, places)
}

fn save_visual(
    item: Diagram,
    label: &str,
    kind: Kind,
    places: &mut Locations,
) -> io::Result<Option<Value>> {
    let ext = item.extensions();
    let Some((path, expected)) = places.pick(
        kind,
        FileDialog::new()
            .set_title(format!("导出{label}"))
            .add_filter(ext[0].to_ascii_uppercase(), ext)
            .set_file_name(format!("{label}.{}", ext[0])),
    )?
    else {
        return Ok(Some(json!({"type":"cancelled"})));
    };
    item.write_checked(&path, expected.as_ref())?;
    places.remember(kind, &path);
    Ok(Some(
        json!({"type":"exported","name":path.file_name().unwrap_or_default().to_string_lossy()}),
    ))
}

pub fn save_html(html: String, places: &mut Locations) -> io::Result<Option<Value>> {
    let kind = if html.contains("<style>") {
        Kind::Html
    } else {
        Kind::PlainHtml
    };
    let Some((path, expected)) = places.pick(
        kind,
        FileDialog::new()
            .set_title("导出 HTML")
            .add_filter("HTML", &["html", "htm"])
            .set_file_name("文档.html"),
    )?
    else {
        return Ok(Some(json!({"type":"cancelled"})));
    };
    write_html_checked(&path, &html, expected.as_ref())?;
    places.remember(kind, &path);
    Ok(Some(
        json!({"type":"exported","name":path.file_name().unwrap_or_default().to_string_lossy()}),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn confirmed_result_is_checked_again_before_staging() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("report.html");
        write_html(&path, "old").unwrap();
        let expected = Stamp::from(&fs::metadata(&path).unwrap()).unwrap();
        fs::write(&path, "edited elsewhere").unwrap();
        assert!(write_html_checked(&path, "must not write", Some(&expected)).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "edited elsewhere");
        fs::remove_file(&path).unwrap();
        assert!(write_html_checked(&path, "must not recreate", Some(&expected)).is_err());
        assert!(!path.exists());
    }
    #[test]
    fn page_image_ipc_is_scoped_and_only_writes_matching_raster_extensions() {
        let bytes = include_bytes!("../../docs/media/Rillmark.png");
        let raw = json!({"op":"exportImage","documentId":31,"format":"png","data":STANDARD.encode(bytes)});
        let crate::Request::Scoped { id: 31, request } =
            crate::decode_ipc(&raw.to_string()).unwrap()
        else {
            panic!()
        };
        let crate::Request::ExportImage(image) = *request else {
            panic!()
        };
        let folder = tempfile::tempdir().unwrap();
        let target = folder.path().join("页面.PNG");
        let page = Diagram::from(image);
        page.write(&target).unwrap();
        assert_eq!(fs::read(&target).unwrap(), bytes);
        assert!(page.write(&folder.path().join("页面.md")).is_err());
        assert!(
            Diagram::from(PageImage::Png {
                data: STANDARD.encode(&bytes[..bytes.len() - 5])
            })
            .write(&target)
            .is_err()
        );
        assert_eq!(fs::read(target).unwrap(), bytes);
        assert!(crate::decode_ipc(r#"{"op":"exportImage","format":"svg","language":"mermaid","source":"graph LR; A-->B"}"#).is_err());
    }
    #[test]
    fn diagram_ipc_regenerates_safe_vectors_and_limits_formats() {
        let raw = r#"{"op":"exportDiagram","documentId":42,"format":"svg","language":"mermaid","source":"graph TD; A[<script>bad</script>] --> B"}"#;
        let crate::Request::Scoped { id: 42, request } = crate::decode_ipc(raw).unwrap() else {
            panic!()
        };
        let crate::Request::ExportDiagram(item) = *request else {
            panic!()
        };
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("chart.SVG");
        item.write(&target).unwrap();
        let svg = fs::read_to_string(&target).unwrap();
        assert!(
            svg.starts_with("<svg") && !svg.contains("<script>") && svg.contains("&lt;script&gt;")
        );
        assert!(item.write(&dir.path().join("文档.md")).is_err());
        assert!(
            crate::decode_ipc(r#"{"op":"exportDiagram","format":"svg","data":"<svg/>"}"#).is_err()
        );
        assert!(
            crate::decode_ipc(r#"{"op":"exportDiagram","format":"html","data":"<svg/>"}"#).is_err()
        );
    }
    #[test]
    fn diagram_clipboard_checks_size_dimensions_and_type_before_touching_pasteboard() {
        const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgQIAggwH/QAAAABJRU5ErkJggg==";
        let original = STANDARD.decode(PNG).unwrap();
        assert_eq!(clipboard_png(PNG.into()).unwrap(), original);
        for (w, h) in [
            (0_u32, 1_u32),
            (8193, 1),
            (1, 8193),
            (4096, 4096),
            (u32::MAX, u32::MAX),
        ] {
            let mut invalid = original.clone();
            invalid[16..20].copy_from_slice(&w.to_be_bytes());
            invalid[20..24].copy_from_slice(&h.to_be_bytes());
            assert!(clipboard_png(STANDARD.encode(invalid)).is_err());
        }
        assert!(clipboard_png(STANDARD.encode(b"<svg/>")).is_err());
        assert!(
            serde_json::from_value::<PageImage>(json!({"format":"clipboard","data":PNG})).is_err()
        );
        #[cfg(target_os = "macos")]
        assert!(matches!(
            serde_json::from_value::<Diagram>(json!({"format":"clipboard","data":PNG})),
            Ok(Diagram::Clipboard { .. })
        ));
    }

    #[test]
    fn svg_export_accepts_only_known_diagram_preferences() {
        let mut raw = json!({"format":"svg","language":"sequence","source":"A->B: 读取",
            "diagramStyle":{"theme":"forest","sequenceTheme":"hand","align":"left"}});
        let diagram: Diagram = serde_json::from_value(raw.clone()).unwrap();
        let svg = String::from_utf8(diagram.encode().unwrap()).unwrap();
        assert!(svg.contains("data-theme=\"forest\"") && svg.contains("diagram-sketch"));
        raw["diagramStyle"]["theme"] = json!("<image href='anything'>");
        assert!(serde_json::from_value::<Diagram>(raw).is_err());
    }

    #[test]
    fn diagram_rasters_reject_truncation_wrong_suffix_and_wrong_type() {
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgQIAggwH/QAAAABJRU5ErkJggg==";
        let item = Diagram::Png { data: png.into() };
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("chart.png");
        item.write(&target).unwrap();
        assert_eq!(fs::read(&target).unwrap(), STANDARD.decode(png).unwrap());
        assert!(item.write(&dir.path().join("chart.jpeg")).is_err());
        assert!(Diagram::Jpeg { data: png.into() }.encode().is_err());
        assert!(
            Diagram::Png {
                data: STANDARD.encode(b"\x89PNG\r\n\x1a\n")
            }
            .write(&target)
            .is_err()
        );
        assert!(Diagram::Png { data: "!".into() }.encode().is_err());
        assert_eq!(fs::read(&target).unwrap(), STANDARD.decode(png).unwrap());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
    #[test]
    fn utf8_can_be_saved_and_updated_without_touching_source() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("文档.HTML");
        let src = dir.path().join("文档.md");
        fs::write(&src, "# 甲").unwrap();
        write_html(&target, "<p>乙</p>").unwrap();
        write_html(&target, "<p>丙🪐</p>").unwrap();
        assert!(write_html(&src, "错误").is_err());
        assert!(write_html(&target, "").is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "<p>丙🪐</p>");
        assert_eq!(fs::read_to_string(src).unwrap(), "# 甲");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }
    #[test]
    fn directory_is_never_a_document() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("文档.html");
        fs::create_dir(&target).unwrap();
        assert!(write_html(&target, "<html>").is_err());
        assert!(target.is_dir());
    }
}
