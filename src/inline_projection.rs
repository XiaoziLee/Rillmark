//! Exact source spans for projecting one active paragraph. Only expose
//! syntax that can be mapped back without guessing. Offsets are UTF-16.
use crate::markup::{Definitions, InlineInput, Syntax, visit_decorations};
use pulldown_cmark::{Event, LinkType, Options, Tag, TagEnd};
use serde::Serialize;
use std::{cell::RefCell, collections::VecDeque};

#[derive(Serialize, Debug)]
struct Image {
    path: String,
    alt: String,
    title: String,
    // Relative to the verified image token. Captions and surrounding
    // text can be edited independently, including across grid breaks.
    #[serde(skip_serializing_if = "Option::is_none")]
    address: Option<[usize; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<crate::markup::images::Size>,
}

fn address_span(raw: &str, bytes: std::ops::Range<usize>) -> [usize; 2] {
    let start = raw[..bytes.start].encode_utf16().count();
    [start, start + raw[bytes].encode_utf16().count()]
}

// The Markdown parser has already located the last child of the label
// and accepted the destination. Require an exact spelling at that point.
// An identical filename in the label or title cannot become the target.
fn inline_address(raw: &str, tail: usize, path: &str) -> Option<[usize; 2]> {
    let dest = raw.get(tail..)?.strip_prefix("](")?.trim_ascii_start();
    let inner = dest.strip_prefix('<');
    let body = inner.unwrap_or(dest);
    let suffix = body.strip_prefix(path)?;
    if inner.is_some() {
        if !suffix.starts_with('>') {
            return None;
        }
    } else if !suffix.starts_with([')', ' ', '\t']) {
        return None;
    }
    let start = raw.len() - body.len();
    Some(address_span(raw, start..start + path.len()))
}

#[derive(Serialize, Debug)]
pub struct Run {
    tag: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    target: Option<Box<Target>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    glyph: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image: Option<Box<Image>>,
    start: usize,
    body: usize,
    tail: usize,
    end: usize,
}

impl Run {
    fn html_picture(raw: &str, start: usize) -> Option<Self> {
        let img = crate::markup::images::parse(raw)?;
        let label = img.label.unwrap_or(4..4);
        Some(Self {
            target: None,
            tag: "image",
            glyph: None,
            image: Some(Box::new(Image {
                address: Some(address_span(raw, img.address)),
                path: img.path.into_owned(),
                alt: img.alt.into_owned(),
                title: img.title.unwrap_or_default().into_owned(),
                size: Some(img.size),
            })),
            start,
            body: start + label.start,
            tail: start + label.end,
            end: start + raw.len(),
        })
    }

