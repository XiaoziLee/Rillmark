//! Optional transport for prefix scans. One JSON header (cursor, anchors)
//! followed by up to four raw UTF-8 pages. Each field starts with its own
//! little-endian u32 byte count. Only the envelope differs from scanContext.
use super::{Checkpoint, InputPage, Scan, scan_context};
use serde::{Deserialize, Serialize};

const INVALID: &str = "无效的请求";
const MAX_SIZE: usize = 1024 * 1024;

#[derive(Deserialize)]
struct Header {
    cursor: Option<Checkpoint>,
    pages: Vec<Anchor>,
}

#[derive(Deserialize)]
struct Anchor {
    page: u64,
    offset: Option<u64>,
    next: Option<u64>,
}

fn field<'a>(bytes: &mut &'a [u8]) -> Result<&'a [u8], String> {
    let (length, rest) = bytes.split_first_chunk::<4>().ok_or(INVALID)?;
    let size = u32::from_le_bytes(*length) as usize;
    let (field, rest) = rest.split_at_checked(size).ok_or(INVALID)?;
    *bytes = rest;
    Ok(field)
}

fn scan(mut bytes: &[u8]) -> Result<Scan, String> {
    if bytes.len() > MAX_SIZE {
        return Err(INVALID.into());
    }
    let metadata = field(&mut bytes)?;
    if metadata.len() > 32768 {
        return Err(INVALID.into());
    }
    let Header { cursor, pages } = serde_json::from_slice(metadata).map_err(|_| INVALID)?;
    if !(1..=4).contains(&pages.len()) {
        return Err(INVALID.into());
    }
    let mut records = Vec::with_capacity(pages.len());
    for Anchor { page, offset, next } in pages {
        let text = std::str::from_utf8(field(&mut bytes)?).map_err(|_| INVALID)?;
        records.push(InputPage {
            page,
            offset,
            next,
            text: text.to_owned(),
        });
    }
    if !bytes.is_empty() {
        return Err(INVALID.into());
    }
    scan_context(&records, cursor)
}

pub(crate) fn exchange(bytes: &[u8]) -> Vec<u8> {
    #[derive(Serialize)]
    #[serde(rename_all = "lowercase")]
    enum Reply {
        Ok(Scan),
        Error(String),
    }
    let reply = match scan(bytes) {
        Ok(value) => Reply::Ok(value),
        Err(message) => Reply::Error(message),
    };
    serde_json::to_vec(&reply).expect("Serializable scan")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn append(out: &mut Vec<u8>, data: &[u8]) {
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(data);
    }
    fn encode(pages: &[Value], cursor: &Value) -> Vec<u8> {
        let mut anchors = pages.to_vec();
        for row in &mut anchors {
            row.as_object_mut().unwrap().remove("text");
        }
        let mut out = vec![];
        append(
            &mut out,
            json!({"cursor":cursor,"pages":anchors})
                .to_string()
                .as_bytes(),
        );
        for row in pages {
            append(&mut out, row["text"].as_str().unwrap().as_bytes());
        }
        out
    }
    fn send(input: &[u8]) -> Value {
        serde_json::from_slice(&exchange(input)).unwrap()
    }
    #[test]
    fn contexts_cursors_and_errors_are_identical_to_json() {
        let pages = [
            json!({"page":0,"text":"\u{feff}🌏\r\n~~","offset":0,"next":43}),
            json!({"page":1,"text":"~rust\r\n# 示例\n~~~\n"}),
            json!({"page":2,"text":""}),
            json!({"page":3,"text":"| x | y |\n| - | - |\n| 0 | 1 |"}),
            json!({"page":4,"text":"\r\n\r\n$$\nX\n"}),
            json!({"page":5,"text":"\n$$\n\u{0000}\"\\结束"}),
            json!({"page":6,"text":"x","offset":7,"next":2}),
        ];
        for n in 1..=4 {
            let mut cursor = Value::Null;
            for batch in pages.chunks(n) {
                let request = json!({"op":"scanContext","cursor":cursor,"pages":batch});
                let expected: Value =
                    serde_json::from_slice(&crate::exchange(request.to_string().as_bytes()))
                        .unwrap();
                let output = send(&encode(batch, &cursor));
                assert_eq!(expected, output);
                cursor = output["ok"]["cursor"].clone();
            }
        }
    }
    #[test]
    fn malformed_frame_does_not_reach_the_scanner() {
        let row = json!({"page":0,"text":"ok"});
        let data = encode(std::slice::from_ref(&row), &Value::Null);
        for end in 0..data.len() {
            assert_eq!(send(&data[..end])["error"], INVALID);
        }
        let mut invalid = data.clone();
        *invalid.last_mut().unwrap() = 0xff;
        for bytes in [
            invalid,
            [data, vec![0]].concat(),
            vec![0xff; 4],
            vec![0; MAX_SIZE + 1],
            encode(&[], &Value::Null),
            encode(&vec![row; 5], &Value::Null),
        ] {
            assert_eq!(send(&bytes)["error"], INVALID);
        }
    }
}
