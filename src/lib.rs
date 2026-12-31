//! Request/response interface shared by the desktop and browser builds.
mod clipboard_rtf;
pub mod diagrams;
pub mod edit;
mod folder_hits;
pub mod grid;
#[path = "../native/src/headings.rs"]
pub mod headings;
pub mod highlight;
mod inline_projection;
pub mod markup;
mod media_kind;
#[path = "../native/src/metrics.rs"]
pub mod metrics;
mod path_filter;
pub mod search;
mod smart;
mod speech;
mod spelling;
pub mod stats;
pub mod stream;
mod stream_export;
mod stream_replace;
pub mod tasks;
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Default, Deserialize)]
#[serde(default)]
struct Request {
    op: String,
    header: Option<[u8; 12]>,
    action: String,
    text: String,
    value: String,
    start: usize,
    end: usize,
    row: usize,
    col: usize,
    inline: bool,
    #[serde(rename = "inlineBodies")]
    inline_bodies: Vec<[usize; 2]>,
    tags: String,
    syntax: markup::Syntax,
    references: markup::Definitions,
    #[serde(rename = "diagramStyle")]
    diagram_style: diagrams::Style,
    math: Option<markup::MathWindow>,
    query: String,
    endings: Option<String>,
    left: String,
    right: String,
    regex: bool,
    case_sensitive: bool,
    whole: bool,
    paths: Vec<String>,
    pages: Vec<stream::InputPage>,
    cursor: Option<stream::Checkpoint>,
    scanner: Option<headings::Scanner>,
    metrics: metrics::Metrics,
    batch: Option<Box<stream_replace::Input>>,
    #[serde(rename = "linesOnly")]
    lines_only: bool,
    page: u64,
    base: usize,
    first: Option<bool>,
    last: Option<bool>,
    limit: Option<usize>,
    meta: Option<stream::Context>,
    scope: edit::Scope,
}

