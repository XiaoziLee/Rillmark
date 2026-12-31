//! Adjust only known operators in math-core's generated MathML.
//! Text, source annotations and explicitly sized operators are left alone.

pub(super) mod cases;
mod flat_script;
mod fractions;
pub(super) use fractions::delimiters::measured_matrix;
mod function_close;
mod function_power;
mod indices;
mod integrals;
mod labels;
mod macron;
pub(super) mod numbered;
mod pair;
mod powers;
mod roots;
mod rounds;
mod scripted_root;
mod series;
mod spacing;
mod variable;
mod waves;

// A fixed CSS height on every table cell can add several pt to a row in
// WebKit: cells with different ascents move down to a common baseline.
// Instead give the first cell in each AMS row a zero-width TeX strut.
// Keep the equation wrapper, tag columns, cases and nested arrays intact.
fn mark_alignment_rows(html: String) -> String {
    const GRID: &str = r#"<mtable displaystyle="true" scriptlevel="0"><mtr><mtd style="text-align: right;justify-items: end;padding-right: 0;"#;
    if !html.contains(GRID) {
        return html;
    }
    let mut out = String::with_capacity(html.len());
    let mut stack = Vec::new();
    let mut start = 0;
    for (at, _) in html.match_indices('<') {
        let tag = &html[at..];
        if tag.starts_with("<mtable ") {
            let alignment = tag.starts_with(GRID);
            stack.push((alignment, false));
            if alignment {
                let end = at + "<mtable".len();
                out.push_str(&html[start..end]);
                out.push_str(r#" data-ams-rows="true""#);
                start = end;
            }
        } else if tag.starts_with("</mtable>") {
            stack.pop();
        } else if let Some((true, first)) = stack.last_mut() {
            if tag.starts_with("<mtr>") {
                *first = true;
            } else if *first && tag.starts_with("</mtd>") {
                out.push_str(&html[start..at]);
                out.push_str(r#"<mspace width="0" height=".84em" depth=".36em"></mspace>"#);
                start = at;
                *first = false;
            }
        }
    }
    out.push_str(&html[start..]);
    out
}

// WKWebView still reserves the widest angle glyph behind display:inline-block.
// Mark both delimiters as fixed-size only around a flat, ordinary-height row.
// Stop at the first structure, large operator, nested fence or unfamiliar tag.
fn flat_angle_end(html: &str, body: &str) -> Option<usize> {
    let mut rest = body.strip_prefix("⟨</mo>")?;
    loop {
        let (attrs, content) = rest.strip_prefix('<')?.split_once('>')?;
        let name = attrs.split_ascii_whitespace().next()?;
        rest = match name {
            "mi" => content.split_once("</mi>")?.1,
            "mn" => content.split_once("</mn>")?.1,
            "mo" => {
                let (symbol, tail) = content.split_once("</mo>")?;
                if symbol == "⟩"
                    && tail.starts_with("</mrow>")
                    && (attrs == "mo" || attrs.starts_with("mo rspace="))
                {
                    return Some(html.len() - rest.len());
                }
                if !matches!(
                    symbol,
                    "," | "+" | "−" | "=" | "⋅" | "×" | "∗" | "⊗" | "±" | "/" | "∣" | "|"
                ) {
                    return None;
                }
                tail
            }
            _ => return None,
        };
    }
}

// Only a one-letter or one-digit degree can be tucked into the radical's
// shoulder. Extended indices are measured separately.
fn mark_degrees(html: String) -> String {
    let mut start = 0;
    let mut out = String::new();
    for (end, _) in html.match_indices("</mroot>") {
        let prefix = &html[..end];
        let Some(base) = prefix
            .strip_suffix("</mn>")
            .or_else(|| prefix.strip_suffix("</mi>"))
        else {
            continue;
        };
        if !base
            .as_bytes()
            .last()
            .is_some_and(u8::is_ascii_alphanumeric)
        {
            continue;
        }
        let tag = &base[..base.len() - 1];
        if !tag.ends_with("<mn>") && !tag.ends_with("<mi>") {
            continue;
        }
        let cut = tag.len() - 1;
        out.push_str(&html[start..cut]);
        out.push_str(r#" class="rm-degree""#);
        start = cut;
    }
    if start == 0 {
        return html;
    }
    out.push_str(&html[start..]);
    out
}

// Blink reserves the widest radical's advance even for the shortest
// Latin Modern glyph. Only classify direct, ordinary-height radicands.
// In display style, Q, f, j and some descending Greek letters use a taller
// variant. Leave those, combining marks and fallback fonts untouched.
fn short_base(rest: &str) -> Option<(&str, &'static str)> {
    if let Some(s) = rest.strip_prefix("<mi>") {
        let c = s.chars().next()?;
        if (c.is_ascii_alphabetic() && !matches!(c, 'Q' | 'f' | 'j'))
            || "αγδεηθϑικλμνοπρστυχω".contains(c)
        {
            let tail = s[c.len_utf8()..].strip_prefix("</mi>")?;
            // For the smallest radical TeX divides the surplus clearance
            // above and below the radicand. Use its x-height and depth, not
            // just the bounding box (e.g. x and y need different clearances).
            let rise = if "acemnorsuvwxzαεπστω".contains(c) {
                " rm-x-height"
            } else if "gpqyit".contains(c) {
                " rm-intermediate"
            } else if "bdhklθ".contains(c) {
                " rm-ascender"
            } else {
                ""
            };
            return Some((tail, rise));
        }
    } else if let Some(s) = rest.strip_prefix("<mn>") {
        let digits = s
            .bytes()
            .take_while(|c| c.is_ascii_digit() || *c == b'.')
            .count();
        if digits > 0 {
            return Some((s[digits..].strip_prefix("</mn>")?, ""));
        }
    }
    None
}

// TeX puts a scriptscript index 5mu from the left edge, then backs up
// 10mu before the radical. Group Latin indices by their measured advances
// at 5pt. Computer Modern and the scaled MathML glyphs differ optically.
fn index_spacing(rest: &str) -> Option<&'static str> {
    let letter = rest.strip_prefix(r#"<mi class="rm-degree">"#);
    let digit = rest.strip_prefix(r#"<mn class="rm-degree">"#);
    let s = letter.or(digit)?;
    let c = s.chars().next()?;
    let suffix = if letter.is_some() {
        "</mi></mroot>"
    } else {
        "</mn></mroot>"
    };
    if !s[c.len_utf8()..].starts_with(suffix) {
        return None;
    }
    Some(match c {
        'i' | 'l' | 't' => " rm-index-thin",
        'b' | 'c' | 'e' | 'j' | 'o' | 'q' | 'r' | 's' | 'I' | '0'..='9' => "",
        'h' | 'n' | 'u' | 'J' | 'S' => " rm-index-medium",
        'm' | 'M' | 'W' => " rm-index-wide",
        'w' | 'A'..='Z' => " rm-index-capital",
        _ => " rm-index-letter",
    })
}

// In a display numerator, the 7pt negative sign has a much taller TeX
// box than the ink of a minus. Preserve that script box above e. Accept
// only a direct exponential or one preceded by a simple additive term.
fn negative_exponent(fraction: &str) -> Option<std::ops::Range<usize>> {
    let top = fraction
        .strip_prefix("<mfrac>")
        .or_else(|| fraction.strip_prefix(r#"<mfrac displaystyle="true">"#))?;
    let mut next = top.strip_prefix("<mrow>").unwrap_or(top);
    if !next.starts_with("<msup>") {
        let after = if let Some(digit) = next.strip_prefix("<mn>") {
            if !digit.as_bytes().first()?.is_ascii_digit() {
                return None;
            }
            digit[1..].strip_prefix("</mn>")?
        } else {
            let letter = next.strip_prefix("<mi>")?;
            if !letter.as_bytes().first()?.is_ascii_alphabetic() {
                return None;
            }
            letter[1..].strip_prefix("</mi>")?
        };
        next = after
            .strip_prefix("<mo>+</mo>")
            .or_else(|| after.strip_prefix("<mo>−</mo>"))?;
    }
    let exponent = next.strip_prefix("<msup><mi>e</mi>")?;
    let variable = exponent.strip_prefix(r#"<mrow><mo lspace="0" rspace="0">−</mo><mi>"#)?;
    let c = variable.chars().next()?;
    // Tall letters and descenders need their own script clearance.
    if !"acemnorstuvwxz".contains(c) {
        return None;
    }
    let end = variable[1..].strip_prefix("</mi></mrow>")?;
    end.starts_with("</msup>")
        .then_some(fraction.len() - exponent.len()..fraction.len() - end.len())
}

fn mark_display_shapes(html: String) -> String {
    let has_power = html.contains("<msup><mi>e</mi><mrow>");
    if !html.contains("<msqrt>")
        && !html.contains("<mfrac")
        && !html.contains("<mrow><mo>")
        && !has_power
        && !html.contains("<mroot>")
        && !html.contains("<msub>")
        && !html.contains("<msup><mi>")
        && !html.contains("<msup><mrow><mspace/>")
        && !html.contains(function_close::CLOSE)
        && !html.contains(function_close::OPEN)
        && !html.contains("<munderover><mo")
        && !html.contains("<munder><mo")
        && !html.contains("<mover><mo")
        && !html.contains("<msubsup>")
        && !html.contains("<mtable ")
        && !html.contains("&lt;</mo>")
        && !html.contains("&gt;</mo>")
    {
        return html;
    }
    let mut from = 0;
    let mut out = String::new();
    let display = html.starts_with(r#"<math display="block">"#);
    let style = if display {
        flat_script::Style::Display
    } else {
        flat_script::Style::Text
    };
    let mut depth = 0usize;
    let mut fraction = false;
    let mut fraction_row = false;
    let mut direct_row = false;
    let mut function_argument = false;
    let mut close_radical = false;
    let mut operand_at = None;
    for (index, _) in html.match_indices('<') {
        let tag = &html[index..];
        if tag.starts_with("</") {
            if close_radical && depth == 2 {
                let end = index + "</msqrt>".len(); // </mroot> has the same length.
                out.push_str(&html[from..end]);
                out.push_str("</mpadded>");
                from = end;
                close_radical = false;
            }
            depth = depth.saturating_sub(1);
            continue;
        }
        if tag
            .split_once('>')
            .is_some_and(|(open, _)| open.ends_with('/'))
        {
            continue;
        }
        depth += 1;
        if depth == 2 {
            direct_row = tag.starts_with("<mrow>");
        } else if depth == 3 {
            // Named functions add one row around the parenthesized
            // argument. Keep any other nested script at its own scale.
            function_argument = direct_row
                && tag.starts_with(function_close::ARGUMENT)
                && html[..index].ends_with("&ApplyFunction;</mo>");
        }
        let full_size = depth == 2 || depth == 3 && direct_row || depth == 4 && function_argument;
        if index >= from
            && full_size
            && tag.starts_with(function_close::OPEN)
            && let Some(n) = function_close::simple(&html[from..index], tag, &mut out)
        {
            from = index + n;
            continue;
        }
        if !display
            && index >= from
            && full_size
            && tag.starts_with(function_close::CLOSE)
            && let Some(n) = function_close::mark(&html[from..index], tag, &mut out)
        {
            from = index + n;
            continue;
        }
        // Both text and display styles use the same 7pt lower index
        // on a lone 10pt variable. A script nested in a fraction does not.
        if (depth == 2 || depth == 3 && direct_row) && index >= from {
            let prefix = &html[from..index];
            let series_tag = tag.starts_with("<munderover><mo")
                || tag.starts_with("<munder><mo")
                || tag.starts_with("<mover><mo");
            let upright = tag
                .split_once('>')
                .is_some_and(|(_, rest)| rest.starts_with(variable::UPRIGHT));
            let consumed = if !display
                && !upright
                && (tag.starts_with("<msub><mrow><mspace/>")
                    || tag.starts_with("<msubsup><mrow><mspace/>"))
            {
                function_power::indices(prefix, tag, &mut out)
            } else if tag.starts_with("<msub>") {
                indices::mark(prefix, tag, &mut out)
            } else if tag.starts_with("<msup><mi>") || upright && tag.starts_with("<msup>") {
                powers::mark(prefix, tag, &mut out, style)
            } else if tag.starts_with("<msubsup><mi>") || upright && tag.starts_with("<msubsup>") {
                pair::mark(prefix, tag, &mut out, style)
            } else if display {
                None
            } else if tag.starts_with("<msup><mrow><mspace/>") {
                function_power::mark(prefix, tag, &mut out)
            } else if depth == 2 && tag.starts_with("<mfrac") {
                fractions::mark(prefix, tag, operand_at == Some(index), &mut out)
            } else if depth == 2 && tag.starts_with("<msqrt>") {
                fractions::radicals::mark(prefix, tag, &mut out)
                    .or_else(|| scripted_root::mark(prefix, tag, &mut out))
            } else if depth == 2
                && (tag.starts_with("<mrow><mo>") || tag.starts_with("<msup><mrow><mo>"))
            {
                fractions::delimiters::mark(prefix, tag, &mut out)
            } else if series_tag {
                series::inline(prefix, tag, &mut out)
            } else if tag.starts_with("<msubsup><mo") {
                integrals::inline::mark(prefix, tag, &mut out)
            } else {
                None
            };
            if let Some(n) = consumed {
                from = index + n;
                // Only a recognized inline operator can own the next
                // operand. Explicit spaces, groups and display limits
                // remain under the native MathML spacing rules.
                if depth == 2 && (series_tag || tag.starts_with("<msubsup><mo")) {
                    operand_at = Some(from);
                }
                continue;
            }
        }
        if display
            && has_power
            && (depth == 2 || depth == 3 && direct_row)
            && let Some(exp) = negative_exponent(tag)
        {
            let a = index + exp.start;
            let b = index + exp.end;
            out.push_str(&html[from..a]);
            // 4.333pt above and .833pt below the 7.55pt script baseline.
            out.push_str(r#"<mpadded class="rm-neg-exp" height=".574em" depth=".11em">"#);
            out.push_str(&html[a..b]);
            out.push_str("</mpadded>");
            from = b;
        }
        if depth == 2 && display {
            fraction =
                tag.starts_with("<mfrac>") || tag.starts_with(r#"<mfrac displaystyle="true">"#);
            if let Some(shape) = two_row_matrix_fence(tag) {
                let at = index + "<mrow".len();
                out.push_str(&html[from..at]);
                out.push_str(r#" class="rm-matrix-fence"#);
                out.push_str(shape);
                out.push('"');
                from = at;
                continue;
            }
            if tag.starts_with("<mo>&gt;</mo>") || tag.starts_with("<mo>&lt;</mo>") {
                let at = index + "<mo".len();
                out.push_str(&html[from..at]);
                out.push_str(r#" class="rm-inequality""#);
                from = at;
                continue;
            }
            if tag.starts_with("<msub>")
                && let Some(consumed) = labels::mark(&html[from..index], tag, &mut out)
            {
                from = index + consumed;
            }
        }
        if depth == 3 {
            fraction_row = tag.starts_with("<mrow>");
        }
        if fraction && (depth == 3 || depth == 4 && fraction_row) && roots::squared_polynomial(tag)
        {
            let at = index + "<msqrt".len();
            out.push_str(&html[from..at]);
            out.push_str(r#" class="rm-cramped-root""#);
            from = at;
            continue;
        }
        // A previous top-level rewrite may already include this root.
        // Keep counting the original tags, but do not style them twice.
        if index < from {
            continue;
        }
        let indexed = tag.starts_with("<mroot>");
        if !indexed && !tag.starts_with("<msqrt>") {
            continue;
        }
        let content = index + "<msqrt>".len();
        let base = &html[content..];
        if !display
            && !indexed
            && (depth == 2
                || depth == 3
                    && (html[..index].ends_with(r#"<mover accent="true">"#)
                        || html[..index].ends_with(r#"<munder accentunder="true">"#)))
            && let Some((letter, class)) = roots::inline_letter(base, depth == 3)
        {
            out.push_str(&html[from..content]);
            macron::variable(&mut out, "mi", letter, class);
            from = content + "<mi></mi>".len() + letter.len_utf8();
            continue;
        }
        let pair = base.starts_with("<mrow>");
        let power = display && depth == 2 && base.starts_with("<msup>");
        let (parsed, marker, length) = if pair {
            (roots::pair_base(base), "rm-short-pair", "<mrow".len())
        } else if power {
            (roots::power_base(base), "rm-short-power", "<msup".len())
        } else {
            (short_base(base), "rm-short-root", "<mi".len())
        };
        let Some((tail, rise)) = parsed else {
            continue;
        };
        let at = content + length;
        let (kind, extra) = if !indexed && tail.starts_with("</msqrt>") {
            (marker, "")
        } else if !indexed {
            continue;
        } else if let Some(extra) = index_spacing(tail) {
            (marker, extra)
        } else if power {
            continue;
        } else if let Some(extra) = roots::index_expression(tail) {
            ("rm-index-expression", extra)
        } else if !pair && let Some(extra) = roots::extended_index(tail) {
            ("rm-extended-index", extra)
        } else {
            continue;
        };
        let token = &base[..base.len() - tail.len()];
        if display
            && depth == 2
            && kind == "rm-short-root"
            && let Some((height, depth)) = roots::display_extents(token)
        {
            use std::fmt::Write;
            out.push_str(&html[from..index]);
            write!(
                out,
                r#"<mpadded class="rm-root-box" height=".{height:05}em" depth=".{depth:05}em">"#
            )
            .unwrap();
            from = index;
            close_radical = true;
        }
        out.push_str(&html[from..at]);
        out.push_str(r#" class=""#);
        out.push_str(kind);
        out.push_str(extra);
        out.push_str(rise);
        if depth == 2 || kind != "rm-short-root" || base.starts_with("<mi>π</mi>") {
            let letter = token
                .strip_suffix("</mrow>")
                .unwrap_or(token)
                .strip_suffix("</mi>")
                .and_then(|s| s.chars().next_back());
            match letter {
                Some('y' | 'z' | 'k' | 'π') => out.push_str(" rm-italic-base"),
                Some('θ' | 'σ') if kind == "rm-short-root" => out.push_str(" rm-italic-base"),
                Some('A'..='Z') if kind != "rm-short-root" => out.push_str(" rm-capital-base"),
                _ => (),
            }
            if kind == "rm-short-root" && matches!(letter, Some('g' | 'p' | 'q' | 'y')) {
                out.push_str(" rm-descending-root");
            }
        }
        out.push('"');
        from = at;
    }
    if from == 0 {
        return html;
    }
    out.push_str(&html[from..]);
    out
}

// Only plain matrix cells have a predictable 12pt array strut. Unusual
// contents, explicit cell spacing, nested tables, cases and alignment
// environments keep their native layout. Stop as soon as a cell is complex.
fn simple_matrix_rows(mut rest: &str) -> Option<(usize, &str)> {
    let mut count = 0;
    while let Some(row) = rest.strip_prefix("<mtr>") {
        rest = row;
        while let Some(cell) = rest.strip_prefix("<mtd>") {
            let (value, close) = if let Some(s) = cell.strip_prefix("<mi>") {
                (s, "</mi></mtd>")
            } else {
                (cell.strip_prefix("<mn>")?, "</mn></mtd>")
            };
            let end = value.find('<')?;
            if value[..end].is_empty()
                || !value[..end]
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'.')
            {
                return None;
            }
            rest = value[end..].strip_prefix(close)?;
        }
        rest = rest.strip_prefix("</mtr>")?;
        count += 1;
    }
    (count > 0).then_some((count, rest.strip_prefix("</mtable>")?))
}

// Only a matching pair of ordinary delimiters around two plain rows.
// The AMS pass combines the resulting marker with any explicit row gap.
fn two_row_matrix_fence(tag: &str) -> Option<&'static str> {
    let (left, rest) = tag.strip_prefix("<mrow><mo>")?.split_once("</mo>")?;
    let (close, kind) = match left {
        "(" => ("<mo>)</mo></mrow>", ""),
        "[" => ("<mo>]</mo></mrow>", ""),
        "{" => ("<mo>}</mo></mrow>", " rm-matrix-curly"),
        _ => return None,
    };
    let (rows, tail) =
        simple_matrix_rows(rest.strip_prefix(r#"<mtable displaystyle="false" scriptlevel="0">"#)?)?;
    (rows == 2 && tail.starts_with(close)).then_some(kind)
}

fn mark_matrices(html: String) -> String {
    const TABLE: &str = r#"<mtable displaystyle="false" scriptlevel="0">"#;
    let mut out = String::new();
    let mut from = 0;
    for (index, _) in html.match_indices(TABLE) {
        let before = &html[..index];
        if !before.ends_with(r#"<math display="block">"#)
            && !before.ends_with("<mroot>")
            && !before.ends_with("<msqrt>")
        {
            continue;
        }
        let end = index + TABLE.len();
        if let Some((_, tail)) = simple_matrix_rows(&html[end..]) {
            out.push_str(&html[from..end - 1]);
            out.push_str(r#" class="rm-matrix">"#);
            // WebKit's table height alone is a minimum. Different glyph
            // ascents can push a row past 12pt. Share the AMS strut across
            // every simple cell, including inside a square or indexed root.
            from = html.len() - tail.len();
            let mut cells = &html[end..from];
            while let Some((row, rest)) = cells.split_once("<mtd>") {
                let (value, next) = rest.split_once("</mtd>").expect("validated matrix cell");
                out.push_str(row);
                out.push_str(r#"<mtd><mpadded height=".84em" depth=".36em">"#);
                out.push_str(value);
                out.push_str("</mpadded></mtd>");
                cells = next;
            }
            out.push_str(cells);
        }
    }
    if from == 0 {
        return html;
    }
    out.push_str(&html[from..]);
    out
}

// WebKit positions combining tilde and caron over the first letter even
// with stretchy=true. Keep a spacing character for unstyled readers, and
// give the styled mark its own box across the base. Match the converter's
// exact accent slots only, never ordinary text or a non-stretchy accent.
fn wide_accent(tag: &str) -> Option<(&'static str, usize)> {
    let (glyph, token, parent) = if tag.starts_with(r#" stretchy="true">~"#) {
        ("˜", r#" stretchy="true">~</mo>"#, "</mover>")
    } else if tag.starts_with(r#" stretchy="true">ˇ"#) {
        ("ˇ", r#" stretchy="true">ˇ</mo>"#, "</mover>")
    } else if tag.starts_with(">~") {
        ("˜", ">~</mo>", "</munder>")
    } else {
        return None;
    };
    tag.strip_prefix(token)?
        .starts_with(parent)
        .then_some((glyph, token.len()))
}

// Only the smallest optical wave belongs on a lone letter or digit.
// Multi-digit tokens can be much wider. Never alter an under-accent.
fn short_wave(before: &str) -> bool {
    let Some(text) = before
        .strip_suffix("</mi>")
        .or_else(|| before.strip_suffix("</mn>"))
    else {
        return false;
    };
    let Some(c) = text.chars().next_back() else {
        return false;
    };
    let prefix = &text[..text.len() - c.len_utf8()];
    (prefix.ends_with(r#"<mover accent="true"><mi>"#)
        || prefix.ends_with(r#"<mover accent="true"><mn>"#))
        && (c.is_ascii_alphanumeric() || matches!(c, 'Α'..='ω' | 'ϑ' | 'ϕ' | 'ı' | 'ȷ'))
}

// At 10pt, the script baselines below lim are 6.178pt for x→0 and
// 6pt for x→∞. The deeper ≤ and ≥ relations put the baseline 6.465pt
// below the operator. Give only the relation and endpoint stable boxes:
// an ascender or descender on the variable can still demand extra room.
fn lower_limit(before: &str, operator: &str, out: &mut String) -> Option<usize> {
    use std::fmt::Write as _;
    // math-core separates the two words of these built-in operators
    // with a thin space. Do not treat a custom limsup name as the same.
    const SUP: &str = "lim\u{2009}sup";
    const INF: &str = "lim\u{2009}inf";
    const ARROW: &str = r#"<mo stretchy="false" lspace="0" rspace="0">→</mo>"#;
    const LE: &str = r#"<mo lspace="0" rspace="0">≤</mo>"#;
    const GE: &str = r#"<mo lspace="0" rspace="0">≥</mo>"#;
    let (arrow, target) = if let Some(target) = operator.strip_prefix(ARROW) {
        (true, target)
    } else {
        (
            false,
            operator
                .strip_prefix(LE)
                .or_else(|| operator.strip_prefix(GE))?,
        )
    };
    let variable = before.strip_suffix("</mi>")?;
    let c = variable.chars().next_back()?;
    if !(c.is_ascii_alphabetic() || matches!(c, 'α'..='ω')) {
        return None;
    }
    let owner = variable[..variable.len() - c.len_utf8()].strip_suffix("</mi></mrow><mrow><mi>")?;
    // Avoid searching backward through unrelated parts of a long formula.
    let len = if owner.ends_with(SUP) || owner.ends_with(INF) {
        SUP.len()
    } else {
        3
    };
    let (prefix, name) = owner.split_at_checked(owner.len().checked_sub(len)?)?;
    let head = prefix.strip_suffix("<mrow><mspace/><mi>")?;
    if !head.ends_with("<munder>")
        || !matches!(
            (name, arrow),
            ("lim" | SUP | INF, true) | ("max" | "min" | "sup" | "inf", false)
        )
    {
        return None;
    }
    let write_base = |out: &mut String| {
        let open = match name {
            // A CM Roman p changes the lower baseline by 1.9444pt.
            // In lim inf the terminal f has no descender.
            SUP => {
                r#"<mpadded class="rm-compound-limit" width="3.06111em" height=".69444em" depth=".19444em">"#
            }
            INF => {
                r#"<mpadded class="rm-compound-limit" width="2.77223em" height=".69444em" depth="0">"#
            }
            // Rounded letters in max may add an entire pixel below
            // the baseline in WebKit. Only sup has a real descender.
            "sup" => r#"<mpadded class="rm-extremum rm-x-height" depth=".19444em">"#,
            "max" => r#"<mpadded class="rm-extremum rm-x-height" depth="0">"#,
            "min" | "inf" => r#"<mpadded class="rm-extremum" depth="0">"#,
            _ => return out.push_str(before),
        };
        let after = owner.len() + "</mi></mrow>".len();
        out.push_str(head);
        out.push_str(open);
        out.push_str(&before[head.len()..after]);
        out.push_str("</mpadded>");
        // Match the script's ascender and descender to the 7pt face.
        // The adjacent arrow still determines the minimum clearance.
        if matches!(name, SUP | INF) && "bdfghijklpqy".contains(c) {
            let height = match c {
                'i' | 'j' => ".6753em",
                'b' | 'd' | 'f' | 'h' | 'k' | 'l' => ".7057em",
                _ => ".43em",
            };
            let depth = if "fgjpqy".contains(c) { ".2603em" } else { "0" };
            write!(out, r#"<mrow><mpadded height="{height}" depth="{depth}">"#).unwrap();
            out.push_str(&before[after + "<mrow>".len()..]);
            out.push_str("</mpadded>");
        } else {
            out.push_str(&before[after..]);
        }
    };
    // A bare y after lim sup, for example, advances 0.036em farther
    // in TeX. Reuse the same italic corrections as horizontal accents.
    // A subscript suppresses this advance and gets its own script box.
    let finish = |out: &mut String, at: usize| {
        const APPLY: &str = r#"</mrow></munder><mo lspace="0.1667em">&ApplyFunction;</mo>"#;
        if matches!(name, SUP | INF)
            && let Some(tail) = operator[at..].strip_prefix(APPLY)
            && let Some(value) = tail.strip_prefix("<mi>")
            && let Some(letter) = value.chars().next()
            && "fgklpqrvwyz".contains(letter)
            && value[1..].starts_with("</mi></mrow>")
        {
            out.push_str(APPLY);
            write!(out, r#"<mi class="rm-kern-{letter}">{letter}</mi>"#).unwrap();
            return at + APPLY.len() + "<mi>y</mi>".len();
        }
        at
    };
    if arrow && let Some(digit) = target.strip_prefix("<msup><mn>") {
        // TeX places the signed limit 7pt below lim with a 1pt lower
        // reserve. The scriptscript sign is raised by 2pt from the digit.
        // Limit this correction to a single digit and a bare + or minus.
        if !digit.as_bytes().first()?.is_ascii_digit() {
            return None;
        }
        let sign = digit[1..].strip_prefix("</mn><mo>")?;
        let symbol = match sign.chars().next()? {
            '+' => "+",
            '−' => "−",
            _ => return None,
        };
        let rest = sign[symbol.len()..].strip_prefix("</mo></msup>")?;
        if !rest.starts_with("</mrow></munder>") {
            return None;
        }
        write_base(out);
        out.push_str(if symbol == "+" {
            r#"<mpadded class="rm-sided rm-positive" width="2.359em" height=".769em" depth=".08em">"#
        } else {
            r#"<mpadded class="rm-sided rm-negative" width="2.396em" height=".769em" depth=".08em">"#
        });
        out.push_str(&operator[..operator.len() - sign.len() - "<mo>".len()]);
        out.push_str(
            r#"<mpadded voffset="-.23em" height=".6em" depth=".166em"><mo lspace="0" rspace="0">"#,
        );
        out.push_str(symbol);
        out.push_str("</mo></mpadded></msup></mpadded>");
        return Some(finish(out, operator.len() - rest.len()));
    }
    let (open, end) = if arrow && target.starts_with("<mi>∞</mi></mrow></munder>") {
        (
            r#"<mpadded class="rm-approach-infinite" height=".636em" depth=".08em">"#,
            "<mi>∞</mi>".len(),
        )
    } else {
        let digit = target.strip_prefix("<mn>")?;
        if !digit.as_bytes().first()?.is_ascii_digit()
            || !digit[1..].starts_with("</mn></mrow></munder>")
        {
            return None;
        }
        let box_tag = if arrow {
            r#"<mpadded class="rm-approach-digit" height=".66em" depth=".08em">"#
        } else {
            r#"<mpadded class="rm-comparison" height=".698em" depth=".251em">"#
        };
        (box_tag, "<mn>0</mn>".len())
    };
    write_base(out);
    let consumed = operator.len() - target.len() + end;
    out.push_str(open);
    out.push_str(&operator[..consumed]);
    out.push_str("</mpadded>");
    Some(finish(out, consumed))
}

// Only rewrite math-core's exact three-operator ellipsis. A WebKit
// dictionary default on the first dot can put *both* thin spaces after
// it. Give the outer gaps their own advances and the dots equal pitch.
fn ellipsis(source: &str, before: &str, out: &mut String) -> Option<usize> {
    let (left, rest) = if let Some(tail) = source.strip_prefix("<mo>") {
        (true, tail)
    } else {
        (false, source.strip_prefix(r#"<mo lspace="0">"#)?)
    };
    let dot = rest.chars().next().filter(|d| matches!(d, '.' | '·'))?;
    let rest = rest
        .strip_prefix(dot)?
        .strip_prefix(r#"</mo><mo lspace="0" rspace="0.1667em">"#)?
        .strip_prefix(dot)?
        .strip_prefix("</mo>")?;
    let (right, rest) = if let Some(tail) = rest.strip_prefix(r#"<mo lspace="0">"#) {
        (true, tail)
    } else {
        (false, rest.strip_prefix(r#"<mo lspace="0" rspace="0">"#)?)
    };
    let rest = rest.strip_prefix(dot)?.strip_prefix("</mo>")?;
    const GAP: &str = r#"<mspace width=".16667em"></mspace>"#;
    out.push_str(before);
    if left {
        out.push_str(GAP);
    }
    out.push_str(r#"<mo lspace="0" rspace=".16667em">"#);
    out.push(dot);
    out.push_str(r#"</mo><mo lspace="0" rspace="0.1667em">"#);
    out.push(dot);
    out.push_str(r#"</mo><mo lspace="0" rspace="0">"#);
    out.push(dot);
    out.push_str("</mo>");
    if right {
        out.push_str(GAP);
    }
    Some(source.len() - rest.len())
}

fn mark_operators(html: String) -> String {
    let html = series::mark(integrals::mark(html));
    let html = mark_alignment_rows(mark_matrices(mark_display_shapes(roots::mark_chains(
        mark_degrees(html),
    ))));
    let mut start = 0;
    let mut out = String::new();
    let mut closing = None;
    for (index, _) in html.match_indices("<mo") {
        // The arrow in a one-sided limit consumes its nested sign too.
        if index < start {
            continue;
        }
        let tag = &html[index + 3..];
        if let Some(consumed) = macron::emit(&html[index..], &html[start..index], &mut out) {
            start = index + consumed;
            continue;
        }
        if let Some(consumed) = ellipsis(&html[index..], &html[start..index], &mut out) {
            start = index + consumed;
            continue;
        }
        // A math italic f advances .5972em before an ordinary parenthesis.
        // A named operator wraps its argument in an ApplyFunction row.
        // Leave roman text, primes, powers and stretchy fences alone.
        if tag.starts_with(r#" stretchy="false">(</mo>"#) {
            let prefix = &html[start..index];
            let wrapped = prefix.ends_with("&ApplyFunction;</mo><mi>f</mi></mrow>");
            let ending = if wrapped {
                "<mi>f</mi></mrow>"
            } else {
                "<mi>f</mi>"
            };
            if let Some(before) = prefix.strip_suffix(ending) {
                out.push_str(before);
                out.push_str(r#"<mi class="rm-kern-f">f</mi>"#);
                if wrapped {
                    out.push_str("</mrow>");
                }
                start = index;
            }
        }
        if let Some(consumed) = lower_limit(&html[start..index], &html[index..], &mut out) {
            start = index + consumed;
            continue;
        }
        // Both \overline and \underline use the combining low line.
        // As an accent it has no left or right operator spacing. Match
        // only the generated stretchy mark, never plain text or \bar.
        const LINE: &str = " stretchy=\"true\">\u{0332}</mo>";
        if let Some(tail) = tag.strip_prefix(LINE)
            && (tail.starts_with("</mover>") || tail.starts_with("</munder>"))
        {
            waves::line_base(&html[start..index], &mut out, tail.starts_with("</munder>"));
            out.push_str(r#"<mo class="rm-accent-line" lspace="0" rspace="0""#);
            out.push_str(LINE);
            start = index + 3 + LINE.len();
            continue;
        }
        if let Some((glyph, len)) = wide_accent(tag) {
            let prefix = &html[start..index];
            let wave = if glyph == "˜" {
                waves::flat_row(prefix, &mut out)
            } else {
                None
            };
            if wave.is_none() {
                out.push_str(prefix);
            }
            out.push_str(if let Some(mark) = wave {
                mark
            } else if glyph == "˜" && short_wave(&html[..index]) {
                r#"<mrow class="rm-wide rm-wave rm-short-wave"><mo>˜</mo>"#
            } else if glyph == "˜" {
                r#"<mrow class="rm-wide rm-wave"><mo>˜</mo>"#
            } else {
                r#"<mrow class="rm-wide rm-caron"><mo>ˇ</mo>"#
            });
            out.push_str(r#"<mspace width="0" height=".29em"></mspace><mtext aria-hidden="true"></mtext></mrow>"#);
            start = index + 3 + len;
            continue;
        }
        // Preserve generated lspace/rspace (e.g. next to punctuation).
        // Never change an explicit \big, \Bigg or fixed-size operator.
        if !(tag.starts_with('>') || tag.starts_with(" lspace=") || tag.starts_with(" rspace=")) {
            continue;
        }
        let Some((attrs, body)) = tag.split_once('>') else {
            continue;
        };
        if attrs.contains("stretchy") || attrs.contains("size") {
            continue;
        }
        // Keep the original operator for unstyled readers. The empty
        // sibling slots reserve TeX's minimum width and paint its curve.
        if body.starts_with("⏞</mo></mover>") || body.starts_with("⏟</mo></munder>") {
            let end = html.len() - body.len() + "⏞</mo>".len();
            let under = body.starts_with('⏟');
            waves::brace_row(&html[start..index], &mut out, under);
            out.push_str(&html[index..end]);
            out.push_str(r#"<mspace width="0"></mspace><mtext aria-hidden="true"></mtext></mrow>"#);
            start = end;
            if let Some((close, label)) = waves::count_label(&html[end..], under) {
                out.push_str(close);
                out.push_str(label);
                start += close.len() + "<mrow>".len();
            }
            continue;
        }
        let attribute = if closing == Some(index) {
            closing = None;
            r#" class="rm-angle" stretchy="false""#
        } else if body.starts_with("⟨</mo>") && html[..index].ends_with("<mrow>") {
            let Some(end) = flat_angle_end(&html, body) else {
                continue;
            };
            closing = Some(end);
            r#" class="rm-angle" stretchy="false""#
        } else if body.starts_with("(</mo><mfrac")
            || rounds::before_shifted_fraction(body)
            || (body.starts_with(")</mo>") && html[..index].ends_with("</mfrac>"))
        {
            r#" class="rm-round""#
        } else {
            continue;
        };
        if start == 0 {
            out.reserve(html.len() + 40);
        }
        out.push_str(&html[start..index + 3]);
        out.push_str(attribute);
        start = index + 3;
    }
    if start == 0 {
        return rounds::size(html);
    }
    out.push_str(&html[start..]);
    rounds::size(out)
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn overlines_and_underlines_stay_with_their_base_in_scripts_and_groups() {
        let expr = r"\overline{x}+\underline{AB}+\overline{\overline{i}}+a_{\underline{g}}+\bar{x}";
        for delim in ["$", "$$"] {
            let html = &render(&format!("{delim}{expr}{delim}"), true)[0].html;
            let mark = "<mo class=\"rm-accent-line\" lspace=\"0\" rspace=\"0\" stretchy=\"true\">\u{0332}</mo>";
            assert_eq!(html.matches(mark).count(), 5, "{html}");
            assert_eq!(html.matches("rm-macron").count(), 1, "{html}");
            assert!(html.contains(r#"<mi class="rm-kern-B">B</mi>"#));
            assert!(html.contains(r#"<mi class="rm-kern-g">g</mi>"#));
            assert!(html.contains(&format!("{mark}</mover>{mark}</mover>")));
            assert!(html.contains(&format!("{mark}</munder></msub>")));
        }
    }

    #[test]
    fn low_line_is_not_decorated_outside_generated_stretchy_accents() {
        let raw = concat!(
            "<mtext>a\u{0332}</mtext><mo stretchy=\"true\">\u{0332}</mo>",
            "<mover><mi>x</mi><mo stretchy=\"false\">\u{0332}</mo></mover>"
        );
        assert_eq!(super::mark_operators(raw.into()), raw);
    }

    #[test]
    fn compound_limit_terminal_italics_do_not_add_space_before_indices() {
        let html = &render(
            r"$$\limsup_{y\to\infty}y+\liminf_{x\to0^-}k+\liminf_{n\to\infty}y_n$$",
            false,
        )[0]
        .html;
        assert_eq!(html.matches("rm-kern-y").count(), 1, "{html}");
        assert_eq!(html.matches("rm-kern-k").count(), 1);
        assert_eq!(html.matches("rm-single-index").count(), 1);
        assert_eq!(html.matches("&ApplyFunction;").count(), 3);
    }

    #[test]
    fn compound_limits_preserve_builtin_names_and_real_script_depth() {
        let sample =
            r"\limsup_{n\to\infty}x_n+\liminf_{k\to\infty}x_k+\limsup_{j\to0}x+\liminf_{x\to1^-}x";
        let html = &render(&format!("$$ {sample} $$"), false)[0].html;
        assert_eq!(html.matches("rm-compound-limit").count(), 4, "{html}");
        assert_eq!(html.matches("lim\u{2009}sup").count(), 2);
        assert_eq!(html.matches("lim\u{2009}inf").count(), 2);
        assert_eq!(html.matches("rm-approach-infinite").count(), 2);
        assert_eq!(html.matches("rm-approach-digit").count(), 1);
        assert_eq!(html.matches("rm-sided").count(), 1);
        assert!(html.contains(r#"depth=".2603em"><mi>j</mi>"#));
        assert!(html.contains(r#"height=".7057em" depth="0"><mi>k</mi>"#));
        assert_eq!(
            html.matches("<mpadded").count(),
            html.matches("</mpadded>").count()
        );
        for control in [
            r"$\limsup_{n\to\infty}x_n$",
            r"$$\liminf_{n\to12}x+\limsup_{x\to-1}x+\limsup_{x\to0^2}x$$",
            r"$$\operatorname*{limsup}_{n\to\infty}x_n+\limsup_{x\ge0}x$$",
        ] {
            let html = &render(control, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-compound-limit"),
                "{html}"
            );
        }
    }

    #[test]
    fn simple_comparison_limits_distinguish_rounded_letters_from_descenders() {
        let good = r"\max_{x\ge0}f(x)+\min_{t\leq1}t+\sup_{\alpha\le2}x+\inf_{y\ge3}y";
        let other =
            r"\max_{x>0}x+\min_{0\leq i\leq n}i+\lim_{x\ge0}x+\max_{y\ge12}y+\sup_{i\ge0^+}i";
        let html = &render(&format!("$${good}+{other}$$"), false)[0].html;
        assert_eq!(html.matches("rm-comparison").count(), 4, "{html}");
        assert_eq!(html.matches("rm-extremum").count(), 4, "{html}");
        assert_eq!(html.matches("rm-x-height").count(), 2, "{html}");
        assert_eq!(html.matches(r#"depth=".19444em""#).count(), 1, "{html}");
        assert!(html.contains(r#"depth=".19444em"><mrow><mspace/><mi>sup</mi></mrow></mpadded>"#));
        assert_eq!(html.matches("</mpadded>").count(), 8);
    }

    #[test]
    fn italic_f_correction_only_precedes_an_ordinary_parenthesis() {
        let positive = r"f(x_1)+f(f(x))+\max_{x\ge0} f(x)+2f(y)";
        let controls = r"\mathrm{f}(x)+\text{f(x)}+f'(x)+f^2(x)+g(x)+f\left(x\right)";
        for (delim, inline) in [("$$", false), ("$", true)] {
            let text = format!("{delim}{positive}+{controls}{delim}");
            let html = &render(&text, inline)[0].html;
            let marker = r#"<mi class="rm-kern-f">f</mi>"#;
            assert_eq!(html.matches(marker).count(), 5, "{html}");
            assert!(html.contains(&format!("&ApplyFunction;</mo>{marker}</mrow>")));
        }
    }

    #[test]
    fn approach_arrows_only_change_single_step_limits() {
        let main = r"\lim_{x\to0}x+\lim_{n\to\infty}a_n+\lim_{\theta\to1}\theta";
        let control = r"x\to0+\lim_{x\to0^2}x+\lim_{x\to12}x+\lim_{x\to-\infty}x+\max_{x\to0}x";
        let html = &render(&format!("$${main}+{control}$$"), false)[0].html;
        assert_eq!(html.matches("rm-approach-digit").count(), 2, "{html}");
        assert_eq!(html.matches("rm-approach-infinite").count(), 1, "{html}");
        assert_eq!(html.matches("→").count(), 8);
        assert_eq!(html.matches("</mpadded></mrow></munder>").count(), 3);
        // The separate a_n term contributes its box, base and index.
        assert_eq!(html.matches("rm-single-index").count(), 1);
        assert_eq!(html.matches("<mpadded").count(), 6);
        assert_eq!(html.matches("</mpadded>").count(), 6);
        assert!(html.contains("<mn>0</mn></mpadded></mrow></munder>"));
        assert!(html.contains("<mi>∞</mi></mpadded></mrow></munder>"));
    }

    #[test]
    fn preserve_minus_metrics_in_display_numerators_only() {
        for text in [
            r"$$\frac{e^{-x}}x$$",
            r"$$\frac{a-e^{-t}}t$$",
            r"$$\lim_{x\to0^+}\frac{1-e^{-x}}{x}$$",
            r"$$\frac{e^{-n}-1}{n}+\frac{1+e^{-n}}n$$",
        ] {
            let html = &render(text, false)[0].html;
            assert_eq!(
                html.matches("rm-neg-exp").count(),
                text.matches(r"\frac").count(),
                "{html}"
            );
            assert_eq!(
                html.matches("<mpadded").count(),
                html.matches("</mpadded>").count()
            );
        }
        for text in [
            r"$\frac{e^{-x}}x$",
            r"$$\frac1{e^{-x}}$$",
            r"$$\frac{e^{-2x}}x$$",
            r"$$\frac{e^{-y}}x$$",
            r"$$\frac{2^{-x}}x$$",
            r"$$e^{-x}$$",
            r"$$\frac{1}{\frac{e^{-x}}{x}}$$",
            r"$$\frac{e^{+x}}{x}$$",
        ] {
            let html = &render(text, true)[0].html;
            assert!(
                html.contains("<msup>") && !html.contains("rm-neg-exp"),
                "{html}"
            );
        }
    }

    #[test]
    fn one_sided_limits_preserve_each_sign_and_ignore_other_powers() {
        let main = r"\lim_{x\to0^+}x+\lim_{t\to1^{-}}t";
        let control =
            r"\lim_{x\to a^+}x+\lim_{x\to12^-}x+\lim_{x\to0^{++}}x+\max_{x\to0^-}x+x^{0^+}";
        let html = &render(&format!("$$ {main}+{control}$$"), false)[0].html;
        assert_eq!(html.matches("rm-sided").count(), 2, "{html}");
        assert_eq!(html.matches("rm-positive").count(), 1);
        assert_eq!(html.matches("rm-negative").count(), 1);
        for sign in ["+", "−"] {
            assert!(html.contains(&format!(
                ">{sign}</mo></mpadded></msup></mpadded></mrow></munder>"
            )));
        }
        assert_eq!(html.matches("→").count(), 6);
        assert_eq!(
            html.matches("<msup>").count(),
            html.matches("</msup>").count()
        );
        assert_eq!(
            html.matches("<mpadded").count(),
            html.matches("</mpadded>").count()
        );
    }

    #[test]
    fn two_row_matrix_fences_skip_scripts_and_complex_cells() {
        for name in ["pmatrix", "bmatrix", "Bmatrix", "pmatrix*", "bmatrix*"] {
            let opt = if name.ends_with('*') { "[r]" } else { "" };
            let text = format!(r"$$\begin{{{name}}}{opt}1&22\\333&4\end{{{name}}}$$");
            let html = &render(&text, false)[0].html;
            assert!(html.contains("rm-matrix-fence"), "{html}");
            assert_eq!(html.matches("rm-skip-small").count(), 2, "{html}");
            assert_eq!(html.contains("rm-matrix-curly"), name == "Bmatrix");
            assert_eq!(html.contains("data-columns"), name.ends_with('*'));
        }
        for text in [
            r"$\begin{pmatrix}a\\b\end{pmatrix}$",
            r"$$\begin{pmatrix}a\\b\\c\end{pmatrix}$$",
            r"$$\begin{pmatrix}a\\\frac{1}{2}\end{pmatrix}$$",
            r"$$\begin{vmatrix}a\\b\end{vmatrix}$$",
            r"$$\begin{cases}a&x>0\\b&x<0\end{cases}$$",
            r"$$\sqrt{\begin{pmatrix}1\\2\end{pmatrix}}$$",
        ] {
            let html = &render(text, true)[0].html;
            assert!(
                html.contains("<mtable") && !html.contains("rm-matrix-fence"),
                "{html}"
            );
        }
    }

    #[test]
    fn direct_strict_comparisons_preserve_entities_and_ignore_text_and_limits() {
        let html = &render(r"$$\textnormal{if }0<x<1,\quad x>0$$", false)[0].html;
        assert_eq!(
            html.matches(r#"class="rm-inequality">&lt;</mo>"#).count(),
            2,
            "{html}"
        );
        assert_eq!(
            html.matches(r#"class="rm-inequality">&gt;</mo>"#).count(),
            1,
            "{html}"
        );
        for text in [
            r"$x>0$",
            r"$$x\ge0$$",
            r"$$a\le b$$",
            r"$$\sum_{i<j}x_i$$",
            r"$$\frac{x<y}{2}$$",
            r"$$\text{<tag>}$$",
        ] {
            let html = &render(text, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-inequality"),
                "{html}"
            );
        }
    }

    #[test]
    fn text_subscripts_mark_low_bases_only() {
        for (base, marked) in [
            ("x", true),
            ("v", true),
            ("y", false),
            ("f", false),
            ("i", false),
            ("T", false),
        ] {
            for command in ["mbox", "text", "textnormal"] {
                let source = format!(r"$$ {base}_{{\{command}{{avg}}}}$$");
                let html = &render(&source, false)[0].html;
                assert_eq!(html.contains("rm-script-low"), marked, "{html}");
                assert!(
                    html.contains(&format!(">{base}</mi>")) && html.contains("<mtext>avg</mtext>")
                );
            }
        }
        for text in [
            r"$x_{\text{avg}}$",
            r"$$x_{\text{均值}}$$",
            r"$$x_{1,2}$$",
            r"$$\frac{x_{\text{abc}}}{2}$$",
        ] {
            assert!(!render(text, true)[0].html.contains("rm-script-low"));
        }
    }

    #[test]
    fn full_size_subscripts_follow_their_text_height() {
        for (label, class) in [
            ("max", "rm-box-round"),
            ("avg", "rm-box-descender"),
            ("min", "rm-box-tall"),
            ("left", "rm-box-tall rm-box-depth"),
            ("right", "rm-box-tall rm-box-depth"),
            ("ref", "rm-box-tall rm-box-depth rm-box-final-f"),
            ("eff", "rm-box-tall rm-box-depth rm-box-final-f"),
            ("x", "rm-box-flat"),
        ] {
            let html = &render(&format!(r"$$x_{{\mbox{{{label}}}}}$$"), false)[0].html;
            assert!(
                html.contains(&format!(r#"<msub class="{class}">"#)),
                "{html}"
            );
            assert!(html.contains(&format!("<mtext>{label}</mtext>")), "{html}");
        }
        for source in [
            r"$x_{\mbox{max}}$",
            r"$$x_{\mbox{样本}}$$",
            r"$$x_{\mbox{max speed}}$$",
            r"$$x_{\mbox{fit}}$$",
            r"$$x_{\text{max}}$$",
            r"$$x_{\mbox{<img>}}$$",
            r"$$\frac{x_{\mbox{max}}}{b}$$",
        ] {
            let html = &render(source, true)[0].html;
            assert!(
                html.contains("<mtext>") && !html.contains("rm-box-"),
                "{html}"
            );
        }
    }

    #[test]
    fn short_text_subscripts_keep_one_run_and_never_adjust_mbox_or_cjk() {
        for label in [
            "avg", "max", "min", "f", "left", "right", "rms", "eff", "final", "ffff",
        ] {
            let html = &render(&format!(r"$$x_{{\textnormal{{{label}}}}}$$"), false)[0].html;
            assert!(
                html.contains("rm-label") && html.contains(&format!("<mtext>{label}</mtext>")),
                "{html}"
            );
        }
        for text in [
            r"$x_{\text{avg}}$",
            r"$$x_{\text{中文}}$$",
            r"$$x_{\text{中a}}$$",
            r"$$x_{\mbox{avg}}$$",
            r"$$x_{\text{max speed}}$$",
            r"$$x_{\text{outsideourprofile}}$$",
            r"$$\frac{x_{\text{avg}}}{b}$$",
            r"$$x_{\text{<img>}}$$",
        ] {
            let html = &render(text, true)[0].html;
            assert!(
                html.contains("<mtext>") && !html.contains("rm-label"),
                "{html}"
            );
        }
    }

    #[test]
    fn struts_are_per_ams_row_and_skip_tag_and_matrix_cells() {
        let text = r"$$\begin{alignedat}{2}\begin{matrix}1&2\\3&4\end{matrix}&=A&x&=1\\[3pt]b&=2&x&=3\end{alignedat}$$";
        let html = &render(text, false)[0].html;
        assert_eq!(html.matches("data-ams-rows").count(), 1, "{html}");
        assert_eq!(html.matches("depth=\".36em\"").count(), 2);
        assert!(html.contains("rm-alignat") && html.contains("--rm-skip:0.30000em"));
        let matrix = html
            .split_once(r#"<mtable displaystyle="false""#)
            .unwrap()
            .1
            .split_once("</mtable>")
            .unwrap()
            .0;
        assert!(!matrix.contains("depth="));
        for raw in [
            r"\begin{equation}x=1\end{equation}",
            r"\begin{cases}a&b\\c&d\end{cases}",
            r"\begin{array}{rl}a&b\\c&d\end{array}",
            r"\begin{align}x&=1\\y&=2\end{align}",
        ] {
            let html = &render(&format!("$${raw}$$"), false)[0].html;
            assert!(
                html.contains("<mtable") && !html.contains("data-ams-rows"),
                "{html}"
            );
        }
    }

    #[test]
    fn short_wave_geometry_is_for_one_letter_or_digit_only() {
        let html=&render(r"$$\widetilde{x}+\widetilde{2}+\widetilde{\alpha}+\widetilde{12}+\widetilde{xy}+\widecheck{x}+\utilde{x}+\tilde{x}$$",false)[0].html;
        assert_eq!(html.matches("rm-short-wave").count(), 3, "{html}");
        assert_eq!(html.matches("rm-wide rm-wave").count(), 6, "{html}");
        assert_eq!(html.matches("rm-wide rm-caron").count(), 1);
    }

    #[test]
    fn short_radicals_keep_italic_clearance_and_descenders_distinct() {
        let expr = r"\sqrt{y}\sqrt{z}\sqrt{k}\sqrt{\theta}\sqrt{\sigma}\sqrt[3]{p}\sqrt{i}\sqrt{x}";
        for (delim, inline) in [("$", true), ("$$", false)] {
            let html = &render(&format!("{delim}{expr}{delim}"), inline)[0].html;
            if inline {
                // The two measured advances replace the shared .04em gap.
                assert_eq!(html.matches("rm-italic-base").count(), 3, "{html}");
                assert!(html.contains(r#"rm-kern-k rm-short-root rm-ascender">k"#));
                assert!(html.contains(r#"style="--rm-ic:.028em">θ"#));
            } else {
                assert_eq!(html.matches("rm-italic-base").count(), 5, "{html}");
            }
            assert_eq!(html.matches("rm-descending-root").count(), 2, "{html}");
            assert!(
                html.contains(r#"rm-italic-base rm-descending-root">y"#),
                "{html}"
            );
        }
        let nested = &render(r"$\frac{\sqrt{y}}{\sqrt{\theta}}$", true)[0].html;
        assert!(!nested.contains("rm-italic-base") && !nested.contains("rm-descending-root"));
    }

    #[test]
    fn compact_square_roots_are_limited_to_known_short_glyphs() {
        let expr = r"\sqrt{x}\sqrt{A}\sqrt{12.5}\sqrt{\alpha}\sqrt{\sqrt{1}}";
        for (delim, inline) in [("$", true), ("$$", false)] {
            let html = &render(&format!("{delim}{expr}{delim}"), inline)[0].html;
            assert_eq!(html.matches("rm-short-root").count(), 5, "{html}");
            assert!(html.contains(r#"><msqrt><mn class="rm-short-root">1</mn></msqrt></msqrt>"#));
        }
        for tall in [
            r"Q",
            r"f",
            r"j",
            r"\beta",
            "字",
            r"x^2",
            r"a+b",
            r"\frac ab",
            r"\sum",
            r"\text{x}",
        ] {
            let html = &render(&format!("$$\\sqrt{{{tall}}}$$"), false)[0].html;
            assert!(
                html.contains("<msqrt") && !html.contains("rm-short-root"),
                "{html}"
            );
        }
    }

    #[test]
    fn indexed_root_spacing_requires_a_short_base_and_one_plain_degree() {
        for (index, spacing) in [
            ("3", ""),
            ("i", " rm-index-thin"),
            ("k", " rm-index-letter"),
            ("n", " rm-index-medium"),
            ("M", " rm-index-wide"),
            ("A", " rm-index-capital"),
        ] {
            let text = format!(r"$$\sqrt[{index}]{{x}}$$");
            let html = &render(&text, false)[0].html;
            assert!(
                html.contains(&format!(
                    r#"<mi class="rm-short-root{spacing} rm-x-height">x</mi>"#
                )),
                "{html}"
            );
        }
        for expr in [
            r"\sqrt[n^2]{x}",
            r"\sqrt[12]{x}",
            r"\sqrt[3]{Q}",
            r"\sqrt[3]{x^2}",
            r"\sqrt[3]{\frac{x}{y}}",
        ] {
            let html = &render(&format!("$${expr}$$"), false)[0].html;
            assert!(
                html.contains("<mroot") && !html.contains("rm-short-root"),
                "{html}"
            );
        }
    }

    #[test]
    fn root_clearance_distinguishes_x_height_from_depth_and_ascenders() {
        let text = r"$$\sqrt{x} + \sqrt[n]{y} + \sqrt{b} + \sqrt{\pi} + \sqrt{x+y}$$";
        let html = &render(text, false)[0].html;
        assert_eq!(html.matches("rm-x-height").count(), 2);
        assert_eq!(html.matches("rm-ascender").count(), 1);
        assert_eq!(html.matches("rm-intermediate").count(), 1);
        assert_eq!(html.matches("rm-short-root").count(), 4);
    }

    #[test]
    fn plain_matrices_use_struts_only_for_simple_unstyled_cells() {
        for expr in [
            r"\begin{matrix}1&2\\3&4\end{matrix}",
            r"\sqrt[3]{\begin{matrix}a&b\\c&d\end{matrix}}",
        ] {
            let html = &render(&format!("$$\n{expr}\n$$"), false)[0].html;
            assert!(html.contains(r#"class="rm-matrix""#), "{html}");
            assert_eq!(
                html.matches(r#"<mtd><mpadded height=".84em" depth=".36em">"#)
                    .count(),
                4
            );
            assert_eq!(html.matches("</mpadded></mtd>").count(), 4);
        }
        for expr in [
            r"\begin{matrix}\frac ab&x\\y&z\end{matrix}",
            r"\begin{cases}1&x>0\\0&x<0\end{cases}",
            r"\begin{smallmatrix}1&2\\3&4\end{smallmatrix}",
        ] {
            let html = &render(&format!("$$\n{expr}\n$$"), false)[0].html;
            assert!(
                html.contains("<mtable") && !html.contains("rm-matrix"),
                "{html}"
            );
        }
    }

    #[test]
    fn wide_accents_work_in_scripts_without_changing_narrow_accents_or_text() {
        let expr = r"\widetilde{x_i}+\widecheck{\utilde{ABC}}+\tilde{a}+\check{b}+\text{ˇ˜}";
        for (delim, inline) in [("$", true), ("$$", false)] {
            let html = &render(&format!("{delim}{expr}{delim}"), inline)[0].html;
            assert_eq!(html.matches("rm-wide rm-wave").count(), 2, "{html}");
            assert_eq!(html.matches("rm-wide rm-caron").count(), 1);
            assert!(html.contains("<munder accentunder=\"true\">"));
            assert!(html.contains(r#"stretchy="false">ˇ</mo>"#));
            assert!(html.contains(r#"stretchy="false">˜</mo>"#));
            assert!(html.contains("<mtext>ˇ˜</mtext>"));
        }
    }

    #[test]
    fn only_simple_degrees_get_the_radical_layout_adjustment() {
        let good = r"$$\sqrt[3]{1+\sqrt[n]{x}}+\sqrt[12]{x}+\sqrt[n^2]{y}+\sqrt[n+1]{z}$$";
        let html = &render(good, false)[0].html;
        assert_eq!(html.matches("rm-degree").count(), 2, "{html}");
        assert!(html.contains(r#"<mn class="rm-degree">3</mn>"#));
        assert!(html.contains(r#"<mi class="rm-degree">n</mi>"#));
        assert!(html.contains("<mn>12</mn>"));
    }

    #[test]
    fn scalable_fences_preserve_explicit_sizes_and_punctuation_spacing() {
        let source = r"$$w\left\langle x,y\right\rangle,\langle x,y\rangle+\bigl\langle x,y\bigr\rangle+\binom{n}k$$";
        let html = &render(source, false)[0].html;
        assert_eq!(html.matches("rm-angle").count(), 2, "{html}");
        assert_eq!(html.matches("rm-round").count(), 2);
        assert!(html.contains(r#"class="rm-angle" stretchy="false" lspace="0.1667em""#));
        assert!(html.contains(r#"class="rm-angle" stretchy="false" rspace="0.1667em""#));
        assert!(html.contains(r#"stretchy="false">⟨"#));
        assert!(html.contains(r#"minsize="1.2em" maxsize="1.2em">⟩"#));
    }

    #[test]
    fn do_not_shrink_tall_operators_or_nested_outer_fences() {
        for body in [
            r"\int x",
            r"\sum x",
            r"\sqrt{x}",
            r"x^2",
            r"\frac{x}{y}",
            r"\begin{matrix}a\\b\end{matrix}",
        ] {
            let source = [r"$$\left\langle ", body, r",z\right\rangle$$"].concat();
            assert!(
                !render(&source, false)[0].html.contains("rm-angle"),
                "{body}"
            );
        }
        let source = r"$$\left\langle \left\langle x,y\right\rangle,z\right\rangle$$";
        assert_eq!(render(source, false)[0].html.matches("rm-angle").count(), 2);
    }

    #[test]
    fn nested_braces_keep_original_mathml_semantics_and_literal_text() {
        let source = r"$$\overbrace{\underbrace{x+y}_a+z}^b\text{⏞⏟}+\hat v$$";
        let html = &render(source, false)[0].html;
        assert_eq!(html.matches("rm-brace").count(), 2);
        assert!(html.contains(r#"<mrow class="rm-brace"><mo>⏞</mo>"#));
        assert!(html.contains(r#"<mrow class="rm-brace"><mo>⏟</mo>"#));
        assert!(html.contains("</mtext></mrow></mover>"));
        assert!(html.contains("</mtext></mrow></munder>"));
        assert!(html.contains("<mtext>⏞⏟</mtext>"));
        assert!(html.contains("<mi>v</mi>"));
    }
}
