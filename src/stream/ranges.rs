//! Plan contiguous rendering groups from Markdown block offsets. No HTML
//! generation, image requests or TeX rendering during this pass.
use crate::markup;
use pulldown_cmark::{Event, Options, Parser, Tag};
use serde::{Deserialize, Serialize};
use unicode_segmentation::GraphemeCursor;

mod equations;
mod inline;
mod viewport;
pub(crate) use inline::format as format_selection;

const MAX_BLOCKS: usize = 32;

/// Original document state just before the first byte of this window.
#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Context {
    pub fence: String,
    pub fence_length: u64,
    pub continued: bool,
    pub fence_prefix: String,
    pub block_kind: String,
    pub language: String,
}

#[derive(Debug, Serialize)]
pub struct Ranges {
    pub ranges: Vec<Group>,
    pub length: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub start: usize,
    pub end: usize,
    pub lines: usize,
    pub blocks: usize,
    pub partial: bool,
    pub kind: &'static str,
    /// Coordinates of the unsplit block in the current window. A fragment
    /// renderer can reuse a table header, list marker or fence language.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub block_start: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub block_end: Option<usize>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub carried: bool,
}

struct Block<'a> {
    text: &'a str,
    kind: &'static str,
}

// A closing marker belongs to the block that was already open on the
// previous page. Treating it as a new opener hides the rest of the document.
fn continuation<'a>(text: &'a str, meta: &Context) -> Option<Block<'a>> {
    if text.is_empty() {
        return None;
    }
    let prefix = meta.fence_prefix.as_str();
    let split = meta.continued
        && !prefix.is_empty()
        && prefix.len() <= 2048
        && !prefix.contains(['\r', '\n']);
    // The index describes the state before the incoming page, so a
    // partial opener has not taken effect yet. Re-evaluate the first
    // physical line from the live text, including unsaved replacements.
    let incoming;
    let meta = if split
        && meta.fence.is_empty()
        && let Some(row) = super::scan::opening(prefix, text)
    {
        incoming = Context {
            fence: row.fence,
            fence_length: row.fence_length,
            language: row.language,
            continued: true,
            ..Context::default()
        };
        &incoming
    } else {
        meta
    };
    let mut end = 0;
    if meta.fence.is_empty() {
        if meta.block_kind != "table" {
            // This slice starts inside a physical line. A '#' or a fence
            // here cannot be a new block. Resume parsing at the next line.
            return (meta.continued && !text.starts_with('\n')).then(|| Block {
                text: text.split_inclusive('\n').next().unwrap(),
                kind: "paragraph",
            });
        }
        for line in text.split_inclusive('\n') {
            if !(end == 0 && meta.continued) && !line.contains('|') {
                break;
            }
            end += line.len();
        }
        return (end != 0).then_some(Block {
            text: &text[..end],
            kind: "table",
        });
    }
    let delimiter = match meta.fence.as_str() {
        "$$" => Some("$$"),
        r"\[" => Some(r"\]"),
        _ => None,
    };
    let marker = meta.fence.as_bytes()[0];
    let width = meta.fence_length.max(meta.fence.len() as u64);
    if delimiter.is_none()
        && (width < 3
            || !matches!(marker, b'~' | b'\x60')
            || !meta.fence.bytes().all(|b| b == marker))
    {
        return None;
    }
    let kind = if delimiter.is_some() || meta.language.eq_ignore_ascii_case("math") {
        "math"
    } else {
        "code"
    };
    for line in text.split_inclusive('\n') {
        let incomplete = end == 0 && meta.continued;
        end += line.len();
        if incomplete && (!split || meta.fence_prefix.is_empty()) {
            continue;
        }
        // A closer may start in the previous page. Its suffix alone
        // cannot prove either its indentation or its delimiter width.
        let joined;
        let line = if incomplete {
            joined = [prefix, line].concat();
            joined.as_str()
        } else {
            line
        };
        let closes = if let Some(close) = delimiter {
            line.trim_ascii() == close
        } else {
            let rest = line.trim_start_matches(' ');
            let count = rest.bytes().take_while(|&c| c == marker).count();
            line.len() - rest.len() <= 3
                && count as u64 >= width
                && rest[count..].trim_ascii().is_empty()
        };
        if closes {
            break;
        }
    }
    Some(Block {
        text: &text[..end],
        kind,
    })
}

