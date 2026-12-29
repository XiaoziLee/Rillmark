//! Only process the EPUB just returned by the sandboxed built-in writer,
//! never a user-supplied archive. No member is extracted onto the filesystem.
use super::super::{MIB, Output};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use quick_xml::{Reader, events::Event};
use std::io::{self, Cursor, Read, Write};
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

const IMAGE: &str = "EPUB/media/rillmark-cover.png";
const PAGE: &str = "EPUB/text/rillmark-cover.xhtml";
const OPF: &str = "EPUB/content.opf";
const STYLE: &str = "EPUB/styles/stylesheet1.css";
const COVER_PAGE: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh" lang="zh">
<head><title>封面</title>
<style>html,body{margin:0;padding:0;width:100%;height:100%}
img{display:block;max-width:100%;max-height:100%;margin:auto;object-fit:contain}</style></head>
<body epub:type="cover"><img src="../media/rillmark-cover.png" alt="封面" /></body>
</html>"#;

#[derive(serde::Deserialize)]
#[serde(transparent)]
pub struct CoverBitmap(String);

impl std::fmt::Debug for CoverBitmap {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CoverBitmap")
            .field("encoded_bytes", &self.0.len())
            .finish()
    }
}

fn invalid() -> io::Error {
    io::Error::other("封面无效，请重新选择图片或移除封面")
}
fn unsupported() -> io::Error {
    io::Error::other("无法核对本机 Pandoc 生成的 EPUB 结构，未写入文件。可移除封面和样式后重试。")
}

impl CoverBitmap {
    pub fn validate(&self, format: Output) -> io::Result<()> {
        if !matches!(format, Output::Epub)
            || self.0.len() > 12 * MIB
            || !self.0.starts_with("iVBORw0KGgo")
        {
            return Err(invalid());
        }
        Ok(())
    }
    // Re-encode just the RGB(A) pixels, with no text, source filename,
    // animation frames, attached profiles or trailing payload.
    pub(crate) fn decode(self, format: Output) -> io::Result<Vec<u8>> {
        self.validate(format)?;
        let raw = STANDARD.decode(self.0).map_err(|_| invalid())?;
        clean_png(raw, 1600, 2400)
    }
}

// Body images and covers use the same decode-and-reencode boundary.
pub(in crate::convert) fn clean_png(
    raw: Vec<u8>,
    max_width: u32,
    max_height: u32,
) -> io::Result<Vec<u8>> {
    let mut decoder =
        png::Decoder::new_with_limits(Cursor::new(raw), png::Limits { bytes: 24 * MIB });
    decoder.set_ignore_text_chunk(true);
    decoder.set_ignore_iccp_chunk(true);
    // An RGB PNG may use tRNS for a transparent color. Preserve that
    // transparency as alpha when dropping the original ancillary chunks.
    decoder.set_transformations(png::Transformations::EXPAND);
    let mut reader = decoder.read_info().map_err(|_| invalid())?;
    let info = reader.info();
    let (width, height, color) = (info.width, info.height, info.color_type);
    if width > max_width
        || height > max_height
        || info.animation_control.is_some()
        || info.bit_depth != png::BitDepth::Eight
        || !matches!(color, png::ColorType::Rgb | png::ColorType::Rgba)
    {
        return Err(invalid());
    }
    let mut pixels = vec![0; reader.output_buffer_size().ok_or_else(invalid)?];
    let frame = reader.next_frame(&mut pixels).map_err(|_| invalid())?;
    reader.finish().map_err(|_| invalid())?;
    let mut clean = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut clean, width, height);
        encoder.set_color(frame.color_type);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|_| invalid())?;
        writer
            .write_image_data(&pixels[..frame.buffer_size()])
            .map_err(|_| invalid())?;
        writer.finish().map_err(|_| invalid())?;
    }
    Ok(clean)
}

