//! Convert only matching diagram fences *after* the ordinary AST scrub.
//! Never accept a URI, file path, markup, SVG or command from the bitmap IPC.
use super::{MIB, Output, TREE_LIMIT};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::io;

const MAX_COUNT: usize = 64;
const MAX_ENCODED: usize = 12 * MIB;

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DiagramBitmap {
    language: String,
    source: String,
    png: String,
}

impl std::fmt::Debug for DiagramBitmap {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DiagramBitmap")
            .field("size", &self.png.len())
            .finish_non_exhaustive()
    }
}

fn invalid() -> io::Error {
    io::Error::other("图表内容或尺寸无效，请重新导出或关闭图表转换")
}
fn over_limit() -> io::Error {
    io::Error::other("图表过多或过大，请拆分文稿或关闭图表转换")
}

fn size(data: &str) -> io::Result<(u32, u32)> {
    let bytes = STANDARD.decode(data).map_err(|_| invalid())?;
    if bytes.len() < 57
        || !bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
        || !bytes.ends_with(b"\0\0\0\0IEND\xaeB\x60\x82")
    {
        return Err(invalid());
    }
    let w = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
    let h = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
    if !(1..=8192).contains(&w)
        || !(1..=8192).contains(&h)
        || w * h > 12_000_000
        || bytes[24] != 8
        || !matches!(bytes[25], 2 | 6)
        || bytes[26..29] != [0, 0, 0]
    {
        return Err(invalid());
    }
    let mut tail = &bytes[33..];
    let mut image = false;
    while tail.len() >= 12 {
        let n = u32::from_be_bytes(tail[..4].try_into().unwrap()) as usize;
        if n > tail.len() - 12 {
            return Err(invalid());
        }
        match &tail[4..8] {
            b"IDAT" if n != 0 => image = true,
            b"IHDR" | b"acTL" => return Err(invalid()),
            b"IEND" if image && tail.len() == 12 => return Ok((w, h)),
            b"IEND" => return Err(invalid()),
            _ => {}
        }
        tail = &tail[12 + n..];
    }
    Err(invalid())
}

fn key(value: &Value) -> Option<(&str, &str)> {
    if value.get("t")? != "CodeBlock" {
        return None;
    }
    let language = value.pointer("/c/0/1/0")?.as_str()?;
    let source = value.pointer("/c/1")?.as_str()?;
    Some((language, source))
}

fn replace(
    node: &mut Value,
    pending: &mut [Option<DiagramBitmap>],
    format: Output,
) -> io::Result<()> {
    if let Some((language, source)) = key(node) {
        if let Some(item) = pending.iter_mut().find(|v| {
            v.as_ref()
                .is_some_and(|f| f.language.eq_ignore_ascii_case(language) && f.source == source)
        }) {
            let figure = item.take().unwrap();
            let (w, h) = size(&figure.png)?;
            // The editor rasterizes at up to 2x. Avoid over-wide and overly
            // tall drawings, preserving the PNG's actual aspect ratio.
            let width = (w as f64 / 192.).min(5.4).min(7.2 * w as f64 / h as f64);
            let mut attributes = vec![["width".to_owned(), format!("{width:.4}in")]];
            if matches!(format, Output::Epub) {
                attributes.push(["style".to_owned(), "max-width:100%;height:auto".to_owned()]);
            }
            let label = match figure.language.as_str() {
                "flow" => "流程图",
                "sequence" => "时序图",
                _ => "Mermaid 图表",
            };
            let data = format!("data:image/png;base64,{}", figure.png);
            *node = json!({"t":"Para","c":[{"t":"Image","c":[["",[],attributes],
                [{"t":"Str","c":label}],[data,""]]}]});
        }
    } else {
        match node {
            Value::Array(a) => {
                for item in a {
                    replace(item, pending, format)?
                }
            }
            Value::Object(map) => {
                for item in map.values_mut() {
                    replace(item, pending, format)?
                }
            }
            _ => {}
        }
    }
    Ok(())
}