fn run(q: Request) -> Result<Value, String> {
    match q.op.as_str() {
        "mediaKind" => Ok(json!(q.header.and_then(|h| media_kind::kind(&q.value, &h)))),
        "pathFilter" => Ok(json!(path_filter::matches(&q.text, &q.paths)?)),
        "clipboardRtf" => Ok(json!(clipboard_rtf::convert(&q.text, q.inline))),
        "formatWord" => Ok(json!(edit::format_word::range(&q.text, q.start))),
        "inlineTab" => Ok(json!(edit::inline_tab::bounds(
            &q.text,
            q.start,
            q.inline,
            q.syntax,
            &q.references
        ))),
        "inlineProjection" => Ok(json!(inline_projection::located(
            &q.text,
            q.inline,
            q.syntax,
            &q.inline_bodies,
            (q.action == "macInline").then_some(&q.references)
        ))),
        "rebaseInline" => Ok(json!(markup::rebase_inline(
            &q.value,
            &q.text,
            &q.inline_bodies,
            q.syntax
        ))),
        "speechParts" => Ok(json!(speech::parts(&q.text)?)),
        "frontMatterPlan" => Ok(json!(edit::front_matter::plan(
            &q.text,
            q.last.unwrap_or(true)
        )?)),
        "graphemeAt" => Ok(json!(stats::grapheme_at(&q.text, q.start))),
        "scopeEdit" => Ok(json!(
            q.scope
                .apply(&q.text, q.start, q.end, &q.action, &q.value)?
        )),
        "folderHits" | "folderScan" => {
            let matcher = folder_hits::Matcher::new(&q.query, q.case_sensitive, q.whole, q.regex)?;
            let result = matcher.scan(
                q.page,
                &q.text,
                &q.left,
                &q.value,
                q.start,
                q.limit.unwrap_or(32),
            );
            Ok(if q.op == "folderScan" {
                json!(result)
            } else {
                json!(result.hits)
            })
        }
        "batchReplace" => Ok(json!(q.batch.ok_or("缺少替换数据")?.replace()?)),
        "plainText" => Ok(json!(stream_export::plain(
            &q.text,
            q.first.unwrap_or(true),
            q.inline
        ))),
        "scanMetrics" => {
            let mut metrics = q.metrics;
            metrics.feed(q.page, &q.text, q.lines_only);
            Ok(json!(metrics))
        }
        "streamFormat" => {
            let pages: Vec<_> = q.pages.into_iter().map(stream::Page::from).collect();
            Ok(json!(stream::format_selection(
                &pages,
                q.start,
                q.end,
                &q.action,
                q.last.unwrap_or(false),
                q.meta.as_ref()
            )?))
        }
        "streamHeading" => {
            let pages: Vec<_> = q.pages.into_iter().map(stream::Page::from).collect();
            Ok(json!(stream::heading(
                &pages,
                q.start,
                q.end,
                &q.value,
                q.action == "source",
                q.last.unwrap_or(false),
                q.meta.as_ref()
            )?))
        }
        "streamEdit" => {
            let pages: Vec<_> = q.pages.into_iter().map(stream::Page::from).collect();
            let edit = match q.action.as_str() {
                "join" => stream::edit_with_endings(
                    &pages,
                    q.start,
                    q.end,
                    &q.value,
                    stream::Breaks::FromEnd,
                ),
                "insertBreak" => stream::edit_with_endings(
                    &pages,
                    q.start,
                    q.end,
                    &q.value,
                    stream::Breaks::Insert(q.row),
                ),
                _ => stream::edit(&pages, q.start, q.end, &q.value),
            };
            Ok(json!(edit?))
        }
        "scanContext" => Ok(json!(stream::scan_context(&q.pages, q.cursor)?)),
        "scanReferences" => Ok(json!(stream::scan_references(
            &q.text,
            q.meta.as_ref(),
            q.last.unwrap_or(true)
        )?)),
        "scanNotes" => Ok(json!(stream::scan_notes(
            &q.text,
            q.meta.as_ref(),
            q.last.unwrap_or(true),
            q.inline
        ))),
        "scanHeadings" => {
            let mut scanner = q.scanner.unwrap_or_default();
            let mut headings = Vec::new();
            scanner.feed(
                q.page,
                q.base,
                &q.text,
                q.last.unwrap_or(false),
                &mut headings,
            );
            Ok(json!({"headings":headings, "scanner":scanner}))
        }
        "streamRanges" => Ok(json!(stream::planned_ranges(
            &q.text,
            q.first.unwrap_or(true),
            q.last.unwrap_or(true),
            q.limit.unwrap_or(4096),
            q.meta.as_ref(),
            match q.action.as_str() {
                "viewport" if q.inline => stream::View::Typeset,
                "viewport" => stream::View::Viewport,
                _ => stream::View::Source,
            }
        ))),
        "search" => search::search_with_endings(
            &q.text,
            &q.query,
            &q.action,
            &q.value,
            q.start,
            search::Options {
                regex: q.regex,
                case_sensitive: q.case_sensitive,
                whole: q.whole,
            },
            q.endings.as_deref(),
        ),
        "diagram" => Ok(json!(diagrams::render_with_style(
            &q.value,
            &q.text,
            q.diagram_style
        )?)),
        "fence" => Ok(json!(edit::fence(&q.text)?)),
        "fenceEdit" => Ok(json!(highlight::edit(
            &q.text, &q.action, q.start, q.end, &q.value
        )?)),
        "fenceFragment" => Ok(json!(highlight::fragment(
            &q.text, &q.action, q.start, q.end, &q.value, q.base, &q.left
        )?)),
        "texSource" => Ok(json!(highlight::tex::spans(&q.text))),
        "highlight" => Ok(json!(highlight::spans(&q.value, &q.text))),
        "spellWords" => Ok(json!(spelling::words(&q.text)?)),
        "smartKey" => Ok(json!(smart::suggest(&q.text, &q.value))),
        "emoji" => Ok(json!(markup::emoji_suggestions(&q.text))),
        "emojiLocations" => Ok(json!(markup::emoji_locations(&q.text, q.inline))),
        "stats" => Ok(json!(stats::count(&q.text))),
        "task" => Ok(json!(tasks::toggle_with(
            &q.text,
            q.start,
            q.syntax.loose_lists
        )?)),
        "definitionPaths" => Ok(json!(markup::definition_paths::paths(&q.text, q.inline)?)),
        "documentRanges" => Ok(json!(markup::document_ranges(&q.text)?)),
        "imageRanges" if q.action == "display" => Ok(json!(markup::displayed_images(
            &q.text,
            q.inline,
            &q.references
        )?)),
        "imageRanges" => Ok(json!(markup::image_ranges(&q.text, q.inline)?)),
        "render" | "mathRuns" | "mathArchive" => {
            use math_core::TaggingStrategy;
            let tags = match q.tags.as_str() {
                "all" => TaggingStrategy::All,
                "ams" => TaggingStrategy::Ams,
                _ => TaggingStrategy::None,
            };
            if q.op == "mathArchive" {
                return q
                    .math
                    .unwrap_or_default()
                    .archive(&q.action, q.page, q.start, q.inline, tags, q.syntax);
            }
            if q.op == "mathRuns" {
                let window = q.math.ok_or("缺少公式区段")?;
                Ok(json!(window.render_with(q.inline, tags, q.syntax)))
            } else {
                Ok(json!(markup::render_with_references(
                    &q.text,
                    q.inline,
                    tags,
                    q.syntax,
                    &q.references
                )))
            }
        }
        "edit" => Ok(json!(edit::apply_with_references(
            &q.text,
            q.start,
            q.end,
            &q.action,
            &q.value,
            &q.references
        )?)),
        "macHeadingLayout" => Ok(json!(edit::mac_heading::layout(&q.text))),
        "macHeadingEnter" => Ok(json!(edit::mac_heading::enter(
            &q.text,
            q.start,
            q.end,
            q.action == "existing",
            &q.left,
            &q.right
        ))),
        "macListBreak" => Ok(json!(edit::mac_list::line_break(
            &q.text,
            q.start,
            q.end,
            q.action == "soft"
        ))),
        "macListBreakAtOrigin" => Ok(json!(edit::mac_list::break_at_origin(
            &q.text, q.start, q.end, q.base
        ))),
        "macListPaste" => Ok(json!(edit::mac_list::paste(
            &q.text, q.start, q.end, &q.value
        ))),
        "macListTakeFirst" => Ok(json!(edit::mac_list::take_first(&q.text))),
        "macListDelete" => Ok(json!(edit::mac_list::delete_next(&q.text, q.start))),
        "macListBackspace" => Ok(json!(edit::mac_list::backspace(&q.text, q.start))),
        "macQuoteList" => Ok(json!(edit::mac_quote::list::change(
            &q.text, q.start, q.end, &q.action, &q.value
        ))),
        "macQuoteTakeFirst" => Ok(json!(edit::mac_quote::take_first(&q.text))),
        "macQuoteBackspace" => Ok(json!(edit::mac_quote::backspace(&q.text, q.start))),
        "macQuotePaste" => Ok(json!(edit::mac_quote::paste(
            &q.text, q.start, q.end, &q.value
        ))),
        "macQuoteEnter" => Ok(json!(edit::mac_quote::enter(
            &q.text,
            q.start,
            q.end,
            q.action == "soft"
        )?)),
        "enter" => Ok(json!(edit::enter(&q.text, q.start, q.end)?)),
        "grid" => grid::grid(&q.text, &q.action, q.row, q.col, &q.value),
        "gridBreaks" => Ok(json!(markup::inline_html::cell_breaks(&q.text, q.inline))),
        "gridInline" => Ok(json!(inline_projection::cell(
            &q.text,
            q.inline,
            q.syntax,
            &q.inline_bodies,
            &q.references
        ))),
        "gridColumn" => grid::column(
            &q.text,
            &q.value,
            &q.action,
            q.col,
            q.first.unwrap_or(false),
            q.row.checked_sub(1),
        ),
        _ => Err("无法识别的编辑命令".into()),
    }
}