    fn glyph(start: usize, end: usize, glyph: String) -> Self {
        Self {
            tag: "punctuation",
            target: None,
            image: None,
            glyph: Some(glyph),
            start,
            body: start,
            tail: end,
            end,
        }
    }
}

#[derive(Serialize, Debug)]
struct Target {
    kind: &'static str,
    value: String,
    tip: String,
}

fn target(dest: &str, title: &str) -> Option<Box<Target>> {
    let (kind, value) = crate::markup::link_target(dest)?;
    Some(Box::new(Target {
        kind,
        value: value.into(),
        tip: if title.is_empty() { dest } else { title }.into(),
    }))
}

/// A cell contains inline content even when it starts like a heading or
/// a list. Give the parser the same context as the table break reader.
/// Reject atoms crossing either boundary and return decoded UTF-16 offsets.
pub fn cell(
    source: &str,
    inline: bool,
    syntax: Syntax,
    bodies: &[[usize; 2]],
    definitions: &Definitions,
) -> Option<Vec<Run>> {
    if source.len() > 32764 || source.contains(['\n', '\r']) {
        return None;
    }
    let size = source.encode_utf16().count();
    let shifted = bodies
        .iter()
        .map(|&[a, b]| {
            if a == 0 || a > b || b >= size {
                return None;
            }
            Some([a + 2, b + 2])
        })
        .collect::<Option<Vec<_>>>()?;
    let mut runs = locate(
        &format!("x {source} x"),
        inline,
        syntax,
        &shifted,
        Some(definitions),
        true,
    )?;
    for run in &mut runs {
        for pos in [&mut run.start, &mut run.body, &mut run.tail, &mut run.end] {
            *pos = pos.checked_sub(2)?;
            if *pos > size {
                return None;
            }
        }
    }
    Some(runs)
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
    mac: Option<&Definitions>,
) -> Option<Vec<Run>> {
    locate(source, inline, syntax, bodies, mac, false)
}

fn locate(
    source: &str,
    inline: bool,
    syntax: Syntax,
    bodies: &[[usize; 2]],
    mac: Option<&Definitions>,
    cell: bool,
) -> Option<Vec<Run>> {
    if bodies.is_empty() {
        return project_inline(source, inline, syntax, mac, cell);
    }
    if !inline || source.len() > 32768 || bodies.len() > (source.len() + 1) / 3 {
        return None;
    }
    let mut units: Vec<u16> = source.encode_utf16().collect();
    let mut previous = 0;
    let mut spans = Vec::with_capacity(bodies.len());
    let mut empty = None;
    let dollar = u16::from(b'$');
    for &[body, tail] in bodies {
        if body > tail || body == 0 || tail >= units.len() {
            return None;
        }
        if body == tail && empty.replace(body).is_some() {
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
    // One previously located formula can have its entire body selected
    // and erased. Give just this pair a parser-only nucleus so it cannot
    // start a display block or swallow the following inline expression.
    if let Some(at) = empty {
        units.insert(at, u16::from(b'x'));
    }
    let masked = String::from_utf16(&units).ok()?;
    let mut runs = project_inline(
        &masked,
        true,
        Syntax {
            legacy: true,
            ..syntax
        },
        mac,
        cell,
    )?;
    if let Some(at) = empty {
        for run in &mut runs {
            for pos in [&mut run.start, &mut run.body, &mut run.tail, &mut run.end] {
                if *pos > at {
                    *pos -= 1;
                }
            }
        }
    }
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

fn decorations(result: &mut Vec<Run>, text: &str, start: usize, syntax: Syntax) {
    if syntax.highlight || syntax.superscript || syntax.subscript {
        visit_decorations(text, syntax, |tag, range, width| {
            let body = start + range.start;
            let tail = start + range.end;
            result.push(Run {
                target: None,
                image: None,
                glyph: None,
                tag,
                start: body - width,
                body,
                tail,
                end: tail + width,
            });
        });
    }
}

// A highlight can join several parser events ("==A &amp; B==").
// Keep the parser's original entity spans, including when it looks
// ahead across an image or a link. Never decode document HTML here.
#[derive(Default)]
struct Entities(RefCell<VecDeque<Run>>);

impl Entities {
    fn record(&self, source: &str, event: &Event<'_>, range: &std::ops::Range<usize>) {
        if let Event::Text(value) = event
            && source.as_bytes().get(range.start) == Some(&b'&')
            && let Some(raw) = source.get(range.clone())
            && raw.ends_with(';')
            && raw != value.as_ref()
            && !value.is_empty()
            && !value.contains(char::is_control)
        {
            self.0
                .borrow_mut()
                .push_back(Run::glyph(range.start, range.end, value.to_string()));
        }
    }

    fn append(
        &self,
        result: &mut Vec<Run>,
        raw: &str,
        start: usize,
        mut decoded: &str,
        syntax: Syntax,
    ) -> Option<()> {
        let mut queue = self.0.borrow_mut();
        while queue.front().is_some_and(|r| r.end <= start) {
            queue.pop_front();
        }
        let first = result.len();
        let mut at = 0;
        while queue.front().is_some_and(|r| r.start < start + raw.len()) {
            let token = queue.pop_front()?;
            let prefix = raw.get(at..token.start.checked_sub(start)?)?;
            decoded = decoded
                .strip_prefix(prefix)?
                .strip_prefix(token.glyph.as_deref()?)?;
            at = token.end - start;
            result.push(token);
        }
        if result.len() == first || decoded != raw.get(at..)? {
            return None;
        }
        if at != raw.len() || result[first].start != start {
            // text_runs joins only & < > " ' here. Neither spelling
            // contains a decoration marker. Keep nested runs in order.
            if raw.contains("://") {
                return None;
            }
            decorations(result, raw, start, syntax);
            result[first..].sort_by_key(|r| r.start);
        }
        Some(())
    }
}

#[cfg(test)]
fn project(
    source: &str,
    inline: bool,
    syntax: Syntax,
    mac: Option<&Definitions>,
) -> Option<Vec<Run>> {
    project_inline(source, inline, syntax, mac, false)
}

fn project_inline(
    source: &str,
    inline: bool,
    syntax: Syntax,
    mac: Option<&Definitions>,
    cell: bool,
) -> Option<Vec<Run>> {
    // The Mac editor also paints aliases using the reader's own spelling
    // map. An empty run list means a verified paragraph. None must still
    // reject ambiguous Markdown, even if it contains a known alias.
    let aliases = mac.is_some() && syntax.emoji == Some(true) && source.contains(':');
    if source.len() > 32768
        || !(aliases
            || source.contains(['*', '_', '~', '[', '`', '^', '=', '<'])
            || mac.is_some()
                && (source.contains("://")
                    || source.contains('\\')
                    || source.contains('&') && source.contains(';'))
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
    // An active paragraph rarely contains the definition. Let the same
    // parser as the paged reader distinguish notes from ordinary links.
    if mac.is_some() && source.contains("[^") {
        options.insert(Options::ENABLE_OLD_FOOTNOTES);
    }
    options.set(Options::ENABLE_MATH, inline);
    options.set(Options::ENABLE_SMART_PUNCTUATION, syntax.smart);
    let mut offsets = vec![0; source.len() + 1];
    let mut units = 0;
    for (i, ch) in source.char_indices() {
        offsets[i] = units;
        units += ch.len_utf16();
    }
    offsets[source.len()] = units;
    let mut result = Vec::<Run>::new();
    let mut stack = Vec::<usize>::new();
    let (mut paragraph, mut done, mut cursor) = (false, false, 0);
    let input = InlineInput::new(&text, options);
    let entities =
        (mac.is_some() && source.contains('&') && source.contains(';')).then(Entities::default);
    let parser = input.events(mac).inspect(|(event, span)| {
        if let Some(map) = &entities {
            map.record(source, event, span);
        }
    });
    let mut events = crate::markup::text_runs(source, parser, syntax);
    while let Some((event, range)) = events.next() {
        let raw = source.get(range.clone())?;
        let start = range.start;
        let end = range.end;
        match event {
            // A single image on a line is an HTML block. Require the
            // entire source to be that one verified tag. Keep both
            // indentation and trailing whitespace outside its selection.
            Event::Start(Tag::HtmlBlock)
                if mac.is_some() && !done && !paragraph && source.trim() == raw.trim() =>
            {
                let tag = source.trim();
                let indent = source.len() - source.trim_start().len();
                if indent > 3 || source[..indent].contains(|c| c != ' ') {
                    return None;
                }
                result.push(Run::html_picture(tag, indent)?);
                cursor = indent + tag.len();
                done = true;
                break;
            }
            // A viewport seam can leave spaces before the first formula.
            // The parser omits up to three leading spaces. The inline view
            // keeps them as literal source before the first projected run.
            Event::Start(Tag::Paragraph)
                if !paragraph
                    && !done
                    && start <= 3
                    && source[..start].bytes().all(|b| b == b' ') =>
            {
                paragraph = true;
                cursor = start;
            }
            Event::End(TagEnd::Paragraph) if paragraph && stack.is_empty() => {
                paragraph = false;
                done = true
            }
            _ if !paragraph => return None,
            Event::FootnoteReference(_) if mac.is_some() && start == cursor => {
                let label = raw.strip_prefix("[^")?.strip_suffix(']')?;
                if label.is_empty() || label.contains(['\n', '\r']) {
                    return None;
                }
                result.push(Run {
                    tag: "note",
                    target: None,
                    image: None,
                    glyph: None,
                    start,
                    body: start + 2,
                    tail: end - 1,
                    end,
                });
                cursor = end;
            }
            Event::Text(value) if value.as_ref() == raw => {
                // Pulldown omits a backslash from the range, but can
                // include an entire sentence after the escaped glyph.
                // Only bridge one confirmed ASCII punctuation escape.
                let mut from = 0;
                if start != cursor {
                    if mac.is_none()
                        || source.get(cursor..start) != Some("\\")
                        || !raw.as_bytes().first()?.is_ascii_punctuation()
                    {
                        return None;
                    }
                    result.push(Run::glyph(cursor, start + 1, raw[..1].into()));
                    from = 1;
                    if raw.starts_with(['^', '~', '=']) {
                        // The reading view emits this whole event literally.
                        cursor = end;
                        continue;
                    }
                }
                if raw.contains("://") && !stack.iter().any(|&i| result[i].tag == "a") {
                    if mac.is_none() && (syntax.highlight || syntax.superscript || syntax.subscript)
                    {
                        return None;
                    }
                    if mac.is_some() {
                        crate::markup::visit_bare(raw, |range| {
                            decorations(&mut result, &raw[from..range.start], start + from, syntax);
                            from = range.end;
                            result.push(Run {
                                target: target(&raw[range.clone()], ""),
                                image: None,
                                glyph: None,
                                tag: "a",
                                start: start + range.start,
                                body: start + range.start,
                                tail: start + range.end,
                                end: start + range.end,
                            });
                        });
                    }
                }
                decorations(&mut result, &raw[from..], start + from, syntax);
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
                result.push(Run::glyph(start, end, value.into_string()));
                cursor = end;
            }
            Event::Text(value) if start == cursor && raw.contains('&') => {
                entities
                    .as_ref()?
                    .append(&mut result, raw, start, &value, syntax)?;
                cursor = end;
            }
            Event::SoftBreak if start == cursor && raw == "\n" => cursor = end,
            Event::InlineHtml(value)
                if cell
                    && start == cursor
                    && raw == value.as_ref()
                    && crate::markup::inline_html::line_break(raw) =>
            {
                result.push(Run::glyph(start, end, "\n".to_string()));
                cursor = end;
            }
            Event::InlineHtml(value)
                if mac.is_some()
                    && start == cursor
                    && value.as_ref() == raw
                    && raw.get(..4).is_some_and(|s| s.eq_ignore_ascii_case("<img")) =>
            {
                result.push(Run::html_picture(raw, start)?);
                cursor = end;
            }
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
                        target: None,
                        image: None,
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
            // Only the Mac editing view opts into projected images. Read
            // alternative text through the very same event consumer as the
            // document. Its last child gives the exact closing bracket
            // even for an escaped label or parentheses in the destination.
            Event::Start(Tag::Image {
                dest_url,
                title,
                link_type,
                ..
            }) if mac.is_some() && start == cursor && raw.starts_with("![") => {
                let body = start + 2;
                let mut tail = body;
                let alt = crate::markup::image_alt(&mut events.by_ref().map(|(event, r)| {
                    if r.end < end {
                        tail = tail.max(r.end);
                    }
                    event
                }));
                if !source.get(tail..end)?.starts_with(']') {
                    return None;
                }
                result.push(Run {
                    target: None,
                    tag: "image",
                    glyph: None,
                    image: Some(Box::new(Image {
                        address: if link_type == LinkType::Inline {
                            inline_address(raw, tail - start, &dest_url)
                        } else {
                            None
                        },
                        alt,
                        path: dest_url.into_string(),
                        title: title.into_string(),
                        size: None,
                    })),
                    start,
                    body,
                    tail,
                    end,
                });
                cursor = end;
            }
            Event::Start(tag) if start == cursor && stack.len() < 32 => {
                let link = match &tag {
                    Tag::Link {
                        dest_url, title, ..
                    } if mac.is_some() => target(dest_url, title),
                    _ => None,
                };
                let (name, width) = match tag {
                    Tag::Emphasis => ("em", 1),
                    Tag::Strong => ("strong", 2),
                    Tag::Strikethrough if raw.starts_with("~~") => ("del", 2),
                    Tag::Subscript if syntax.subscript && raw.starts_with('~') => ("sub", 1),
                    Tag::Link { .. } if raw.starts_with('[') => ("a", 1),
                    Tag::Link {
                        link_type: LinkType::Autolink | LinkType::Email,
                        ..
                    } if mac.is_some() && raw.starts_with('<') => ("a", 1),
                    _ => return None,
                };
                cursor = start + width;
                if cursor >= end || !source.is_char_boundary(cursor) {
                    return None;
                }
                stack.push(result.len());
                result.push(Run {
                    target: link,
                    image: None,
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
                    // The parser has already resolved the definition and
                    // consumed all children, including formatted labels.
                    // Never search for ']' inside a label or invent a URL.
                    let inline = close.starts_with("](") && close.ends_with(')');
                    let reference = mac.is_some()
                        && (close == "]" || close.starts_with("][") && close.ends_with(']'));
                    let auto = mac.is_some() && raw.starts_with('<') && close == ">";
                    if !inline && !reference && !auto {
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
                    target: None,
                    image: None,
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
                if width == 0 {
                    return None;
                }
                let inner = raw.get(width..raw.len().checked_sub(width)?)?;
                // A code body that begins with a literal backtick needs a
                // space on both sides. Only hide the exact pair removed by
                // the reader. All-space code and additional spaces are data.
                let edge = if inner == value.as_ref() {
                    width
                } else if mac.is_some()
                    && inner.strip_prefix(' ')?.strip_suffix(' ')? == value.as_ref()
                {
                    width + 1
                } else {
                    return None;
                };
                result.push(Run {
                    target: None,
                    image: None,
                    glyph: None,
                    tag: "code",
                    start,
                    body: start + edge,
                    tail: end - edge,
                    end,
                });
                cursor = end;
            }
            _ => return None,
        }
    }
    if !done
        || !stack.is_empty()
        || result.is_empty() && !aliases
        || !source[cursor..].trim().is_empty()
    {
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
    fn note_spans_follow_the_clicked_marker_not_identical_code_or_link_text() {
        let defs = Definitions::default();
        let text = "🌊 [^甲🌙] \x60[^甲🌙]\x60 **[^甲🌙]** [^leaf](#x) \\[^end] $x^2$";
        let rows = super::project(text, true, Syntax::default(), Some(&defs)).unwrap();
        let labels: Vec<_> = rows.iter().filter(|r| r.tag == "note").collect();
        assert_eq!(labels.len(), 2, "{rows:?}");
        let utf16: Vec<_> = text.encode_utf16().collect();
        for (r, pos) in labels
            .iter()
            .zip([text.find("[^甲").unwrap(), text.rfind("[^甲").unwrap()])
        {
            assert_eq!(r.start, text[..pos].encode_utf16().count());
            assert_eq!(
                (r.body, r.tail, r.end),
                (r.start + 2, r.start + 5, r.start + 6)
            );
            assert_eq!(String::from_utf16(&utf16[r.body..r.tail]).unwrap(), "甲🌙");
        }
        for tag in ["code", "strong", "a", "math"] {
            assert!(rows.iter().any(|r| r.tag == tag), "{tag} {rows:?}");
        }
        assert!(project("未写[^甲]", true, Syntax::default()).is_none());
        let cell = super::cell("前[^河]后", true, Syntax::default(), &[], &defs).unwrap();
        assert_eq!((cell[0].tag, cell[0].body, cell[0].tail), ("note", 3, 4));
    }

    #[test]
    fn note_drafts_are_local_to_the_writing_view() {
        use crate::markup::{render, render_with};
        use math_core::TaggingStrategy;
        let text = "A[^north] [^end](#y) \x60[^a]\x60\n\n[^other]: 余";
        let writing = render_with(
            text,
            true,
            TaggingStrategy::None,
            Syntax {
                writing_notes: true,
                ..Default::default()
            },
        );
        assert_eq!(writing[0].html.matches("footnote-ref").count(), 1);
        assert!(writing[0].html.contains("data-heading=\"y\""));
        assert!(!writing[0].literal_brackets);
        assert!(!render(text, true)[0].html.contains("footnote-ref"));
    }

    #[test]
    fn standalone_picture_ranges_exclude_padding_and_keep_lexical_units() {
        let defs = Definitions::default();
        let project_mac = |s: &str| super::project(s, true, Syntax::default(), Some(&defs));
        let tag = r#"<IMG alt='🌊 &amp; 湖' src="./🌊&amp;a.png" width="50%" />"#;
        for (source, token, label, url) in [
            (format!("  {tag}  "), tag, "🌊 &amp; 湖", "./🌊&amp;a.png"),
            (format!("🌙 {tag}"), tag, "🌊 &amp; 湖", "./🌊&amp;a.png"),
            (
                "![🌙](<湖 🌙.png> '湖 🌙.png')".into(),
                "![🌙](<湖 🌙.png> '湖 🌙.png')",
                "🌙",
                "湖 🌙.png",
            ),
        ] {
            let rows = project_mac(&source).unwrap();
            assert_eq!(rows.len(), 1);
            let r = &rows[0];
            let units: Vec<_> = source.encode_utf16().collect();
            let slice = |a: usize, b: usize| String::from_utf16(&units[a..b]).unwrap();
            assert_eq!(slice(r.start, r.end), token);
            assert_eq!(slice(r.body, r.tail), label);
            let [a, b] = r.image.as_ref().unwrap().address.unwrap();
            assert_eq!(slice(r.start + a, r.start + b), url);
        }
        for raw in [
            format!("    {tag}"),
            format!("<picture>{tag}</picture>"),
            format!("{tag}\n{tag}"),
            r#"<img src="a.png" onerror="x">"#.into(),
        ] {
            assert!(project_mac(&raw).is_none(), "{raw}");
        }
        assert!(project(tag, true, Syntax::default()).is_none());
    }

    #[test]
    fn cell_picture_addresses_exclude_the_label_brackets_and_title() {
        let defs = Definitions::default();
        for (text, expected) in [
            (r#"🌙|<br>![./a.png](  ./a.png "./a.png")"#, "./a.png"),
            (r#"![湖🌙](<photos/湖 🌙.png> 'Sea')"#, "photos/湖 🌙.png"),
            (r#"![pic](sea(2).png)"#, "sea(2).png"),
            (
                r#"<img alt="🌊" width="32" src="./a&amp;b.png" title="x">"#,
                "./a&amp;b.png",
            ),
            (r#"![empty]()"#, ""),
        ] {
            let runs = cell(text, true, Syntax::default(), &[], &defs).unwrap();
            let r = runs.iter().find(|r| r.image.is_some()).unwrap();
            let [a, b] = r.image.as_ref().unwrap().address.unwrap();
            let units: Vec<_> = text.encode_utf16().collect();
            assert_eq!(
                String::from_utf16(&units[r.start + a..r.start + b]).unwrap(),
                expected,
                "{text}"
            );
            if text.starts_with('🌙') {
                assert!(r.start + a > r.tail);
            }
        }
        assert_eq!(inline_address("![x][id]", 3, "id"), None);
        assert_eq!(inline_address("![x](sea.png)", 3, "sea"), None);
    }
    #[test]
    fn cell_spans_follow_breaks_and_keep_the_original_markers() {
        let defs = Definitions::default();
        let text = "### 🌙|**日<Br />出**<br>\x60<br>\x60";
        let runs = cell(text, true, Syntax::default(), &[], &defs).unwrap();
        let units: Vec<_> = text.encode_utf16().collect();
        let slice = |a, b| String::from_utf16(&units[a..b]).unwrap();
        assert_eq!(runs.len(), 4);
        assert_eq!(runs[0].tag, "strong");
        assert_eq!(slice(runs[0].body, runs[0].tail), "日<Br />出");
        assert_eq!(slice(runs[1].start, runs[1].end), "<Br />");
        assert_eq!(runs[2].glyph.as_deref(), Some("\n"));
        assert_eq!(runs[3].tag, "code");
        assert_eq!(slice(runs[3].body, runs[3].tail), "<br>");
        assert!(
            super::located("**日<br>出**", true, Syntax::default(), &[], Some(&defs)).is_none()
        );
        for raw in ["**a**\nb", "**a**<br data-x='y'>", "**a**\rb"] {
            assert!(cell(raw, true, Syntax::default(), &[], &defs).is_none());
        }
    }
    #[test]
    fn cell_math_and_text_share_decoded_positions() {
        let defs = Definitions::default();
        let raw = r"🌙<br>\(x_i\) **y**";
        let runs = cell(raw, true, Syntax::default(), &[[8, 11]], &defs).unwrap();
        assert_eq!((runs[1].tag, runs[1].body, runs[1].tail), ("math", 8, 11));
        assert_eq!(runs[2].tag, "strong");
        for bad in [[0, 1], [1, usize::MAX], [8, 12]] {
            assert!(cell(raw, true, Syntax::default(), &[bad], &defs).is_none());
        }
    }
    // Most callers (including raw views and table selection) continue
    // to use the conservative projection without image atoms.
    fn project(source: &str, inline: bool, syntax: Syntax) -> Option<Vec<Run>> {
        super::project(source, inline, syntax, None)
    }
    fn located(
        source: &str,
        inline: bool,
        syntax: Syntax,
        bodies: &[[usize; 2]],
    ) -> Option<Vec<Run>> {
        super::located(source, inline, syntax, bodies, None)
    }

    #[test]
    fn mac_inline_code_excludes_only_verified_padding_from_source_ranges() {
        let mac = Definitions::default();
        let s = "🌍 `` ` `` 和 `  🌊  ` 及 `   ` 和 ``x`y``";
        let units: Vec<_> = s.encode_utf16().collect();
        let runs = super::project(s, true, Syntax::default(), Some(&mac)).unwrap();
        let mut found = vec![];
        for r in runs {
            assert_eq!(r.tag, "code");
            assert_eq!(r.body - r.start, r.end - r.tail);
            found.push((
                r.body - r.start,
                String::from_utf16(&units[r.body..r.tail]).unwrap(),
            ));
        }
        assert_eq!(
            found,
            [(3, "`"), (2, " 🌊 "), (1, "   "), (2, "x`y")].map(|(n, s)| (n, s.to_owned()))
        );
        // Normalized Markdown line breaks have no direct body slice.
        assert!(super::project("`a\nb`", true, Syntax::default(), Some(&mac)).is_none());
        assert!(project(s, true, Syntax::default()).is_none());
    }

    #[test]
    fn mac_alias_only_prose_requires_a_complete_paragraph() {
        let syntax = Syntax {
            emoji: Some(true),
            ..Syntax::default()
        };
        let mac = Definitions::default();
        for text in ["雨 :smile: 天", ":woman_technologist::joy:", "甲\n:smile:"] {
            assert!(
                super::project(text, true, syntax, Some(&mac))
                    .unwrap()
                    .is_empty()
            );
            assert!(project(text, true, syntax).is_none());
            assert!(super::project(text, true, Syntax::default(), Some(&mac)).is_none());
        }
        for text in [
            "text",
            "    :smile:",
            "a\n\n:smile:",
            "## :smile:",
            ">\n> :smile:",
        ] {
            assert!(super::project(text, true, syntax, Some(&mac)).is_none());
        }
    }

    #[test]
    fn mac_entities_retain_lexical_ranges_inside_decorations_and_after_images() {
        let source = r"🌊 ![A &amp; B](a.png) ==A &amp; B &lt; C== **&#x1F30A;** &NotEqualTilde; &bogus; &amp;lt; $x$";
        let syntax = Syntax {
            highlight: true,
            ..Syntax::default()
        };
        let mac = Definitions::default();
        let runs = super::project(source, true, syntax, Some(&mac)).unwrap();
        let units: Vec<_> = source.encode_utf16().collect();
        let spelling = |r: &Run| String::from_utf16(&units[r.start..r.end]).unwrap();
        let pairs = runs
            .iter()
            .filter_map(|r| Some((spelling(r), r.glyph.as_deref()?)))
            .collect::<Vec<_>>();
        assert_eq!(
            pairs,
            [
                ("&amp;", "&"),
                ("&lt;", "<"),
                ("&#x1F30A;", "🌊"),
                ("&NotEqualTilde;", "≂\u{338}"),
                ("&amp;", "&")
            ]
            .map(|(a, b)| (a.to_owned(), b))
        );
        assert_eq!(
            runs.iter().map(|r| r.tag).collect::<Vec<_>>(),
            [
                "image",
                "mark",
                "punctuation",
                "punctuation",
                "strong",
                "punctuation",
                "punctuation",
                "punctuation",
                "math"
            ]
        );
        assert_eq!(spelling(&runs[1]), "==A &amp; B &lt; C==");
        assert!(super::project("x &#10; y **z**", false, syntax, Some(&mac)).is_none());
        assert!(super::project("&#x1F30A;", false, syntax, Some(&mac)).is_some());
        assert!(project("**岸** &amp;", false, syntax).is_none());
    }

    #[test]
    fn mac_escapes_keep_their_exact_spelling_beside_styled_text_and_math() {
        let source = r"🌊 \*潮\* \# \[湾\] \:smile: \\ **晨** \==A== $x$";
        let syntax = Syntax {
            highlight: true,
            ..Syntax::default()
        };
        let runs = super::project(source, true, syntax, Some(&Definitions::default())).unwrap();
        let units: Vec<_> = source.encode_utf16().collect();
        let glyphs = runs
            .iter()
            .filter_map(|r| {
                Some((
                    String::from_utf16(&units[r.start..r.end]).unwrap(),
                    r.glyph.as_deref()?,
                ))
            })
            .collect::<Vec<_>>();
        assert_eq!(
            glyphs,
            ["*", "*", "#", "[", "]", ":", "\\", "="].map(|g| (format!("\\{g}"), g))
        );
        assert_eq!(
            runs.iter()
                .filter(|r| r.glyph.is_none())
                .map(|r| r.tag)
                .collect::<Vec<_>>(),
            ["strong", "math"]
        );
        assert!(project(source, true, syntax).is_none());
        let literal = r"\z \大 ".to_owned() + "\x60\\#\x60 $\\alpha$ [\\*](a.md)";
        let runs = super::project(&literal, true, syntax, Some(&Definitions::default())).unwrap();
        assert_eq!(runs.iter().filter(|r| r.glyph.is_some()).count(), 1);
        assert_eq!(runs.last().unwrap().glyph.as_deref(), Some("*"));
    }

    #[test]
    fn mac_link_targets_use_the_reader_policy_and_keep_untrusted_labels_inert() {
        let text = "[节](#港) [文件][log] <https://bay.invalid> https://bay.invalid/x [跳过](javascript:bad) [旧](file:bad)";
        let refs = Definitions::from([("log".into(), ("docs/a.md".into(), "🌅".into()))]);
        let runs = super::project(text, false, Syntax::default(), Some(&refs)).unwrap();
        let targets: Vec<_> = runs
            .iter()
            .filter_map(|r| {
                r.target
                    .as_ref()
                    .map(|t| (t.kind, t.value.as_str(), t.tip.as_str()))
            })
            .collect();
        assert_eq!(runs.len(), 6);
        assert_eq!(
            targets,
            [
                ("heading", "港", "#港"),
                ("document", "docs/a.md", "🌅"),
                ("external", "https://bay.invalid", "https://bay.invalid"),
                ("external", "https://bay.invalid/x", "https://bay.invalid/x"),
            ]
        );
        assert!(
            project("[正文](a.md)", false, Syntax::default()).unwrap()[0]
                .target
                .is_none()
        );
    }

    #[test]
    fn mac_auto_links_match_reader_punctuation_and_keep_neighboring_formats() {
        let source = "🌊 ==甲== (https://bay.invalid/a(b))，<https://sun.invalid> <log@example.invalid> [https://bay.invalid](#bay) $x$ ==乙==";
        let syntax = Syntax {
            highlight: true,
            ..Default::default()
        };
        let refs = Definitions::new();
        let runs = super::project(source, true, syntax, Some(&refs)).unwrap();
        let units: Vec<_> = source.encode_utf16().collect();
        let part = |a, b| String::from_utf16(&units[a..b]).unwrap();
        let rows: Vec<_> = runs.iter().map(|r| (r.tag, part(r.body, r.tail))).collect();
        assert_eq!(
            rows,
            [
                ("mark", "甲"),
                ("a", "https://bay.invalid/a(b)"),
                ("a", "https://sun.invalid"),
                ("a", "log@example.invalid"),
                ("a", "https://bay.invalid"),
                ("math", "x"),
                ("mark", "乙")
            ]
            .map(|(tag, text)| (tag, text.to_owned()))
        );
        assert_eq!(part(runs[2].start, runs[2].end), "<https://sun.invalid>");
        assert_eq!(part(runs[1].start, runs[1].end), "https://bay.invalid/a(b)");
        assert!(super::project("https://bay.invalid", false, syntax, Some(&refs)).is_some());
        for literal in [
            "https://not@bay.invalid",
            "abchttps://bay.invalid",
            "file:///a",
        ] {
            assert!(super::project(literal, false, syntax, Some(&refs)).is_none());
        }
    }

    #[test]
    fn mac_reference_labels_keep_original_suffixes_and_nested_tex_offsets() {
        let refs = Definitions::from([("bay".into(), ("#潮汐".into(), "Shared".into()))]);
        let text = r"🌅 [**甲** $x$][BaY]Bay [Bay][] [bay] [丙][无] ![湾][bay]";
        let start = text[..text.find('x').unwrap()].encode_utf16().count();
        let runs = super::located(
            text,
            true,
            Syntax::default(),
            &[[start, start + 1]],
            Some(&refs),
        )
        .unwrap();
        let units: Vec<_> = text.encode_utf16().collect();
        let part = |a, b| String::from_utf16(&units[a..b]).unwrap();
        let parts: Vec<_> = runs
            .iter()
            .map(|r| (r.tag, part(r.body, r.tail), part(r.tail, r.end)))
            .collect();
        assert_eq!(
            parts,
            [
                ("a", "**甲** $x$", "][BaY]"),
                ("strong", "甲", "**"),
                ("math", "x", "$"),
                ("a", "Bay", "][]"),
                ("a", "bay", "]"),
                ("image", "湾", "][bay]"),
            ]
            .map(|(tag, body, suffix)| (tag, body.to_owned(), suffix.to_owned()))
        );
        assert!(
            super::project(
                "[湾][bay]",
                false,
                Syntax::default(),
                Some(&Definitions::new())
            )
            .is_none()
        );
        assert!(project("[湾][bay]", false, Syntax::default()).is_none());
    }

    #[test]
    fn leading_spaces_preserve_picture_and_equation_offsets_without_enabling_indented_code() {
        let refs = Definitions::default();
        for n in 0..=4 {
            let text = " ".repeat(n) + r#"$\frac{1}{2}$ 🌊 ![日出](dawn.png "Gauge 299") 正文 "#;
            let runs = super::project(&text, true, Syntax::default(), Some(&refs));
            if n == 4 {
                assert!(runs.is_none());
                continue;
            }
            let runs = runs.unwrap();
            assert_eq!(
                runs.iter().map(|r| r.tag).collect::<Vec<_>>(),
                ["math", "image"]
            );
            assert_eq!((runs[0].start, runs[0].body), (n, n + 1));
            let units: Vec<_> = text.encode_utf16().collect();
            assert_eq!(
                String::from_utf16(&units[runs[1].body..runs[1].tail]).unwrap(),
                "日出"
            );
        }
        for source in ["\t$x$", "\n$x$", "   # $x$", "   > $x$", "  - $x$"] {
            assert!(project(source, true, Syntax::default()).is_none());
        }
    }

    #[test]
    fn image_labels_and_urls_have_separate_utf16_ranges() {
        let refs = Definitions::from([("tide".into(), ("./湖.png".into(), "🌕".into()))]);
        let left = "🌊 **报告** ";
        let atom = r#"![图\] **一**](<./湖 (1).png> "湖岸")"#;
        let text = format!(r"{left}{atom} 甲 ![][tide] 乙");
        let items = super::project(&text, true, Syntax::default(), Some(&refs)).unwrap();
        assert_eq!(
            items.iter().map(|r| r.tag).collect::<Vec<_>>(),
            ["strong", "image", "image"]
        );
        let img = &items[1];
        let start = left.encode_utf16().count();
        assert_eq!(
            (img.start, img.body, img.end),
            (start, start + 2, start + atom.encode_utf16().count())
        );
        let units: Vec<_> = text.encode_utf16().collect();
        assert_eq!(
            String::from_utf16(&units[img.body..img.tail]).unwrap(),
            r"图\] **一**"
        );
        let data = img.image.as_ref().unwrap();
        assert_eq!(
            (data.path.as_str(), data.alt.as_str(), data.title.as_str()),
            ("./湖 (1).png", "图] 一", "湖岸")
        );
        let empty = &items[2];
        assert_eq!(empty.body, empty.tail);
        assert_eq!(empty.image.as_ref().unwrap().title, "🌕");
        assert_eq!(empty.image.as_ref().unwrap().path, "./湖.png");
        assert!(project(&text, true, Syntax::default()).is_none());
    }

    #[test]
    fn a_picture_does_not_create_math_or_code_offsets_inside_its_label() {
        let text = r"🪷 \(a^2\) ![$x$](./a.png) 随后 $y$";
        let y = text[..text.rfind('y').unwrap()].encode_utf16().count();
        let items = super::located(
            text,
            true,
            Syntax::default(),
            &[[5, 8], [y, y + 1]],
            Some(&Definitions::new()),
        )
        .unwrap();
        assert_eq!(
            items.iter().map(|r| r.tag).collect::<Vec<_>>(),
            ["math", "image", "math"]
        );
        assert_eq!(items[1].image.as_ref().unwrap().alt, "x");
        assert_eq!(items[2].body, y);
        for literal in [r"\![x](p)", r"![x](p", r"![x][missing]", "`![x](p)`"] {
            assert!(
                super::project(literal, true, Syntax::default(), Some(&Definitions::new()))
                    .unwrap_or_default()
                    .iter()
                    .all(|r| r.image.is_none()),
                "{literal}"
            );
        }
    }
    #[test]
    fn sized_tags_use_original_caption_units_and_the_reader_sizing_policy() {
        let text = r#"🫧 **岸** <IMG src='岸.png' width="50%" alt="🌙 &amp; 夕" style="zoom:75%;" /> 及 <img src="a.png">"#;
        let items =
            super::project(text, true, Syntax::default(), Some(&Definitions::new())).unwrap();
        let units: Vec<_> = text.encode_utf16().collect();
        let picture = &items[1];
        assert_eq!(
            String::from_utf16(&units[picture.body..picture.tail]).unwrap(),
            "🌙 &amp; 夕"
        );
        let img = picture.image.as_ref().unwrap();
        assert_eq!(img.alt, "🌙 & 夕");
        let size = serde_json::json!(img.size);
        assert_eq!(size["width"], "50%");
        assert_eq!(size["zoom"], 75);
        assert_eq!(
            (items[2].body, items[2].tail),
            (items[2].start + 4, items[2].start + 4)
        );
        for tag in [
            r#"<img src='a.png' width='101%'>"#,
            r#"<img src='a.png' extra='x'>"#,
            r#"<img src='a.png' style='color:red;'>"#,
        ] {
            let src = format!("原文 {tag} **字**");
            assert!(
                super::project(&src, true, Syntax::default(), Some(&Definitions::new())).is_none()
            );
        }
        assert!(project(text, true, Syntax::default()).is_none());
    }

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
    fn a_single_confirmed_empty_body_preserves_all_sibling_offsets() {
        for (atom, width) in [("$$", 1), (r"\(\)", 2)] {
            let prefix = "🌙 $x$ **";
            let text = format!(r"{prefix}{atom}** 和 \(z\)");
            let start = prefix.encode_utf16().count();
            let end = start + 2 * width;
            let z = text.encode_utf16().count() - 3;
            let at = start + width;
            let rows = located(
                &text,
                true,
                Syntax::default(),
                &[[4, 5], [at, at], [z, z + 1]],
            )
            .unwrap();
            assert_eq!(
                rows.iter()
                    .map(|r| (r.tag, r.start, r.body, r.tail, r.end))
                    .collect::<Vec<_>>(),
                [
                    ("math", 3, 4, 5, 6),
                    ("strong", start - 2, start, end, end + 2),
                    ("math", start, at, at, end),
                    ("math", z - 2, z, z + 1, z + 3)
                ]
            );
        }
        assert!(located("$$", true, Syntax::default(), &[[1, 1]]).is_some());
        assert!(located("$$", true, Syntax::default(), &[]).is_none());
        for (text, body) in [("a$$b", 1), ("a $ b", 3), ("x \x60$$\x60", 3)] {
            assert!(located(text, true, Syntax::default(), &[[body, body]]).is_none());
        }
        assert!(located("a $$ b $$", true, Syntax::default(), &[[3, 3], [8, 8]]).is_none());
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