pub(super) fn embed(
    tree: Vec<u8>,
    figures: Vec<DiagramBitmap>,
    format: Output,
) -> io::Result<Vec<u8>> {
    if figures.is_empty() {
        return Ok(tree);
    }
    if !matches!(format, Output::Docx | Output::Epub) {
        return Err(invalid());
    }
    if figures.len() > MAX_COUNT {
        return Err(over_limit());
    }
    let mut total = 0;
    for item in &figures {
        if !matches!(item.language.as_str(), "flow" | "sequence" | "mermaid")
            || item.source.is_empty()
            || item.source.len() > 24 * 1024
        {
            return Err(invalid());
        }
        if item.png.len() > MAX_ENCODED - total {
            return Err(over_limit());
        }
        total += item.png.len();
    }
    if tree.len() + total > TREE_LIMIT {
        return Err(over_limit());
    }
    let mut doc: Value = serde_json::from_slice(&tree)?;
    let mut pending = figures.into_iter().map(Some).collect::<Vec<_>>();
    replace(&mut doc["blocks"], &mut pending, format)?;
    if pending.iter().any(Option::is_some) {
        return Err(io::Error::other(
            "Pandoc 未能匹配全部图表，请检查围栏或关闭图表转换",
        ));
    }
    let out = serde_json::to_vec(&doc)?;
    if out.len() > TREE_LIMIT {
        return Err(over_limit());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    const FLOW: &str = "graph LR; A-->B";
    const PIXEL: &[u8] = include_bytes!("../../../docs/media/Rillmark.png");
    fn sample() -> DiagramBitmap {
        DiagramBitmap {
            language: "mermaid".into(),
            source: FLOW.into(),
            png: STANDARD.encode(PIXEL),
        }
    }
    fn code(language: &str, body: &str) -> Value {
        json!({"t":"CodeBlock","c":[["",[language],[]],body]})
    }
    fn tree() -> Vec<u8> {
        serde_json::to_vec(
            &json!({"blocks":[code("js",FLOW),code("mermaid","unavailable"),
            code("Mermaid",FLOW),code("mermaid",FLOW)]}),
        )
        .unwrap()
    }
    #[test]
    fn only_matching_code_blocks_receive_an_image_and_repeat_in_source_order() {
        let converted = embed(tree(), vec![sample(), sample()], Output::Docx).unwrap();
        let doc: Value = serde_json::from_slice(&converted).unwrap();
        assert_eq!(doc["blocks"][0], code("js", FLOW));
        assert_eq!(doc["blocks"][1], code("mermaid", "unavailable"));
        for i in [2, 3] {
            let image = &doc["blocks"][i]["c"][0];
            assert_eq!(image["t"], "Image");
            assert_eq!(
                image["c"][2][0],
                format!("data:image/png;base64,{}", STANDARD.encode(PIXEL))
            );
        }
        assert!(embed(tree(), vec![sample(), sample(), sample()], Output::Docx).is_err());
        assert_eq!(embed(tree(), vec![], Output::Epub).unwrap(), tree());
    }
    #[test]
    fn reject_mismatched_targets_code_paths_and_invalid_bitmaps() {
        assert!(embed(tree(), vec![sample()], Output::RevealJs).is_err());
        for bad in [
            DiagramBitmap {
                source: "other".into(),
                ..sample()
            },
            DiagramBitmap {
                language: "js".into(),
                ..sample()
            },
            DiagramBitmap {
                png: "file:///tmp/x".into(),
                ..sample()
            },
            DiagramBitmap {
                png: STANDARD.encode(b"<svg/>"),
                ..sample()
            },
            DiagramBitmap {
                png: STANDARD.encode(&PIXEL[..38]),
                ..sample()
            },
            DiagramBitmap {
                png: "x".repeat(MAX_ENCODED + 1),
                ..sample()
            },
        ] {
            assert!(embed(tree(), vec![bad], Output::Epub).is_err())
        }
        let mut data = PIXEL.to_vec();
        data[16..20].copy_from_slice(&u32::MAX.to_be_bytes());
        assert!(size(&STANDARD.encode(data)).is_err());
        assert!(embed(tree(), (0..65).map(|_| sample()).collect(), Output::Epub).is_err());
        assert!(
            serde_json::from_value::<DiagramBitmap>(
                json!({"source":FLOW,"language":"mermaid","png":"ABCD","url":"x"})
            )
            .is_err()
        );
        assert!(!format!("{:?}", sample()).contains(FLOW));
    }
    #[test]
    #[ignore = "requires a locally generated browser sample and Pandoc"]
    fn render_office_fixture() {
        #[derive(serde::Deserialize)]
        struct Document {
            text: String,
            diagrams: Vec<DiagramBitmap>,
            format: Output,
        }
        let root = std::env::var_os("RILLMARK_TEST_OFFICE");
        let temp = tempfile::tempdir().unwrap();
        let dir = root
            .as_ref()
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| temp.path().to_owned());
        for ext in ["docx", "epub"] {
            let doc = if root.is_some() {
                serde_json::from_slice(&std::fs::read(dir.join(format!("{ext}.json"))).unwrap())
                    .unwrap()
            } else {
                Document {
                    text: format!("~~~mermaid\n{FLOW}\n~~~"),
                    diagrams: vec![sample()],
                    format: serde_json::from_value(Value::from(ext)).unwrap(),
                }
            };
            assert_eq!(doc.format.extension(), ext);
            assert!(!doc.diagrams.is_empty());
            super::super::Pandoc::locate()
                .unwrap()
                .export_with_diagrams(
                    doc.format,
                    &doc.text,
                    &dir.join(format!("diagrams.{ext}")),
                    Default::default(),
                    None,
                    doc.diagrams,
                )
                .unwrap();
        }
    }
}
