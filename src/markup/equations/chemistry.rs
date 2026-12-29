//! Common \ce expressions lowered to regular math tokens, with original
//! editable TeX fallback for unsupported inputs.
use std::fmt::Write;
fn digits(s: &str) -> usize {
    s.bytes().take_while(u8::is_ascii_digit).count()
}
fn charge(s: &str) -> Option<(&str, &str)> {
    let (s, braced) = s.strip_prefix('{').map_or((s, false), |r| (r, true));
    let n = digits(s);
    if !matches!(s.as_bytes().get(n), Some(b'+' | b'-')) {
        return None;
    }
    let (value, tail) = s.split_at(n + 1);
    Some((
        value,
        if braced {
            tail.strip_prefix('}')?
        } else {
            tail
        },
    ))
}
// Coefficients precede a molecule. Read only decimal digits and an optional
// fraction separator, without exposing arbitrary input to TeX expansion.
fn coefficient<'a>(s: &'a str, out: &mut String) -> Option<&'a str> {
    let wrapped = s.starts_with('(');
    let s = if wrapped { &s[1..] } else { s };
    let n = digits(s);
    if n == 0 {
        return None;
    }
    let (head, mut tail) = s.split_at(n);
    if let Some(denominator) = tail.strip_prefix('/') {
        let n = digits(denominator);
        if n == 0 {
            return None;
        }
        let (denom, rest) = denominator.split_at(n);
        tail = rest;
        if wrapped {
            tail = tail.strip_prefix(')')?;
            // mhchem stacks a bare 1/2 but keeps the explicit IUPAC
            // parenthesized form (1/2) on one line with a solidus.
            write!(out, "({head}/{denom})").ok()?;
        } else {
            write!(out, r"\frac{{{head}}}{{{denom}}}").ok()?;
        }
    } else if wrapped {
        return None;
    } else if let Some(decimal) = tail.strip_prefix('.') {
        let n = digits(decimal);
        if n == 0 {
            return None;
        }
        write!(out, "{head}.{}", &decimal[..n]).ok()?;
        tail = &decimal[n..];
    } else {
        out.push_str(head);
    }
    out.push_str(r"\,");
    let tail = tail.trim_start();
    (!tail.is_empty() && !tail.as_bytes()[0].is_ascii_digit()).then_some(tail)
}

#[cfg(test)]
fn molecule(s: &str) -> Option<String> {
    molecule_at(s, 0)
}

