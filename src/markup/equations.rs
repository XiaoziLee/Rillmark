//! Convert only equations emitted by Markdown, as one document. This lets a
//! reference precede a label and prevents code samples from taking a number.
mod ams;
mod archive;
mod chemistry;
mod compact;
mod layout;
mod limit_variants;
mod optional;
mod references;
mod scripts;
use super::{Block, escape};
use math_core::{
    ConvertResult, InteractiveDocument, LatexError, LatexToMathML, MathCoreConfig, MathDisplay,
    TaggingStrategy,
};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;

/// Independent Markdown runs share a single TeX document. Parsing them
/// separately keeps offsets local and avoids joining lists or Markdown fences.
#[derive(Default, Deserialize)]
#[serde(default)]
pub(crate) struct MathWindow {
    runs: Vec<String>,
    references: super::Definitions,
    scan: bool,
    locate: bool,
    // Editing one run still uses the complete TeX document. Other runs
    // return reading HTML with no editor marks, even on conversion errors.
    #[serde(rename = "locateRun")]
    locate_run: Option<usize>,
    before: Vec<(String, bool)>,
    after: Vec<(String, bool)>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum MathOutput {
    Groups(Vec<Vec<Block>>),
    // Relative block offset, TeX, display flag. No surrounding Markdown
    // text, rendered HTML, or large embedded images enter the index.
    Index(Vec<Vec<(usize, String, bool)>>),
}

thread_local! {
    static LAST_WINDOW: RefCell<Option<((TaggingStrategy,bool),InteractiveDocument)>> = const { RefCell::new(None) };
}

// Use the TeX parser to expand arguments, including nested groups and row
// breaks. AMS defines \substack as a centered, script-size subarray.
// The opt-in physics definitions also participate in the window cache key.
fn builtin_macros(physics: bool) -> Vec<(String, String)> {
    let mut macros = vec![
        (
            "substack".into(),
            r"\begin{subarray}{c}#1\end{subarray}".into(),
        ),
        // amstext scales \textnormal with math style. An \mbox keeps the
        // surrounding paragraph's size, including in nested subscripts.
        ("textnormal".into(), r"\text{#1}".into()),
        ("mbox".into(), r"{\textstyle\text{#1}}".into()),
        // Unlike \int and \oint, the underlying TeX operators accept
        // movable limits by default. A later explicit policy still wins.
        ("intop".into(), r"\int\displaylimits".into()),
        ("ointop".into(), r"\oint\displaylimits".into()),
        ("ref".into(), references::EXPANSION.into()),
    ];
    macros.extend(limit_variants::macros());
    macros.extend(
        ams::mathop::MACROS
            .iter()
            .map(|&(name, body)| (name.into(), body.into())),
    );
    if !physics {
        return macros;
    }
    macros.extend(
        ams::derivatives::MACROS
            .iter()
            .map(|&(name, body)| (name.into(), body.into())),
    );
    macros.extend(
        [
            ("abs", r"\left|#1\right|"),
            ("norm", r"\left\Vert#1\right\Vert"),
            ("bra", r"\left\langle#1\right|"),
            ("ket", r"\left|#1\right\rangle"),
            ("braket", r"\left\langle#1\middle|#2\right\rangle"),
            ("ev", r"\left\langle#1\right\rangle"),
            ("comm", r"\left[#1,#2\right]"),
            ("acomm", r"\left\{#1,#2\right\}"),
            ("vb", r"\mathbf{#1}"),
            ("order", r"\mathcal{O}\left(#1\right)"),
        ]
        .into_iter()
        .map(|(name, value)| (name.to_owned(), value.to_owned())),
    );
    macros
}

fn config(tags: TaggingStrategy) -> MathCoreConfig {
    MathCoreConfig {
        tags,
        id_prefix: "rm-eq-".to_string(),
        global_group: true,
        // In 0.9.1 this gates only widetilde, utilde and widecheck.
        // layout::mark_operators supplies their cross-engine geometry.
        allow_unreliable_rendering: true,
        // Keep TeX's separately spaced dots and colon relations. Latin
        // Modern's single Unicode ellipsis is too narrow in long sums.
        unicode_substitution: math_core::UnicodeSubstitution::Never,
        ..Default::default()
    }
}

fn snippet((tex, block): &(String, bool)) -> (&str, MathDisplay) {
    (
        tex,
        if *block {
            MathDisplay::Block
        } else {
            MathDisplay::Inline
        },
    )
}

// The cache never supplies implicit document state. Diff against the complete
// ordered snippet list on every call, including the first call after a switch.
fn update(
    doc: &mut InteractiveDocument,
    next: &[(&str, MathDisplay)],
    physics: bool,
) -> optional::Prepared {
    // Assemble defaults only after the full *available* formula context
    // has been collected. Indexed snippets must retain their original form
    // so an earlier changed definition can affect a later page.
    let defaults = optional::Prepared::compile(next.iter().map(|row| row.0), physics);
    let rows = defaults.replaced(next.iter().copied());
    splice(doc, rows.as_deref().unwrap_or(next));
    defaults
}

fn splice(doc: &mut InteractiveDocument, next: &[(&str, MathDisplay)]) {
    let overlap = doc.len().min(next.len());
    let same = (0..overlap)
        .take_while(|&i| doc.source(i) == Some(next[i]))
        .count();
    if same == doc.len() && same == next.len() {
        return;
    }
    let tail = (0..overlap - same)
        .take_while(|&i| doc.source(doc.len() - 1 - i) == Some(next[next.len() - 1 - i]))
        .count();
    doc.splice(
        same..doc.len() - tail,
        next[same..next.len() - tail]
            .iter()
            .map(|&(tex, mode)| (tex.to_owned(), mode)),
    );
}

impl MathWindow {
    #[cfg(test)]
    pub(crate) fn render(self, inline: bool, tags: TaggingStrategy) -> MathOutput {
        self.render_with(inline, tags, super::Syntax::default())
    }
    pub(crate) fn render_with(
        self,
        inline: bool,
        tags: TaggingStrategy,
        syntax: super::Syntax,
    ) -> MathOutput {
        let mut equations = Equations::default();
        let mut groups = Vec::with_capacity(self.runs.len());
        for (i, text) in self.runs.iter().enumerate() {
            equations.locate = self.locate && !self.scan && self.locate_run.is_none_or(|n| i == n);
            let start = equations.snippets.len();
            groups.push(super::parse_blocks(
                text,
                inline,
                &mut equations,
                syntax,
                &self.references,
            ));
            if equations.locate {
                if self.locate_run.is_some() {
                    equations.diagnostics.start = start;
                }
                equations.diagnostics.end = equations.snippets.len();
            }
        }
        if self.scan {
            let mut snippets = equations.snippets.into_iter();
            let mut output = Vec::with_capacity(groups.len());
            for blocks in groups {
                let mut items = Vec::new();
                for block in blocks {
                    for (tex, mode) in snippets.by_ref().take(block.html.matches(SLOT).count()) {
                        items.push((block.start, tex, mode == MathDisplay::Block));
                    }
                }
                output.push(items);
            }
            debug_assert!(snippets.next().is_none());
            return MathOutput::Index(output);
        }
        LAST_WINDOW.with_borrow_mut(|cache| {
            if self.runs.is_empty() {
                *cache = None;
                return;
            }
            if equations.snippets.is_empty() {
                return;
            }
            let key = (tags, syntax.physics);
            if cache.as_ref().is_none_or(|(mode, _)| *mode != key) {
                let doc = InteractiveDocument::new(config(tags), builtin_macros(syntax.physics))
                    .expect("valid built-in macros");
                *cache = Some((key, doc));
            }
            let doc = &mut cache.as_mut().unwrap().1;
            let next: Vec<_> = self
                .before
                .iter()
                .map(snippet)
                .chain(
                    equations
                        .snippets
                        .iter()
                        .map(|(s, mode)| (s.as_str(), *mode)),
                )
                .chain(self.after.iter().map(snippet))
                .collect();
            let defaults = update(doc, &next, syntax.physics);
            let results = (self.before.len()..self.before.len() + equations.snippets.len())
                .map(|i| doc.get(i));
            equations.fill(
                groups.iter_mut().flatten(),
                results,
                &defaults,
                self.before.len(),
            );
        });
        MathOutput::Groups(groups)
    }
}

// Markdown HTML and literal text are escaped before this pass. MathML is
// inserted *after* splitting, so even TeX annotations cannot create slots.
const SLOT: &str = "<!--rillmark-equation-->";
#[derive(Default)]
pub(super) struct Equations {
    pub(super) locate: bool,
    diagnostics: std::ops::Range<usize>,
    pub(super) positions: Option<Vec<[usize; 2]>>,
    pub(super) physics: bool,
    pub(super) math_breaks: bool,
    snippets: Vec<(String, MathDisplay)>,
    rewrites: std::collections::BTreeMap<usize, ams::Source>,
    fallback: Vec<String>,
    bare: Vec<bool>,
}

// Only an editing request opts into these wrappers. Markdown and rendered
// text can contain the same expression many times, including in code or an
// image description. The event that actually emitted a slot owns the range.
pub(super) struct InlineLocations<'a> {
    text: &'a str,
    byte: usize,
    utf16: usize,
    events: Vec<(usize, std::ops::Range<usize>)>,
}
impl<'a> InlineLocations<'a> {
    pub(super) fn new(text: &'a str) -> Self {
        Self {
            text,
            byte: 0,
            utf16: 0,
            events: Vec::new(),
        }
    }
    pub(super) fn next_block(&mut self) {
        self.events.clear();
    }
    pub(super) fn record(&mut self, event: usize, body: std::ops::Range<usize>) {
        // A completed \(…\) replaces the events between its delimiters.
        while self.events.last().is_some_and(|(i, _)| *i >= event) {
            self.events.pop();
        }
        self.events.push((event, body));
    }
    pub(super) fn wrap(
        &mut self,
        event: usize,
        slot: &str,
        positions: &mut Option<Vec<[usize; 2]>>,
    ) -> Option<String> {
        let found = self.events.binary_search_by_key(&event, |(i, _)| *i).ok()?;
        let range = &self.events[found].1;
        let start = self.utf16
            + self
                .text
                .get(self.byte..range.start)?
                .encode_utf16()
                .count();
        let end = start + self.text.get(range.clone())?.encode_utf16().count();
        self.byte = range.end;
        self.utf16 = end;
        if let Some(positions) = positions {
            positions.push([start, end]);
        }
        Some(format!(r#"<span data-tex="{start} {end}">{slot}</span>"#))
    }
}

// Only for an isolated field with the same rendering preferences. Re-run
// Markdown in both versions, without constructing a TeX document. Comparing
// just the edited slice misses code spans, price suffixes and hidden slots.
pub(crate) fn rebase_inline(
    old: &str,
    new: &str,
    ranges: &[[usize; 2]],
    syntax: super::Syntax,
) -> Option<Vec<[usize; 2]>> {
    if ranges.is_empty() || ranges.len() > 256 || old.len().max(new.len()) > 32768 {
        return None;
    }
    let parse = |text: &str| {
        let mut equations = Equations {
            locate: true,
            positions: Some(Vec::with_capacity(ranges.len())),
            ..Default::default()
        };
        super::parse_blocks(
            text,
            true,
            &mut equations,
            syntax,
            &super::Definitions::default(),
        );
        if equations.snippets.len() != ranges.len()
            || equations.positions.as_ref()?.len() != ranges.len()
        {
            return None;
        }
        Some(equations)
    };
    let before = parse(old)?;
    if before.positions.as_deref()? != ranges {
        return None;
    }
    let after = parse(new)?;
    if before.snippets != after.snippets
        || before.fallback != after.fallback
        || before.bare != after.bare
    {
        return None;
    }
    after.positions
}

impl Equations {
    pub(super) fn slot(
        &mut self,
        tex: &str,
        display: MathDisplay,
        fallback: String,
    ) -> &'static str {
        // Keep the established canonical form for standalone references
        // in the cross-window index. Embedded references expand in TeX.
        let bare = tex
            .trim()
            .strip_prefix(r"\ref{")
            .and_then(|s| s.strip_suffix('}'))
            .filter(|s| !s.is_empty() && !s.contains(['{', '}', '\\']));
        self.bare.push(bare.is_some());
        let mut source = bare.map_or_else(
            || chemistry::expand(tex).unwrap_or_else(|| tex.to_owned()),
            |s| format!(r"\eqref{{{s}}}"),
        );
        if let Some(original) = ams::expand_with_options(
            &mut source,
            matches!(display, MathDisplay::Block),
            self.physics,
            self.math_breaks,
        ) && (self.locate || original.has_layout())
        {
            self.rewrites.insert(self.snippets.len(), original);
        }
        self.snippets.push((source, display));
        self.fallback.push(fallback);
        SLOT
    }
    pub(super) fn inline(&mut self, tex: &str, mode: MathDisplay) -> &'static str {
        let delimiter = match mode {
            MathDisplay::Inline => "$",
            MathDisplay::Block => "$$",
        };
        self.slot(tex, mode, format!("{delimiter}{}{delimiter}", escape(tex)))
    }
    pub(super) fn resolve(self, blocks: &mut [Block], tags: TaggingStrategy, physics: bool) {
        if self.snippets.is_empty() {
            return;
        }
        let converter = LatexToMathML::new(config(tags), builtin_macros(physics))
            .expect("valid built-in macros");
        let defaults =
            optional::Prepared::compile(self.snippets.iter().map(|row| row.0.as_str()), physics);
        let results = if let Some(rows) =
            defaults.replaced(self.snippets.iter().map(|(s, mode)| (s.as_str(), *mode)))
        {
            converter.convert_all(&rows)
        } else {
            converter.convert_all(&self.snippets)
        };
        self.fill(blocks.iter_mut(), results.iter().map(Some), &defaults, 0);
    }
    fn fill<'a, 'b>(
        self,
        blocks: impl Iterator<Item = &'a mut Block>,
        results: impl Iterator<Item = Option<&'b Result<ConvertResult, Box<LatexError>>>>,
        defaults: &optional::Prepared,
        offset: usize,
    ) {
        let mut fragments = results
            .zip(self.snippets)
            .zip(self.fallback)
            .zip(self.bare)
            .enumerate()
            .map(|(index, row)| {
                let (((result, (tex, _)), fallback), bare) = row;
                if tex.trim().is_empty() {
                    return fallback;
                }
                let result = match result {
                    Some(Ok(output)) => &output.mathml,
                    Some(Err(err)) if self.diagnostics.contains(&index) => {
                        // Only detached editor previews need diagnostics. A
                        // parser span addresses UTF-8, a textarea uses UTF-16.
                        // Pass the exact (escaped) source so the UI can decline
                        // navigation if preprocessing changed its spelling.
                        let Some(span)=defaults.span(index+offset,err.0.clone()) else {return fallback};
                        let (tex, span) = if let Some(source) = self.rewrites.get(&index) {
                            let Some(location) = source.span(span) else { return fallback };
                            location
                        } else { (tex.as_str(), span) };
                        let (Some(before), Some(token)) =
                            (tex.get(..span.start), tex.get(span))
                        else { return fallback };
                        let start = before.encode_utf16().count();
                        let end = start + token.encode_utf16().count();
                        return format!(
                            r#"<span data-tex-issue="{start} {end}" data-tex-reason="{}">{}</span>"#,
                            escape(err.label()), escape(tex)
                        );
                    }
                    _ => return fallback,
                };
                // References stay inert in the workspace. No TeX command may
                // introduce an external navigation target.
                let html = result.replace("href=\"#rm-eq-", "data-equation=\"#rm-eq-");
                if bare && html.contains("data-equation=") && !html.contains("href=") {
                    return html.replacen(">(", ">", 1).replacen(")</a>", "</a>", 1);
                }
                if html.contains("href=") {
                    fallback
                } else {
                    let html = if html.contains("data-equation=") {
                        references::plain_links(html)
                    } else {
                        html
                    };
                    let source = self.rewrites.get(&index);
                    let html = ams::mathop::position(html);
                    let html = limit_variants::accents(layout::numbered::typeset(html, source));
                    let html = if let Some(source) = source {
                        source.mark_pairs(html)
                    } else { html };
                    compact::typeset(html)
                }
            });
        for block in blocks {
            if !block.html.contains(SLOT) {
                continue;
            }
            let mut parts = block.html.split(SLOT);
            let mut html = parts.next().unwrap_or_default().to_owned();
            for part in parts {
                if let Some(formula) = fragments.next() {
                    html.push_str(&formula)
                }
                html.push_str(part);
            }
            block.html = html;
        }
        debug_assert!(fragments.next().is_none());
    }
}
#[cfg(test)]
mod tests {
    use super::super::render_tagged;
    use super::*;

