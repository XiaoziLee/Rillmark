//! Exact source spans for projecting one active paragraph. Only expose
//! syntax that can be mapped back without guessing. Offsets are UTF-16.
use crate::markup::{InlineInput, Syntax, visit_decorations};
use pulldown_cmark::{Event, Options, Tag, TagEnd};
use serde::Serialize;

#[derive(Serialize, Debug)]
pub struct Run {
    tag: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    glyph: Option<String>,
    start: usize,
    body: usize,
    tail: usize,
    end: usize,
}

/// The equation renderer already decides which legacy or parenthesized
/// delimiters are real math. Represent only those atoms as equal-length
/// inline math in a temporary parser input, then restore both delimiters.
/// Checking the parsed ranges rejects code, images and ambiguous overlaps.
pub fn located(
    source: &str,
    inline: bool,
    syntax: Syntax,
    bodies: &[[usize; 2]],
) -> Option<Vec<Run>> {
    if bodies.is_empty() {
        return project(source, inline, syntax);
    }
    if !inline || source.len() > 32768 || bodies.len() > source.len() / 3 {
        return None;
    }
    let mut units: Vec<u16> = source.encode_utf16().collect();
    let mut previous = 0;
    let mut spans = Vec::with_capacity(bodies.len());
    let dollar = u16::from(b'$');
    for &[body, tail] in bodies {
        if body >= tail || body == 0 || tail >= units.len() {
            return None;
        }
        let width = if units[body - 1] == dollar && units[tail] == dollar {
            1
        } else if body >= 2
            && units[body - 2..body] == [u16::from(b'\\'), u16::from(b'(')]
            && units.get(tail..tail + 2) == Some(&[u16::from(b'\\'), u16::from(b')')][..])
        {
            2
        } else {
            return None;
        };
        let (start, end) = (body - width, tail + width);
        if start < previous {
            return None;
        }
        units[start] = dollar;
        units[start + 1..end - 1].fill(u16::from(b'x'));
        units[end - 1] = dollar;
        spans.push((start, body, tail, end));
        previous = end;
    }
    let masked = String::from_utf16(&units).ok()?;
    let mut runs = project(
        &masked,
        true,
        Syntax {
            legacy: true,
            ..syntax
        },
    )?;
    let mut spans = spans.into_iter();
    for atom in runs.iter_mut().filter(|r| r.tag == "math") {
        let (start, body, tail, end) = spans.next()?;
        if atom.start != start || atom.end != end {
            return None;
        }
        atom.body = body;
        atom.tail = tail;
    }
    if spans.next().is_some() {
        return None;
    }
    Some(runs)
}

