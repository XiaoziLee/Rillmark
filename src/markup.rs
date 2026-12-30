//! Render top-level Markdown blocks without giving the document control of the page.
mod alerts;
pub(crate) mod definition_paths;
mod document_ranges;
pub(crate) use document_ranges::document_ranges;
mod dollars;
pub(crate) use dollars::InlineInput;
mod emoji;
mod web;
pub(crate) use emoji::{locations as emoji_locations, suggestions as emoji_suggestions};
pub(crate) use web::visit_bare;
mod equations;
mod footnotes;
pub(crate) use footnotes::include_drafts;
mod image_ranges;
pub(crate) mod images;
pub(crate) use image_ranges::{displayed as displayed_images, image_ranges};
pub(crate) mod inline_html;
pub(crate) mod lists;
mod media;
pub(crate) mod parentheses;
use parentheses::{Delimiter, Parens};
mod reference_links;
pub(crate) use reference_links::Definitions;
mod static_html;
mod text_runs;
use equations::Equations;
pub(crate) use equations::{MathWindow, rebase_inline};
use math_core::{MathDisplay, TaggingStrategy};
use pulldown_cmark::{CodeBlockKind, Event, Options, Parser, Tag, TagEnd, html};
use serde::Serialize;
use std::borrow::Cow;
use std::ops::Range;
pub(crate) use text_runs::{cjk::project as cjk_formatting, text_runs};

#[derive(Debug, Serialize)]
pub struct Block {
    /// Half-open UTF-16 range, suitable for a browser selection or NSString.
    pub start: usize,
    pub end: usize,
    pub kind: String,
    pub html: String,
    #[serde(rename = "literalBrackets", skip_serializing_if = "std::ops::Not::not")]
    pub(crate) literal_brackets: bool,
}

pub(crate) fn kind(event: &Event<'_>) -> &'static str {
    match event {
        Event::Start(Tag::Heading { .. }) => "heading",
        Event::Start(Tag::List(_)) => "list",
        Event::Start(Tag::BlockQuote(_)) => "quote",
        Event::Start(Tag::Table(_)) => "table",
        Event::Start(Tag::CodeBlock(CodeBlockKind::Fenced(lang)))
            if lang.trim().eq_ignore_ascii_case("math") =>
        {
            "math"
        }
        Event::Start(Tag::CodeBlock(_)) => "code",
        Event::Start(Tag::FootnoteDefinition(_)) => "footnote",
        Event::Start(Tag::MetadataBlock(_)) => "metadata",
        Event::Start(Tag::HtmlBlock) => "html",
        Event::Rule => "rule",
        _ => "paragraph",
    }
}

fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

// Keep paths inert until the host resolves them using the active document's
// folder and resource policy. Nested formatting only contributes plain alt text.
pub(crate) fn image_alt<'a>(events: &mut impl Iterator<Item = Event<'a>>) -> String {
    let mut alt = String::new();
    let mut depth = 1;
    for event in events {
        match event {
            Event::Start(Tag::Image { .. }) => depth += 1,
            Event::End(TagEnd::Image) => {
                depth -= 1;
                if depth == 0 {
                    break;
                }
            }
            Event::Text(s)
            | Event::Code(s)
            | Event::InlineMath(s)
            | Event::DisplayMath(s)
            | Event::InlineHtml(s)
            | Event::Html(s) => alt.push_str(&s),
            Event::SoftBreak | Event::HardBreak => alt.push(' '),
            _ => {}
        }
    }
    alt
}