fn molecule_at(mut s: &str, level: usize) -> Option<String> {
    if !s.is_ascii() || s.len() > 4096 {
        return None;
    }
    let mut out = String::new();
    let mut groups = Vec::new();
    let mut atoms = 0;
    while !s.is_empty() {
        let old = s;
        s = s.trim_start();
        if s.is_empty() {
            break;
        }
        if let Some((op, arrow)) = [
            ("<=>", r"\rightleftharpoons "),
            ("<->", r"\leftrightarrow "),
            ("->", r"\rightarrow "),
            ("<-", r"\leftarrow "),
            ("+", "+"),
        ]
        .into_iter()
        .find(|(op, _)| s.starts_with(op))
        {
            if atoms == 0 || !groups.is_empty() {
                return None;
            }
            s = &s[op.len()..];
            out.push_str(arrow);
            atoms = 0;
            continue;
        }
        if let Some(phase) = ["(aq)", "(s)", "(l)", "(g)"]
            .into_iter()
            .find(|phase| s.starts_with(phase))
        {
            if atoms == 0 {
                return None;
            }
            write!(out, r"\mathrm{{{phase}}}").ok()?;
            s = &s[phase.len()..];
            continue;
        }
        match s.as_bytes()[0] {
            b'0'..=b'9' if atoms == 0 => {
                s = coefficient(s, &mut out)?;
                continue;
            }
            b'(' if atoms == 0 && s.as_bytes().get(1).is_some_and(u8::is_ascii_digit) => {
                s = coefficient(s, &mut out)?;
                continue;
            }
            b'$' => {
                let start = &s[1..];
                let end = super::ams::text::end_math(start)?;
                let bare = &start[..end];
                let inner = if bare.contains(r"\ce{") {
                    expand_at(bare, level + 1)?
                } else {
                    bare.to_owned()
                };
                if atoms > 0 && old.len() > s.len() {
                    out.push_str(r"\,")
                }
                write!(out, "{{{inner}}}").ok()?;
                atoms += 1;
                s = &start[end + 1..];
            }
            b'(' | b'[' => {
                if groups.len() == 32 {
                    return None;
                }
                groups.push((if s.starts_with('(') { b')' } else { b']' }, atoms));
                out.push(s.as_bytes()[0] as char);
                s = &s[1..];
                continue;
            }
            b')' | b']' => {
                let (end, count) = groups.pop()?;
                if end != s.as_bytes()[0] || count == atoms {
                    return None;
                }
                out.push(end as char);
                s = &s[1..];
            }
            b'A'..=b'Z' | b'e' => {
                if old.len() > s.len() && atoms > 0 {
                    out.push_str(r"\,")
                }
                let n = 1 + usize::from(s.as_bytes().get(1).is_some_and(u8::is_ascii_lowercase));
                write!(out, r"\mathrm{{{}}}", &s[..n]).ok()?;
                s = &s[n..];
                atoms += 1;
            }
            _ => return None,
        }
        let n = digits(s);
        let (count, tail) = s.split_at(n);
        s = tail;
        let sign = matches!(s.as_bytes().first(), Some(b'+' | b'-'))
            && s.as_bytes()
                .get(1)
                .is_none_or(|c| c.is_ascii_whitespace() || *c == b'(');
        let mono = sign && atoms == 1 && groups.is_empty();
        if n > 0 && !mono {
            write!(out, "_{{{count}}}").ok()?
        }
        if let Some(r) = s.strip_prefix('^') {
            let (value, rest) = charge(r)?;
            write!(out, "^{{{value}}}").ok()?;
            s = rest;
        } else if sign {
            write!(
                out,
                "^{{{}{}}}",
                if mono { count } else { "" },
                s.as_bytes()[0] as char
            )
            .ok()?;
            s = &s[1..];
        } else if s.starts_with('-') && !s.starts_with("->") {
            out.push_str("{-}");
            s = &s[1..];
            if s.is_empty() {
                return None;
            }
        } else if let Some(r) = s.strip_prefix('=') {
            out.push_str("{=}");
            s = r;
            if s.is_empty() {
                return None;
            }
        }
    }
    (atoms > 0 && groups.is_empty()).then_some(out)
}
pub(super) fn expand(original: &str) -> Option<String> {
    expand_at(original, 0)
}
fn expand_at(original: &str, level: usize) -> Option<String> {
    if level > 4 || !original.contains(r"\ce{") {
        return None;
    }
    let mut out = String::new();
    let mut rest = original;
    while let Some((prefix, body)) = rest.split_once(r"\ce{") {
        out.push_str(prefix);
        if prefix.bytes().rev().take_while(|&c| c == b'\\').count() % 2 == 1 {
            out.push_str(r"\ce{");
            rest = body;
            continue;
        }
        let mut depth = 0;
        let close = body.bytes().position(|b| match b {
            b'{' => {
                depth += 1;
                false
            }
            b'}' if depth == 0 => true,
            b'}' => {
                depth -= 1;
                false
            }
            _ => false,
        })?;
        out.push('{');
        out.push_str(&molecule_at(&body[..close], level)?);
        out.push('}');
        rest = &body[close + 1..];
    }
    out.push_str(rest);
    Some(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::render_tagged;
    use math_core::TaggingStrategy;
    #[test]
    fn mhchem_ratios_precede_atoms_and_nested_math_remains_one_expression() {
        let sample = r"\ce{CH4 + 2 $\left( \ce{O2 + 79/21 N2} \right)$}";
        for marker in ["$", "$$"] {
            let md = format!("{marker}{sample}{marker}");
            let html = &render_tagged(&md, true, TaggingStrategy::None)[0].html;
            assert_eq!(html.matches("<math").count(), 1, "{md} {html}");
            assert_eq!(html.matches("<msub").count(), 3, "{md} {html}");
            assert!(
                html.contains("<mfrac><mn>79</mn><mn>21</mn></mfrac>")
                    && html.contains("<mo>+</mo>"),
                "{html}"
            );
        }
        for (s, token) in [
            ("0.5 H2O", "0.5"),
            ("1/2O2", r"\frac{1}{2}"),
            ("(1/2) O2", "(1/2)"),
            (r"$n$ H2O", "{n}"),
            (r"H2O + $x_{i+1}$", r"{x_{i+1}}"),
        ] {
            let expanded = molecule(s).unwrap();
            assert!(expanded.contains(token), "{s} {expanded}");
        }
    }
    #[test]
    fn malformed_coefficients_and_unsafe_table_breaks_are_not_promoted() {
        for text in [
            r"1//2 H2",
            r"1/ O2",
            r"1. O2",
            r"0.5",
            r"(2/3 O2",
            r"1 2 O2",
            r"$x",
            r"$x&y$",
            r"$\tag{u}$",
            r"$\label{a}$",
            r"$\ce{H2$",
        ] {
            assert!(molecule(text).is_none(), "{text}");
        }
        let literal = r"$$\ce{CH4 + $<img src=a>$}$$";
        let html = &render_tagged(literal, true, TaggingStrategy::All)[0].html;
        assert!(!html.contains("<img"), "{html}");
    }
    #[test]
    fn chemistry_preserves_counts_charges_and_reaction_directions() {
        for (src, tags) in [
            (r"\ce{H2O}", &["<msub", "H", "O"][..]),
            (r"\ce{2H2 + O2 -> 2H2O}", &["<msub", "→"][..]),
            (r"\ce{SO4^2-} + \ce{Fe^{3+}}", &["<msubsup", "<msup"][..]),
            (r"\ce{NH4+ + OH- <=> NH3 + H2O}", &["<msubsup", "⇌"][..]),
            (r"\ce{Ca(OH)2 (aq)}", &["<msub", "aq"][..]),
        ] {
            let md = ["$$", src, "$$"].concat();
            let html = &render_tagged(&md, true, TaggingStrategy::None)[0].html;
            for tag in tags {
                assert!(html.contains(tag), "{src} {html}")
            }
        }
        assert_eq!(molecule("Fe3+").unwrap(), r"\mathrm{Fe}^{3+}");
        assert_eq!(molecule("NH4+").unwrap(), r"\mathrm{N}\mathrm{H}_{4}^{+}");
    }
    #[test]
    fn chemistry_leaves_incomplete_or_unsupported_commands_alone() {
        for s in [
            r"\ce{H2",
            r"\ce{H2 +}",
            r"\ce{\input{x}}",
            r"\ce{(H2]}",
            r"\ce{<img>}",
            r"\ce{H^3}",
            r"\ce{H}^{2}\ce{H^}",
        ] {
            assert_eq!(expand(s), None, "{s}");
        }
        assert_eq!(expand(r"\\ce{H2O}").unwrap(), r"\\ce{H2O}");
    }
}