pub(super) fn carried_fence_bytes(text: &str, meta: Option<&Context>) -> usize {
    meta.filter(|m| !m.fence.is_empty() || !m.fence_prefix.is_empty())
        .and_then(|m| continuation(text, m))
        .filter(|b| matches!(b.kind, "code" | "math"))
        .map_or(0, |prior| prior.text.len())
}

fn blocks(text: &str, last: bool) -> Vec<Block<'_>> {
    let (masked, options, open) = markup::prepare_window(text);
    let end = if last {
        text.len()
    } else {
        open.unwrap_or(text.len())
    };
    let mut result = Vec::new();
    let mut cursor = 0;
    let mut depth = 0;
    let gap = |source: &str| {
        if source.trim().is_empty() {
            "blank"
        } else {
            "reference"
        }
    };
    for (event, span) in Parser::new_ext(&masked[..end], options).into_offset_iter() {
        let top = depth == 0;
        match event {
            Event::Start(_) => depth += 1,
            Event::End(_) => depth -= 1,
            _ => {}
        }
        if !top {
            continue;
        }
        // Include indentation in its block. Reference definitions disappear
        // from the event stream and must remain present in the source ranges.
        let before = &text[cursor..span.start];
        let indent = before.rsplit(['\r', '\n']).next().unwrap_or_default();
        let start = if indent.trim_matches([' ', '\t']).is_empty() {
            span.start - indent.len()
        } else {
            span.start
        };
        if cursor < start {
            let leading = &text[cursor..start];
            result.push(Block {
                text: leading,
                kind: gap(leading),
            });
        }
        let source = &text[start..span.end];
        let mut kind = markup::kind(&event);
        if kind == "rule"
            && (source.trim_start().starts_with("$$") || source.trim_start().starts_with(r"\["))
        {
            kind = "math";
        }
        if !source.is_empty() {
            result.push(Block { text: source, kind });
        }
        cursor = span.end;
    }
    if cursor < end {
        let rest = &text[cursor..end];
        result.push(Block {
            text: rest,
            kind: gap(rest),
        });
    }
    if end < text.len() {
        result.push(Block {
            text: &text[end..],
            kind: "math",
        });
    }
    result
}

// The parser reports Setext and ATX with the same tag. A title such as
// "#tag\n===" starts with a hash but has no editable ATX prefix.
fn atx_heading(text: &str) -> bool {
    let content = text.trim_start_matches(' ');
    let hashes = content.bytes().take(7).take_while(|&b| b == b'#').count();
    text.len() - content.len() <= 3
        && (1..=6).contains(&hashes)
        && matches!(
            content.as_bytes().get(hashes),
            None | Some(b' ' | b'\t' | b'\n' | b'\r')
        )
}

// Limit visual heading changes to prose. The first fragment may belong to
// a fence or table opened before the loaded selection.
pub(super) fn check_headings(
    text: &str,
    start: usize,
    end: usize,
    last: bool,
    meta: Option<&Context>,
) -> Result<(), String> {
    let prior = meta.and_then(|m| continuation(text, m));
    let offset = prior.as_ref().map_or(0, |b| b.text.len());
    let mut at = 0;
    for block in prior.into_iter().chain(blocks(&text[offset..], last)) {
        let from = at;
        at += block.text.len();
        if from >= end {
            break;
        }
        if at <= start {
            continue;
        }
        match block.kind {
            "blank" | "paragraph" => {}
            "heading" if atx_heading(block.text) => {}
            _ => return Err("选区包含其他类型的段落。请只选普通段落或井号标题".into()),
        }
    }
    Ok(())
}

/// Byte spans of editable top-level blocks, with their indentation but
/// without the whitespace between blocks. No HTML or TeX layout is needed.
pub(crate) fn source_blocks(text: &str, last: bool) -> Vec<std::ops::Range<usize>> {
    let mut cursor = 0;
    blocks(text, last)
        .into_iter()
        .filter_map(|block| {
            let start = cursor;
            cursor += block.text.len();
            let tail = block.text.trim_end_matches(['\r', '\n', ' ', '\t']).len();
            let end = tail
                + block.text[tail..]
                    .find(['\r', '\n'])
                    .unwrap_or(block.text.len() - tail);
            (tail > 0).then_some(start..start + end)
        })
        .collect()
}

