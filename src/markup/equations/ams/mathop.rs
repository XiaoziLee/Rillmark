//! math-core spaces arbitrary \mathop bodies correctly, but only its
//! predefined operators consume \limits. Keep parsing the body and both
//! scripts in TeX. A zero-width marker selected by \mathchoice identifies
//! the *current* style, including fractions and scripts in display math.
use super::Rename;

pub(in crate::markup::equations) const MACROS: &[(&str, &str)] = &[
    (
        "rmstackop",
        r"\mathop{\hspace{0pt}\mkern0mu\mkern0mu\hspace{0pt}{#1}}",
    ),
    (
        "rmstyleop",
        r"\mathop{\mathchoice{\hspace{0pt}\mkern0mu\mkern0mu\hspace{0pt}}{}{}{}{#1}}",
    ),
];

pub(super) fn rewrite(source: &str, rest: &str, edits: &mut Vec<Rename>) {
    let Some(mut tail) = super::after_group(rest) else {
        return;
    };
    let start = source.len() - rest.len();
    let mut symbol = "rmstyleop";
    let at = source.len() - tail.len();
    while let Some(raw) = tail.strip_prefix('\\') {
        let n = raw.bytes().take_while(u8::is_ascii_alphabetic).count();
        symbol = match &raw[..n] {
            "limits" => "rmstackop",
            "displaylimits" => "rmstyleop",
            "nolimits" => "mathop",
            _ => break,
        };
        tail = raw[n..].trim_start();
    }
    let policy = at..source.len() - tail.len();
    if symbol != "mathop" && (!policy.is_empty() || tail.starts_with(['_', '^', '\''])) {
        edits.push(Rename {
            original: start - "mathop".len()..start,
            replacement: symbol,
        });
    }
    if !policy.is_empty() {
        edits.push(Rename {
            original: policy,
            replacement: "",
        });
    }
}

const MARK: &str = r#"<mspace width="0" style="width:0"/><mspace width="0"/><mspace width="0"/><mspace width="0" style="width:0"/>"#;
const PAD: &str = r#"<mpadded style="padding-left:0;padding-right:0;">"#;

// Script tags can also be nested inside an operator or its labels. Match
// only the base's immediate leading marker. The stack tracks *all* script
// elements to keep a nested, unmarked closing tag unchanged.
pub(in crate::markup::equations) fn position(html: String) -> String {
    if !html.contains(MARK) {
        return html;
    }
    const PAIRS: [(&str, &str, &str, &str); 3] = [
        ("<msub>", "</msub>", "<munder>", "</munder>"),
        ("<msup>", "</msup>", "<mover>", "</mover>"),
        ("<msubsup>", "</msubsup>", "<munderover>", "</munderover>"),
    ];
    let mut out = String::with_capacity(html.len());
    let mut stack = Vec::new();
    let mut cursor = 0;
    for (i, _) in html.match_indices('<') {
        if i < cursor {
            continue;
        }
        let rest = &html[i..];
        if let Some(&(open, close, new_open, new_close)) =
            PAIRS.iter().find(|p| rest.starts_with(p.0))
        {
            let base = &rest[open.len()..];
            let stacked = base
                .strip_prefix(PAD)
                .unwrap_or(base)
                .strip_prefix("<mrow>")
                .is_some_and(|s| s.starts_with(MARK));
            stack.push((close, new_close, stacked));
            if stacked {
                out.push_str(&html[cursor..i]);
                out.push_str(new_open);
                cursor = i + open.len();
            }
        } else if let Some(&(close, new_close, stacked)) = stack.last()
            && rest.starts_with(close)
        {
            stack.pop();
            if stacked {
                out.push_str(&html[cursor..i]);
                out.push_str(new_close);
                cursor = i + close.len();
            }
        } else if rest.starts_with(MARK) {
            out.push_str(&html[cursor..i]);
            cursor = i + MARK.len();
        }
    }
    out.push_str(&html[cursor..]);
    out
}

#[cfg(test)]
mod tests {
    use super::super::super::{MathOutput, MathWindow, TaggingStrategy};
    use crate::markup::render;

    #[test]
    fn explicit_and_movable_operator_bounds_follow_local_style() {
        for (delim, style, policy, want) in [
            ("$$", "", "", "munder"),
            ("$", "", "", "msub"),
            ("$$", "", r"\nolimits", "msub"),
            ("$", "", r"\limits", "munder"),
            ("$$", r"\textstyle", r"\displaylimits", "msub"),
            ("$", r"\displaystyle", r"\displaylimits", "munder"),
            ("$$", "", r"\limits\nolimits", "msub"),
            ("$", "", r"\nolimits\limits", "munder"),
        ] {
            let source = format!(r"{delim}{style}\mathop{{f}}{policy}_{{x_i}}{delim}");
            let html = &render(&source, true)[0].html;
            assert!(
                html.contains(&format!("<{want}>")) && html.contains(&format!("</{want}>")),
                "{source} {html}"
            );
            assert_eq!(
                html.contains("<munder>"),
                want == "munder",
                "{source} {html}"
            );
            assert!(
                html.contains("<mi>f</mi>") && html.contains("<msub><mi>x</mi><mi>i</mi></msub>"),
                "{html}"
            );
            assert!(!html.contains(super::MARK));
        }
    }

    #[test]
    fn nested_operator_bodies_keep_their_math_layout() {
        let expr = r"$$a\mathop{\mathrm{arg\,max}}\limits_{x\in A} f(x)
        +\mathop{\frac{a}{b}}\limits^n_{x_i}+\mathop{\mathop{g}\limits_i}\limits^y
        +\frac{\mathop{f}_{j}}{2}$$";
        let html = &render(expr, true)[0].html;
        for (tag, n) in [
            ("munder", 2),
            ("mover", 1),
            ("munderover", 1),
            ("mfrac", 2),
            ("msub", 2),
        ] {
            for start in ["<", "</"] {
                assert_eq!(
                    html.matches(&format!("{start}{tag}>")).count(),
                    n,
                    "{tag} {html}"
                );
            }
        }
        assert!(
            html.contains("<mi>arg</mi>")
                && html.contains("<mi>max</mi>")
                && !html.contains(super::MARK),
            "{html}"
        );
    }

    #[test]
    fn macro_references_and_error_offsets_keep_the_original_spelling() {
        let window = MathWindow {
            runs: vec![
                r"$$\newcommand{\myop}{\mathop{f}\limits}$$".into(),
                r"$\myop_x$".into(),
            ],
            ..Default::default()
        };
        let MathOutput::Groups(groups) = window.render(true, TaggingStrategy::None) else {
            panic!()
        };
        assert!(
            groups[1][0].html.contains("<munder>"),
            "{}",
            groups[1][0].html
        );
        let mut tex = r"\mathop{\mathrm{arg\,min}}\limits_{i} \oops".to_owned();
        let map = super::super::expand(&mut tex, true).unwrap();
        let start = tex.find(r"\oops").unwrap();
        let (old, r) = map.span(start..start + 5).unwrap();
        assert_eq!(&old[r], r"\oops");
        for source in [
            r"$$\mathop{f}\limitsXYZ_i$$",
            r"$$\mathop{f}\limits_i_j$$",
            r"$$\mathop{f\limits_i$$",
        ] {
            let html = &render(source, true)[0].html;
            assert!(html.contains(source), "{html}");
        }
    }
}
