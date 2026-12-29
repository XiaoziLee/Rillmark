//! Observe only the diagnostic launch. No exception message, stack,
// source text, file name or arbitrary WebView reply belongs in stderr.
use std::time::{Duration, Instant};

// performance.now() is relative to this page's navigation. It cannot be
// subtracted from the Rust process clock. Preserve only a complete ordered
// series of bounded numbers from the current version of the editor.
const WEB_PHASES: [&str; 10] = [
    "bootstrap",
    "module-bytes",
    "module-request",
    "script",
    "script-end",
    "module-ready",
    "editor-start",
    "status",
    "draw",
    "hooks",
];

pub(super) fn web_phases(input: &serde_json::Value) -> Option<serde_json::Value> {
    let input = input.as_object()?;
    if input.len() != WEB_PHASES.len() {
        return None;
    }
    let mut result = serde_json::Map::new();
    let mut previous = 0.;
    for key in WEB_PHASES {
        let stamp = input.get(key)?.as_f64()?;
        if !(previous..=300_000.).contains(&stamp) {
            return None;
        }
        previous = stamp;
        result.insert(key.into(), ((stamp * 1000.).round() / 1000.).into());
    }
    Some(serde_json::Value::Object(result))
}

/// Do not consume the only visibility check while the initial HTML document
/// is still loading. Slow translated launches can need more than two seconds.
pub(super) fn visibility_deadline(start: Instant, ready: Instant) -> Instant {
    (start + Duration::from_secs(2)).max(ready + Duration::from_millis(500))
}

pub(super) fn script(load: &str) -> String {
    let tail = r#"return document.hidden?'hidden':'visible'}catch(e){
      const kind=['TypeError','RangeError','SyntaxError','ReferenceError','RuntimeError','Error'].includes(e?.name)?e.name:'Unknown';
      const at=typeof e?.stack==='string'&&e.stack.match(/(?:rillmark:\/\/localhost|http:\/\/rillmark\.localhost)\/index\.html:(\d{1,6}):(\d{1,7})/);
      return 'fault-'+kind+'-'+(at?at[1]+'-'+at[2]:'0-0');
    }})()"#;
    ["(()=>{try{", load, tail].concat()
}

pub(super) fn report(raw: &str, milestone: impl Fn(&str)) -> bool {
    let response = raw.trim_matches('"');
    match response {
        "hidden" => milestone("content-hidden"),
        "visible" => milestone("content-visible"),
        other => {
            milestone("content-failed");
            // An absent callback result alone is inconclusive. Keep waiting
            // for a painted frame unless JS explicitly reported an exception.
            let fields: Vec<_> = other.split('-').take(5).collect();
            if let ["fault", kind, line, col] = fields.as_slice()
                && matches!(
                    *kind,
                    "TypeError"
                        | "RangeError"
                        | "SyntaxError"
                        | "ReferenceError"
                        | "RuntimeError"
                        | "Error"
                        | "Unknown"
                )
                && let (Ok(line), Ok(col)) = (line.parse::<u32>(), col.parse::<u32>())
                && line <= 999999
                && col <= 9999999
            {
                milestone(&format!("exception-{kind}-{line}-{col}"));
                return true;
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::RefCell;

    #[test]
    fn web_timestamps_are_optional_and_independent_of_the_paint_receipt() {
        let mut raw = json!({"op":"painted","name":"未命名.md","large":false,"loaded":false});
        assert!(matches!(
            crate::decode_ipc(&raw.to_string()),
            Ok(crate::Request::Painted { web_ms: None, .. })
        ));
        let mut marks = json!({});
        for (i, key) in WEB_PHASES.into_iter().enumerate() {
            marks[key] = ((i / 2) as f64 + 0.123_45).into();
        }
        raw["webMs"] = marks;
        let crate::Request::Painted {
            web_ms: Some(data), ..
        } = crate::decode_ipc(&raw.to_string()).unwrap()
        else {
            panic!("expected paint receipt with optional timing data")
        };
        let filtered = web_phases(&data).unwrap();
        assert_eq!(filtered["bootstrap"], 0.123);
        assert_eq!(filtered["hooks"], 4.123);
        assert_eq!(filtered.as_object().unwrap().len(), WEB_PHASES.len());
    }

    #[test]
    fn malformed_or_out_of_order_metadata_never_reaches_the_launch_log() {
        let mut input = json!({});
        for (i, key) in WEB_PHASES.into_iter().enumerate() {
            input[key] = i.into();
        }
        for bad in [
            json!(-1),
            json!(0),
            json!(300001),
            json!("私有数据"),
            json!(null),
        ] {
            let mut test = input.clone();
            test["hooks"] = bad;
            assert!(web_phases(&test).is_none());
        }
        input["/Users/私有"] = 42.into();
        assert!(web_phases(&input).is_none());
        input.as_object_mut().unwrap().remove("draw");
        assert!(web_phases(&input).is_none());
        assert!(web_phases(&json!([])).is_none());
    }

    #[test]
    fn visibility_waits_for_slow_and_fast_editor_startup() {
        let start = Instant::now();
        for (load, deadline) in [(450, 2000), (1500, 2000), (2316, 2816), (8200, 8700)] {
            let ready = start + Duration::from_millis(load);
            assert_eq!(
                visibility_deadline(start, ready),
                start + Duration::from_millis(deadline)
            );
        }
    }

    #[test]
    fn startup_receipts_distinguish_paint_visibility_and_javascript_failure() {
        for (response, expected, failed) in [
            ("visible", "content-visible", false),
            (r#""hidden""#, "content-hidden", false),
            ("null", "content-failed", false),
            (
                r#""fault-TypeError-482-99""#,
                "content-failed exception-TypeError-482-99",
                true,
            ),
            (
                "fault-Unknown-0-0",
                "content-failed exception-Unknown-0-0",
                true,
            ),
        ] {
            let log = RefCell::new(Vec::new());
            assert_eq!(
                report(response, |s| log.borrow_mut().push(s.to_owned())),
                failed
            );
            assert_eq!(log.into_inner().join(" "), expected);
        }
    }

    #[test]
    fn arbitrary_webview_text_never_appears_in_the_telemetry() {
        for response in [
            "fault-文稿-1-2",
            "fault-Error-1-2-文稿",
            "fault-TypeError-1-2\n私密",
            "fault-Error-0-10000000",
            "fault-Error-1-2x",
            "/Users/示例/文件.md",
        ] {
            assert!(!report(response, |name| assert_eq!(name, "content-failed")));
        }
        assert!(serde_json::from_str::<crate::Request>(r#"{"op":"probeFailed"}"#).is_err());
    }
}