// Only probe the boundary, not every grapheme in a possibly huge line.
// A pathological single cluster longer than the budget must still advance.
fn safe_boundary(text: &str, at: usize, units: usize) -> (usize, usize) {
    if text.as_bytes()[at - 1].is_ascii() && text.as_bytes()[at].is_ascii() {
        return (at, units);
    }
    let mut cursor = GraphemeCursor::new(at, text.len(), true);
    if cursor.is_boundary(text, 0) == Ok(false)
        && let Ok(Some(prior)) = cursor.prev_boundary(text, 0)
        && prior > 0
    {
        return (prior, units - text[prior..at].encode_utf16().count());
    }
    (at, units)
}

// Keep a short inline construct together across a forced visual wrap. The
// ordinary block parser has already identified the owning paragraph. Inspect
// only a bounded neighbourhood, even for a physical line many MiB long.
fn inline_boundary(text: &str, at: usize, units: usize) -> (usize, usize) {
    let radius = (units / 4).min(1024);
    let left = text.ceil_char_boundary(at - radius);
    if radius < 32 || !text[left..at].contains(['*', '_', '~', '\x60', '[', '<', '$', '!']) {
        return (at, units);
    }
    let right = text.floor_char_boundary((at + radius).min(text.len()));
    let after = text[at..right].split('\n').next().unwrap_or_default();
    // A clipped left edge cannot introduce a heading or a new fence.
    let sample = format!("x{}{}", &text[left..at], after);
    let seam = 1 + at - left;
    let opts = Options::ENABLE_STRIKETHROUGH | Options::ENABLE_SUBSCRIPT | Options::ENABLE_MATH;
    for (event, span) in Parser::new_ext(&sample, opts).into_offset_iter() {
        if span.start >= seam {
            break;
        }
        // A width adjustment turns Markdown into a restricted <img>.
        // Preserve its complete attribute list just like a short ![]().
        // Validate only the tag crossing this cut, never the other tags.
        if span.end <= seam || span.start <= 1 {
            continue;
        }
        let picture =
            matches!(&event,Event::InlineHtml(tag) if markup::images::parse(tag).is_some());
        if !picture
            && !matches!(
                event,
                Event::Start(
                    Tag::Emphasis
                        | Tag::Strong
                        | Tag::Strikethrough
                        | Tag::Subscript
                        | Tag::Link { .. }
                        | Tag::Image { .. }
                ) | Event::Code(_)
                    | Event::InlineMath(_)
            )
        {
            continue;
        }
        let mut cut = left + span.start - 1;
        // Preserve the flanking whitespace of delimiters such as "__",
        // which cannot open an emphasis span in the middle of a word.
        if text.as_bytes()[cut - 1] == b' ' {
            cut -= 1;
        }
        let adjusted = units - text[cut..at].encode_utf16().count();
        return safe_boundary(text, cut, adjusted);
    }
    (at, units)
}

// Prefer a full line at the end of an oversized block fragment. Only a
// single very long line requires a grapheme boundary. Never split CRLF.
fn prefix(text: &str, limit: usize, paragraph: bool) -> (usize, usize) {
    let mut units = 0;
    let mut line_end = None;
    for (index, ch) in text.char_indices() {
        if units + ch.len_utf16() > limit {
            return line_end.unwrap_or_else(|| {
                if ch == '\n' && text[..index].ends_with('\r') {
                    (index - 1, units - 1)
                } else {
                    let (end, n) = safe_boundary(text, index, units);
                    if paragraph {
                        inline_boundary(text, end, n)
                    } else {
                        (end, n)
                    }
                }
            });
        }
        units += ch.len_utf16();
        if ch == '\n' {
            line_end = Some((index + 1, units));
        }
    }
    (text.len(), units)
}

/// The supplied source is normally the LF text in the editor. All offsets
/// address that exact string in UTF-16 units, including whitespace and CRLF
/// if the caller supplied an unnormalized string. No whole-file line index.
pub fn ranges(text: &str, first: bool, last: bool, limit: usize) -> Ranges {
    window_ranges(text, first, last, limit, None)
}

