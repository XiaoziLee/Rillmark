//! Optional first arguments for \newcommand. A default invocation uses a
//! normal (n-1)-argument wrapper. An explicit [value] bypasses that wrapper
//! and calls the n-argument body directly. math-core still owns expansion,
//! scoping, recursion limits, tags, and errors in the body. Never duplicate
//! the default text per use or modify a Markdown source buffer.
use math_core::{LatexToMathML, MathDisplay};
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

#[derive(Default)]
pub(super) struct Prepared(BTreeMap<usize, Rewrite>);
struct Rewrite {
    text: String,
    spans: Vec<(Range<usize>, usize)>,
}

impl Prepared {
    pub(super) fn compile<'a>(
        sources: impl Iterator<Item = &'a str> + Clone,
        physics: bool,
    ) -> Self {
        if !sources
            .clone()
            .any(|s| s.contains("command") && s.contains('['))
        {
            return Self::default();
        }

        // The private helper's name must not alias any literal command in
        // this document. Try alternative prefixes before declining a rewrite.
        let Some(prefix) = ["rmOptional", "rmAlternate", "rmParameter"]
            .into_iter()
            .find(|p| !sources.clone().any(|s| s.contains(p)))
        else {
            return Self::default();
        };
        let mut scope = Scope {
            prefix,
            physics,
            declared: sources
                .clone()
                .any(|s| s.contains(r"\providecommand"))
                .then(BTreeSet::new),
            ..Scope::default()
        };
        let rows = sources
            .enumerate()
            .filter_map(|(i, s)| scope.apply(s).map(|r| (i, r)))
            .collect();
        Self(rows)
    }
    pub(super) fn changed(&self) -> impl Iterator<Item = usize> + '_ {
        self.0.keys().copied()
    }
    pub(super) fn replaced<'a>(
        &'a self,
        rows: impl Iterator<Item = (&'a str, MathDisplay)>,
    ) -> Option<Vec<(&'a str, MathDisplay)>> {
        if self.0.is_empty() {
            return None;
        }
        Some(
            rows.enumerate()
                .map(|(i, (text, mode))| (self.0.get(&i).map_or(text, |v| v.text.as_str()), mode))
                .collect(),
        )
    }
    pub(super) fn span(&self, i: usize, span: Range<usize>) -> Option<Range<usize>> {
        let Some(row) = self.0.get(&i) else {
            return Some(span);
        };
        if row.spans.is_empty() {
            return None;
        }
        let old = |mut at: usize| {
            for (range, len) in &row.spans {
                if at <= range.start {
                    break;
                }
                if at < range.start + len {
                    return None;
                }
                at = at - len + range.len();
            }
            Some(at)
        };
        Some(old(span.start)?..old(span.end)?)
    }
}

// Arguments may contain bracket text inside a braced group, e.g. [{[a,b]}].
// Fail closed on unbalanced or excessively long groups.
fn bracket(s: &str) -> Option<(&str, &str)> {
    let s = s.strip_prefix('[')?;
    let (mut level, mut escape) = (0usize, false);
    for (i, ch) in s.char_indices() {
        if i > 16_384 || level > 64 {
            break;
        }
        if escape {
            escape = false;
            continue;
        }
        match ch {
            '\\' => escape = true,
            '{' => level += 1,
            '}' => level = level.checked_sub(1)?,
            '%' => break,
            ']' if level == 0 => return Some((&s[..i], &s[i + 1..])),
            _ => {}
        }
    }
    None
}

fn name(input: &str) -> Option<(&str, &str)> {
    let input = input.trim_start();
    let braced = input.starts_with('{');
    let body = input
        .strip_prefix('{')
        .unwrap_or(input)
        .trim_start()
        .strip_prefix('\\')?;
    let n = body.bytes().take_while(u8::is_ascii_alphabetic).count();
    if !(1..=64).contains(&n) {
        return None;
    }
    let (name, tail) = body.split_at(n);
    let tail = if braced {
        tail.trim_start().strip_prefix('}')?
    } else {
        tail
    };
    Some((name, tail.trim_start()))
}

