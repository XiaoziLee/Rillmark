//! Expand AMS environments that have a close equivalent in math-core.
//! The original spelling and offsets stay available to the editor.
use std::ops::Range;
mod boxes;
pub(super) mod derivatives;
mod intertext;
pub(super) mod mathop;
mod rows;
pub(super) mod text;

#[derive(Debug)]
struct Rename {
    original: Range<usize>,
    replacement: &'static str,
}

pub(super) struct Source {
    text: String,
    edits: Vec<Rename>,
    // One entry per alignment grid, in document order. The outer equation
    // number, cases and matrix tables never count as alignment grids.
    pairs: Vec<Option<&'static str>>,
    grids: Vec<Grid>,
    prose: Vec<intertext::Line>,
    boxes: bool,
}

#[derive(Default)]
struct Grid {
    alignment: Option<&'static str>,
    aligned: bool,
    gathered: bool,
    compact: bool,
    gaps: Vec<Option<f32>>,
}

impl Grid {
    fn changed(&self) -> bool {
        self.alignment.is_some() || self.gaps.iter().any(Option::is_some)
    }
}

// Convert finite nonnegative TeX lengths to em. Never pass arbitrary
// source into a MathML style attribute, even on malformed input.
fn row_gap(s: &str) -> Option<f32> {
    let s = s.trim();
    let split = s.find(|c: char| !c.is_ascii_digit() && c != '.')?;
    let value = s[..split].parse::<f32>().ok()?
        * match s[split..].trim() {
            "pt" => 0.1,
            "em" => 1.0,
            "ex" => 0.43056,
            "mm" => 0.28453,
            "cm" => 2.8453,
            _ => return None,
        };
    (0.0..=8.0).contains(&value).then_some(value)
}

fn matrix(name: &str) -> Option<&'static str> {
    [
        "matrix", "pmatrix", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix",
    ]
    .into_iter()
    .find(|x| *x == name)
}

impl Source {
    pub(super) fn has_layout(&self) -> bool {
        self.boxes
            || !self.prose.is_empty()
            || self.pairs.iter().any(Option::is_some)
            || self.grids.iter().any(Grid::changed)
    }

