//! The same byte-level Markdown scanner drives native and browser windows.
//! Browser code can cache the returned opaque cursor between batches.
#[path = "../../native/src/document/context.rs"]
mod context;

use super::Page;
use context::{Cursor, PageContext};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct InputPage {
    pub page: u64,
    pub text: String,
    pub offset: Option<u64>,
    pub next: Option<u64>,
}

impl From<InputPage> for Page {
    fn from(page: InputPage) -> Page {
        Page {
            page: page.page,
            text: page.text,
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Checkpoint {
    next_page: u64,
    state: Cursor,
}

#[derive(Serialize)]
pub struct Scan {
    pub pages: Vec<PageContext>,
    pub cursor: Checkpoint,
}

// Finish just the split physical line through the same scanner used by the
// native index. Never extend or recompute the incoming page's byte offsets.
pub(super) fn opening(prefix: &str, text: &str) -> Option<PageContext> {
    let end = text.find('\n')?;
    let mut state = Cursor::default();
    state.feed(0, prefix.as_bytes());
    state.feed(1, &text.as_bytes()[..=end]);
    let row = state.context(2);
    (!row.fence.is_empty()).then_some(row)
}

pub fn scan_context(batch: &[InputPage], cursor: Option<Checkpoint>) -> Result<Scan, String> {
    const MAX_SAFE: u64 = (1 << 53) - 1;
    let mut cursor = cursor.unwrap_or_default();
    if !cursor.state.bounded() || cursor.next_page > MAX_SAFE {
        return Err("扫描位置无效".into());
    }
    let mut pages = Vec::with_capacity(batch.len());
    for page in batch {
        if page.page != cursor.next_page || page.page >= MAX_SAFE {
            return Err("扫描需从检查点连续读取".into());
        }
        let mut row = cursor.state.consume(page.page, page.text.as_bytes());
        if row.next > MAX_SAFE {
            return Err("文件过大，已超出精确可用的字节范围".into());
        }
        // A page may already be edited. The reader's immutable byte anchors
        // are separate from cumulative bytes in the current logical text.
        if let Some(offset) = page.offset {
            row.offset = offset;
            row.next = offset
                .checked_add(page.text.len() as u64)
                .ok_or("页起点无效")?;
        }
        if let Some(next) = page.next {
            row.next = next;
        }
        if row.next < row.offset || row.next > MAX_SAFE {
            return Err("页字节范围无效".into());
        }
        pages.push(row);
        cursor.next_page += 1;
    }
    Ok(Scan { pages, cursor })
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    fn run(pages: Value, cursor: Value) -> Value {
        let query = json!({"op":"scanContext","pages":pages,"cursor":cursor});
        serde_json::from_slice(&crate::exchange(query.to_string().as_bytes())).unwrap()
    }

    #[test]
    fn partial_fences_protect_only_code_and_restore_prose_after_a_split_closer() {
        use crate::stream::{Context, scan_notes, window_ranges};
        for (start, end, kind) in [
            ("~~~javascript", "~~~", "code"),
            ("  \x60\x60\x60rust", " \x60\x60\x60\x60", "code"),
            ("~~~math", "~~~", "math"),
            ("$$", "$$", "math"),
            (r"\[", r"\]", "math"),
        ] {
            let inner = format!("{start}\n# inside [^hidden]\n{end}");
            for cut in (1..=start.len()).chain(inner.len() - end.len()..=inner.len()) {
                let left = &inner[..cut];
                let rest = format!("{}\n\n# Outside\n\nText [^visible]\n", &inner[cut..]);
                let rows = run(
                    json!([{"page":0,"text":left},{"page":1,"text":rest}]),
                    Value::Null,
                );
                let meta: Context = serde_json::from_value(rows["ok"]["pages"][1].clone()).unwrap();
                let plan = window_ranges(&rest, false, true, 4096, Some(&meta));
                let head = &plan.ranges[0];
                assert_eq!(head.kind, kind, "{left:?}");
                assert!(head.carried);
                assert_eq!(head.end, inner.len() - cut + 1, "{left:?}");
                assert_eq!(plan.length, rest.len());
                let notes = scan_notes(&rest, Some(&meta), true, true);
                assert_eq!(notes.len(), 1, "{left:?}");
                assert_eq!(notes[0].label, "visible");
            }
        }
    }

    #[test]
    fn first_line_edits_recompute_open_and_close_without_changing_the_prefix() {
        use crate::stream::{Context, window_ranges};
        let first = |left: &str, right: &str| {
            let rows = run(
                json!([{"page":0,"text":left},{"page":1,"text":"\n"}]),
                Value::Null,
            );
            let meta: Context = serde_json::from_value(rows["ok"]["pages"][1].clone()).unwrap();
            let plan = window_ranges(right, false, true, 4096, Some(&meta));
            (plan.ranges[0].kind, plan.ranges[0].end)
        };
        assert_eq!(first("~~", "~js\nabc\n~~~\n\nEnd"), ("code", 12));
        assert_eq!(first("~~", "xjs\nabc\n~~~\n\nEnd"), ("paragraph", 4));
        assert_eq!(first("~~~~\n~~", "~~\n# x\n~~~~\n"), ("code", 3));
        assert_eq!(first("~~~~\n~~", "~x\n# x\n~~~~\n"), ("code", 12));
    }

    #[test]
    fn checkpoints_survive_partial_fences_and_headers_in_every_batch_size() {
        let parts = [
            "\u{feff}标题\r\n~~",
            "~rust extra\nlet x=",
            "3;\n# 代码内\n~~",
            "~\r\n表头|",
            "值\r:---|--:\n",
            "第一行|1\n",
            "\n$$\nX",
            "\r\n$$\n正文\n",
            "最后一行",
        ];
        let input: Vec<_> = parts
            .iter()
            .enumerate()
            .map(|(page, text)| json!({"page":page,"text":text}))
            .collect();
        let all = run(json!(input), Value::Null);
        let rows = &all["ok"]["pages"];
        assert_eq!(rows[1]["line"], 2);
        assert_eq!(rows[1]["column"], 2);
        assert_eq!(rows[2]["language"], "rust");
        assert_eq!(rows[3]["fence"], "~~~");
        assert_eq!(rows[4]["fence"], "");
        assert_eq!(rows[5]["tableHead"], "表头|值\n:---|--:");
        assert_eq!(rows[7]["fence"], "$$");
        assert_eq!(rows[8]["fence"], "");
        assert_eq!(rows[8]["next"], parts.concat().len());
        for width in 1..parts.len() {
            let mut cursor = Value::Null;
            let mut pages = Vec::<Value>::new();
            for batch in input.chunks(width) {
                let result = run(json!(batch), cursor);
                pages.extend_from_slice(result["ok"]["pages"].as_array().unwrap());
                cursor = result["ok"]["cursor"].clone();
            }
            assert_eq!(rows, &json!(pages));
            assert_eq!(all["ok"]["cursor"], cursor);
        }
    }

    #[test]
    fn preserves_disk_anchors_with_empty_pages_mixed_breaks_and_noninitial_bom() {
        let result = run(
            json!([
                {"page":0,"text":"\u{feff}🌈","offset":0,"next":65536},
                {"page":1,"text":"\u{feff}\r\nx\r","offset":65536,"next":131072},
                {"page":2,"text":"","offset":131072,"next":196608},
                {"page":3,"text":"\n中\r末\n","offset":196608,"next":220000}
            ]),
            Value::Null,
        );
        let rows = &result["ok"]["pages"];
        assert_eq!(rows[1]["column"], 4);
        assert_eq!(rows[1]["breaks"], 2);
        assert_eq!(rows[2]["line"], 3);
        assert_eq!(rows[2]["breaks"], 0);
        assert_eq!(rows[3]["line"], 3);
        assert_eq!(rows[3]["breaks"], 3);
        assert_eq!(rows[3]["offset"], 196608);
        assert_eq!(rows[3]["next"], 220000);
        let next = run(
            json!([{"page":0,"text":""},{"page":1,"text":"\u{feff}"},{"page":2,"text":"末"}]),
            Value::Null,
        );
        assert_eq!(next["ok"]["pages"][2]["column"], 3);
    }

    #[test]
    fn untrusted_checkpoints_are_bounded_and_ordered() {
        let large = "🌈".repeat(65536);
        let result = run(json!([{"page":0,"text":large}]), Value::Null);
        let cursor = &result["ok"]["cursor"];
        assert!(cursor.to_string().len() < 10000);
        assert_eq!(
            cursor["state"]["pending"]["prefix"]
                .as_array()
                .unwrap()
                .len(),
            2048
        );
        let next = json!([{"page":1,"text":"甲\n"}]);
        assert_eq!(
            run(next.clone(), cursor.clone())["ok"]["pages"][0]["column"],
            large.len()
        );
        assert!(run(next.clone(), Value::Null)["error"].is_string());
        let mut bad = cursor.clone();
        bad["state"]["pending"]["prefix"] = json!(vec![65; 2049]);
        assert!(run(next.clone(), bad)["error"].is_string());
        let mut bad = cursor.clone();
        bad["state"]["offset"] = json!(u64::MAX);
        assert!(run(next, bad)["error"].is_string());
        assert!(
            run(
                json!([{"page":0,"text":"","offset":10,"next":9}]),
                Value::Null
            )["error"]
                .is_string()
        );
        assert_eq!(run(json!([]), cursor.clone())["ok"]["cursor"], *cursor);
    }
}
