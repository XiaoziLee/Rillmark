//! Plain-TeX row groups use braces where AMS environments have a matching
//! \end. Keep them on the same bounded scanner stack, including inner grids,
//! so a line break cannot change the outer row's column count or spacing.
use super::{Grid, Rename, Row, row_gap};

pub(super) fn shorthand(command: &str) -> Option<(&'static str, &'static str)> {
    match command {
        "displaylines" => Some((r"\begin{gathered}", r"\end{gathered}")),
        "matrix" => Some((r"\begin{matrix}", r"\end{matrix}")),
        "pmatrix" => Some((r"\begin{pmatrix}", r"\end{pmatrix}")),
        "bmatrix" => Some((r"\begin{bmatrix}", r"\end{bmatrix}")),
        "Bmatrix" => Some((r"\begin{Bmatrix}", r"\end{Bmatrix}")),
        "vmatrix" => Some((r"\begin{vmatrix}", r"\end{vmatrix}")),
        "Vmatrix" => Some((r"\begin{Vmatrix}", r"\end{Vmatrix}")),
        _ => None,
    }
}

// mathtools builds its inline grids from script-style cells surrounded by
// automatic fences. Keep the smallmatrix layout, not a scaled full matrix.
pub(super) fn compact(name: &str) -> Option<(&'static str, &'static str)> {
    match name.strip_suffix('*').unwrap_or(name) {
        "smallmatrix" => Some((r"\begin{smallmatrix}", r"\end{smallmatrix}")),
        "psmallmatrix" => Some((r"\left(\begin{smallmatrix}", r"\end{smallmatrix}\right)")),
        "bsmallmatrix" => Some((r"\left[\begin{smallmatrix}", r"\end{smallmatrix}\right]")),
        "Bsmallmatrix" => Some((
            r"\left\lbrace\begin{smallmatrix}",
            r"\end{smallmatrix}\right\rbrace",
        )),
        "vsmallmatrix" => Some((
            r"\left\lvert\begin{smallmatrix}",
            r"\end{smallmatrix}\right\rvert",
        )),
        "Vsmallmatrix" => Some((
            r"\left\lVert\begin{smallmatrix}",
            r"\end{smallmatrix}\right\rVert",
        )),
        _ => None,
    }
}

// Called only for real row separators at the current grid depth.
pub(super) fn next<'a>(
    row: &mut Row<'_>,
    rest: &'a str,
    source: &str,
    grids: &mut [Grid],
    edits: &mut Vec<Rename>,
) -> &'a str {
    row.used = 0;
    row.index += 1;
    let at = source.len() - rest.len();
    row.ended_at = Some(at);
    let Some(id) = row.grid else { return rest };
    let tail = gap(rest, at, &mut grids[id].gaps, edits);
    row.ended_at = Some(source.len() - tail.len());
    tail
}

fn gap<'a>(
    rest: &'a str,
    at: usize,
    gaps: &mut Vec<Option<f32>>,
    edits: &mut Vec<Rename>,
) -> &'a str {
    if let Some(s) = rest.strip_prefix('[')
        && let Some(end) = s.bytes().take(32).position(|c| c == b']')
        && let Some(skip) = row_gap(&s[..end])
    {
        let tail = &s[end + 1..];
        let after = at + rest.len() - tail.len();
        edits.push(Rename {
            original: at..after,
            replacement: "",
        });
        gaps.push(Some(skip));
        return tail;
    }
    gaps.push(None);
    rest
}

// Only a real row separator in the outermost display triggers the opt-in
// compatibility mode. Never wrap an existing grid on account of its own
// row separators, or copy the user's contents into a second expression.
#[derive(Default)]
pub(super) struct DisplayBreaks {
    pub number: Option<usize>,
    gaps: Vec<Option<f32>>,
}

impl DisplayBreaks {
    pub(super) fn next<'a>(
        &mut self,
        rest: &'a str,
        source: &str,
        edits: &mut Vec<Rename>,
    ) -> &'a str {
        if self.gaps.is_empty() {
            self.gaps.push(None)
        }
        gap(rest, source.len() - rest.len(), &mut self.gaps, edits)
    }
    pub(super) fn wrap(self, source: &str, grids: &mut Vec<Grid>, edits: &mut Vec<Rename>) -> bool {
        if self.gaps.is_empty() {
            return true;
        }
        let tail = self.number.unwrap_or(source.len());
        if !number_suffix(&source[tail..]) {
            return false;
        }
        grids.insert(
            0,
            Grid {
                gathered: true,
                gaps: self.gaps,
                ..Grid::default()
            },
        );
        edits.insert(
            0,
            Rename {
                original: 0..0,
                replacement: r"\begin{gathered}",
            },
        );
        let index = edits.partition_point(|edit| edit.original.start < tail);
        // A final TeX comment must not also swallow the closing environment.
        edits.insert(
            index,
            Rename {
                original: tail..tail,
                replacement: "\n\\end{gathered}",
            },
        );
        true
    }
}