pub fn window_ranges(
    text: &str,
    first: bool,
    last: bool,
    limit: usize,
    meta: Option<&Context>,
) -> Ranges {
    planned_ranges(text, first, last, limit, meta, View::Source)
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum View {
    Source,
    Viewport,
    Typeset,
}

pub(crate) fn planned_ranges(
    text: &str,
    first: bool,
    last: bool,
    limit: usize,
    meta: Option<&Context>,
    view: View,
) -> Ranges {
    let limit = limit.max(2);
    let prior = meta.and_then(|context| continuation(text, context));
    let carried = prior.is_some();
    let first = first && !carried;
    let offset = prior.as_ref().map_or(0, |b| b.text.len());
    let mut spans = blocks(&text[offset..], last);
    if let Some(block) = prior {
        spans.insert(0, block);
    }
    let leading = spans.iter().position(|b| b.kind != "blank").unwrap_or(0);
    let trailing = spans.iter().rposition(|b| b.kind != "blank").unwrap_or(0);
    let mut ranges: Vec<Group> = Vec::new();
    let mut length = 0;
    let mut group_byte = 0;
    let mut byte = 0;
    for (index, block) in spans.into_iter().enumerate() {
        let size = block.text.encode_utf16().count();
        let count = usize::from(block.kind != "blank");
        let partial = size > limit || (!first && index <= leading) || (!last && index >= trailing);
        if !partial
            && let Some(group) = ranges.last_mut()
            && !group.partial
            && group.blocks + count <= MAX_BLOCKS
            && length - group.start + size <= limit
        {
            group.blocks += count;
            group.end += size;
            byte += block.text.len();
            length += size;
            continue;
        }
        // Count lines once per final group, not once per prospective merge.
        if let Some(previous) = ranges.last_mut() {
            previous.lines = text[group_byte..byte].lines().count();
        }
        let block_start = length;
        let block_end = length + size;
        let mut rest = block.text;
        let math = if view == View::Typeset && size > limit && block.kind == "paragraph" {
            equations::spans(block.text)
        } else {
            Vec::new()
        };
        while !rest.is_empty() {
            let base = block.text.len() - rest.len();
            let (bytes, units) = if block_end - length <= limit {
                (rest.len(), block_end - length)
            } else {
                let cut = prefix(rest, limit, block.kind == "paragraph");
                equations::protect(&math, base, rest, cut)
            };
            group_byte = byte;
            byte += bytes;
            let group = Group {
                start: length,
                end: length + units,
                lines: rest[..bytes].lines().count(),
                blocks: count,
                partial,
                kind: if partial { block.kind } else { "markdown" },
                block_start: partial.then_some(block_start),
                block_end: partial.then_some(block_end),
                carried: carried && index == 0,
            };
            if view != View::Source && size > limit && group.kind == "paragraph" && units >= 2048 {
                viewport::append(&mut ranges, group, &rest[..bytes], &math, base);
            } else {
                ranges.push(group);
            }
            length += units;
            rest = &rest[bytes..];
        }
    }
    if let Some(group) = ranges.last_mut() {
        group.lines = text[group_byte..].lines().count();
    }
    Ranges { ranges, length }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    pub(super) fn check(text: &str, layout: &Ranges, limit: usize) -> Vec<String> {
        let source: Vec<_> = text.encode_utf16().collect();
        assert_eq!(layout.length, source.len());
        let mut pos = 0;
        let mut parts = Vec::new();
        for item in &layout.ranges {
            assert_eq!(item.start, pos);
            assert!(item.end > pos && item.end - pos <= limit.max(2));
            assert!(item.blocks <= MAX_BLOCKS);
            let chunk = String::from_utf16(&source[pos..item.end]).unwrap();
            if item.end < source.len() {
                assert!(!(chunk.ends_with('\r') && source[item.end] == b'\n' as u16));
            }
            assert_eq!(item.lines, chunk.lines().count());
            if item.partial {
                assert!(item.block_start.unwrap() <= pos);
                assert!(item.block_end.unwrap() >= item.end);
                assert_ne!(item.kind, "markdown");
            } else {
                assert!(item.block_start.is_none() && item.block_end.is_none());
                assert_eq!(item.kind, "markdown");
            }
            parts.push(chunk);
            pos = item.end;
        }
        assert_eq!(pos, source.len());
        assert_eq!(parts.concat(), text);
        parts
    }

    #[test]
    fn no_items_for_empty_window_and_no_lost_blank_or_reference_lines() {
        let empty = ranges("", false, false, 0);
        assert!(empty.ranges.is_empty());
        assert_eq!(empty.length, 0);
        let text = "\n\n  [文档]: ./d.md\r\n\r\n   # 标题🌕\r\n\r\n[文档]\r\n \r\n";
        for limit in [0, 2, 3, 9, 24, 100, usize::MAX] {
            check(text, &ranges(text, true, true, limit), limit);
        }
        let all = ranges(text, true, true, 4096);
        assert_eq!(all.ranges.len(), 1);
        assert_eq!(all.ranges[0].blocks, 3);
        let blank = "\r\n\n\n   \t";
        let plan = ranges(blank, true, true, 4096);
        check(blank, &plan, 4096);
        assert_eq!(plan.ranges[0].blocks, 0);
    }

    #[test]
    fn caps_ordinary_groups_by_block_count() {
        let text = "# 甲🌘\n\n".repeat(70);
        let plan = ranges(&text, true, true, 4096);
        check(&text, &plan, 4096);
        assert_eq!(
            plan.ranges
                .iter()
                .map(|group| group.blocks)
                .collect::<Vec<_>>(),
            [32, 32, 6]
        );
        assert!(plan.ranges.iter().all(|g| !g.partial));
    }

    #[test]
    fn blank_lines_inside_fences_and_formulas_do_not_split_their_blocks() {
        let special = [
            "~~~rust\nlet a=1;\n\n# example\n~~~",
            "$$\na+b\n\n+c\n$$",
            "\\[\na+b\n\n+c\n\\]",
            "|名|值|\n|---|---|\n|甲|🌘|",
            "- 顶层\n  - 内层\n\n- 顶层",
        ];
        for source in special {
            let text = format!("前面的普通段落\n\n{source}\n\n下一段");
            let limit = source.encode_utf16().count() + 2;
            let plan = ranges(&text, true, true, limit);
            let parts = check(&text, &plan, limit);
            assert!(parts.iter().any(|part| part.contains(source)), "{parts:?}");
            assert_eq!(plan.ranges.iter().map(|g| g.blocks).sum::<usize>(), 3);
            assert!(plan.ranges.iter().all(|group| !group.partial));
        }
    }

    #[test]
    fn uncertain_edges_are_isolated_from_complete_interior_blocks() {
        let text = "…承接上文\n\n# 主要标题\n\n段落\n\n到下页…";
        let plan = ranges(text, false, false, 4096);
        check(text, &plan, 4096);
        let [head, middle, tail] = plan.ranges.as_slice() else {
            panic!("{plan:?}")
        };
        assert!(head.partial && tail.partial && !middle.partial);
        assert_eq!(head.kind, "paragraph");
        assert_eq!(tail.kind, "paragraph");
        assert_eq!(middle.blocks, 2);
        for (first, last) in [(false, true), (true, false), (true, true)] {
            let plan = ranges(text, first, last, 4096);
            assert_eq!(plan.ranges.first().unwrap().partial, !first);
            assert_eq!(plan.ranges.last().unwrap().partial, !last);
        }
    }

    #[test]
    fn oversized_blocks_have_shared_coordinates_and_reusable_start_lines() {
        let cases = [
            ("code", format!("~~~rust\n{}~~~", "let x=1;\n\n".repeat(12))),
            ("math", format!("$$\n{}$$", "x+y\n".repeat(15))),
            (
                "table",
                format!("|a|b|\n|---|---|\n{}", "|🌕|乙|\n".repeat(20)),
            ),
            ("list", "- 甲乙\n".repeat(12)),
        ];
        for (kind, text) in cases {
            let plan = ranges(&text, true, true, 22);
            let parts = check(&text, &plan, 22);
            assert!(parts.len() > 2);
            for (part, group) in parts.iter().zip(&plan.ranges) {
                assert_eq!(group.kind, kind, "{part:?}");
                assert_eq!(group.block_start, Some(0));
                assert_eq!(group.block_end, Some(plan.length));
                assert!(group.partial);
                if group.end < plan.length {
                    assert!(part.ends_with('\n'));
                }
            }
        }
    }

    #[test]
    fn long_lines_keep_graphemes_and_never_promote_a_midline_marker() {
        for cluster in ["👨🏽‍💻", "🇨🇳", "a\u{301}", "👩‍👩‍👧‍👧", "中\u{fe0f}"]
        {
            let width = cluster.encode_utf16().count();
            for offset in 1..width {
                let lead = "a".repeat(4096 - offset);
                let text = format!("{lead}{cluster}{}", "z".repeat(512));
                let plan = ranges(&text, true, true, 4096);
                let parts = check(&text, &plan, 4096);
                assert_eq!(parts[0], lead);
                assert!(parts[1].starts_with(cluster));
            }
        }
        let pathological = "a".to_owned() + &"\u{301}".repeat(16384);
        check(
            &pathological,
            &ranges(&pathological, true, true, 4096),
            4096,
        );
        let meta = Context {
            continued: true,
            ..Context::default()
        };
        for leading in ["# still text", "- [ ] still text", "~~~rust", "$$"] {
            let text = format!("{leading}\n\n# actual title");
            let plan = window_ranges(&text, false, true, 4096, Some(&meta));
            let parts = check(&text, &plan, 4096);
            assert_eq!(plan.ranges[0].kind, "paragraph");
            assert!(plan.ranges[0].carried);
            assert_eq!(parts[0], format!("{leading}\n"));
            assert!(parts[1..].concat().contains("# actual title"));
        }
    }

    #[test]
    fn short_inline_spans_survive_a_forced_wrap_without_growing_the_budget() {
        for token in [
            "**加粗🌕**",
            "__strong__",
            "~~旧稿~~",
            "*斜体*",
            "\x60x < y\x60",
            "[正文](https://example.org/a/b)",
            "![插图](local.png)",
            r#"<img src="./tide.png" width="40" alt="潮水🌕">"#,
            r#"<IMG alt='潮汐 &amp; 日落' src='a.jpg' style='zoom:50%;' />"#,
            "$x^2+y$",
            "**外层 *内层* 后文**",
        ] {
            for n in 1..token.encode_utf16().count() {
                let head = "x".repeat(4096 - n - 1);
                let text = format!("{head} {token} more");
                let layout = ranges(&text, true, true, 4096);
                let pieces = check(&text, &layout, 4096);
                assert!(pieces.iter().any(|p| p.contains(token)), "{token:?} at {n}");
            }
        }
    }

    #[test]
    fn an_unbounded_inline_span_and_fence_bodies_do_not_back_up_to_an_opener() {
        let long = format!("a **{}**", "x".repeat(8192));
        let parts = check(&long, &ranges(&long, true, true, 4096), 4096);
        assert_eq!(parts[0].len(), 4096);
        let body = format!("~~~rust\n{} **word**\n~~~", "x".repeat(4091));
        let parts = check(&body, &ranges(&body, true, true, 4096), 4096);
        assert_eq!(parts[1].len(), 4096);
    }

    #[test]
    fn long_unicode_lines_and_mixed_crlf_boundaries_are_safe() {
        for source in ["🌕".repeat(32000), "a🌕\r\nb🌕🌈c\r\n".repeat(1000)] {
            for limit in [2, 3, 4, 5, 4096] {
                let plan = ranges(&source, true, true, limit);
                check(&source, &plan, limit);
                assert!(plan.ranges.iter().all(|g| g.partial));
            }
        }
    }

    #[test]
    fn protocol_uses_the_callers_utf16_coordinates_and_camel_case_fields() {
        let q = json!({"op":"streamRanges","text":"甲🌕\n乙\n","last":false});
        let reply: Value =
            serde_json::from_slice(&crate::exchange(q.to_string().as_bytes())).unwrap();
        assert_eq!(
            reply,
            json!({"ok":{"length":6,"ranges":[{
                "start":0,"end":6,"lines":2,"blocks":1,"partial":true,"kind":"paragraph",
                "blockStart":0,"blockEnd":6
            }]}})
        );
    }

    #[test]
    fn a_closing_marker_from_the_previous_page_never_opens_a_new_fence() {
        let meta = Context {
            fence: "~~~~".into(),
            fence_length: 4,
            continued: true,
            ..Context::default()
        };
        let literal = "~~~~\n# 代码内标题\n~~~\n    ~~~~\n~~~~ 多余文字\n\n  ~~~~~ \t\n";
        let text = format!("{literal}# 真标题\n\n正文");
        let layout = window_ranges(&text, false, true, 15, Some(&meta));
        let parts = check(&text, &layout, 15);
        let count = layout.ranges.iter().take_while(|g| g.carried).count();
        assert!(count > 1);
        assert!(
            layout.ranges[..count]
                .iter()
                .all(|g| g.kind == "code" && g.partial)
        );
        assert_eq!(parts[..count].concat(), literal);
        assert_eq!(layout.ranges[count].kind, "markdown");
        assert_eq!(layout.ranges[count].blocks, 2);
    }

    #[test]
    fn large_fence_uses_its_original_width_not_the_index_preview() {
        let meta = Context {
            fence: "~".repeat(64),
            fence_length: 128,
            ..Context::default()
        };
        let text = format!(
            "{}\n# 仍是代码\n{}\n# 正文",
            "~".repeat(64),
            "~".repeat(128)
        );
        let plan = window_ranges(&text, false, true, 4096, Some(&meta));
        let parts = check(&text, &plan, 4096);
        assert!(plan.ranges[0].carried);
        assert_eq!(parts[1], "# 正文");
    }

    #[test]
    fn unfinished_math_and_carryover_do_not_promote_internal_markdown() {
        for (opening, closing) in [("$$", "$$"), (r"\[", r"\]")] {
            let text = format!("前文\n{opening}\n∑\n\n# 非标题\n🌘");
            let plan = ranges(&text, true, false, 64);
            let parts = check(&text, &plan, 64);
            assert_eq!(parts[0], "前文\n");
            assert_eq!(plan.ranges[1].kind, "math");
            let meta = Context {
                fence: opening.into(),
                ..Context::default()
            };
            let text = format!("## 仍在公式\n{closing}\n# 正文");
            let plan = window_ranges(&text, false, true, 64, Some(&meta));
            assert_eq!(plan.ranges[0].kind, "math");
            assert!(plan.ranges[0].carried);
            assert_eq!(check(&text, &plan, 64)[1], "# 正文");
        }
        let literal = "~~~txt\n$$\n~~~\n\n# 后文";
        assert_eq!(
            ranges(literal, true, false, 4096)
                .ranges
                .last()
                .unwrap()
                .kind,
            "heading"
        );
    }

    #[test]
    fn the_table_hint_expires_after_the_last_pipe_row() {
        let context = Context {
            block_kind: "table".into(),
            continued: true,
            ..Context::default()
        };
        let text = "半行|\n|a|b|\nx|y\n\n# 正文";
        let layout = window_ranges(text, false, true, 32, Some(&context));
        assert_eq!(layout.ranges[0].kind, "table");
        assert!(layout.ranges[0].carried);
        assert_eq!(check(text, &layout, 32)[0], "半行|\n|a|b|\nx|y\n");
        assert!(!layout.ranges[1].carried);
        assert_eq!(layout.ranges[1].blocks, 1);
    }

    #[test]
    fn metadata_is_optional_and_tolerates_extraneous_index_fields() {
        for meta in [
            json!(null),
            json!({"fence":"~~~","fenceLength":3,"blockPage":9,
            "page":10,"language":"rust","tableHead":null}),
        ] {
            let q = json!({"op":"streamRanges","text":"# 甲","first":false,"meta":meta});
            let reply: Value =
                serde_json::from_slice(&crate::exchange(q.to_string().as_bytes())).unwrap();
            let group = &reply["ok"]["ranges"][0];
            if meta.is_null() {
                assert_eq!(group["kind"], "heading");
            } else {
                assert_eq!(group["kind"], "code");
                assert_eq!(group["carried"], true);
            }
        }
    }
}