    fn mark_grids(&self, html: String) -> String {
        if !self.grids.iter().any(Grid::changed) {
            return html;
        }
        let mut grids = self.grids.iter().peekable();
        let mut stack = Vec::new();
        let mut out = String::new();
        let mut start = 0;
        for (index, _) in html.match_indices('<') {
            let rest = &html[index..];
            if rest.starts_with("</mtable>") {
                stack.pop();
                continue;
            }
            if rest.starts_with("<mtr>") {
                if let Some(Some(rows)) = stack.last_mut()
                    && let Some(&Some(gap)) = Iterator::next(rows)
                {
                    let at = index + "<mtr".len();
                    out.push_str(&html[start..at]);
                    out.push_str(&format!(r#" style="--rm-skip:{gap:.5}em""#));
                    start = at;
                }
                continue;
            }
            if !rest.starts_with("<mtable ") {
                continue;
            }
            let Some((attrs, body)) = rest.split_once('>') else {
                break;
            };
            let aligned = body.strip_prefix("<mtr>").is_some_and(|row| {
                row.strip_prefix(r#"<mtd style="width: 50%"></mtd>"#)
                    .unwrap_or(row)
                    .starts_with(
                        r#"<mtd style="text-align: right;justify-items: end;padding-right: 0;"#,
                    )
            });
            let gathered = attrs.contains(r#"displaystyle="true" scriptlevel="0""#)
                && !attrs.contains("width: 100%")
                && body.starts_with("<mtr><mtd>");
            let compact = attrs.contains(r#"displaystyle="false" scriptlevel="1""#)
                && body.starts_with(r#"<mtr><mtd style="padding: 0.1em "#);
            let grid = if grids.peek().is_some_and(|g| {
                g.aligned == aligned && g.gathered == gathered && g.compact == compact
            }) && (aligned
                || gathered
                || compact
                || attrs.contains(r#"displaystyle="false" scriptlevel="0""#))
            {
                grids.next()
            } else {
                None
            };
            stack.push(grid.map(|g| g.gaps.iter()));
            if let Some(align) = grid.and_then(|g| g.alignment) {
                let at = index + "<mtable".len();
                out.push_str(&html[start..at]);
                out.push_str(" data-columns=\"");
                out.push_str(align);
                out.push('"');
                start = at;
            }
        }
        if start == 0 {
            return html;
        }
        out.push_str(&html[start..]);
        out
    }

    // layout::two_row_matrix_fence has already checked both delimiters
    // and every simple cell. Only these two operators may be resized.
    pub(super) fn size_matrix_fences(source: Option<&Self>, html: String) -> String {
        if !html.starts_with(r#"<math display="block"><mrow class="rm-matrix-fence"#) {
            if !source.is_some_and(|s| s.grids.iter().any(Grid::changed))
                && let Some(measured) = super::layout::measured_matrix(&html)
                    .or_else(|| super::layout::cases::measure(&html))
            {
                return measured;
            }
            return html;
        }
        let gap = match source.map(|src| src.grids.as_slice()) {
            None | Some([]) => 0.,
            Some([grid]) => match grid.gaps.as_slice() {
                [None, skip] => skip.unwrap_or(0.),
                _ => return html,
            },
            _ => return html,
        };
        // TeX asks for 90.1% of the combined row stack and the extra skip.
        // Target the interior of the chosen glyph range. At the exact
        // 2.4em boundary a rounded parenthesis can jump up one size.
        let requested = (2.4 + gap) * 0.901;
        let tag = if requested <= 2.4 {
            r#"<mo class="rm-skip-small" minsize="2.3em" maxsize="2.3em">"#
        } else if requested <= 3.0 {
            r#"<mo class="rm-skip-medium" minsize="2.92em" maxsize="2.92em">"#
        } else if gap <= 1.2 {
            r#"<mo class="rm-skip-large" minsize="3.6em" maxsize="3.6em">"#
        } else {
            return html;
        };
        // A TeX strut gives every cell one shared baseline. A fixed CSS
        // height expands WebKit rows with mixed ascenders, while centering
        // each glyph independently puts a and b on different baselines.
        let html = html.replacen("<mo>", tag, 2);
        let Some((matrix, tail)) = html.split_once("</mtable>") else {
            return html;
        };
        let mut marked = matrix.replace(
            "<mtd>",
            r#"<mtd><mspace width="0" height=".84em" depth=".36em"></mspace>"#,
        );
        marked.push_str("</mtable>");
        marked.push_str(tail);
        marked
    }

    // Alignat relies on explicit glue between pairs. Preserve default align
    // spacing in neighboring or enclosing environments. The first cell's
    // fixed style is the signature emitted for an alignment by math-core.
    pub(super) fn mark_pairs(&self, html: String) -> String {
        let html = if self.boxes {
            boxes::position(html)
        } else {
            html
        };
        let html = intertext::place(self.mark_grids(html), &self.prose);
        if self.pairs.iter().all(Option::is_none) {
            return html;
        }
        let mut grids = self.pairs.iter();
        let mut result = String::with_capacity(html.len() + 24);
        let mut start = 0;
        for (index, _) in html.match_indices("<mtable ") {
            let Some((_, body)) = html[index..].split_once('>') else {
                break;
            };
            let Some(row) = body.strip_prefix("<mtr>") else {
                continue;
            };
            let first = row
                .strip_prefix(r#"<mtd style="width: 50%"></mtd>"#)
                .unwrap_or(row);
            if !first.starts_with(
                r#"<mtd style="text-align: right;justify-items: end;padding-right: 0;"#,
            ) {
                continue;
            }
            if let Some(Some(class)) = grids.next() {
                let cut = index + "<mtable".len();
                result.push_str(&html[start..cut]);
                result.push_str(class);
                start = cut;
            }
        }
        result.push_str(&html[start..]);
        result
    }

    pub(super) fn span(&self, range: Range<usize>) -> Option<(&str, Range<usize>)> {
        let source_position = |mut at: usize| {
            for edit in &self.edits {
                if at < edit.original.start
                    || (at == edit.original.start && !edit.replacement.is_empty())
                {
                    break;
                }
                if at < edit.original.start + edit.replacement.len() {
                    return None;
                }
                at = at - edit.replacement.len() + edit.original.len();
            }
            Some(at)
        };
        Some((
            &self.text,
            source_position(range.start)?..source_position(range.end)?,
        ))
    }
}

// A split has at most one alignment point per row and a single equation
// number. Use an inner aligned grid, keeping the enclosing display's label.
struct Row<'a> {
    close: Option<(usize, &'static str)>,
    grid: Option<usize>,
    name: &'a str,
    columns: usize,
    used: usize,
    index: usize,
    ended_at: Option<usize>,
}

// Lower a top-level operator declaration to a document-local math-core
// command. Retain the spelling and byte ranges of the name and operator
// text. Accept literal operator names and simple TeX spacing only.
fn operator<'a>(text: &str, rest: &'a str, edits: &mut Vec<Rename>) -> Option<&'a str> {
    let start = text.len() - rest.len() - r"\DeclareMathOperator".len();
    let starred = rest.starts_with('*');
    let args = rest[usize::from(starred)..].trim_start();
    let (name, second) = args.strip_prefix('{')?.split_once('}')?;
    let command = name.trim().strip_prefix('\\')?;
    if command.is_empty() || !command.bytes().all(|ch| ch.is_ascii_alphabetic()) {
        return None;
    }
    let (label, tail) = second.trim_start().strip_prefix('{')?.split_once('}')?;
    let mut chars = label.chars();
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            if !matches!(chars.next(), Some(',' | ':' | ';' | '!' | ' ')) {
                return None;
            }
        } else if !ch.is_alphanumeric()
            && !matches!(ch, ' ' | '-' | '+' | '.' | '/' | '_' | ':' | '*')
        {
            return None;
        }
    }
    if label.trim().is_empty() {
        return None;
    }
    // The converter has argmin and argmax built in. Avoid redefining the
    // same named operator on the common AMS declaration of those macros.
    let builtin = starred
        && matches!(command, "argmin" | "argmax")
        && label.replace(r"\,", "").replace(' ', "") == command;
    let close = text.len() - tail.len();
    let open = close - label.len() - 2;
    edits.push(Rename {
        original: start..text.len() - args.len(),
        replacement: if builtin {
            r"\providecommand"
        } else {
            r"\newcommand"
        },
    });
    edits.push(Rename {
        original: open..open + 1,
        replacement: if starred {
            r"{\operatorname*{"
        } else {
            r"{\operatorname{"
        },
    });
    edits.push(Rename {
        original: close - 1..close,
        replacement: "}}",
    });
    Some(tail)
}

// Only look ahead far enough to count arguments. The main scan still
// visits them, including nested derivatives, alignment cells, and labels.
fn after_group(s: &str) -> Option<&str> {
    let s = s.trim_start().strip_prefix('{')?;
    let mut depth = 1;
    let mut escaped = false;
    for (i, c) in s.char_indices() {
        if i > 16_384 || depth > 64 {
            return None;
        }
        if escaped {
            escaped = false;
            continue;
        }
        match c {
            '\\' => escaped = true,
            '%' => return None,
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return (!s[..i].trim().is_empty()).then(|| s[i + 1..].trim_start());
                }
            }
            _ => {}
        }
    }
    None
}

#[cfg(test)]
fn expand(text: &mut String, display: bool) -> Option<Source> {
    expand_with_physics(text, display, false)
}

#[cfg(test)]
fn expand_with_physics(text: &mut String, display: bool, physics: bool) -> Option<Source> {
    expand_with_options(text, display, physics, false)
}

pub(super) fn expand_with_options(
    text: &mut String,
    display: bool,
    physics: bool,
    math_breaks: bool,
) -> Option<Source> {
    let automatic = display && math_breaks && (text.contains(r"\\") || text.contains(r"\newline"));
    let physics = physics && (text.contains(r"\d") || text.contains(r"\p"));
    let operators = text.contains(r"\mathop");
    let prose_enabled = display && text.contains("intertext");
    let nested_text = text.contains('$') && text.contains(r"\text");
    let boxes = text.contains(r"\smash")
        || text.contains(r"\mathclap")
        || text.contains(r"\mathllap")
        || text.contains(r"\mathrlap");
    let shorthand = text.contains(r"\displaylines") || text.contains("matrix");
    if !physics
        && !automatic
        && !shorthand
        && !operators
        && !prose_enabled
        && !nested_text
        && !boxes
        && !text.contains("{split}")
        && !text.contains("{eqnarray")
        && !text.contains("{alignat")
        && !text.contains("{alignedat}")
        && !text.contains("matrix*}")
        && !text.contains(r"\\[")
        && !text.contains(r"\DeclareMathOperator")
    {
        return None;
    }
    let mut edits = Vec::new();
    let mut pairs = Vec::new();
    let mut grids = Vec::<Grid>::new();
    let mut outer = rows::DisplayBreaks::default();
    let mut prose = Vec::new();
    let mut stack = Vec::<Row>::new();
    let mut braces = 0_usize;
    let mut input = text.as_str();
    while let Some(i) = input.find(['\\', '%', '&', '{', '}']) {
        input = &input[i..];
        match input.as_bytes()[0] {
            b'%' => input = input.split_once('\n').map_or("", |(_, rest)| rest),
            b'{' => {
                braces += 1;
                input = &input[1..]
            }
            b'}' => {
                if braces == 0 {
                    let (restore, replacement) = stack.pop()?.close?;
                    let at = text.len() - input.len();
                    edits.push(Rename {
                        original: at..at + 1,
                        replacement,
                    });
                    braces = restore;
                } else {
                    braces -= 1;
                }
                input = &input[1..]
            }
            b'&' => {
                if braces == 0
                    && let Some(row) = stack.last_mut()
                {
                    row.used += 1;
                    if row.used >= row.columns {
                        return None;
                    }
                }
                input = &input[1..];
            }
            _ => {
                input = &input[1..];
                let len = input.bytes().take_while(u8::is_ascii_alphabetic).count();
                if len == 0 {
                    let escaped = input.chars().next()?;
                    if automatic && escaped == '\\' && braces == 0 && stack.is_empty() {
                        input = outer.next(&input[1..], text, &mut edits);
                        continue;
                    }
                    if escaped == '\\'
                        && braces == 0
                        && let Some(row) = stack.last_mut()
                    {
                        input = rows::next(row, &input[1..], text, &mut grids, &mut edits);
                        continue;
                    }
                    input = &input[escaped.len_utf8()..];
                    continue;
                }
                let (command, rest) = input.split_at(len);
                if automatic && braces == 0 && stack.is_empty() {
                    let at = text.len() - input.len() - 1;
                    match command {
                        "newline" => {
                            edits.push(Rename {
                                original: at..text.len() - rest.len(),
                                replacement: r"\\",
                            });
                            input = outer.next(rest, text, &mut edits);
                            continue;
                        }
                        "tag" | "notag" | "nonumber" => {
                            outer.number.get_or_insert(at);
                        }
                        _ => {}
                    }
                }
                if shorthand
                    && let Some((open, close)) = rows::shorthand(command)
                    && let Some(body) = rest.trim_start().strip_prefix('{')
                {
                    if stack.len() >= 32 {
                        return None;
                    }
                    edits.push(Rename {
                        original: text.len() - input.len() - 1..text.len() - body.len(),
                        replacement: open,
                    });
                    let gathered = command == "displaylines";
                    let grid = grids.len();
                    grids.push(Grid {
                        gathered,
                        gaps: vec![None],
                        ..Grid::default()
                    });
                    stack.push(Row {
                        grid: Some(grid),
                        name: command,
                        close: Some((braces, close)),
                        columns: if gathered { 1 } else { usize::MAX },
                        used: 0,
                        index: 0,
                        ended_at: None,
                    });
                    braces = 0;
                    input = body;
                    continue;
                }
                if braces == 0
                    && matches!(command, "newline" | "cr")
                    && let Some(row) = stack.last_mut()
                    && (command == "newline" || row.close.is_some())
                {
                    edits.push(Rename {
                        original: text.len() - input.len() - 1..text.len() - rest.len(),
                        replacement: r"\\",
                    });
                    input = rows::next(row, rest, text, &mut grids, &mut edits);
                    continue;
                }
                input = rest;
                if boxes && let Some(body) = boxes::rewrite(text, command, rest, &mut edits) {
                    input = body;
                    continue;
                }
                if nested_text
                    && command == "text"
                    && let Some(tail) = text::rewrite(text, rest, &mut edits)
                {
                    input = tail;
                    continue;
                }
                if prose_enabled
                    && braces == 0
                    && stack.len() == 1
                    && matches!(command, "intertext" | "shortintertext")
                {
                    let row = stack.last_mut()?;
                    let (tail, line) = intertext::rewrite(text, rest, command, row, &mut edits)?;
                    if let Some(grid) = row.grid {
                        grids[grid].gaps.push(None);
                    }
                    prose.push(line);
                    input = tail;
                    continue;
                }
                if physics {
                    derivatives::rewrite(command, text, rest, &mut edits)?;
                }
                if command == "mathop" {
                    mathop::rewrite(text, rest, &mut edits);
                }
                if command == "DeclareMathOperator" && braces == 0 && stack.is_empty() {
                    input = operator(text, rest, &mut edits)?;
                    continue;
                }
                if braces > 0 || !matches!(command, "begin" | "end") {
                    continue;
                }
                let arg = input.trim_start().strip_prefix('{')?;
                let (name, rest) = arg.split_once('}')?;
                let compact = rows::compact(name);
                if let Some((open, close)) = compact
                    && name != "smallmatrix"
                {
                    edits.push(Rename {
                        original: text.len() - input.len() - command.len() - 1
                            ..text.len() - rest.len(),
                        replacement: if command == "begin" { open } else { close },
                    })
                }
                let offset = text.len() - arg.len();
                input = rest;
                let alias = match name {
                    "eqnarray" if display => Some("align"),
                    "eqnarray*" if display => Some("align*"),
                    "split" if display => Some("aligned"),
                    "alignat" if display => Some("align"),
                    "alignat*" if display => Some("align*"),
                    "alignedat" => Some("aligned"),
                    _ if name.ends_with("matrix*") && compact.is_none() => {
                        matrix(name.strip_suffix('*')?)
                    }
                    _ => None,
                };
                if let Some(replacement) = alias {
                    edits.push(Rename {
                        original: offset..offset + name.len(),
                        replacement,
                    });
                }
                if command == "begin" {
                    if stack.len() >= 32 {
                        return None;
                    }
                    let mut grid_index = None;
                    let aligned = matches!(
                        name,
                        "aligned"
                            | "eqnarray"
                            | "eqnarray*"
                            | "alignedat"
                            | "align"
                            | "align*"
                            | "alignat"
                            | "alignat*"
                            | "split"
                    );
                    if aligned
                        || compact.is_some()
                        || matrix(name.trim_end_matches('*')).is_some()
                        || matches!(name, "cases" | "array" | "gathered")
                    {
                        let mut grid = Grid {
                            aligned,
                            gathered: name == "gathered",
                            compact: compact.is_some(),
                            gaps: vec![None],
                            ..Grid::default()
                        };
                        if !aligned
                            && name.ends_with('*')
                            && let Some(option) = input.trim_start().strip_prefix('[')
                        {
                            let (value, tail) = option.split_once(']')?;
                            grid.alignment = match value.trim() {
                                "r" => Some("right"),
                                "l" => Some("left"),
                                "c" => None,
                                _ => return None,
                            };
                            edits.push(Rename {
                                original: text.len() - input.len()..text.len() - tail.len(),
                                replacement: "",
                            });
                            input = tail;
                        }
                        grid_index = Some(grids.len());
                        grids.push(grid);
                    }
                    let columns = match name {
                        "split" => {
                            if !display || stack.iter().any(|row| row.name == "split") {
                                return None;
                            }
                            pairs.push(None);
                            2
                        }
                        "eqnarray" | "eqnarray*" => {
                            // eqnarray is a display with exactly three
                            // available columns. Its optional outer number
                            // belongs to each row, never to an inner grid.
                            if !display || !stack.is_empty() {
                                return None;
                            }
                            pairs.push(Some(r#" class="rm-eqnarray""#));
                            3
                        }
                        "alignat" | "alignat*" | "alignedat" => {
                            alias?;
                            let (count, tail) =
                                input.trim_start().strip_prefix('{')?.split_once('}')?;
                            let n = count.trim().parse::<u16>().ok()?;
                            if n == 0 {
                                return None;
                            }
                            edits.push(Rename {
                                original: text.len() - input.len()..text.len() - tail.len(),
                                replacement: "",
                            });
                            input = tail;
                            pairs.push(Some(r#" class="rm-alignat""#));
                            2 * usize::from(n)
                        }
                        "align" | "align*" | "aligned" => {
                            pairs.push(None);
                            usize::MAX
                        }
                        _ => usize::MAX,
                    };
                    stack.push(Row {
                        grid: grid_index,
                        close: None,
                        name,
                        columns,
                        used: 0,
                        index: 0,
                        ended_at: None,
                    });
                } else if !matches!(stack.pop()?, Row {name:old,close:None,..} if old==name) {
                    // A mismatched \end{aligned} must not accidentally become valid.
                    return None;
                }
            }
        }
    }
    if !stack.is_empty() || braces != 0 {
        return None;
    }
    if automatic && !outer.wrap(text, &mut grids, &mut edits) {
        // An interior tag cannot move past the next row without reordering
        // source locations. Keep that display on the regular parser path.
        return expand_with_options(text, display, physics, false);
    }
    if edits.is_empty() {
        return None;
    }
    // A limits policy follows its braced operator. Additional edits
    // inside that group may have been discovered after the policy.
    if operators || boxes {
        edits.sort_by_key(|edit| edit.original.start);
        if edits
            .windows(2)
            .any(|w| w[0].original.end > w[1].original.start)
        {
            return None;
        }
    }
    let mut expanded = String::with_capacity(text.len() + 2 * edits.len());
    let mut last = 0;
    for change in &edits {
        expanded.push_str(&text[last..change.original.start]);
        expanded.push_str(change.replacement);
        last = change.original.end;
    }
    expanded.push_str(&text[last..]);
    Some(Source {
        text: std::mem::replace(text, expanded),
        edits,
        pairs,
        grids,
        prose,
        boxes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::render_tagged;
    use math_core::TaggingStrategy;

    #[test]
    fn simple_two_row_matrix_skips_choose_matching_fence_variants() {
        for (skip, expected) in [
            ("1pt", "small"),
            (".26em", "small"),
            ("2.7pt", "medium"),
            ("4pt", "medium"),
            ("9pt", "medium"),
            ("1em", "large"),
        ] {
            let sample = format!(r"$$\begin{{bmatrix*}}[l]1&22\\[{skip}]333&4\end{{bmatrix*}}$$");
            let html = &crate::markup::render(&sample, false)[0].html;
            assert_eq!(
                html.matches(&format!("rm-skip-{expected}")).count(),
                2,
                "{html}"
            );
            assert!(html.contains("data-columns=\"left\""));
            assert_eq!(html.matches(r#"height=".84em" depth=".36em""#).count(), 4);
        }
        for body in [
            r"1&2\\[20pt]3&4",
            r"1&2\\[4pt]3&4\\5&6",
            r"\frac12&2\\[4pt]3&4",
        ] {
            let source = format!(r"$$\begin{{bmatrix}}{body}\end{{bmatrix}}$$");
            let html = &crate::markup::render(&source, false)[0].html;
            assert!(!html.contains("rm-skip-"), "{html}");
        }
    }

    #[test]
    fn safe_row_lengths_are_scoped_and_mapped() {
        let source = r"$$\begin{aligned}x&=a\\[6pt]y&=\begin{matrix*}[r]1\\[.5em]2\end{matrix*}\end{aligned}$$";
        let html = &crate::markup::render(source, false)[0].html;
        assert!(
            html.contains("--rm-skip:0.60000em") && html.contains("--rm-skip:0.50000em"),
            "{html}"
        );
        for bad in ["1pt;color:red", "-4pt", "100em", "3px", "NaNpt", ""] {
            assert_eq!(row_gap(bad), None);
        }
        let mut raw = r"\begin{aligned}a&=1\\[3pt]b&=\wrong\end{aligned}".to_owned();
        let mapped = expand(&mut raw, true).unwrap();
        let start = raw.find(r"\wrong").unwrap();
        let (before, span) = mapped.span(start..start + 6).unwrap();
        assert_eq!(&before[span], r"\wrong");
    }

    #[test]
    fn starred_matrix_keeps_alignment_local_and_preserves_errors() {
        for kind in [
            "matrix", "pmatrix", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix",
        ] {
            let raw = format!(
                r"$$\begin{{{kind}*}}[r]1&2\\3&40\end{{{kind}*}}+\begin{{matrix}}a\end{{matrix}}$$"
            );
            let html = &crate::markup::render(&raw, false)[0].html;
            assert_eq!(html.matches("data-columns=\"right\"").count(), 1, "{html}");
            assert_eq!(html.matches("<mtable ").count(), 2);
        }
        let mut text = r"\begin{matrix*}[l]1&\wrong\end{matrix*}".to_string();
        let source = expand(&mut text, true).unwrap();
        let at = text.find(r"\wrong").unwrap();
        let (origin, span) = source.span(at..at + 6).unwrap();
        assert_eq!(&origin[span], r"\wrong");
        for raw in [
            r"\begin{matrix*}[lr]a\end{matrix*}",
            r"\begin{matrix*}a\end{matrix}",
        ] {
            assert!(expand(&mut raw.to_owned(), true).is_none());
        }
    }

    #[test]
    fn operator_declarations_are_local_support_limits_and_do_not_change_source() {
        let source = r"$$\DeclareMathOperator{\rk}{秩}\DeclareMathOperator*{\best}{arg\,max}$$

$\rk(A)$

$$\best_{x\in X}f(x)$$";
        let out = render_tagged(source, true, TaggingStrategy::None);
        assert!(out[0].html.contains("<math"), "{}", out[0].html);
        assert!(out[1].html.contains("秩</mi>"));
        assert!(
            out[2].html.contains("<munder>") && out[2].html.contains("arg max"),
            "{}",
            out[2].html
        );
        let other = render_tagged(r"$$\best_{x}f(x)$$", true, TaggingStrategy::None);
        assert!(!other[0].html.contains("<math"));
        let common = render_tagged(
            r"$$\DeclareMathOperator*{\argmin}{arg\,min}\argmin_x f(x)$$",
            false,
            TaggingStrategy::None,
        );
        assert!(common[0].html.contains("<munder>"));
    }

    #[test]
    fn invalid_or_commented_declarations_are_not_rewritten() {
        for input in [
            r"\DeclareMathOperator{x}{x}",
            r"% \DeclareMathOperator{\foo}{foo}",
            r"\\DeclareMathOperator{\foo}{foo}",
            r"\DeclareMathOperator{\foo}{\href{file:///private}{foo}}",
            r"\DeclareMathOperator{\foo}{<script>}",
            r"\DeclareMathOperator{\foo}{}",
        ] {
            let mut source = input.to_owned();
            assert!(expand(&mut source, true).is_none(), "{input}");
            assert_eq!(source, input);
        }
    }

    #[test]
    fn alignat_counts_pairs_preserves_stars_and_labels() {
        let source = r"$$\begin{alignat}{2}x&=1&\quad y&=2\label{x}\\z&=3&u&=4\end{alignat}$$

$$\begin{alignat*}{2}X&=\begin{pmatrix}x&y\\z&t\end{pmatrix}&\quad U&=0\end{alignat*}$$

$\eqref{x}$";
        let out = render_tagged(source, true, TaggingStrategy::Ams);
        for block in &out[..2] {
            assert_eq!(
                block.html.matches("rm-alignat").count(),
                1,
                "{}",
                block.html
            );
        }
        assert!(out[0].html.contains("(1)") && out[0].html.contains("(2)"));
        assert!(!out[1].html.contains("(3)"));
        assert!(out[2].html.contains(r##"data-equation="#rm-eq-x">(1)"##));
        let inline = render_tagged(
            r"$\begin{alignedat}{2}x&=1&y&=2\end{alignedat}$",
            true,
            TaggingStrategy::None,
        );
        assert!(inline[0].html.contains("rm-alignat"));
    }

    #[test]
    fn alignat_requires_positive_column_pair_counts_and_matched_names() {
        for s in [
            r"\begin{alignat}{0}x&=1\end{alignat}",
            r"\begin{alignat}{1}x&=1&z&=a\end{alignat}",
            r"\begin{alignat}{-1}x&=1\end{alignat}",
            r"\begin{alignat}{n}x&=1\end{alignat}",
            r"\begin{alignat}x&=1\end{alignat}",
            r"\begin{alignedat}{2}x&=1\end{aligned}",
        ] {
            let mut text = s.to_owned();
            assert!(expand(&mut text, true).is_none(), "{s}");
            assert_eq!(text, s);
        }
        let mut text = r"\begin{alignat}{1}\wrong&=1\end{alignat}".to_owned();
        let source = expand(&mut text, true).unwrap();
        let from = text.find(r"\wrong").unwrap();
        let (raw, span) = source.span(from..from + 6).unwrap();
        assert_eq!(&raw[span], r"\wrong");
    }

    #[test]
    fn alignat_applies_only_to_the_intended_alignment_tables() {
        let source =
            r"$$\begin{aligned}x&=1\end{aligned}+\begin{alignedat}{2}u&=3&v&=5\end{alignedat}$$";
        let html = &render_tagged(source, false, TaggingStrategy::All)[0].html;
        assert_eq!(html.matches("rm-alignat").count(), 1, "{html}");
        assert!(html.find("<mi>x").unwrap() < html.find("rm-alignat").unwrap());
        assert!(html.find("rm-alignat").unwrap() < html.find("<mi>u").unwrap());
    }

    #[test]
    fn split_is_one_numbered_display_even_with_nested_matrix_and_comments() {
        let source = r"$$
\begin{equation}
\begin{split}
F&=\begin{pmatrix}a&b\\c&d\end{pmatrix}\\ % \end{split}
 &=\text{A \& B}
\end{split}\label{ab}
\end{equation}
$$

$\eqref{ab}$";
        let out = render_tagged(source, true, TaggingStrategy::Ams);
        assert_eq!(out[0].html.matches("<mtr>").count(), 5, "{}", out[0].html);
        assert_eq!(out[0].html.matches("(1)").count(), 1);
        assert!(out[1].html.contains(r##"data-equation="#rm-eq-ab">(1)"##));
    }
    #[test]
    fn preserve_mismatches_extra_tabs_comments_and_inline_text() {
        for bad in [
            r"\begin{split}a&=x\end{aligned}",
            r"\begin{aligned}a&=x\end{split}",
            r"\begin{split}a&=x&y\end{split}",
            r"\begin{split}a&=x",
            r"\begin{split}\begin{split}a\end{split}\end{split}",
            r"% \begin{split}a\end{split}",
            r"\\begin{split}x\\end{split}",
        ] {
            let mut expr = bad.to_owned();
            assert!(expand(&mut expr, true).is_none());
            assert_eq!(expr, bad);
        }
        let inline = r"$\begin{split}a&=x\end{split}$";
        let out = render_tagged(inline, true, TaggingStrategy::All);
        assert!(!out[0].html.contains("<math"));
    }
    #[test]
    fn map_error_spans_back_through_each_changed_environment_name() {
        let mut text = r"\begin{split}甲&=1\\&=\bad\end{split}+\oops".to_owned();
        let map = expand(&mut text, true).unwrap();
        for command in [r"\bad", r"\oops"] {
            let start = text.find(command).unwrap();
            let (raw, range) = map.span(start..start + command.len()).unwrap();
            assert_eq!(&raw[range], command);
        }
    }
}