// Tagging commands apply to the entire display. Inside a gathered grid
// math-core would reject \tag and ignore \notag or \nonumber.
fn number_suffix(mut rest: &str) -> bool {
    while !rest.is_empty() {
        if rest.starts_with('%') {
            rest = rest.split_once('\n').map_or("", |(_, r)| r.trim_start());
        } else if let Some(s) = rest
            .strip_prefix(r"\notag")
            .or_else(|| rest.strip_prefix(r"\nonumber"))
        {
            rest = s.trim_start();
        } else if let Some(s) = rest
            .strip_prefix(r"\tag*")
            .or_else(|| rest.strip_prefix(r"\tag"))
            .or_else(|| rest.strip_prefix(r"\label"))
        {
            let Some(s) = super::after_group(s) else {
                return false;
            };
            rest = s;
        } else {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::super::expand;
    use crate::markup::{render, render_tagged};
    use math_core::TaggingStrategy;

    #[test]
    fn compact_matrices_keep_script_style_fences_alignment_and_diagnostics() {
        for (kind, l, r) in [
            ("p", "(", ")"),
            ("b", "[", "]"),
            ("B", r"\lbrace", r"\rbrace"),
            ("v", r"\lvert", r"\rvert"),
            ("V", r"\lVert", r"\rVert"),
        ] {
            let expected =
                format!(r"$\left{l}\begin{{smallmatrix}}1&22\\333&4\end{{smallmatrix}}\right{r}$");
            let reference = render(&expected, true);
            assert!(
                reference[0].html.contains(r#"scriptlevel="1""#),
                "{expected} {}",
                reference[0].html
            );
            for (star, align) in [("", ""), ("*", "[c]"), ("*", "[l]"), ("*", "[r]")] {
                let name = format!("{kind}smallmatrix{star}");
                let md = format!(r"$\begin{{{name}}}{align}1&22\\333&4\end{{{name}}}$");
                let expected = match align {
                    "[r]" => reference[0]
                        .html
                        .replace("<mtable ", r#"<mtable data-columns="right" "#),
                    "[l]" => reference[0]
                        .html
                        .replace("<mtable ", r#"<mtable data-columns="left" "#),
                    _ => reference[0].html.clone(),
                };
                assert_eq!(render(&md, true)[0].html, expected, "{md}");
            }
        }
        let mut source = String::from(r"\begin{psmallmatrix*}[r]1&\bad\end{psmallmatrix*}");
        let original = expand(&mut source, true).unwrap();
        let i = source.find(r"\bad").unwrap();
        let (s, r) = original.span(i..i + 4).unwrap();
        assert_eq!(&s[r], r"\bad");
    }

    #[test]
    fn compact_alignment_ignores_substack_and_neighboring_regular_matrices() {
        let expr = r"$$\substack{a\\b}+\begin{smallmatrix}a\\b\end{smallmatrix}+\begin{smallmatrix*}[l]a\\b\end{smallmatrix*}+\begin{matrix*}[r]a\\b\end{matrix*}$$";
        let html = &render(expr, true)[0].html;
        assert_eq!(html.matches("data-columns").count(), 2, "{html}");
        assert!(
            html.contains(r#"<mtable data-columns="left" displaystyle="false" scriptlevel="1""#),
            "{html}"
        );
        assert!(
            html.contains(r#"<mtable data-columns="right" displaystyle="false" scriptlevel="0""#),
            "{html}"
        );
        for s in [
            r"\begin{bsmallmatrix*}[q]a\end{bsmallmatrix*}",
            r"\begin{psmallmatrix}a\end{bsmallmatrix}",
            r"\begin{smallmatrix**}a\end{smallmatrix**}",
        ] {
            assert!(expand(&mut s.to_string(), true).is_none(), "{s}");
        }
    }

    fn render_breaks(input: &str) -> String {
        crate::markup::render_with(
            input,
            true,
            TaggingStrategy::All,
            crate::markup::Syntax {
                math_breaks: true,
                ..Default::default()
            },
        )
        .into_iter()
        .map(|row| row.html)
        .collect()
    }

    #[test]
    fn automatic_displays_opt_in_with_shared_number_and_real_source_offsets() {
        let md = r"$$a\\[5pt]b\newline c\label{a}$$";
        assert_eq!(
            render_tagged(md, true, TaggingStrategy::All)[0]
                .html
                .matches("<mtr")
                .count(),
            1
        );
        let html = render_breaks(md);
        assert_eq!(
            html,
            render_breaks(r"$$\displaylines{a\\[5pt]b\\c}\label{a}$$")
        );
        assert!(
            html.contains("--rm-skip:0.50000em") && html.contains(">c</mi>"),
            "{html}"
        );
        let mut tex = String::from(r"x\\[2pt]y\newline \bad");
        let source = super::super::expand_with_options(&mut tex, true, false, true).unwrap();
        let i = tex.find(r"\bad").unwrap();
        let (orig, span) = source.span(i..i + 4).unwrap();
        assert_eq!(&orig[span], r"\bad");
    }

    #[test]
    fn automatic_displays_leave_grouped_separators_comments_and_inline_tex_alone() {
        for s in [
            r"$x\\y$",
            r"$$\begin{align}x&=1\\y&=2\end{align}$$",
            r"$$\pmatrix{a&b\\c&d}$$",
            r"$$\displaylines{a\\b}$$",
            r"$$\begin{array}{cc}1&2\\3&4\end{array}$$",
            r"$$\frac{a\\b}{c}$$",
            "$$a% ignored \\\\ \\newline\nb$$",
            r"$$a\tag{A}\\b$$",
            r"$$a\newlinefoo b$$",
            r"$$\newcommand{\test}{x\\y}$$",
        ] {
            assert_eq!(
                render_breaks(s),
                render_tagged(s, true, TaggingStrategy::All)[0].html,
                "{s}"
            );
        }
        let nested = render_breaks(r"$$\pmatrix{a\\[3pt]b}\\[2pt]c$$");
        assert!(
            nested.find("--rm-skip:0.30000em") < nested.find("--rm-skip:0.20000em")
                && nested.matches("--rm-skip").count() == 2,
            "{nested}"
        );
    }

    #[test]
    fn automatic_display_suffixes_preserve_reference_targets_and_number_suppression() {
        for suffix in [
            r"\tag*{Q}\label{q}",
            r"\tag{Q}\label{q}",
            r"\notag",
            r"\nonumber",
            r"\label{q}\tag{Q}",
        ] {
            let doc = |body: &str| format!("$${body}{suffix}$$\n\n$$z$$\n\n$\\eqref{{q}}$");
            assert_eq!(
                render_breaks(&doc(r"x\newline y")),
                render_breaks(&doc(r"\displaylines{x\\y}")),
                "{suffix}"
            );
        }
        let final_comment = render_breaks(r"$$x\\y% trailing$$");
        assert!(final_comment.contains("<mi>y</mi>"), "{final_comment}");
    }

    #[test]
    fn braced_matrices_keep_the_fences_and_grid_of_the_corresponding_environment() {
        for name in [
            "matrix", "pmatrix", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix",
        ] {
            for (delim, mode) in [("$", TaggingStrategy::None), ("$$", TaggingStrategy::All)] {
                let short = format!(r"{delim}\{name}{{a&b\cr c&d\cr}}{delim}");
                let env = format!(r"{delim}\begin{{{name}}}a&b\\c&d\end{{{name}}}{delim}");
                let a = render_tagged(&short, true, mode);
                let b = render_tagged(&env, true, mode);
                assert_eq!(a[0].html, b[0].html, "{short}");
                assert_eq!(
                    a[0].html.matches("<mtr").count(),
                    if delim == "$" { 2 } else { 3 }
                );
            }
        }
    }
    #[test]
    fn braced_rows_are_local_even_with_grouped_fractions_and_explicit_line_skips() {
        let short = r"$$\displaylines{\frac{\matrix{a&b\\c&d}}{x}\\[3pt]\pmatrix{\text{A \& B}&x\\[5pt]y&z}}$$";
        let html = &render(short, true)[0].html;
        assert_eq!(html.matches("<mtable").count(), 3, "{html}");
        assert_eq!(html.matches("--rm-skip:0.30000em").count(), 1, "{html}");
        assert_eq!(html.matches("--rm-skip:0.50000em").count(), 1, "{html}");
        assert!(
            html.contains("&amp;") && !html.contains("<mi>p</mi>"),
            "{html}"
        );
        for text in [
            r"\matrix{a&b\end{matrix}",
            r"\begin{matrix}a&b}",
            r"\matrixdeterminant{1&2}",
            r"\matrix{a\cr b",
            r"% \pmatrix{a&b}",
        ] {
            let mut source = text.to_owned();
            assert!(expand(&mut source, true).is_none(), "{text}");
            assert_eq!(source, text);
        }
    }
    #[test]
    fn three_column_equations_preserve_stars_suppression_and_cross_references() {
        let md = r"$$\begin{eqnarray}
x&=&a+b\label{one}\\
y&=&c\nonumber\\
z&=&d\label{two}
\end{eqnarray}$$

$$\begin{eqnarray*}z&=&\begin{pmatrix}x&y\\a&b\end{pmatrix}\end{eqnarray*}$$

$$\begin{alignat}{2}a&=b& c&=d\end{alignat}$$

见 $\ref{one}$、$\eqref{two}$";
        let blocks = render_tagged(md, true, TaggingStrategy::Ams);
        let html = &blocks[0].html;
        assert_eq!(html.matches("rm-eqnarray").count(), 1, "{html}");
        assert_eq!(html.matches("rm-display-body").count(), 9, "{html}");
        assert!(
            html.contains("(1)") && html.contains("(2)") && !html.contains("(3)"),
            "{html}"
        );
        let star = &blocks[1].html;
        assert_eq!(star.matches("rm-eqnarray").count(), 1, "{star}");
        assert!(
            !star.contains("(3)") && star.contains("rm-matrix"),
            "{star}"
        );
        assert!(blocks[2].html.contains("rm-alignat") && blocks[2].html.contains("(3)"));
        let refs = &blocks[3].html;
        assert!(
            refs.contains(r##"data-equation="#rm-eq-one">1"##)
                && refs.contains(r##"data-equation="#rm-eq-two">(2)"##),
            "{refs}"
        );
        for source in [
            r"\begin{eqnarray}a&=&b&=c\end{eqnarray}",
            r"\begin{eqnarray}a&=&b\end{align}",
            r"\begin{eqnarray}a&=&b\end{eqnarray*}",
            r"\begin{align}\begin{eqnarray}a&=&b\end{eqnarray}\end{align}",
        ] {
            let mut text = source.to_string();
            assert!(expand(&mut text, true).is_none(), "{text}");
            assert_eq!(source, text);
        }
    }
    #[test]
    fn display_lines_are_centered_under_one_display_number() {
        let doc = r"$$\displaylines{x+y\\y+z\newline w\cr \frac12}\label{lines}$$

$$a+b$$

参见 $\eqref{lines}$";
        let out = render_tagged(doc, true, TaggingStrategy::All);
        let html = &out[0].html;
        assert_eq!(html.matches("<mtr").count(), 5, "{html}");
        assert_eq!(html.matches("(1)").count(), 1, "{html}");
        assert!(html.contains("<mfrac>") && !html.contains("(2)"), "{html}");
        assert!(out[1].html.contains("(2)"));
        assert!(
            out[2]
                .html
                .contains(r##"data-equation="#rm-eq-lines">(1)"##)
        );
        let out = render_tagged(doc, true, TaggingStrategy::Ams);
        assert!(!out[0].html.contains("(1)"));
        let single = render(r"$$\displaylines{A\\B}\tag{甲}\label{x}$$", true);
        assert!(single[0].html.contains("(甲)"), "{}", single[0].html);
    }
    #[test]
    fn nested_groups_and_row_lengths_do_not_escape_display_lines() {
        let md = r"$$\displaylines{a\\[6pt]\begin{pmatrix}1&2\\[2pt]3&4\end{pmatrix}\cr z}$$";
        let html = &render(md, true)[0].html;
        for skip in ["0.60000", "0.20000"] {
            assert_eq!(
                html.matches(&format!("--rm-skip:{skip}em")).count(),
                1,
                "{html}"
            );
        }
        assert!(
            !html.contains("<mi>p</mi>") && html.contains("<mi>z</mi>"),
            "{html}"
        );
        let grouped = r"$$\left\{\displaylines{x_{i+1}\\\text{a \& b}}\right.$$";
        assert!(render(grouped, true)[0].html.contains("<mtable"));
        for source in [
            r"\displaylines{a&b\\c}",
            r"\displaylines{a\\b",
            r"\displaylines{a\end{gathered}",
            r"\displaylines{a\end{displaylines}",
            r"% \displaylines{a\\b}",
            r"\displaylinesx{a\\b}",
            r"\begin{displaylines}x\end{displaylines}",
        ] {
            let mut text = source.to_owned();
            assert!(expand(&mut text, true).is_none(), "{source}");
            assert_eq!(text, source);
        }
        let mut text = r"\displaylines{a\cr \foo\\[2pt]\barx}+\later".to_owned();
        let original = expand(&mut text, true).unwrap();
        for token in [r"\foo", r"\barx", r"\later"] {
            let at = text.find(token).unwrap();
            let (raw, span) = original.span(at..at + token.len()).unwrap();
            assert_eq!(&raw[span], token);
        }
    }
}
