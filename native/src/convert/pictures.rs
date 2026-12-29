//! Embedded PNGs in the Markdown body are the only ordinary image inputs
//! sent to office writers. Rebuild safe Pandoc Image nodes from pixels,
//! never pass a source path, external URL, metadata or document attributes.
use super::{MIB, Output, epub};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

pub(super) struct Pictures {
    epub: bool,
    remaining: usize,
    pixels: u64,
    encoded: usize,
}

impl Pictures {
    pub(super) fn new(format: Output) -> Option<Self> {
        matches!(format, Output::Docx | Output::Epub).then_some(Self {
            epub: matches!(format, Output::Epub),
            remaining: 64,
            pixels: 12_000_000,
            encoded: 8 * MIB,
        })
    }

    pub(super) fn image(&mut self, content: &Value) -> Option<Value> {
        let data = content
            .pointer("/2/0")?
            .as_str()?
            .strip_prefix("data:image/png;base64,")?;
        self.remaining = self.remaining.checked_sub(1)?;
        let raw = STANDARD.decode(data).ok()?;
        if !raw.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR") {
            return None;
        }
        let w = u32::from_be_bytes(raw.get(16..20)?.try_into().ok()?);
        let h = u32::from_be_bytes(raw.get(20..24)?.try_into().ok()?);
        let area = u64::from(w) * u64::from(h);
        if w > 4096 || h > 4096 || !(1..=6_000_000).contains(&area) {
            return None;
        }
        // Charge the work even when a later chunk fails to decode.
        self.pixels = self.pixels.checked_sub(area)?;
        let clean = epub::cover::clean_png(raw, 4096, 4096).ok()?;
        self.encoded = self.encoded.checked_sub(clean.len().div_ceil(3) * 4)?;
        let mut alt = String::new();
        epub::visible(&content[1], &mut alt);
        let label = alt.chars().take(1024).collect::<String>();
        let width = (w as f64 / 96.).min(5.4).min(7.2 * w as f64 / h as f64);
        let mut attrs = vec![["width".to_owned(), format!("{width:.4}in")]];
        if self.epub {
            attrs.push(["style".to_owned(), "max-width:100%;height:auto".to_owned()]);
        }
        let png = format!("data:image/png;base64,{}", STANDARD.encode(clean));
        Some(json!([["",[],attrs],[{"t":"Str","c":label}],[png,""]]))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    fn picture(w: u32, h: u32) -> Value {
        let mut data = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut data, w, h);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            enc.add_text_chunk("Author".into(), "private".into())
                .unwrap();
            let mut writer = enc.write_header().unwrap();
            writer
                .write_image_data(&[13, 104, 164, 99].repeat((w * h) as usize))
                .unwrap();
            writer.finish().unwrap();
        }
        json!([["private",[],[["style","private"]]],[{"t":"Str","c":"斜边"},{"t":"RawInline","c":["html","private"]}],[format!("data:image/png;base64,{}",STANDARD.encode(data)),"private"]])
    }

    #[test]
    fn retain_only_reencoded_pixels_and_visible_labels() {
        for format in [Output::Docx, Output::Epub] {
            let mut pictures = Pictures::new(format).unwrap();
            let data = pictures.image(&picture(3, 2)).unwrap();
            let text = data.to_string();
            assert!(text.contains("斜边") && !text.contains("private"));
            assert_eq!(
                text.contains("max-width:100%"),
                matches!(format, Output::Epub)
            );
            let encoded = data[2][0]
                .as_str()
                .unwrap()
                .strip_prefix("data:image/png;base64,")
                .unwrap();
            let bytes = STANDARD.decode(encoded).unwrap();
            assert!(!bytes.windows(7).any(|w| w == b"private"));
            let mut read = png::Decoder::new(Cursor::new(bytes)).read_info().unwrap();
            let mut pixels = [0; 24];
            read.next_frame(&mut pixels).unwrap();
            assert_eq!(&pixels[..], &[13, 104, 164, 99].repeat(6));
            assert_eq!(
                pictures.image(&picture(1000, 50)).unwrap()[0][2][0][1],
                "5.4000in"
            );
            assert_eq!(
                pictures.image(&picture(100, 1000)).unwrap()[0][2][0][1],
                "0.7200in"
            );
        }
    }

    #[test]
    fn preserve_rgb_transparency_when_removing_metadata() {
        let mut data = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut data, 2, 1);
            enc.set_color(png::ColorType::Rgb);
            enc.set_depth(png::BitDepth::Eight);
            enc.set_trns(vec![0, 6, 0, 7, 0, 8]);
            let mut writer = enc.write_header().unwrap();
            writer.write_image_data(&[6, 7, 8, 9, 10, 11]).unwrap();
            writer.finish().unwrap();
        }
        let bytes = epub::cover::clean_png(data, 2, 1).unwrap();
        let mut read = png::Decoder::new(Cursor::new(bytes)).read_info().unwrap();
        let mut pixels = [0; 8];
        let frame = read.next_frame(&mut pixels).unwrap();
        assert_eq!(frame.color_type, png::ColorType::Rgba);
        assert_eq!(pixels, [6, 7, 8, 0, 9, 10, 11, 255]);
    }

    #[test]
    fn scrub_reports_only_the_resources_replaced_with_text() {
        let sample = json!([
            {"t":"Image","c":picture(2, 1)},
            {"t":"Image","c":[[],[{"t":"Str","c":"外部图片"}],["file:///secret",""]]},
            {"t":"Image","c":[[],[{"t":"Str","c":"无效图片"}],["data:image/png;base64,bad",""]]}
        ]);
        let mut doc = sample.clone();
        assert_eq!(
            super::super::scrub(&mut doc, true, &mut Pictures::new(Output::Docx)),
            2
        );
        assert_eq!(doc[0]["t"], "Image");
        assert_eq!(doc[1]["t"], "Span");
        assert_eq!(doc[2]["t"], "Span");
        for hidden in ["secret", "private", "bad"] {
            assert!(!doc.to_string().contains(hidden));
        }
        for allow_links in [true, false] {
            let mut data = sample.clone();
            assert_eq!(super::super::simplify(&mut data, allow_links), 4);
            assert!(!data.to_string().contains("data:image"));
        }
    }

    #[test]
    fn other_formats_paths_invalid_data_and_excess_pixels_stay_text() {
        for format in [Output::Pptx, Output::Gfm, Output::RevealJs, Output::Odt] {
            assert!(Pictures::new(format).is_none());
        }
        let mut pictures = Pictures::new(Output::Docx).unwrap();
        let data = picture(2, 2);
        for path in [
            "https://example.invalid/a.png",
            "local.png",
            "file:///image.png",
            "data:image/svg+xml;base64,PHN2Zz4=",
            "data:image/png;base64,PHN2Zz4=",
        ] {
            let mut invalid = data.clone();
            invalid[2][0] = Value::from(path);
            assert!(pictures.image(&invalid).is_none());
        }
        assert!(pictures.image(&picture(4097, 1)).is_none());
        pictures.pixels = 7;
        assert!(pictures.image(&data).is_some());
        assert!(pictures.image(&data).is_none());
        pictures.pixels = 40;
        pictures.encoded = 0;
        assert!(pictures.image(&data).is_none());
        pictures.remaining = 0;
        assert!(pictures.image(&data).is_none());
    }
}