#[derive(Default)]
struct Scope<'a> {
    active: BTreeMap<&'a str, String>,
    declared: Option<BTreeSet<&'a str>>,
    probe: Option<Box<LatexToMathML>>,
    physics: bool,
    prefix: &'static str,
    count: usize,
    growth: usize,
}
impl<'a> Scope<'a> {
    // Check the installed parser's own symbol table rather than maintaining a
    // second, incomplete list of built-ins. Probe only candidate names (ASCII,
    // bounded length), never the command body, using a fresh per-call scope.
    fn builtin(&mut self, var: &str) -> bool {
        let converter = self.probe.get_or_insert_with(|| {
            Box::new(
                LatexToMathML::new(
                    super::config(math_core::TaggingStrategy::None),
                    super::builtin_macros(self.physics),
                )
                .expect("valid built-in macros"),
            )
        });
        converter
            .convert_with_local_state(&format!(r"\newcommand{{\{var}}}{{x}}"), MathDisplay::Block)
            .is_err()
    }
    fn remember(&mut self, var: &'a str) -> bool {
        self.declared
            .as_mut()
            .is_some_and(|seen| seen.len() >= 4096 || !seen.insert(var))
    }
    fn helper(&mut self) -> String {
        let mut s = self.prefix.to_owned();
        let mut n = self.count;
        self.count += 1;
        loop {
            s.push((b'A' + (n % 26) as u8) as char);
            n /= 26;
            if n == 0 {
                return s;
            }
        }
    }
    fn apply(&mut self, source: &'a str) -> Option<Rewrite> {
        if !source.contains('\\')
            || self.declared.is_none() && self.active.is_empty() && !source.contains("command")
        {
            return None;
        }
        let mut edits = Vec::new();
        let mut tail = source;
        while let Some(pos) = tail.find(['\\', '%']) {
            tail = &tail[pos..];
            if tail.starts_with('%') {
                tail = tail.split_once('\n').map_or("", |(_, rest)| rest);
                continue;
            }
            let at = source.len() - tail.len();
            tail = &tail[1..];
            let n = tail.bytes().take_while(u8::is_ascii_alphabetic).count();
            if n == 0 {
                if let Some(ch) = tail.chars().next() {
                    tail = &tail[ch.len_utf8()..]
                }
                continue;
            }
            let cmd = &tail[..n];
            tail = &tail[n..];
            if matches!(cmd, "newcommand" | "renewcommand" | "providecommand") {
                let Some((var, rest)) = name(tail) else {
                    continue;
                };
                let already = self.remember(var);
                tail = rest;
                let Some((count, options)) = bracket(tail) else {
                    if cmd == "renewcommand" {
                        self.active.remove(var);
                    }
                    continue;
                };
                let count = count.trim();
                if count.len() != 1 || !matches!(count.as_bytes()[0], b'1'..=b'9') {
                    continue;
                }
                let count = count.as_bytes()[0] - b'0';
                tail = options.trim_start();
                let Some((default, body)) = bracket(tail) else {
                    if cmd == "renewcommand" {
                        self.active.remove(var);
                    }
                    continue;
                };
                if !body.trim_start().starts_with('{')
                    || default.contains('#')
                    || self.count >= 1024
                {
                    continue;
                }
                let end = source.len() - body.len();
                tail = body;
                // A fallback for an existing name must not hijack brackets
                // (for example the index on \sqrt[3]{x}). Strip the option
                // from the ignored header and let math-core own the body.
                if cmd == "providecommand" && (already || self.builtin(var))
                    || cmd != "renewcommand" && self.active.contains_key(var)
                {
                    // Preserve math-core's duplicate-definition policy.
                    edits.push((at..end, format!(r"\{cmd}{{\{var}}}[{count}]")));
                    continue;
                }
                let alias = self.helper();
                let rest = (1..count).map(|i| format!("{{#{i}}}")).collect::<String>();
                let header = format!(
                    r"\{cmd}{{\{var}}}[{}]{{\{alias}{{{default}}}{rest}}}\newcommand{{\{alias}}}[{count}]",
                    count - 1
                );
                edits.push((at..end, header));
                self.active.insert(var, alias);
                continue;
            }
            if matches!(cmd, "def" | "gdef" | "let") {
                if let Some((var, rest)) = name(tail) {
                    self.remember(var);
                    self.active.remove(var);
                    tail = rest;
                }
                continue;
            }
            let Some(helper) = self.active.get(cmd) else {
                continue;
            };
            let arg = tail.trim_start();
            if !arg.starts_with('[') {
                continue;
            }
            let Some((_, rest)) = bracket(arg) else {
                return Some(Rewrite::invalid());
            };
            let open = source.len() - arg.len();
            let end = source.len() - rest.len();
            edits.push((at..open + 1, format!("\\{helper}{{")));
            edits.push((end - 1..end, "}".to_owned()));
            tail = &arg[1..];
            if edits.len() > 8192 {
                return Some(Rewrite::invalid());
            }
        }
        if edits.is_empty() {
            return None;
        }
        edits.sort_unstable_by_key(|(range, _)| range.start);
        let mut out = String::with_capacity(source.len());
        let mut spans = Vec::with_capacity(edits.len());
        let mut at = 0;
        for (range, value) in edits {
            if range.start < at {
                return Some(Rewrite::invalid());
            }
            self.growth += value.len().saturating_sub(range.len());
            if self.growth > 1024 * 1024 {
                return Some(Rewrite::invalid());
            }
            out.push_str(&source[at..range.start]);
            out.push_str(&value);
            at = range.end;
            spans.push((range, value.len()));
        }
        out.push_str(&source[at..]);
        Some(Rewrite { text: out, spans })
    }
}