    #[test]
    fn integral_operators_follow_display_style_and_local_limits_policy() {
        for (op, symbol) in [("intop", '∫'), ("ointop", '∮')] {
            for (delim, policy, element, movable) in [
                ("$$", "", "munderover", true),
                ("$", "", "munderover", true),
                ("$$", r"\nolimits", "msubsup", false),
                ("$", r"\limits", "munderover", false),
            ] {
                let text = format!(r"{delim}\{op}{policy}_0^1 x{delim}");
                let blocks = render_tagged(&text, true, TaggingStrategy::None);
                let html = &blocks[0].html;
                assert!(
                    html.contains(&format!("<{element}>")) && html.contains(symbol),
                    "{text} {html}"
                );
                assert_eq!(
                    html.contains(r#"movablelimits="true""#),
                    movable,
                    "{text} {html}"
                );
            }
        }
        let source = r"$$\int_a^b f+\oint_C g$$";
        let blocks = render_tagged(source, false, TaggingStrategy::None);
        assert!(
            !blocks[0].html.contains("movablelimits"),
            "{}",
            blocks[0].html
        );
    }

    #[test]
    fn tex_dots_and_compound_relations_keep_their_interior_spacing() {
        for (delim, inline) in [("$", true), ("$$", false)] {
            let tex = r"a+\cdots+b\coloneqq x\cdots y\eqcolon z";
            let blocks = render_tagged(
                &format!("{delim}{tex}{delim}"),
                inline,
                TaggingStrategy::None,
            );
            let html = &blocks[0].html;
            assert_eq!(html.matches("·</mo>").count(), 6, "{html}");
            assert_eq!(html.matches(r#"rspace="0.1667em">·</mo>"#).count(), 2);
            assert!(html.contains(r#"∶</mo><mo lspace="0">=</mo>"#), "{html}");
            assert!(html.contains(r#"=</mo><mo lspace="0" rspace="0.2778em">∶</mo>"#));
        }
        for tex in [r"x\cdots y", r"x\ldots y"] {
            let source = format!("$${tex}$$");
            let blocks = render_tagged(&source, false, TaggingStrategy::None);
            let html = &blocks[0].html;
            assert_eq!(
                html.matches(r#"<mspace width=".16667em">"#).count(),
                2,
                "{html}"
            );
            assert_eq!(html.matches(r#"lspace="0" rspace=".16667em""#).count(), 1);
        }
        // A literal symbol in the source remains an individual symbol.
        let native = render_tagged(r"$$x⋯y+\text{⋯}$$", false, TaggingStrategy::None);
        assert_eq!(native[0].html.matches('⋯').count(), 2);
    }

    #[test]
    fn styled_text_and_full_size_boxes_share_safe_text_parsing() {
        let expr = r"x_{\mbox{最高值}}+x_{\textnormal{最大值}}+\textnormal{<script>}";
        for (delim, inline) in [("$$", false), ("$", true)] {
            let html = &render_tagged(
                &format!("{delim}{expr}{delim}"),
                inline,
                TaggingStrategy::None,
            )[0]
            .html;
            assert!(
                html.contains(r#"scriptlevel="0"><mtext>最高值</mtext></mrow>"#),
                "{html}"
            );
            assert!(html.contains("<mtext>最大值</mtext></msub>"), "{html}");
            assert!(html.contains("<mtext>&lt;script&gt;</mtext>"), "{html}");
            assert!(!html.contains("<script>"));
        }
        let bad = render_tagged(r"$$\mbox{未完$$", false, TaggingStrategy::None);
        assert!(bad[0].html.contains(r"\mbox{未完"));
    }

    #[test]
    fn locate_one_run_preserves_all_other_rendered_bytes_and_the_shared_context() {
        let render = |locate, locate_run| {
            let window = MathWindow {
                before: vec![(r"\newcommand{\sq}[1]{#1^2}".into(), true)],
                runs: vec![
                    "First $\\sq{a}$ and $\\badcontrol$\n\n$$z\\label{z}$$".into(),
                    "🌊 $\\sq{q}$ then $\\badcontrol$ and $\\ref{z}$".into(),
                    "Last $\\badcontrol$ and $\\ref{z}$\n\n$$x$$".into(),
                ],
                locate,
                locate_run,
                ..Default::default()
            };
            let MathOutput::Groups(groups) = window.render(true, TaggingStrategy::All) else {
                panic!()
            };
            groups
                .into_iter()
                .map(|g| g.into_iter().map(|b| b.html).collect::<String>())
                .collect::<Vec<_>>()
        };
        let plain = render(false, None);
        let editing = render(true, None);
        assert!(plain.iter().all(|html| !html.contains("data-tex")));
        assert!(editing.iter().all(|html| html.contains("data-tex-issue")));
        assert!(editing[1].contains(r#"data-tex="4 10""#));
        assert!(editing[1].contains("<msup>") && editing[1].contains("data-equation="));
        for slot in 0..3 {
            let mut expected = plain.clone();
            expected[slot] = editing[slot].clone();
            assert_eq!(render(true, Some(slot)), expected);
        }
        assert_eq!(render(false, Some(1)), plain);
        assert_eq!(render(true, Some(3)), plain);
        assert_eq!(render(false, None), plain);
    }

    #[test]
    fn error_spans_belong_to_detached_editor_requests_only() {
        let expression = r"\text{中🧭}+\badcontrol{<script>}";
        let text = ["$$", expression, "$$"].concat();
        let window = MathWindow {
            runs: vec![text.clone()],
            locate: true,
            ..Default::default()
        };
        let MathOutput::Groups(groups) = window.render(false, TaggingStrategy::None) else {
            panic!()
        };
        let html = &groups[0][0].html;
        let start = expression
            .split_once(r"\badcontrol")
            .unwrap()
            .0
            .encode_utf16()
            .count();
        let span = format!(
            r#"data-tex-issue="{start} {}""#,
            start + r"\badcontrol".len()
        );
        assert!(html.contains(&span), "{html}");
        assert!(html.contains(r#"data-tex-reason="unknown command""#));
        assert!(html.contains("&lt;script&gt;") && !html.contains("<script>"));
        let rendered = render_tagged(&text, false, TaggingStrategy::None);
        assert!(!rendered[0].html.contains("data-tex"));
        assert!(rendered[0].html.contains("math-error"));
    }
    #[test]
    fn substack_keeps_each_limit_in_a_centered_script_row() {
        use crate::markup::{Syntax, render_with};
        let expr = r"\sum_{\substack{1\leq i\leq n\\1\leq j\leq m}}\frac{a_{ij}}{n}";
        let text = ["$$", expr, "$$\n\n文中 $", expr, "$"].concat();
        for physics in [false, true] {
            let syntax = Syntax {
                physics,
                ..Default::default()
            };
            let whole = render_with(&text, true, TaggingStrategy::None, syntax);
            let window = MathWindow {
                runs: vec![text.clone()],
                ..Default::default()
            };
            let MathOutput::Groups(groups) =
                window.render_with(true, TaggingStrategy::None, syntax)
            else {
                panic!()
            };
            assert_eq!(whole.len(), 2);
            for (block, live) in whole.iter().zip(&groups[0]) {
                assert_eq!(live.html, block.html);
                assert!(
                    live.html
                        .contains(r#"<mtable displaystyle="false" scriptlevel="1">"#),
                    "{}",
                    live.html
                );
                assert_eq!(live.html.matches("<mtr>").count(), 2);
                assert_eq!(live.html.matches("<mfrac>").count(), 1);
            }
        }
        let bad = render_tagged(r"$$\sum_{\substack{x\\y}$$", false, TaggingStrategy::None);
        assert!(bad[0].html.contains(r"\substack{x\\y}"));
        assert!(bad[0].html.contains("math-error"));
    }
    #[test]
    fn physics_is_opt_in_in_whole_documents_and_live_windows() {
        use crate::markup::{Syntax, render_with};
        let source = r"$\dv{y}{t}+\pdv{f}{x}+\abs{t}+\norm{v}+\braket{a}{b}+\ket{a}\bra{b}+\ev{a}+\comm{A}{B}+\acomm{A}{B}+\vb{a}+\dd x+\order{t}$";
        for physics in [false, true, false, true] {
            let options = Syntax {
                physics,
                ..Default::default()
            };
            let whole = render_with(source, true, TaggingStrategy::None, options);
            let window = MathWindow {
                runs: vec![source.into()],
                ..Default::default()
            };
            let MathOutput::Groups(part) = window.render_with(true, TaggingStrategy::None, options)
            else {
                panic!()
            };
            let html = &whole[0].html;
            assert_eq!(
                html.matches("<mfrac").count(),
                if physics { 2 } else { 0 },
                "{html}"
            );
            assert_eq!(html, &part[0][0].html);
        }
    }
    #[test]
    fn rebase_inline_tracks_repeated_and_parenthesized_bodies_in_utf16() {
        let old = r"> $x$ 🪐 \(𝑥+1\) $x$";
        let new = r"> 🌙 $x$ **\(𝑥+1\)** 中 $x$";
        let ranges = [[3, 4], [11, 15], [19, 20]];
        assert_eq!(
            rebase_inline(old, new, &ranges, Default::default()),
            Some(vec![[6, 7], [13, 17], [25, 26]])
        );
        assert_eq!(
            rebase_inline(old, new, &ranges[1..], Default::default()),
            None
        );
        assert_eq!(
            rebase_inline("a $x$", "b $x$", &[[2, 3]], Default::default()),
            None
        );
    }

    #[test]
    fn rebase_inline_rejects_changed_slots_and_invalidated_syntax() {
        for new in [
            "a $y$",
            "a $x$2",
            "a \x60$x$\x60",
            "a <!-- $x$ -->",
            r"a \$x$",
            r"a \(x\)",
            "a $x$ $x$",
            "a $x$\n\n$$z$$",
            "a $x",
            r"a $\newcommand{\x}{1}$ $x$",
        ] {
            assert_eq!(
                rebase_inline("a $x$", new, &[[3, 4]], Default::default()),
                None,
                "{new}"
            );
        }
        let legacy = super::super::Syntax {
            legacy: true,
            ..Default::default()
        };
        assert_eq!(
            rebase_inline("a $x$", "b中 $x$2", &[[3, 4]], legacy),
            Some(vec![[4, 5]])
        );
        assert_eq!(
            rebase_inline("a $x$", &"x".repeat(32769), &[[3, 4]], legacy),
            None
        );
        assert_eq!(rebase_inline("a $x$", "b $x$", &[], legacy), None);
    }

    #[test]
    fn inline_editor_offsets_belong_to_real_events_in_utf16() {
        let text = "🪐 \x60$x$\x60 $x$ **$x$** \\(𝑥+1\\) $x$2\n\n- $\\frac{1}$\n- \\(z\\)";
        let window = MathWindow {
            locate: true,
            runs: vec![text.into(), "$x$".into()],
            ..Default::default()
        };
        let MathOutput::Groups(groups) = window.render(true, TaggingStrategy::None) else {
            panic!()
        };
        let units: Vec<_> = text.encode_utf16().collect();
        let bodies: Vec<_> = groups[0]
            .iter()
            .flat_map(|b| {
                b.html.split("data-tex=\"").skip(1).map(|rest| {
                    let (start, end) = rest.split_once('"').unwrap().0.split_once(' ').unwrap();
                    String::from_utf16(
                        &units[start.parse::<usize>().unwrap()..end.parse::<usize>().unwrap()],
                    )
                    .unwrap()
                })
            })
            .collect();
        assert_eq!(bodies, ["x", "x", "𝑥+1", r"\frac{1}", "z"]);
        assert!(
            groups[0][0].html.contains(r#"data-tex="10 11""#),
            "{}",
            groups[0][0].html
        );
        assert!(groups[1][0].html.contains(r#"data-tex="1 2""#));
        assert!(
            super::super::render(text, true)
                .iter()
                .all(|b| !b.html.contains("data-tex="))
        );
    }
    #[test]
    fn scan_retains_only_markdown_math_and_utf16_origins() {
        let input = MathWindow {
            runs: vec![
                "🧪\n\n$$x$$\n\n例 $y$ 和 $z$".into(),
                "~~~tex\n$$ignore$$\n~~~\n\n\x60$code$\x60".into(),
                "~~~math\nx+y\n~~~".into(),
            ],
            scan: true,
            ..Default::default()
        };
        let MathOutput::Index(groups) = input.render(true, TaggingStrategy::All) else {
            panic!()
        };
        assert_eq!(
            groups[0],
            [
                (4, "x".into(), true),
                (11, "y".into(), false),
                (11, "z".into(), false)
            ]
        );
        assert!(groups[1].is_empty());
        assert_eq!(groups[2], [(0, "x+y\n".into(), true)]);
    }
    #[test]
    fn incremental_windows_match_fresh_conversion_after_edits_and_document_switches() {
        let center = r"$$\sq{x}\label{now}$$

见 $\eqref{before}$ 和 $\ref{later}$";
        for (tags, macro_body, prefix, suffix) in [
            (TaggingStrategy::All, "#1^2", true, true),
            (TaggingStrategy::All, "#1_2", true, true),
            (TaggingStrategy::All, "#1_2", false, true),
            (TaggingStrategy::Ams, "#1_2", true, true),
            (TaggingStrategy::None, "", false, false),
            (TaggingStrategy::All, "", false, false),
            (TaggingStrategy::All, "#1^2", true, false),
        ] {
            let mut window = MathWindow {
                runs: vec![center.into()],
                ..Default::default()
            };
            if !macro_body.is_empty() {
                window
                    .before
                    .push((format!(r"\newcommand{{\sq}}[1]{{{macro_body}}}"), true));
            }
            if prefix {
                window.before.push((r"b\label{before}".into(), true))
            }
            if suffix {
                window.after.push((r"c\label{later}".into(), true))
            }
            let start = window.before.len();
            let mut doc = window
                .before
                .iter()
                .map(|(tex, _)| format!("$${tex}$$"))
                .collect::<Vec<_>>();
            doc.push(center.to_owned());
            doc.extend(window.after.iter().map(|(tex, _)| format!("$${tex}$$")));
            let fresh = render_tagged(&doc.join("\n\n"), true, tags);
            let MathOutput::Groups(groups) = window.render(true, tags) else {
                panic!()
            };
            assert_eq!(groups[0].len(), 2);
            for (i, block) in groups[0].iter().enumerate() {
                assert_eq!(block.html, fresh[start + i].html);
            }
        }
        MathWindow::default().render(true, TaggingStrategy::None);
        LAST_WINDOW.with_borrow(|cache| assert!(cache.is_none()));
    }
    #[test]
    fn independent_runs_share_tags_refs_and_macros_without_sharing_markdown() {
        let window = MathWindow {
            runs: vec![
                r"🧪 $\eqref{b}$".into(),
                r"$$\newcommand{\sq}[1]{#1^2}$$".into(),
                "~~~txt\n$$code$$".into(),
                r"$$\sq{y}\label{b}$$".into(),
                r"$\ref{b}$".into(),
            ],
            ..Default::default()
        };
        let MathOutput::Groups(groups) = window.render(true, TaggingStrategy::All) else {
            panic!()
        };
        assert_eq!(groups[0][0].end, 14);
        assert!(groups[0][0].html.contains("(2)"), "{}", groups[0][0].html);
        assert_eq!(groups[2][0].kind, "code");
        assert_eq!(groups[3][0].start, 0);
        assert!(groups[3][0].html.contains("<msup>"));
        assert!(groups[4][0].html.contains(">2<"));
    }
    #[test]
    fn labels_resolve_forwards_and_backwards_without_external_links() {
        let md = "见 $\\eqref{eq:k}$\n\n$$\nE=mc^2 \\tag{A} \\label{eq:k}\n$$\n\n式 $\\ref{eq:k}$";
        let b = render_tagged(md, true, TaggingStrategy::None);
        assert!(b[0].html.contains("(A)"), "{}", b[0].html);
        assert!(b[1].html.contains("rm-eq-eq:k"), "{}", b[1].html);
        assert!(b[2].html.contains(">A<"), "{}", b[2].html);
        assert!(!b.iter().any(|b| b.html.contains("href=")));
    }
    #[test]
    fn different_numbering_modes_and_code_isolation() {
        let md = "$$x$$\n\n~~~txt\n$$a$$\n~~~\n\n$$\n\\begin{equation}y\\label{y}\\end{equation}\n$$\n\n$\\eqref{y}$";
        for (mode, n) in [(TaggingStrategy::Ams, "(1)"), (TaggingStrategy::All, "(2)")] {
            let b = render_tagged(md, true, mode);
            assert!(b[3].html.contains(n), "{}", b[3].html);
            assert!(b[1].html.contains("$$a$$"));
        }
        let b = render_tagged(md, true, TaggingStrategy::None);
        assert!(!b[2].html.contains("(1)"));
    }
    #[test]
    fn document_macros_never_leak_into_other_documents() {
        let md = "$$\\newcommand{\\sq}[1]{#1^2}$$\n\n$\\sq{x}$";
        let b = render_tagged(md, true, TaggingStrategy::None);
        assert!(b[1].html.contains("<msup>"), "{}", b[1].html);
        let separate = render_tagged(r"$\sq{x}$", true, TaggingStrategy::None);
        assert!(!separate[0].html.contains("<msup>"));
    }
    #[test]
    fn raw_comments_and_malformed_tex_cannot_shift_other_equations() {
        let md = "<!--rillmark-equation-->\n\n$\\frac{<$\n\n$$z^2$$";
        let b = render_tagged(md, true, TaggingStrategy::All);
        assert!(b[0].html.contains("&lt;!--rillmark-equation--&gt;"));
        assert!(b[1].html.contains("&lt;"));
        assert!(b[2].html.contains("<msup>"));
    }
}