pub fn project(source: &str, inline: bool, syntax: Syntax) -> Option<Vec<Run>> {
    if source.len() > 32768
        || !(source.contains(['*', '_', '~', '[', '`', '^', '=', '<'])
            || inline && source.contains('$')
            || syntax.smart && source.contains(['"', '\'', '.', '-']))
    {
        return None;
    }
    let (text, mut options) = crate::markup::prepare(source);
    if text != source {
        return None;
    }
    options.insert(Options::ENABLE_SUBSCRIPT);
    options.set(Options::ENABLE_MATH, inline);
    options.set(Options::ENABLE_SMART_PUNCTUATION, syntax.smart);
    let mut offsets = vec![0; source.len() + 1];
    let mut units = 0;
    for (i, ch) in source.char_indices() {
        offsets[i] = units;
        units += ch.len_utf16();
    }
    offsets[source.len()] = units;
    let mut result = Vec::new();
    let mut stack = Vec::<usize>::new();
    let (mut paragraph, mut done, mut cursor) = (false, false, 0);
    let input = InlineInput::new(&text, options);
    let parser = input.events(None);
    for (event, range) in crate::markup::text_runs(source, parser, syntax) {
        let raw = source.get(range.clone())?;
        let start = range.start;
        let end = range.end;
        match event {
            Event::Start(Tag::Paragraph) if !paragraph && !done && start == 0 => paragraph = true,
            Event::End(TagEnd::Paragraph) if paragraph && stack.is_empty() => {
                paragraph = false;
                done = true
            }
            _ if !paragraph => return None,
            Event::Text(value) if start == cursor && value.as_ref() == raw => {
                if syntax.highlight || syntax.superscript || syntax.subscript {
                    // A bare URL is partitioned by the web renderer. Never
                    // guess where its query string turns back into prose.
                    if raw.contains("://") {
                        return None;
                    }
                    visit_decorations(raw, syntax, |tag, range, width| {
                        let body = start + range.start;
                        let tail = start + range.end;
                        result.push(Run {
                            glyph: None,
                            tag,
                            start: body - width,
                            body,
                            tail,
                            end: tail + width,
                        });
                    });
                }
                cursor = end;
            }
            // Accept only the exact punctuation transformations performed by
            // the reading parser. Entities and arbitrary decoded text must
            // never acquire a made-up caret position in the original source.
            Event::Text(value)
                if syntax.smart
                    && start == cursor
                    && match raw {
                        "\"" => matches!(value.as_ref(), "“" | "”"),
                        "'" => matches!(value.as_ref(), "‘" | "’"),
                        "..." => value.as_ref() == "…",
                        _ => {
                            raw.starts_with("--")
                                && raw.bytes().all(|c| c == b'-')
                                && !value.is_empty()
                                && value.chars().all(|c| matches!(c, '—' | '–'))
                        }
                    } =>
            {
                result.push(Run {
                    tag: "punctuation",
                    glyph: Some(value.into_string()),
                    start,
                    body: start,
                    tail: end,
                    end,
                });
                cursor = end;
            }
            Event::SoftBreak if start == cursor && raw == "\n" => cursor = end,
            Event::InlineHtml(value)
                if start == cursor
                    && (value.as_ref() == raw
                        || syntax.highlight
                            && raw == "=="
                            && matches!(value.as_ref(), "<mark>" | "</mark>")) =>
            {
                // Toolbar formats are literal paired tags in the document.
                // Never pass the user's HTML (or any attributes) to the DOM.
                let &(name, open, close) =
                    crate::markup::inline_html::PAIRS
                        .iter()
                        .find(|(_, open, close)| {
                            value.eq_ignore_ascii_case(open) || value.eq_ignore_ascii_case(close)
                        })?;
                if value.eq_ignore_ascii_case(close) {
                    let run = result.get_mut(stack.pop()?)?;
                    let open = if raw == "==" { "==" } else { open };
                    if run.body >= start || !source[run.start..run.body].eq_ignore_ascii_case(open)
                    {
                        return None;
                    }
                    run.tail = start;
                    run.end = end;
                } else {
                    if stack.len() >= 32 {
                        return None;
                    }
                    stack.push(result.len());
                    result.push(Run {
                        glyph: None,
                        tag: name,
                        start,
                        body: end,
                        tail: end,
                        end,
                    });
                }
                cursor = end;
            }
            // Pulldown reserves single tildes even when subscript is
            // disabled. Keep the delimiters literal as the reader does.
            Event::Start(Tag::Subscript)
                if !syntax.subscript && start == cursor && raw.starts_with('~') =>
            {
                cursor += 1
            }
            Event::End(TagEnd::Subscript)
                if !syntax.subscript && end == cursor + 1 && raw.ends_with('~') =>
            {
                cursor = end
            }
            Event::Start(tag) if start == cursor && stack.len() < 32 => {
                let (name, width) = match tag {
                    Tag::Emphasis => ("em", 1),
                    Tag::Strong => ("strong", 2),
                    Tag::Strikethrough if raw.starts_with("~~") => ("del", 2),
                    Tag::Subscript if syntax.subscript && raw.starts_with('~') => ("sub", 1),
                    Tag::Link { .. } if raw.starts_with('[') => ("a", 1),
                    _ => return None,
                };
                cursor = start + width;
                if cursor >= end || !source.is_char_boundary(cursor) {
                    return None;
                }
                stack.push(result.len());
                result.push(Run {
                    glyph: None,
                    tag: name,
                    start,
                    body: cursor,
                    tail: end,
                    end,
                });
            }
            Event::End(_) => {
                let run = result.get_mut(stack.pop()?)?;
                if run.start != start || run.end != end || cursor < run.body || cursor >= end {
                    return None;
                }
                let close = &source[cursor..end];
                if run.tag == "a" {
                    if !close.starts_with("](") || !close.ends_with(')') {
                        return None;
                    }
                } else if close != &source[start..run.body] {
                    return None;
                }
                run.tail = cursor;
                cursor = end;
            }
            // Keep the delimiters in the source model. The projection is
            // paired with the renderer by BOTH offsets, never by TeX text.
            Event::InlineMath(_) if inline && start == cursor => {
                if !raw.starts_with('$')
                    || !raw.ends_with('$')
                    || raw.len() < 3
                    || raw.ends_with("\\$")
                    || !syntax.legacy && source.as_bytes().get(end).is_some_and(u8::is_ascii_digit)
                {
                    return None;
                }
                result.push(Run {
                    glyph: None,
                    tag: "math",
                    start,
                    body: start + 1,
                    tail: end - 1,
                    end,
                });
                cursor = end;
            }
            Event::Code(value) if start == cursor => {
                let width = raw.bytes().take_while(|ch| *ch == b'`').count();
                if width == 0 || raw.get(width..raw.len().checked_sub(width)?)? != value.as_ref() {
                    return None;
                }
                result.push(Run {
                    glyph: None,
                    tag: "code",
                    start,
                    body: start + width,
                    tail: end - width,
                    end,
                });
                cursor = end;
            }
            _ => return None,
        }
    }
    if !done || !stack.is_empty() || result.is_empty() || !source[cursor..].trim().is_empty() {
        return None;
    }
    for r in &mut result {
        r.start = offsets[r.start];
        r.body = offsets[r.body];
        r.tail = offsets[r.tail];
        r.end = offsets[r.end];
    }
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn price_before_code_never_changes_the_selected_equation() {
        let source = "🪐 价格 $2 和 $3，`$x$` 与 $x$";
        let start = source[..source.rfind("$x$").unwrap()]
            .encode_utf16()
            .count();
        let body = [[start + 1, start + 2]];
        for runs in [
            project(source, true, Syntax::default()).unwrap(),
            located(source, true, Syntax::default(), &body).unwrap(),
        ] {
            assert_eq!(
                runs.iter().map(|r| r.tag).collect::<Vec<_>>(),
                ["code", "math"]
            );
            assert_eq!((runs[1].body, runs[1].tail), (body[0][0], body[0][1]));
        }
    }

    #[test]
    fn smart_glyphs_keep_source_coordinates_and_do_not_consume_code_or_math() {
        let source = "🌱 **\"Hello\"** -- don't... `a--b` $a--b$ --- end";
        let smart = Syntax {
            smart: true,
            ..Syntax::default()
        };
        let runs = project(source, true, smart).unwrap();
        let units = source.encode_utf16().collect::<Vec<_>>();
        let glyphs = runs
            .iter()
            .filter_map(|run| {
                run.glyph.as_deref().map(|glyph| {
                    assert_eq!((run.start, run.end), (run.body, run.tail));
                    (
                        String::from_utf16(&units[run.start..run.end]).unwrap(),
                        glyph,
                    )
                })
            })
            .collect::<Vec<_>>();
        assert_eq!(
            glyphs,
            [
                ("\"".to_owned(), "“"),
                ("\"".to_owned(), "”"),
                ("--".to_owned(), "–"),
                ("'".to_owned(), "’"),
                ("...".to_owned(), "…"),
                ("---".to_owned(), "—"),
            ]
        );
        assert!(runs.iter().any(|run| run.tag == "code"));
        assert!(runs.iter().any(|run| run.tag == "math"));
        assert!(project("**a** &quot;quote&quot;", false, smart).is_none());
        assert!(project("a -- b", false, Syntax::default()).is_none());
        assert_eq!(
            project("甲 **重点** 乙", false, smart).unwrap()[0].tag,
            "strong"
        );
    }

    #[test]
    fn located_math_preserves_two_character_delimiters_and_rejects_stale_spans() {
        let source = "🪐 **\\(x🌿\\)**， $ y $";
        let exact = [[7, 10], [17, 20]];
        let rows = located(source, true, Syntax::default(), &exact).unwrap();
        assert_eq!(
            rows.iter()
                .map(|r| (r.tag, r.start, r.body, r.tail, r.end))
                .collect::<Vec<_>>(),
            [
                ("strong", 3, 5, 12, 14),
                ("math", 5, 7, 10, 12),
                ("math", 16, 17, 20, 21)
            ]
        );
        assert!(located("\\(x\\)2", true, Syntax::default(), &[[2, 3]]).is_some());
        assert!(located(source, false, Syntax::default(), &exact).is_none());
        for bad in [[0, 1], [7, 9], [8, 10], [10, 7], [usize::MAX, usize::MAX]] {
            assert!(located(source, true, Syntax::default(), &[bad]).is_none());
        }
        assert!(located(source, true, Syntax::default(), &[exact[0], exact[0]]).is_none());
        assert!(located("`\\(x\\)`", true, Syntax::default(), &[[3, 4]]).is_none());
    }
    #[test]
    fn inline_equations_are_atomic_and_have_distinct_utf16_offsets() {
        let source = "🪐 **$x^2$** 和 $x^2$ 与 `$x$`，$\\frac{三}{4}$";
        let runs = project(source, true, Syntax::default()).unwrap();
        let units: Vec<_> = source.encode_utf16().collect();
        assert_eq!(
            runs.iter().map(|r| r.tag).collect::<Vec<_>>(),
            ["strong", "math", "math", "code", "math"]
        );
        assert_eq!(runs[1].start, 5);
        assert_eq!(runs[0].body, runs[1].start);
        assert_eq!(runs[0].tail, runs[1].end);
        assert!(runs[2].start > runs[1].end);
        for (r, tex) in runs
            .iter()
            .filter(|r| r.tag == "math")
            .zip(["x^2", "x^2", "\\frac{三}{4}"])
        {
            assert_eq!(String::from_utf16(&units[r.body..r.tail]).unwrap(), tex);
            assert_eq!(r.start + 1, r.body);
            assert_eq!(r.tail + 1, r.end);
        }
        assert!(project("$x$", false, Syntax::default()).is_none());
        for raw in ["$x$2", "$x", "\\$x\\$", "$$x$$", "价钱 $2 和 $3"] {
            assert!(project(raw, true, Syntax::default()).is_none(), "{raw}");
        }
    }

    #[test]
    fn toolbar_formats_are_strictly_balanced_and_never_emit_arbitrary_attributes() {
        let source = "前<U><mark>🌏**甲**</mark></u> <kbd>⌘</kbd> x<sup>2</sup> H<sub>2</sub>O";
        let spans = project(source, false, Syntax::default()).unwrap();
        let units = source.encode_utf16().collect::<Vec<_>>();
        let rows = spans
            .iter()
            .map(|r| (r.tag, String::from_utf16(&units[r.body..r.tail]).unwrap()))
            .collect::<Vec<_>>();
        assert_eq!(
            rows,
            [
                ("u", "<mark>🌏**甲**</mark>"),
                ("mark", "🌏**甲**"),
                ("strong", "甲"),
                ("kbd", "⌘"),
                ("sup", "2"),
                ("sub", "2")
            ]
            .map(|(name, text)| (name, text.to_owned()))
        );
        for text in [
            "<u class=x>文字</u>",
            "前 <img> 后",
            "<script>content</script>",
            "<u>**交错</u>**",
            "<u><kbd>交错</u></kbd>",
            "<mark>未结束",
            "<sup></sup>",
            "<u>第一段\n\n第二段</u>",
            "~~旧~~ <u onclick='x'>X</u>",
        ] {
            assert!(project(text, false, Syntax::default()).is_none(), "{text}");
        }
    }
    #[test]
    fn mixed_highlights_keep_their_two_utf16_delimiters() {
        let syntax = Syntax {
            highlight: true,
            ..Syntax::default()
        };
        let source = "🌏 ==**甲乙**、*丙* 和 $x^2$、`==`、[链接](#link)==。";
        let units: Vec<_> = source.encode_utf16().collect();
        let spans = project(source, true, syntax).unwrap();
        assert_eq!(spans.len(), 6);
        for (run, (tag, body)) in spans.iter().zip([
            ("mark", "**甲乙**、*丙* 和 $x^2$、`==`、[链接](#link)"),
            ("strong", "甲乙"),
            ("em", "丙"),
            ("math", "x^2"),
            ("code", "=="),
            ("a", "链接"),
        ]) {
            assert_eq!(run.tag, tag);
            assert_eq!(
                String::from_utf16(&units[run.body..run.tail]).unwrap(),
                body
            );
        }
        assert_eq!(
            (spans[0].start, spans[0].body, spans[0].end),
            (3, 5, units.len() - 1)
        );
        assert!(
            !project(source, true, Syntax::default())
                .unwrap()
                .iter()
                .any(|r| r.tag == "mark")
        );
    }
    #[test]
    fn literal_highlight_comparisons_have_exact_offsets_but_entities_fall_back() {
        let syntax = Syntax {
            highlight: true,
            ..Syntax::default()
        };
        let source = "🌷 ==甲 < 乙==、==a < b==。";
        let units: Vec<u16> = source.encode_utf16().collect();
        let spans = project(source, false, syntax).unwrap();
        assert_eq!(spans.len(), 2);
        for (run, expected) in spans.iter().zip(["甲 < 乙", "a < b"]) {
            assert_eq!(run.tag, "mark");
            assert_eq!(
                String::from_utf16(&units[run.body..run.tail]).unwrap(),
                expected
            );
        }
        // The reader decodes this entity to a single glyph. Never use
        // shorter display offsets as indices into the user's raw source.
        assert!(project("==A &amp; B==", false, syntax).is_none());
    }
    #[test]
    fn subscripts_on_word_boundaries_cover_only_their_own_utf16_slice() {
        let syntax = Syntax {
            subscript: true,
            ..Syntax::default()
        };
        let source = "🌏 H~2~O、CO~2~，x~α~+p~甲~";
        let units: Vec<u16> = source.encode_utf16().collect();
        let spans = project(source, false, syntax).unwrap();
        let pieces: Vec<_> = spans
            .iter()
            .map(|run| {
                assert_eq!(run.tag, "sub");
                assert_eq!((run.body - run.start, run.end - run.tail), (1, 1));
                String::from_utf16(&units[run.start..run.end]).unwrap()
            })
            .collect();
        assert_eq!(pieces, ["~2~", "~2~", "~α~", "~甲~"]);
        assert!(project(r"CO~2\~ + x~n~", false, syntax).is_none());
    }
    #[test]
    fn extensions_share_reader_delimiters_and_exact_utf16_offsets() {
        let syntax = Syntax {
            highlight: true,
            superscript: true,
            subscript: true,
            ..Syntax::default()
        };
        let source = "🌏**==甲 🌿== H~2~O** x^2^ ~~旧~~ ~三~ `x^2^ ==code==`";
        let units: Vec<u16> = source.encode_utf16().collect();
        let spans = project(source, false, syntax).unwrap();
        let pieces: Vec<_> = spans
            .iter()
            .map(|run| {
                (
                    run.tag,
                    String::from_utf16(&units[run.start..run.body]).unwrap(),
                    String::from_utf16(&units[run.body..run.tail]).unwrap(),
                    String::from_utf16(&units[run.tail..run.end]).unwrap(),
                )
            })
            .collect();
        assert_eq!(
            pieces,
            [
                ("strong", "**", "==甲 🌿== H~2~O"),
                ("mark", "==", "甲 🌿"),
                ("sub", "~", "2"),
                ("sup", "^", "2"),
                ("del", "~~", "旧"),
                ("sub", "~", "三"),
                ("code", "`", "x^2^ ==code=="),
            ]
            .map(|(tag, mark, body)| (
                tag,
                mark.to_owned(),
                body.to_owned(),
                mark.to_owned()
            ))
        );
        let plain = project(source, false, Syntax::default()).unwrap();
        assert_eq!(
            plain.iter().map(|run| run.tag).collect::<Vec<_>>(),
            ["strong", "del", "code"]
        );
        for text in [
            "x^ ^",
            "== 甲==",
            "===甲===",
            "==甲",
            "~未闭",
            "a^x y^",
            "$x^2$2 ==甲==",
            "https://example.org/?t==x==",
        ] {
            assert!(project(text, true, syntax).is_none(), "{text}");
        }
    }
    #[test]
    fn active_projection_tracks_repeated_and_nested_markers_in_source_coordinates() {
        let source = "甲🌛**重点 *斜体*** 重点\n[**重点**](https://example.invalid/a_(b) \"t\") 和 ``a`b`` ~~旧~~";
        let spans = project(source, false, Syntax::default()).unwrap();
        let text = source.encode_utf16().collect::<Vec<_>>();
        let rows = spans
            .iter()
            .map(|r| (r.tag, String::from_utf16(&text[r.body..r.tail]).unwrap()))
            .collect::<Vec<_>>();
        assert_eq!(
            rows,
            [
                ("strong", "重点 *斜体*"),
                ("em", "斜体"),
                ("a", "**重点**"),
                ("strong", "重点"),
                ("code", "a`b"),
                ("del", "旧")
            ]
            .map(|(tag, s)| (tag, s.to_owned()))
        );
        assert_eq!(spans[0].start, 3);
        assert_eq!(spans[1].end, spans[0].tail);
        assert_eq!(spans[3].start, spans[2].body);
    }
    #[test]
    fn active_projection_requires_lossless_prose_and_leaves_unsupported_atoms_to_the_renderer() {
        for source in [
            "普通文本",
            "**未闭合",
            "# **标题**",
            "**标题**\n\n新段",
            "- **列表**",
            "```\n**例子**\n```",
            "**甲** $x$2",
            "**文字** <b>b</b>",
            "**甲** ![a](p.png)",
            "**甲** &amp;",
            "**重点** ` x `",
        ] {
            assert!(
                project(source, true, Syntax::default()).is_none(),
                "{source}"
            );
        }
        assert!(project("甲**重点**乙", false, Syntax::default()).is_some());
        assert!(project("**重点**\n另起一行", false, Syntax::default()).is_some());
    }
}
