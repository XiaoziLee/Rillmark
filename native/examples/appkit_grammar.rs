//! Use the production adapter on the AppKit main thread, with fixed samples
//! only. Never print grammar service text or require a particular language.
#[cfg(all(not(test), target_os = "macos"))]
#[path = "../src/grammar.rs"]
mod grammar;
#[cfg(all(not(test), target_os = "macos"))]
#[path = "../src/spelling_language.rs"]
mod spelling_language;

#[cfg(all(not(test), target_os = "macos"))]
fn main() {
    use serde_json::json;
    let _app =
        objc2_app_kit::NSApplication::sharedApplication(objc2::MainThreadMarker::new().unwrap());
    let lang = if std::env::args().nth(1).as_deref() == Some("--english") {
        "en-US"
    } else {
        "auto"
    };
    for (index, sample) in [
        "We are ready.",
        "She have a book.",
        "🪴. This is is a test.",
        "They is here.",
        "This is a apple.",
        "The cat  is here.",
        "This are the the best example.",
    ]
    .iter()
    .enumerate()
    {
        let num = index + 1;
        let query =
            serde_json::from_value(json!({"serial":num,"text":sample,"lang":lang})).unwrap();
        let reply = grammar::answer(query, 42);
        assert_eq!(reply["serial"], num);
        assert_eq!(reply["documentId"], 42);
        let rows = reply["issues"].as_array().unwrap();
        match reply["status"].as_str() {
            Some("none") => assert!(rows.is_empty()),
            Some("issues") => assert!(!rows.is_empty()),
            _ => panic!("Grammar service unavailable or returned invalid ranges"),
        }
        let units = sample.encode_utf16().collect::<Vec<_>>();
        for row in rows {
            let a = row["start"].as_u64().unwrap() as usize;
            let z = row["end"].as_u64().unwrap() as usize;
            assert!(a < z && z <= units.len());
            assert!(String::from_utf16(&units[a..z]).is_ok());
            assert!(row["suggestions"].as_array().unwrap().len() <= 5);
        }
        println!("sample {num}, {} issues", rows.len());
    }
}

#[cfg(any(test, not(target_os = "macos")))]
fn main() {}