pub fn exchange(bytes: &[u8]) -> Vec<u8> {
    let result = serde_json::from_slice(bytes)
        .map_err(|_| "无效的请求".to_string())
        .and_then(run);
    serde_json::to_vec(&match result {
        Ok(value) => json!({"ok":value}),
        Err(error) => json!({"error":error}),
    })
    .expect("JSON value")
}

// One synchronous request per WASM instance. The host borrows each buffer until
// the next call, so no raw pointer or allocation is passed back for deallocation.
#[cfg(target_arch = "wasm32")]
mod wasm {
    use std::cell::RefCell;
    thread_local! {
        static BUFFER: RefCell<Vec<u8>> = const {RefCell::new(Vec::new())};
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn input(size: usize) -> *mut u8 {
        BUFFER.with_borrow_mut(|v| {
            v.resize(size, 0);
            v.as_mut_ptr()
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn execute() -> *const u8 {
        BUFFER.with_borrow_mut(|v| {
            *v = super::exchange(v);
            v.as_ptr()
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn execute_scan() -> *const u8 {
        BUFFER.with_borrow_mut(|v| {
            *v = super::stream::frame::exchange(v);
            v.as_ptr()
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn length() -> usize {
        BUFFER.with_borrow(Vec::len)
    }
}

#[cfg(test)]
mod protocol {
    use super::*;
    fn call(q: Value) -> Value {
        serde_json::from_slice(&exchange(&serde_json::to_vec(&q).unwrap())).unwrap()
    }
    #[test]
    fn outline_carries_heading_source_over_windows() {
        let first = call(json!({"op":"scanHeadings", "text":"\n# 开"}));
        let second = call(json!({"op":"scanHeadings","text":"始\n## 末","page":1,
            "scanner":first["ok"]["scanner"],"last":true}));
        assert_eq!(
            second["ok"]["headings"],
            json!([
                {"source":"开始","level":1,"page":0,"offset":1},
                {"source":"末","level":2,"page":1,"offset":2}
            ])
        );
    }

    #[test]
    fn ignores_no_errors() {
        assert!(exchange(b"{").starts_with(b"{\"error\""));
        assert!(call(json!({"op":"xx"}))["error"].is_string());
        assert!(call(json!({"op":"edit","start":-1}))["error"].is_string());
    }
    #[test]
    fn bridge() {
        assert_eq!(
            call(json!({"op":"render","text":"# 甲"}))["ok"][0]["end"],
            3
        );
        assert_eq!(
            call(json!({"op":"grid","action":"create","text":"|甲|乙|"}))["ok"]["rows"][0][1],
            "乙"
        );
        assert_eq!(
            call(json!({"op":"enter","text":"- 甲","start":3,"end":3}))["ok"]["text"],
            "- 甲\n- "
        );
    }
}