impl Rewrite {
    fn invalid() -> Self {
        // Do not let a partially typed bracket become an ordinary macro
        // argument "[". An unbalanced group routes to the original fallback.
        Self {
            text: "{".into(),
            spans: Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::{MathOutput, MathWindow, TaggingStrategy};
    use super::*;
    use crate::markup::render;

    #[test]
    fn providecommand_defaults_apply_only_to_previously_unknown_names() {
        let md = r"$$\providecommand{\slotpair}[2][x]{(#1,#2)}$$

$$\providecommand{\slotpair}[2][y]{#1+#2}$$

$$\slotpair{a}+\slotpair[z]{b}$$

$$\renewcommand{\slotpair}[2][q]{#1+#2}\slotpair{a}$$";
        let blocks = render(md, true);
        assert_eq!(blocks[2].html, render("$$(x,a)+(z,b)$$", true)[0].html);
        assert_eq!(blocks[3].html, render("$$q+a$$", true)[0].html);
        for def in [
            r"\def\slotname#1{#1^2}",
            r"\newcommand{\slotname}[1]{#1^2}",
            r"\providecommand{\slotname}[1]{#1^2}",
        ] {
            let md = format!(
                "$${def}$$\n\n$$\\providecommand{{\\slotname}}[1][n]{{#1}}$$\n\n$$\\slotname{{y}}+\\slotname{{z}}$$"
            );
            let blocks = render(&md, true);
            assert_eq!(blocks[2].html, render("$$y^2+z^2$$", true)[0].html, "{md}");
        }
        let md = r"$$\providecommand{\sqrt}[1][n]{#1}\sqrt[3]{a}$$";
        assert_eq!(
            render(md, true)[0].html,
            render(r"$$\sqrt[3]{a}$$", true)[0].html
        );
    }

    #[test]
    fn providecommand_respects_optional_physics_macros_and_the_current_window() {
        let definition = r"\providecommand{\abs}[2][n]{#1+#2}";
        let render_window = |physics| {
            let math = MathWindow {
                before: vec![(definition.to_owned(), true)],
                runs: vec![r"$\abs{x}$".into()],
                ..Default::default()
            };
            let MathOutput::Groups(groups) = math.render_with(
                true,
                TaggingStrategy::None,
                crate::markup::Syntax {
                    physics,
                    ..Default::default()
                },
            ) else {
                panic!()
            };
            groups[0][0].html.clone()
        };
        assert_eq!(render_window(false), render("$n+x$", true)[0].html);
        assert_eq!(
            render_window(true),
            render(r"$\left|x\right|$", true)[0].html
        );
        assert_eq!(render_window(false), render("$n+x$", true)[0].html);
    }

    #[test]
    fn defaults_and_overrides_are_real_tex_arguments() {
        let source = r"$$\newcommand{\pair}[2][x]{(#1,#2)}\pair{y}+\pair[z]{y}$$";
        assert_eq!(
            render(source, true)[0].html,
            render("$$(x,y)+(z,y)$$", true)[0].html
        );
        let md = r"$$\newcommand{\term}[1][\alpha]{#1^2}$$

$\term+\term[\frac{a}{b}]$";
        let actual = &render(md, true)[1].html;
        assert_eq!(actual, &render(r"$\alpha^2+\frac{a}{b}^2$", true)[0].html);
        let md =
            r"$$\newcommand\testvar[3][{\sqrt{x}}]{#1+#2+#3}\testvar{a}{b}+\testvar[2]{c}{d}$$";
        let html = &render(md, true)[0].html;
        assert!(
            html.contains("<msqrt>") && html.contains("<mi>d</mi>") && !html.contains("rmOptional"),
            "{html}"
        );
    }

    #[test]
    fn a_renewed_default_and_a_later_mandatory_argument_are_scoped_to_this_document() {
        let md = r"$$\newcommand{\foo}[2][1]{#1+#2}\foo{a}$$

$$\renewcommand{\foo}[2][2]{#1-#2}\foo{b}+\foo[4]{c}$$

$$\renewcommand{\foo}[1]{#1^2}\foo{x}$$";
        let blocks = render(md, true);
        for (i, expected) in ["1+a", "2-b+4-c", "x^2"].iter().enumerate() {
            assert_eq!(
                blocks[i].html,
                render(&format!("$${expected}$$"), true)[0].html
            );
        }
        assert!(!render(r"$\foo{x}$", true)[0].html.contains("<math"));
    }

    #[test]
    fn changed_context_controls_explicit_and_implicit_window_calls() {
        for default in ["x", "y", "z"] {
            let definition = format!(r"\newcommand{{\qfunc}}[2][{default}]{{#1+#2}}");
            let window = MathWindow {
                before: vec![(definition, true)],
                runs: vec![r"$\qfunc{a}+\qfunc[b]{c}$".into()],
                ..Default::default()
            };
            let MathOutput::Groups(groups) = window.render(true, TaggingStrategy::None) else {
                panic!()
            };
            assert_eq!(
                groups[0][0].html,
                render(&format!("${default}+a+b+c$"), true)[0].html
            );
        }
    }

    #[test]
    fn explicit_brackets_must_close_and_never_capture_other_commands() {
        let md = r"$$\newcommand{\foo}[2][n]{#1+#2}$$

$\foo[1{x}$

`\foo[2]{x}`

$\foo[{\sqrt[3]{y}}]{x}+\sqrt[n]{z}$";
        let blocks = render(md, true);
        assert!(
            blocks[1].html.contains(r"$\foo[1{x}$"),
            "{}",
            blocks[1].html
        );
        assert!(blocks[2].html.contains(r"<code>\foo[2]{x}</code>"));
        assert_eq!(
            blocks[3].html.matches("<mroot>").count(),
            2,
            "{}",
            blocks[3].html
        );
    }

    #[test]
    fn comments_builtin_arguments_and_earlier_definitions_keep_their_policy() {
        let md = r"$$\newcommand{\pair}[2][a]{#1+#2}$$

$$\providecommand{\pair}[2][b]{#1-#2}$$

$$\pair{x}+\pair[y]{z}$$

$$\providecommand{\sqrt}[1][a]{#1}$$

$$\sqrt[3]{x}$$";
        let blocks = render(md, true);
        assert_eq!(blocks[2].html, render("$$a+x+y+z$$", true)[0].html);
        assert!(blocks[4].html.contains("<mroot>"));
        let source = [r"% \newcommand{\foo}[1][z]{#1}", r"\foo[x]"];
        assert!(Prepared::compile(source.into_iter(), false).0.is_empty());
        let md = r"$$\newcommand{\rmOptionalA}{v} \newcommand{\foo}[1][a]{#1}\foo+\foo[b]+\rmOptionalA$$";
        assert_eq!(render(md, true)[0].html, render("$$a+b+v$$", true)[0].html);
    }

    #[test]
    fn expansion_errors_refer_to_the_source_command_and_not_an_internal_wrapper() {
        let input = [
            r"\newcommand{\block}[2][z]{#1#2}",
            r"\block[\alpha]{x}+\badcmd",
        ];
        let applied = Prepared::compile(input.into_iter(), false);
        let row = &applied.0[&1].text;
        let at = row.find(r"\badcmd").unwrap();
        let span = applied.span(1, at..at + 7).unwrap();
        assert_eq!(&input[1][span], r"\badcmd");
    }
}