fn image<'a>(path: &str, title: &str, events: &mut impl Iterator<Item = Event<'a>>) -> Event<'a> {
    let alt = image_alt(events);
    let mut img = format!(
        r#"<img data-path="{}" alt="{}""#,
        escape(path),
        escape(&alt)
    );
    if !title.is_empty() {
        img.push_str(&format!(r#" title="{}""#, escape(title)));
    }
    img.push('>');
    Event::InlineHtml(img.into())
}

// Represent each standalone display equation as a thematic break of identical
// byte length. This keeps TeX out of Markdown (including its table/list rules)
// while preserving cross-block references. Render from the original TeX below.
fn isolate_math(text: &str, options: Options) -> (Cow<'_, str>, Option<usize>) {
    if !text.contains("$$") && !text.contains(r"\[") {
        return (Cow::Borrowed(text), None);
    }
    let mut literals = Parser::new_ext(text, options)
        .into_offset_iter()
        .filter_map(|(event, range)| match event {
            Event::Start(Tag::CodeBlock(_) | Tag::HtmlBlock | Tag::MetadataBlock(_))
            | Event::Code(_) => Some(range),
            _ => None,
        })
        .peekable();
    let mut out = String::new();
    let mut opening = None;
    let mut copied = 0;
    let mut offset = 0;
    for line in text.split_inclusive('\n') {
        let start = offset;
        offset += line.len();
        let raw = line.trim_end_matches(['\r', '\n']);
        let delimiter = raw.trim();
        let open = match opening {
            Some((open, close)) if delimiter == close => open,
            Some(_) => continue,
            None => {
                let closing = if delimiter.starts_with("$$") {
                    "$$"
                } else if delimiter.starts_with(r"\[") {
                    r"\]"
                } else {
                    continue;
                };
                let at = start + raw.len() - raw.trim_start().len();
                while literals.peek().is_some_and(|range| range.end <= at) {
                    literals.next();
                }
                if literals.peek().is_some_and(|range| range.contains(&at)) {
                    continue;
                }
                if delimiter.len() == 2 {
                    opening = Some((start, closing));
                    continue;
                }
                if delimiter.len() < 5 || !delimiter.ends_with(closing) {
                    continue;
                }
                start
            }
        };
        let end = start + raw.len();
        out.push_str(&text[copied..open]);
        out.extend(std::iter::repeat_n('*', end - open));
        copied = end;
        opening = None;
    }
    let masked = if copied == 0 {
        Cow::Borrowed(text)
    } else {
        out.push_str(&text[copied..]);
        Cow::Owned(out)
    };
    (masked, opening.map(|(start, _)| start))
}

#[derive(Default, Copy, Clone, serde::Deserialize)]
#[serde(default)]
pub struct Syntax {
    pub alerts: Option<bool>,
    pub emoji: Option<bool>,
    pub smart: bool,
    pub physics: bool,
    #[serde(rename = "mathBreaks")]
    pub math_breaks: bool,
    pub legacy: bool,
    pub superscript: bool,
    pub subscript: bool,
    pub highlight: bool,
    #[serde(rename = "foldBreaks")]
    pub fold_breaks: bool,
    #[serde(rename = "looseLists")]
    pub loose_lists: bool,
    /// A lazily rendered slice may not contain the definition of a reference.
    pub fragment: bool,
    /// During writing a reference can precede the first draft of its note.
    #[serde(rename = "writingNotes")]
    pub writing_notes: bool,
    /// A Mac Setext underline belongs to the physical line above it.
    #[serde(rename = "writingTitles")]
    pub writing_titles: bool,
}

// The reader and the active paragraph must agree on which delimiters
// disappear. Report the byte range of the body and each delimiter's width.
// Run only on plain-text events, never on code or link destinations.
pub(crate) fn visit_decorations(
    text: &str,
    syntax: Syntax,
    mut visit: impl FnMut(&'static str, std::ops::Range<usize>, usize),
) {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let marker = bytes[i];
        if marker == b'=' && syntax.highlight && text[i..].starts_with("==") {
            let open = i;
            i += 2;
            if bytes.get(i) == Some(&b'=') {
                while bytes.get(i) == Some(&b'=') {
                    i += 1
                }
                continue;
            }
            let Some(n) = text[i..].find("==") else {
                continue;
            };
            let content = &text[i..i + n];
            i += n + 2;
            if content.is_empty() || content.trim() != content || bytes.get(i) == Some(&b'=') {
                continue;
            }
            visit("mark", open + 2..i - 2, 2);
            continue;
        }
        let tag = match marker {
            b'^' if syntax.superscript => "sup",
            b'~' if syntax.subscript => "sub",
            _ => {
                i += 1;
                continue;
            }
        };
        let j = i + 1;
        i = j;
        while i < bytes.len() && bytes[i] != marker && !bytes[i].is_ascii_whitespace() {
            i += 1
        }
        if i == bytes.len() || bytes[i] != marker {
            continue;
        }
        let content = &text[j..i];
        i += 1;
        if content.is_empty() || content.contains(char::is_whitespace) {
            continue;
        }
        visit(tag, j..i - 1, 1);
    }
}

fn decorate(text: &str, syntax: Syntax) -> Option<String> {
    use std::fmt::Write;
    let mut start = 0;
    let mut result = String::new();
    visit_decorations(text, syntax, |tag, body, width| {
        result.push_str(&escape(&text[start..body.start - width]));
        start = body.end + width;
        write!(result, "<{tag}>{}</{tag}>", escape(&text[body])).unwrap();
    });
    if start == 0 {
        return None;
    }
    result.push_str(&escape(&text[start..]));
    Some(result)
}

// A separate, inert desktop-only hint. The native host revalidates the
// address and asks for confirmation before it touches the filesystem.
fn absolute_document(dest: &str) -> bool {
    if dest.len() > 4096 || dest.chars().any(char::is_control) {
        return false;
    }
    let raw = dest.split('#').next().unwrap_or("");
    let path = if raw
        .get(..8)
        .is_some_and(|s| s.eq_ignore_ascii_case("file:///"))
    {
        &raw[7..]
    } else {
        raw
    };
    let path = path.strip_prefix('/').unwrap_or(path);
    let drive = path.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        && path.get(1..3) == Some(":/");
    if !drive && path == raw {
        return false;
    }
    let tail = if drive { &path[3..] } else { path };
    document_link(tail)
        && tail
            .rsplit('/')
            .next()
            .is_some_and(|name| name.contains('.'))
        && !tail.split('/').any(|part| matches!(part, "." | ".."))
}

pub(crate) fn reference_target(dest: &str) -> bool {
    web::candidate(dest)
        || document_link(dest)
        || dest
            .strip_prefix('#')
            .is_some_and(|s| !s.trim().is_empty() && s.len() <= 4096)
}

// A potential folder-local document. This is an inert hint only: decoded
// path segments are checked against the selected catalog on a user click.
fn document_link(dest: &str) -> bool {
    let path = dest.split('#').next().unwrap_or("");
    if dest.len() > 4096
        || path.is_empty()
        || path.trim() != path
        || path.contains([':', '\\', '?'])
        || dest.chars().any(char::is_control)
        || path.starts_with('/')
        || path.ends_with('/')
    {
        return false;
    }
    let mut parts = path.split('/').peekable();
    while let Some(name) = parts.next() {
        if matches!(name, "." | "..") && parts.peek().is_some() {
            continue;
        }
        if name.is_empty() || name.starts_with('.') || name == "~" {
            return false;
        }
    }
    let name = path.rsplit('/').next().unwrap_or("");
    name.rsplit_once('.').is_none_or(|(_, ext)| {
        [
            "md", "markdown", "mdown", "mkd", "txt", "mdwn", "mkdn", "mkdown",
        ]
        .iter()
        .any(|kind| ext.eq_ignore_ascii_case(kind))
    })
}

/// Both Markdown and block HTML links use editor actions, never a live href.
pub(crate) fn link_target(dest: &str) -> Option<(&'static str, &str)> {
    let (kind, value) = if let Some(fragment) = dest.strip_prefix('#')
        && !fragment.is_empty()
        && fragment.len() <= 4096
        && !fragment.chars().any(char::is_control)
    {
        ("heading", fragment)
    } else if web::candidate(dest) {
        ("external", dest)
    } else if document_link(dest) || absolute_document(dest) {
        ("document", dest)
    } else {
        return None;
    };
    Some((kind, value))
}
fn link_open(dest: &str, title: &str) -> Option<String> {
    let (kind, value) = link_target(dest)?;
    let tip = if title.is_empty() { dest } else { title };
    Some(format!(
        r#"<a title="{}" data-{kind}="{}">"#,
        escape(tip),
        escape(value)
    ))
}

fn safe_html(
    events: &mut Vec<Event<'_>>,
    eq: &mut Equations,
    notes: &mut footnotes::Footnotes,
    brackets: &[usize],
    mut locations: Option<&mut equations::InlineLocations<'_>>,
    syntax: Syntax,
) -> String {
    let mut out = String::new();
    // Only markup generated here may bypass pulldown's text escaping.
    let tags = inline_html::paired(events);
    let count = events.len();
    let mut events = events.drain(..);
    let mut code = false;
    let mut linking = false;
    let safe = std::iter::from_fn(|| {
        let index = count - events.len();
        Some(match events.next()? {
            Event::Start(Tag::BlockQuote(Some(kind))) => Event::Html(alerts::open(kind).into()),
            e @ Event::Start(Tag::CodeBlock(_)) => {
                code = true;
                e
            }
            e @ Event::End(TagEnd::CodeBlock) => {
                code = false;
                e
            }
            Event::Text(mut text) if !code => {
                if syntax.emoji != Some(false)
                    && text.contains(':')
                    && let Some(projected) = emoji::expand(&text)
                {
                    text = projected.into();
                }
                if !linking && let Some(html) = web::bare(&text, syntax) {
                    Event::InlineHtml(html.into())
                } else if (syntax.superscript || syntax.subscript || syntax.highlight)
                    && let Some(html) = decorate(&text, syntax)
                {
                    Event::InlineHtml(html.into())
                } else {
                    Event::Text(text)
                }
            }
            Event::InlineMath(s) => {
                let slot = if brackets.binary_search(&index).is_ok() {
                    eq.slot(&s, MathDisplay::Inline, format!(r"\({}\)", escape(&s)))
                } else {
                    eq.inline(&s, MathDisplay::Inline)
                };
                let wrapper = locations
                    .as_mut()
                    .and_then(|map| map.wrap(index, slot, &mut eq.positions));
                Event::InlineHtml(wrapper.map_or_else(|| slot.into(), Into::into))
            }
            Event::DisplayMath(s) => Event::InlineHtml(eq.inline(&s, MathDisplay::Block).into()),
            Event::Start(Tag::HtmlBlock) if !code => {
                // Lists and quotations feed nested HTML blocks one physical
                // line at a time. Recognize full comments before escaping.
                let mut source = String::new();
                for line in events.by_ref() {
                    match line {
                        Event::Html(text) | Event::Text(text) => source.push_str(&text),
                        Event::End(TagEnd::HtmlBlock) => break,
                        _ => {}
                    }
                }
                let body = inline_html::comment(&source)
                    .or_else(|| static_html::render(&source))
                    .unwrap_or_else(|| escape(&source));
                Event::Html(body.into())
            }
            Event::InlineHtml(raw) if !code => {
                if let Some(&tag) = tags.get(index).filter(|tag| !tag.is_empty()) {
                    Event::InlineHtml(tag.into())
                } else if inline_html::line_break(&raw) {
                    Event::HardBreak
                } else if let Some(comment) = inline_html::comment(&raw) {
                    Event::InlineHtml(comment.into())
                } else if let Some(image) = images::render(&raw) {
                    Event::InlineHtml(image.into())
                } else {
                    Event::Text(raw)
                }
            }
            Event::Html(raw) if !code => match inline_html::comment(&raw) {
                Some(comment) => Event::Html(comment.into()),
                None => Event::Text(raw),
            },
            Event::Html(raw) | Event::InlineHtml(raw) => Event::Text(raw),
            Event::Start(Tag::Link {
                dest_url, title, ..
            }) => {
                linking = true;
                let link = link_open(&dest_url, &title).unwrap_or_else(|| {
                    let tip = if title.is_empty() { &dest_url } else { &title };
                    format!(r#"<a title="{}">"#, escape(tip))
                });
                Event::InlineHtml(link.into())
            }
            Event::End(TagEnd::Link) => {
                linking = false;
                Event::InlineHtml("</a>".into())
            }
            Event::Start(Tag::Image {
                dest_url, title, ..
            }) => image(&dest_url, &title, &mut events),
            Event::Start(Tag::FootnoteDefinition(label)) => {
                Event::Html(notes.definition(&label).into())
            }
            Event::End(TagEnd::FootnoteDefinition) => Event::Html("</aside>".into()),
            Event::FootnoteReference(label) => Event::InlineHtml(notes.reference(&label).into()),
            Event::Start(Tag::Subscript) | Event::End(TagEnd::Subscript) if !syntax.subscript => {
                Event::Text("~".into())
            }
            // Keep following text in its own DOM run for source offsets.
            Event::SoftBreak if syntax.fold_breaks => {
                Event::InlineHtml(r#"<span class="soft-break"> </span>"#.into())
            }
            Event::SoftBreak => Event::HardBreak,
            other => other,
        })
    });
    html::push_html(&mut out, safe);
    out
}

/// Advance through the document once. Counting from the beginning per block
/// would make a long document of short paragraphs quadratic.
#[derive(Default)]
struct Output {
    byte: usize,
    utf16: usize,
    blocks: Vec<Block>,
}

impl Output {
    fn push(
        &mut self,
        source: &str,
        range: Range<usize>,
        kind: &str,
        html: String,
        literal_brackets: bool,
    ) {
        let text = &source[range.clone()];
        let start = self.utf16 + source[self.byte..range.start].encode_utf16().count();
        let end = start + text.encode_utf16().count();
        self.blocks.push(Block {
            start,
            end,
            kind: kind.to_owned(),
            html,
            literal_brackets,
        });
        self.byte = range.end;
        self.utf16 = end;
    }

    // Reference definitions are consumed by the parser without emitting events.
    // Keep them visible and editable, without emitting blocks for blank lines.
    fn gap(&mut self, source: &str, until: usize) {
        let gap = &source[self.byte..until];
        let content = gap.trim();
        if !content.is_empty() {
            let start = until - gap.trim_start().len();
            self.push(
                source,
                start..start + content.len(),
                "reference",
                format!("<pre>{}</pre>", escape(content)),
                false,
            );
        }
    }
}

/// Use the same block grammar and byte-preserving math masking in commands
/// that locate their targets by the events emitted during rendering.
pub(crate) fn prepare(text: &str) -> (Cow<'_, str>, Options) {
    let (masked, options, _) = prepare_window(text);
    (masked, options)
}

/// The stream planner also needs an unmatched opening delimiter when the
/// next page may contain the remainder of a display equation.
pub(crate) fn prepare_window(text: &str) -> (Cow<'_, str>, Options, Option<usize>) {
    let options = Options::ENABLE_TABLES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_GFM
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS;
    let (masked, open) = isolate_math(text, options);
    (masked, options, open)
}

pub fn render(text: &str, inline: bool) -> Vec<Block> {
    render_tagged(text, inline, TaggingStrategy::None)
}
pub fn render_tagged(text: &str, inline: bool, tags: TaggingStrategy) -> Vec<Block> {
    render_with(text, inline, tags, Syntax::default())
}
pub fn render_with(text: &str, inline: bool, tags: TaggingStrategy, syntax: Syntax) -> Vec<Block> {
    render_with_references(text, inline, tags, syntax, &Definitions::default())
}
pub(crate) fn render_with_references(
    text: &str,
    inline: bool,
    tags: TaggingStrategy,
    syntax: Syntax,
    definitions: &Definitions,
) -> Vec<Block> {
    let mut equations = Equations::default();
    let mut blocks = parse_blocks(text, inline, &mut equations, syntax, definitions);
    equations.resolve(&mut blocks, tags, syntax.physics);
    blocks
}
fn parse_blocks(
    text: &str,
    inline: bool,
    equations: &mut Equations,
    syntax: Syntax,
    definitions: &Definitions,
) -> Vec<Block> {
    let (markdown, mut options) = prepare(text);
    equations.physics = syntax.physics;
    equations.math_breaks = syntax.math_breaks;
    if syntax.alerts == Some(false) {
        options.remove(Options::ENABLE_GFM);
    }
    options.set(Options::ENABLE_MATH, inline);
    options.set(Options::ENABLE_SMART_PUNCTUATION, syntax.smart);
    // Reserve a single tilde for optional subscript. With the GFM option
    // alone pulldown-cmark would display H~2~O as a deletion.
    options.insert(Options::ENABLE_SUBSCRIPT);
    let mut output = Output::default();
    let mut notes = footnotes::Footnotes::default();
    let mut events = Vec::new();
    let mut locations = equations
        .locate
        .then(|| equations::InlineLocations::new(text));
    let projection = if syntax.loose_lists {
        lists::project(&markdown, options)
    } else {
        lists::Projection::default()
    };
    let projected = projection.markdown(&markdown);
    let input = InlineInput::new(projected, options);
    let parser = include_drafts(
        projected,
        options,
        input.events(Some(definitions)),
        syntax.fragment || syntax.writing_notes,
    )
    .map(|(event, range)| (event, projection.range(range)));
    let mut parser = text_runs(text, parser, syntax);
    let mut pending_heading = None;
    while let Some((event, mut range)) = pending_heading.take().or_else(|| parser.next()) {
        if let Some(map) = &mut locations {
            map.next_block();
        }
        let mut block_kind = kind(&event);
        let title_line = if syntax.writing_titles && block_kind == "heading" {
            let raw = text[range.clone()].trim_end_matches(['\r', '\n', ' ', '\t']);
            raw.rsplit_once('\n')
                .and_then(|(lines, _)| lines.rfind('\n'))
                .map(|line| range.start + line + 1)
        } else {
            None
        };
        let mut depth = usize::from(matches!(event, Event::Start(_)));
        events.push(event);
        let mut opening = Parens::default();
        let mut brackets = Vec::new();
        let mut legacy = dollars::Legacy::default();
        let parens = inline && !matches!(block_kind, "code" | "math" | "metadata" | "html");
        let mut item_end = None;
        while depth > 0 {
            let Some((next, span)) = parser.next() else {
                break;
            };
            // Preserve the original byte offsets and parser events on
            // both sides. A break inside emphasis, a link, or an open
            // equation cannot be separated into independent blocks.
            if let Some(at) = title_line
                && depth == 1
                && !opening.pending()
                && matches!(next, Event::SoftBreak | Event::HardBreak)
                && span.start < at
                && at <= span.end
            {
                let title = std::mem::replace(&mut events[0], Event::Start(Tag::Paragraph));
                pending_heading = Some((title, at..range.end));
                range.end = at;
                block_kind = "paragraph";
                events.push(Event::End(TagEnd::Paragraph));
                break;
            }
            // With consecutive link definitions below a list, pulldown
            // extends the outer list past the final item. That hidden text
            // must stay in the reference block, outside list edits.
            if depth == 2 && block_kind == "list" && matches!(next, Event::End(TagEnd::Item)) {
                item_end = Some(span.end);
            }
            match next {
                Event::Start(_) => depth += 1,
                Event::End(_) => depth -= 1,
                _ => {}
            }
            if parens {
                match opening.observe(text, &next, &span, depth, events.len()) {
                    Some(Delimiter::Open) => legacy = dollars::Legacy::default(),
                    Some(Delimiter::Close { at, body }) => {
                        let tex = &text[body.clone()];
                        events.truncate(at);
                        if let Some(map) = &mut locations {
                            map.record(at, body);
                        }
                        brackets.push(at);
                        events.push(Event::InlineMath(tex.into()));
                        if span.end > span.start + 1 {
                            events.push(Event::Text(text[span.start + 1..span.end].into()));
                        }
                        continue;
                    }
                    None => {}
                }
            }
            if let Event::Text(value) = &next
                && syntax.emoji != Some(false)
                && value.starts_with(':')
                && span.start > 0
                && text.as_bytes()[span.start - 1] == b'\\'
                && text[..span.start]
                    .bytes()
                    .rev()
                    .take_while(|b| *b == b'\\')
                    .count()
                    % 2
                    == 1
            {
                // Markdown removes a backslash before a colon. Split it
                // off so later unescaped aliases in this run still work.
                events.push(Event::Text(":".into()));
                if value.len() > 1 {
                    events.push(Event::Text(value[1..].to_owned().into()));
                }
                continue;
            }
            if let Event::Text(value) = &next
                && span.start > 0
                && text.as_bytes()[span.start - 1] == b'\\'
                && value.starts_with(['^', '~', '='])
            {
                // An escaped opening marker stays literal. The HTML event
                // gets escaped to ordinary text by safe_html.
                events.push(Event::InlineHtml(value.clone()));
                continue;
            }
            if parens
                && syntax.legacy
                && !opening.pending()
                && legacy.consume(text, &span, &next, depth, &mut events, &mut locations)
            {
                continue;
            }
            if matches!(next, Event::InlineMath(_))
                && ((!syntax.legacy
                    && text
                        .as_bytes()
                        .get(span.end)
                        .is_some_and(u8::is_ascii_digit))
                    || span.end >= 2 && text.as_bytes()[span.end - 2] == b'\\')
            {
                events.push(Event::Text(text[span].into()));
            } else {
                if let Event::InlineMath(_) = next
                    && let Some(map) = &mut locations
                {
                    map.record(events.len(), span.start + 1..span.end - 1);
                }
                events.push(next);
            }
        }
        if let Some(end) = item_end
            && end < range.end
            && text[end..range.end].contains("]:")
        {
            range.end = end;
        }
        let gap = &text[output.byte..range.start];
        let indent = gap.rsplit(['\r', '\n']).next().unwrap_or_default();
        let start = if indent.trim_matches([' ', '\t']).is_empty() {
            range.start - indent.len()
        } else {
            range.start
        };
        output.gap(text, start);
        let raw = &text[start..range.end];
        // Exclude trailing blank lines, but retain significant trailing spaces.
        let last = raw.trim_end_matches(['\r', '\n', ' ', '\t']).len();
        let end = last + raw[last..].find(['\r', '\n']).unwrap_or(raw.len() - last);
        let source = &raw[..end];
        let literal_brackets =
            syntax.fragment && reference_links::literal_brackets(source, &events);
        let body = if block_kind == "math"
            || (block_kind == "rule"
                && (source.trim_start().starts_with("$$")
                    || source.trim_start().starts_with(r"\[")))
        {
            let tex = if block_kind == "math" {
                events
                    .iter()
                    .filter_map(|e| match e {
                        Event::Text(s) => Some(s.as_ref()),
                        _ => None,
                    })
                    .collect::<String>()
            } else {
                let s = source.trim();
                s[2..s.len() - 2].to_owned()
            };
            events.clear();
            block_kind = "math";
            equations
                .slot(
                    &tex,
                    MathDisplay::Block,
                    format!(r#"<pre class="math-error">{}</pre>"#, escape(source)),
                )
                .into()
        } else if matches!(block_kind, "html" | "paragraph")
            && let Some(player) = media::render(source)
        {
            events.clear();
            block_kind = "html";
            player
        } else if block_kind == "html"
            && let Some(comment) = inline_html::comment(source)
        {
            events.clear();
            comment
        } else if block_kind == "html" && inline_html::line_break(source.trim_ascii()) {
            events.clear();
            "<br>".into()
        } else if block_kind == "html"
            && let Some(image) = images::render(source)
        {
            events.clear();
            format!("<p>{image}</p>")
        } else if block_kind == "html"
            && let Some(content) = static_html::render(source)
        {
            events.clear();
            content
        } else if matches!(block_kind, "metadata" | "html") {
            events.clear();
            format!("<pre>{}</pre>", escape(source))
        } else {
            safe_html(
                &mut events,
                equations,
                &mut notes,
                &brackets,
                locations.as_mut(),
                syntax,
            )
        };
        output.push(text, start..start + end, block_kind, body, literal_brackets);
    }
    output.gap(text, text.len());
    notes.resolve(&mut output.blocks);
    output.blocks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_stop_before_adjacent_reference_definitions() {
        for list in [
            "- [x] [🌙][bay]  \n  - 乙",
            "3. 晨\n4. [🌙][bay]",
            "- [🌙][bay]  ",
        ] {
            for ending in ["\n", "\r\n"] {
                let list = list.replace('\n', ending);
                let defs = [
                    "[bay]: #海湾",
                    "[port]: ./port.md \"港口\"",
                    "[sun]: dawn.png",
                ]
                .join(ending);
                let text = [&list[..], &defs, "## 海湾"].join(&ending.repeat(2));
                let blocks = render(&text, true);
                let units: Vec<_> = text.encode_utf16().collect();
                let slice =
                    |i: usize| String::from_utf16(&units[blocks[i].start..blocks[i].end]).unwrap();
                assert_eq!(blocks.len(), 3);
                assert_eq!(blocks[0].kind, "list");
                assert!(blocks[0].html.contains("data-heading=\"海湾\""));
                assert_eq!(slice(0), list);
                assert_eq!(blocks[1].kind, "reference");
                assert_eq!(slice(1), defs);
                assert_eq!(slice(2), "## 海湾");
            }
        }
        let inside = "- [读][a]\n\n  [a]: one.md\n  [b]: two.md\n- 下一项";
        let list = render(inside, false);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].end, inside.encode_utf16().count());
    }

    #[test]
    fn mac_underlines_keep_preceding_prose_separate_with_original_offsets() {
        let syntax = Syntax {
            writing_titles: true,
            ..Syntax::default()
        };
        let parse = |s: &str| render_with(s, true, TaggingStrategy::None, syntax);
        for eol in ["\n", "\r\n"] {
            let before = ["🌙 evening", "First *path*"].join(eol);
            let title = ["**星空** $x^2$", "  -----  "].join(eol);
            let text = [&before[..], &title[..], "", "End"].join(eol);
            let blocks = parse(&text);
            assert_eq!(blocks.len(), 3, "{blocks:?}");
            assert_eq!(blocks[0].kind, "paragraph");
            assert_eq!(blocks[0].end, before.encode_utf16().count());
            assert!(blocks[0].html.contains("<em>path</em>"));
            assert_eq!(blocks[1].kind, "heading");
            assert_eq!(blocks[1].start, blocks[0].end + eol.len());
            assert_eq!(
                blocks[1].end - blocks[1].start,
                title.encode_utf16().count()
            );
            assert!(
                blocks[1]
                    .html
                    .starts_with("<h2><strong>星空</strong> <math")
            );
            assert_eq!(blocks[2].start, blocks[1].end + 2 * eol.len());
            assert_eq!(render(&text, true)[0].kind, "heading");
        }
        let first = parse("Early\n#tag\n=====");
        assert_eq!(first[1].html.trim(), "<h1>#tag</h1>");
        let together = parse("*A\nB*\n---");
        assert_eq!(together.len(), 1);
        assert!(together[0].html.contains("<em>A<br />\nB</em>"));
        for s in [
            "~~~\ntext\ntitle\n----\n~~~",
            "> Text\n> Title\n> ---",
            "one\ntwo\n\n---",
        ] {
            assert!(!parse(s).iter().any(|b| b.kind == "heading"));
        }
    }

    #[test]
    fn folding_soft_breaks_keeps_hard_breaks_code_and_utf16_bounds() {
        let source = "前😀\n后  \n下一行<br/>换行\n\n~~~\na  b\nc\n~~~";
        let plain = render(source, false);
        let folded = render_with(
            source,
            false,
            TaggingStrategy::None,
            Syntax {
                fold_breaks: true,
                ..Syntax::default()
            },
        );
        assert_eq!(plain[0].html.matches("<br").count(), 3);
        assert_eq!(folded[0].html.matches("<br").count(), 2);
        assert!(
            folded[0]
                .html
                .contains(r#"前😀<span class="soft-break"> </span>后"#)
        );
        assert_eq!(folded[1].html, plain[1].html);
        assert_eq!(folded[0].end, plain[0].end);
        assert_eq!(folded[1].start, plain[1].start);
    }

    #[test]
    fn smart_text_is_a_projection_excluding_code_math_and_front_matter() {
        let opts = Syntax {
            smart: true,
            ..Syntax::default()
        };
        let text = "---\nname: \"a--b...\"\n---\n\n\"Tea\" -- don't... 🫖 \u{60}a--b...\u{60} $a--b$\n\n~~~js\n\"a--b\"\n~~~";
        let result = render_with(text, true, TaggingStrategy::None, opts);
        let joined = result.iter().map(|b| b.html.as_str()).collect::<String>();
        assert!(joined.contains("“Tea” – don’t…"), "{joined}");
        assert!(joined.contains("<code>a--b...</code>"), "{joined}");
        assert!(joined.contains("a--b..."));
        assert_eq!(joined.matches('–').count(), 1);
        assert_eq!(result.last().unwrap().end, text.encode_utf16().count());
        assert!(!render(text, true).iter().any(|b| b.html.contains("don’t")));
    }
    #[test]
    fn highlights_preserve_spaces_inside_but_never_execute_html_or_markup_in_code() {
        let s = "甲 ==重点 🪐== 乙 ==二== `==code==` \\==literal==";
        let options = Syntax {
            highlight: true,
            ..Syntax::default()
        };
        let on = render_with(s, false, TaggingStrategy::None, options);
        assert_eq!(on[0].html.matches("<mark>").count(), 2, "{}", on[0].html);
        assert!(on[0].html.contains("<mark>重点 🪐</mark>"));
        assert!(!render(s, false)[0].html.contains("<mark>"));
        assert_eq!(
            decorate("==<img onerror=test>==", options).unwrap(),
            "<mark>&lt;img onerror=test&gt;</mark>"
        );
        assert!(decorate("== x == ===y===", options).is_none());
    }
    #[test]
    fn scripts_toggle_independently_and_keep_double_tildes_and_tex() {
        let s = "H~2~O x^2^ ~~删除~~ `a^b^` $x^2$";
        let off = render(s, true);
        assert!(off[0].html.contains("H~2~O x^2^ <del>删除</del>"));
        let on = render_with(
            s,
            true,
            TaggingStrategy::None,
            Syntax {
                superscript: true,
                subscript: true,
                ..Syntax::default()
            },
        );
        assert!(
            on[0]
                .html
                .contains("H<sub>2</sub>O x<sup>2</sup> <del>删除</del> <code>a^b^</code>"),
            "{}",
            on[0].html
        );
        assert!(on[0].html.contains("<msup>"));
        assert_eq!((on[0].start, on[0].end), (0, s.encode_utf16().count()));
    }
    #[test]
    fn display_math_is_separate_even_without_blank_line_padding() {
        let md = "🧪前\r\n$$\r\n\\frac{1}{2}\r\n\r\n + \\sqrt{x}\r\n$$\r\n后";
        let blocks = render(md, false);
        assert_eq!(
            blocks.iter().map(|b| b.kind.as_str()).collect::<Vec<_>>(),
            ["paragraph", "math", "paragraph"]
        );
        let math = &blocks[1];
        assert_eq!(math.start, 5);
        assert_eq!(math.end, md.encode_utf16().count() - 3);
        assert!(math.html.contains("<mfrac>"), "{}", math.html);
        assert!(math.html.contains("<msqrt>"));
        assert!(math.html.contains(r#"display="block""#));
    }

    #[test]
    fn bracket_math_keeps_source_offsets_and_rejects_mismatched_fences() {
        let md = "前🪐\n\\[\n\\frac{a}{b}\n\\]\n后\n\\[x^2\\]";
        let b = render(md, false);
        assert_eq!(
            b.iter().map(|b| b.kind.as_str()).collect::<Vec<_>>(),
            ["paragraph", "math", "paragraph", "math"]
        );
        assert_eq!(b[1].start, 4);
        assert_eq!(b[3].end, md.encode_utf16().count());
        assert!(b[1].html.contains("<mfrac>"));
        assert!(b[3].html.contains("<msup>"));
        for text in [
            "\\[\nx\n$$",
            "$$\nx\n\\]",
            "~~~\n\\[x\\]\n~~~",
            r"\\[x\]",
            r"\[incomplete",
        ] {
            assert!(
                render(text, true).iter().all(|b| b.kind != "math"),
                "{text}"
            );
        }
    }

    #[test]
    fn single_line_and_fenced_math_preserve_alignment() {
        let md = "$$a^2$$\n\n~~~math\n\\begin{matrix}a & b \\\\\nc & d\\end{matrix}\n~~~";
        let blocks = render(md, false);
        assert_eq!(blocks.len(), 2);
        assert!(blocks.iter().all(|b| b.kind == "math"));
        assert!(blocks[0].html.contains("<msup>"));
        assert_eq!(
            blocks[1].html.matches("<mtr").count(),
            2,
            "{}",
            blocks[1].html
        );
    }

    #[test]
    fn opt_in_parentheses_respect_table_cells_code_escapes_and_source_offsets() {
        let source = "🪐 **\\(x^2\\)** 与 \\(\\frac{1}{2}\\) 结果\n\n|公式|注|\n|---|---|\n|\\(y_2\\)|例|\n\n~~~txt\n\\(x\\)\n~~~";
        let b = render(source, true);
        assert!(b[0].html.contains("<strong><math"));
        assert!(
            b[0].html.contains("<msup>")
                && b[0].html.contains("<mfrac>")
                && b[0].html.contains(" 结果")
        );
        assert!(b[1].html.contains("<msub>"));
        assert!(b[2].html.contains(r"\(x\)") && !b[2].html.contains("<math"));
        assert_eq!(b[2].end, source.encode_utf16().count());
        assert!(
            render(source, false)
                .iter()
                .all(|b| !b.html.contains("<math"))
        );
        for s in [
            r"\\(x\)",
            r"before \(x",
            "a \\(x\ny\\)",
            "|a|b|\n|---|---|\n|\\(x|y\\)|",
        ] {
            assert!(
                render(s, true).iter().all(|b| !b.html.contains("<math")),
                "{s}"
            );
        }
        assert!(render(r"\(\frac{\)", true)[0].html.contains(r"\(\frac{\)"));
    }

    #[test]
    fn inline_math_is_opt_in_and_respects_currency() {
        let md = "面积 $x^2$，$ x $ 及 $x$2";
        assert!(render(md, false)[0].html.contains(md));
        let html = &render(md, true)[0].html;
        assert!(html.contains("<msup>"), "{html}");
        assert!(html.contains("$ x $ 及 $x$2"));
        assert!(!html.contains("display="));
    }

    #[test]
    fn code_and_metadata_never_become_display_math() {
        let md = "---\nformula: |\n  $$\n  x\n  $$\n---\n\n~~~txt\n$$\nx\n$$\n~~~\n\n$$\ny\n$$";
        let blocks = render(md, true);
        assert_eq!(blocks.len(), 3);
        assert_eq!(blocks[0].kind, "metadata");
        assert_eq!(blocks[1].kind, "code");
        assert!(blocks[1].html.contains("$$\nx\n$$"));
        assert_eq!(blocks[2].kind, "math");
    }

    #[test]
    fn malformed_and_linked_tex_fall_back_to_noninteractive_source() {
        let source = "$$\n\\frac{a}{\n<img>\n$$\n\n$\\href{https://example.org}{go}$";
        let blocks = render(source, true);
        assert!(blocks[0].html.contains("math-error"));
        assert!(blocks[0].html.contains("\\frac{a}{\n&lt;img&gt;"));
        assert!(!blocks[1].html.contains("href="));
        assert!(blocks[1].html.contains("go"));
    }

    #[test]
    fn local_images_are_inert_and_retain_title_and_path() {
        let source = r#"![示意图](./missing.png "图一")"#;
        let blocks = render(source, false);
        assert_eq!(
            blocks[0].html.trim(),
            r#"<p><img data-path="./missing.png" alt="示意图" title="图一"></p>"#
        );
        assert_eq!(blocks[0].end, source.encode_utf16().count());
    }

    #[test]
    fn image_attributes_are_escaped_and_alt_text_is_flat() {
        let source = r#"![**原** "文" ![图](other)](<./例 图&amp;&quot;.jpg> "a&quot;b") and ![x](https://example.org/a)"#;
        let html = &render(source, false)[0].html;
        assert_eq!(html.matches("<img ").count(), 2, "{html}");
        assert!(
            html.contains(
                r#"data-path="./例 图&amp;&quot;.jpg" alt="原 &quot;文&quot; 图" title="a&quot;b""#
            ),
            "{html}"
        );
        assert!(!html.contains("src="));
        assert!(!html.contains("other"));
    }

    #[test]
    fn top_level_ranges_are_utf16_and_skip_only_blank_lines() {
        let md = "\r\n# 🦀标题\r\n\r\n  甲 **B**  \r\n  \r\n---\r\n";
        let blocks = render(md, false);
        let units: Vec<_> = md.encode_utf16().collect();
        let actual: Vec<_> = blocks
            .iter()
            .map(|b| {
                (
                    b.kind.as_str(),
                    String::from_utf16(&units[b.start..b.end]).unwrap(),
                )
            })
            .collect();
        assert_eq!(
            actual,
            [
                ("heading", "# 🦀标题".into()),
                ("paragraph", "  甲 **B**  ".into()),
                ("rule", "---".into())
            ]
        );
        assert_eq!((blocks[0].start, blocks[0].end), (2, 8));
        assert!(blocks[1].html.contains("<strong>B</strong>"));
        assert!(render(" \n\n\t\r\n", false).is_empty());
    }

    #[test]
    fn gfm_tables_tasks_quotes_and_code_stay_in_their_parents() {
        let md = "- [x] done\n- [ ] next\n  - ~~sub~~\n\n> [!NOTE]\n> hello\n\n|甲|乙|\n|:-|-:|\n|3|4|\n\n~~~rs\n<x>\n~~~";
        let blocks = render(md, false);
        assert_eq!(
            blocks.iter().map(|b| b.kind.as_str()).collect::<Vec<_>>(),
            ["list", "quote", "table", "code"]
        );
        assert_eq!(blocks[0].html.matches("checkbox").count(), 2);
        assert_eq!(blocks[0].html.matches("checked").count(), 1);
        assert!(blocks[0].html.contains("<del>sub</del>"));
        assert!(blocks[1].html.contains("markdown-alert-note"));
        assert!(blocks[2].html.contains("text-align: right"));
        assert!(blocks[3].html.contains("language-rs"));
        assert!(blocks[3].html.contains("&lt;x&gt;"));
    }

    #[test]
    fn relative_documents_preserve_custom_titles_and_inert_destinations() {
        let source = "[资料](../说明/笔记%20一.MD#标题 \"文档\") [短名](<资料/一 章>) [引文][a]\n\n[a]: ./a.markdown";
        let html = &render(source, false)[0].html;
        assert!(
            html.contains(r#"title="文档" data-document="../说明/笔记%20一.MD#标题""#),
            "{html}"
        );
        assert!(html.contains(r#"data-document="资料/一 章""#));
        assert!(html.contains(r#"data-document="./a.markdown""#));
        assert!(!html.contains("href="));
        for bad in [
            "",
            "#标题",
            "/tmp/外部.md",
            "//host/file",
            "file:///tmp/a.md",
            "A:\\doc.md",
            "https://example.org/a.md",
            "javascript:alert",
            "mailto:m@example.org",
            "image.jpg",
            ".hidden/a.md",
            "a//b.md",
            "文档.md?x=1",
            ".",
            "..",
        ] {
            assert!(!document_link(bad), "{bad}");
        }
    }

    #[test]
    fn absolute_document_hints_are_inert_and_omit_hosted_urls() {
        for good in [
            "/tmp/稿.md#第一",
            "file:///C:/Docs/一%20二.md#章",
            "D:/notes/二.MD",
            "file:///tmp/标题.txt",
        ] {
            assert!(absolute_document(good), "{good}");
            let text = format!("[文稿]({good})");
            let html = &render(&text, false)[0].html;
            assert!(
                html.contains("data-document=") && !html.contains("href="),
                "{html}"
            );
        }
        for bad in [
            "/xx/../secret.md",
            "file://other/a.md",
            "file:////remote/one.txt",
            "C://other/one.md",
            "//host/x.md",
            "/a.png",
            "/tmp/noext",
            "file:///abc.md?x",
            "/tmp/.a/x.md",
            "./x.md",
            "mailto:one.md",
        ] {
            assert!(!absolute_document(bad), "{bad}");
        }
    }

    #[test]
    fn only_document_fragments_are_heading_targets() {
        let source = "[跳🙂](#标题-2 \"定位\") [其他](../x.md#title) [外部](https://example.org/#remote) [空](#) [代码](javascript:evil)";
        let blocks = render(source, false);
        let html = &blocks[0].html;
        assert_eq!(html.matches("data-heading=").count(), 1);
        assert!(
            html.contains(r#"<a title="定位" data-heading="标题-2">跳🙂</a>"#),
            "{html}"
        );
        assert!(!html.contains("href="));
        assert_eq!(blocks[0].end, source.encode_utf16().count());
        let escaped = render(r#"[a](#a&quot;&amp;b)"#, false);
        assert!(escaped[0].html.contains(r#"data-heading="a&quot;&amp;b""#));
    }

    #[test]
    fn untrusted_html_and_links_do_not_control_navigation() {
        let md = r#"<script>alert(1)</script>

甲 <img src="external"> 乙 [go](javascript:evil) [site](https://a.example "a &quot;b&quot;")

> <iframe src='external'></iframe>"#;
        let all = render(md, false)
            .into_iter()
            .map(|b| b.html)
            .collect::<String>();
        for forbidden in ["<script", "<img", "<iframe", "href="] {
            assert!(!all.contains(forbidden), "{all}");
        }
        assert!(all.contains("&lt;script&gt;"));
        assert!(all.contains("a &quot;b&quot;"));
    }

    #[test]
    fn retain_front_matter_and_reference_sources() {
        let md = "---\ntitle: <test>\n---\n\n[name][id] and [^1]\n\n[id]: https://example.org\n\n[^1]: note";
        let blocks = render(md, false);
        assert_eq!(
            blocks.iter().map(|b| b.kind.as_str()).collect::<Vec<_>>(),
            ["metadata", "paragraph", "reference", "footnote"]
        );
        assert!(blocks[0].html.contains("&lt;test&gt;"));
        assert!(blocks[1].html.contains("<sup>1</sup>"));
        assert!(blocks[2].html.contains("[id]:"));
        assert!(blocks[3].html.contains("note"));
    }
}