fn package(input: &[u8]) -> io::Result<Vec<u8>> {
    let mut reader = Reader::from_reader(input);
    reader.config_mut().expand_empty_elements = true;
    let mut patches = Vec::new();
    let mut depth = 0usize;
    let mut sections = 0;
    let mut supported = false;
    loop {
        match reader.read_event().map_err(|_| unsupported())? {
            Event::Start(ref element) => {
                if depth == 0 && (supported || element.name().as_ref() != b"package") {
                    return Err(unsupported());
                }
                for parsed in element.attributes() {
                    let attr = parsed.map_err(|_| unsupported())?;
                    let value = attr
                        .normalized_value(quick_xml::XmlVersion::Explicit1_0)
                        .map_err(|_| unsupported())?;
                    if depth == 0
                        && attr.key.as_ref() == b"xmlns"
                        && value == "http://www.idpf.org/2007/opf"
                    {
                        supported = true;
                    }
                    if matches!(attr.key.as_ref(), b"id" | b"href")
                        && value.contains("rillmark-cover")
                        || attr.key.as_ref() == b"properties"
                            && value.split_whitespace().any(|v| v == "cover-image")
                        || attr.key.as_ref() == b"name" && value == "cover"
                    {
                        return Err(unsupported());
                    }
                }
                if depth == 1 {
                    let patch = match (sections, element.name().as_ref()) {
                        (0, b"metadata") => {
                            Some(r#"<meta name="cover" content="rillmark-cover" />"#)
                        }
                        (1, b"manifest") => Some(concat!(
                            r#"<item id="rillmark-cover" href="media/rillmark-cover.png" media-type="image/png" properties="cover-image" />"#,
                            r#"<item id="rillmark-cover-page" href="text/rillmark-cover.xhtml" media-type="application/xhtml+xml" />"#
                        )),
                        (2, b"spine") => Some(r#"<itemref idref="rillmark-cover-page" />"#),
                        (_, b"metadata" | b"manifest" | b"spine") => return Err(unsupported()),
                        _ => None,
                    };
                    if let Some(text) = patch {
                        let pos = reader.buffer_position() as usize;
                        if input[..pos].ends_with(b"/>") {
                            return Err(unsupported());
                        }
                        patches.push((pos, text));
                        sections += 1;
                    }
                }
                depth += 1;
            }
            Event::End(_) => {
                depth = depth.checked_sub(1).ok_or_else(unsupported)?;
            }
            Event::DocType(_) => return Err(unsupported()),
            Event::Eof => break,
            _ => {}
        }
    }
    if !supported || sections != 3 || depth != 0 {
        return Err(unsupported());
    }
    let mut out = input.to_vec();
    for (position, text) in patches.into_iter().rev() {
        out.splice(position..position, text.bytes());
    }
    Ok(out)
}

// Keep Pandoc in its normal sandbox. Append only reconstructed style rules
// to the writer's built-in sheet, in the same bounded pass as the cover.
pub(crate) fn attach(
    book: &[u8],
    image: Option<&[u8]>,
    style: Option<&str>,
) -> io::Result<Vec<u8>> {
    let mut archive = ZipArchive::new(Cursor::new(book)).map_err(|_| unsupported())?;
    if archive.len() > 4096
        || archive.has_overlapping_files().map_err(|_| unsupported())?
        || (style.is_some() && archive.index_for_name(STYLE).is_none())
        || !["META-INF/container.xml", OPF, "EPUB/nav.xhtml"]
            .iter()
            .all(|name| archive.index_for_name(name).is_some())
    {
        return Err(unsupported());
    }
    let mut output = ZipWriter::new(Cursor::new(Vec::new()));
    let plain = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let compressed = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut total = 0;
    for index in 0..archive.len() {
        let file = archive.by_index(index).map_err(|_| unsupported())?;
        let name = file.name();
        total += file.size().min(65 * MIB as u64);
        if !file.is_file()
            || file.encrypted()
            || file.enclosed_name().is_none()
            || name.contains(['\\', ':', '\0'])
            || name.split('/').any(|part| matches!(part, "" | "." | ".."))
            || name.eq_ignore_ascii_case(PAGE)
            || name.eq_ignore_ascii_case(IMAGE)
            || total > 64 * MIB as u64
            || (index == 0) != (name == "mimetype")
        {
            return Err(unsupported());
        }
        match name {
            "mimetype" => {
                let mut mime = Vec::new();
                file.take(21).read_to_end(&mut mime)?;
                if mime != b"application/epub+zip" {
                    return Err(unsupported());
                }
                output.start_file("mimetype", plain)?;
                output.write_all(&mime)?;
            }
            OPF if image.is_some() => {
                let mut bytes = Vec::new();
                file.take((2 * MIB + 1) as u64).read_to_end(&mut bytes)?;
                if bytes.len() > 2 * MIB {
                    return Err(unsupported());
                }
                output.start_file(OPF, compressed)?;
                output.write_all(&package(&bytes)?)?;
            }
            STYLE if style.is_some() => {
                let mut css = String::new();
                file.take((MIB + 1) as u64).read_to_string(&mut css)?;
                if css.len() > MIB {
                    return Err(unsupported());
                }
                output.start_file(STYLE, compressed)?;
                output.write_all(css.as_bytes())?;
                output.write_all(b"\n")?;
                output.write_all(style.unwrap_or_default().as_bytes())?;
            }
            _ => output.raw_copy_file(file)?,
        }
    }
    if let Some(png) = image {
        output.start_file(IMAGE, plain)?;
        output.write_all(png)?;
        output.start_file(PAGE, compressed)?;
        output.write_all(COVER_PAGE.as_bytes())?;
    }
    Ok(output.finish()?.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::convert::{DiagramBitmap, ExportMedia, ExportSettings, Pandoc};
    use serde_json::json;
    use std::{fs, path::PathBuf};

    fn sample(w: u32, h: u32) -> CoverBitmap {
        let mut data = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut data, w, h);
            encoder.set_color(png::ColorType::Rgb);
            encoder.set_depth(png::BitDepth::Eight);
            encoder
                .add_text_chunk("Author".to_owned(), "private-author".to_owned())
                .unwrap();
            let mut writer = encoder.write_header().unwrap();
            writer
                .write_image_data(&[152, 70, 23].repeat((w * h) as usize))
                .unwrap();
            writer.finish().unwrap();
        }
        CoverBitmap(STANDARD.encode(data))
    }

    #[test]
    fn only_bounded_raster_bytes_can_become_a_cover() {
        let image = sample(3, 6);
        assert!(!format!("{image:?}").contains("iVBOR"));
        let clean = image.decode(Output::Epub).unwrap();
        assert!(!clean.windows(14).any(|v| v == b"private-author"));
        let mut read = png::Decoder::new(Cursor::new(clean)).read_info().unwrap();
        let mut pixels = [0; 54];
        read.next_frame(&mut pixels).unwrap();
        assert_eq!(pixels, [152, 70, 23].repeat(18).as_slice());
        assert!(sample(3, 6).decode(Output::Docx).is_err());
        assert!(sample(1601, 2).decode(Output::Epub).is_err());
        assert!(sample(2, 2401).decode(Output::Epub).is_err());
        for bad in [
            "file:///tmp/cover.png",
            "https://invalid.test/x",
            "iVBORw0KGgo=",
            "<svg/>",
        ] {
            assert!(CoverBitmap(bad.to_owned()).decode(Output::Epub).is_err());
        }
        assert!(serde_json::from_value::<CoverBitmap>(json!({"path":"local.jpg"})).is_err());
    }

    #[test]
    fn inserts_cover_before_body_without_overwriting_existing_cover_or_sections() {
        let valid = r#"<package xmlns="http://www.idpf.org/2007/opf"><metadata><dc:title>图书</dc:title></metadata><manifest><item id="book"/></manifest><spine><itemref idref="book"/></spine></package>"#;
        let out = package(valid.as_bytes()).unwrap();
        let s = std::str::from_utf8(&out).unwrap();
        assert!(
            s.contains(r#"<spine><itemref idref="rillmark-cover-page" /><itemref idref="book"/>"#)
        );
        assert!(s.contains("图书"));
        assert!(package(&out).is_err());
        for broken in [
            valid.replace("id=\"book\"", "properties=\"other cover-image\""),
            valid.replace("id=\"book\"", "id=\"rillmark-cover\""),
            valid.replace("<metadata>", "<metadata/><metadata>"),
            valid.replace("<spine>", ""),
            valid.replace("idpf.org", "other.invalid"),
            format!("<!DOCTYPE package>{valid}"),
        ] {
            assert!(package(broken.as_bytes()).is_err())
        }
        assert!(attach(b"PK", Some(&[]), None).is_err());
    }

    #[test]
    #[ignore = "requires local Pandoc with --sandbox, optionally a browser sample"]
    fn render_book_fixture() {
        #[derive(serde::Deserialize)]
        struct Job {
            text: String,
            #[serde(rename = "coverPng")]
            cover: CoverBitmap,
            #[serde(default)]
            diagrams: Vec<DiagramBitmap>,
            settings: ExportSettings,
        }
        let temp = tempfile::tempdir().unwrap();
        let base = std::env::var_os("RILLMARK_TEST_BOOK")
            .map(PathBuf::from)
            .unwrap_or_else(|| temp.path().to_owned());
        let job = if std::env::var_os("RILLMARK_TEST_BOOK").is_some() {
            serde_json::from_slice(&fs::read(base.join("book.json")).unwrap()).unwrap()
        } else {
            Job {
                text: "# 第一章 & 欢迎\n\n内容\n\n## 小节\n\n# 第二章\n\n结束".into(),
                cover: sample(20, 30),
                diagrams: Vec::new(),
                settings: serde_json::from_value(json!({"tocDepth":2})).unwrap(),
            }
        };
        let path = base.join("book.epub");
        Pandoc::locate()
            .unwrap()
            .export_with_media(
                Output::Epub,
                &job.text,
                &path,
                job.settings,
                None,
                ExportMedia {
                    diagrams: job.diagrams,
                    cover: Some(job.cover),
                },
            )
            .unwrap();
        let mut book = ZipArchive::new(fs::File::open(&path).unwrap()).unwrap();
        assert_eq!(book.by_index(0).unwrap().name(), "mimetype");
        let mut part = |name: &str| {
            let mut data = String::new();
            book.by_name(name)
                .unwrap()
                .read_to_string(&mut data)
                .unwrap();
            data
        };
        assert!(part(OPF).contains(r#"properties="cover-image""#));
        assert!(part(PAGE).contains("../media/rillmark-cover.png"));
        assert!(part("EPUB/nav.xhtml").contains("第二章"));
        assert!(part("EPUB/text/ch002.xhtml").contains("结束"));
        assert!(book.by_name(IMAGE).unwrap().size() > 32);
    }
}
