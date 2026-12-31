//! TeX distributes unused clearance at each level of a nested radical.
//! Restrict the adjustment to known display shapes and fixed-size variants.
use super::{index_spacing, short_base};

// TeX includes the terminal italic correction under the rule. Only
// complete one-letter inline roots qualify. In particular, the same
// glyphs in a script, a quotient or a nested sign use other metrics.
pub(super) fn inline_letter(rest: &str, ruled: bool) -> Option<(char, &'static str)> {
    let body = rest.strip_prefix("<mi>")?;
    let c = body.chars().next()?;
    let tail = body[c.len_utf8()..].strip_prefix("</mi></msqrt>")?;
    if ruled && !tail.starts_with("<mo stretchy=\"true\">\u{0332}</mo>") {
        return None;
    }
    let class = match c {
        'A' => " rm-short-root rm-root-apex",
        'B'..='P' | 'R'..='Z' | 'k' | 'l' | 'δ' | 'θ' | 'λ' => " rm-short-root rm-ascender",
        'g' | 'q' | 'γ' | 'η' | 'μ' | 'ρ' | 'χ' => {
            " rm-short-root rm-intermediate rm-descending-root"
        }
        'r' | 'v' | 'w' | 'ϵ' | 'ι' | 'κ' | 'ν' | 'τ' | 'υ' | 'ω' => {
            " rm-short-root rm-x-height"
        }
        'j' => " rm-root-j",
        'f' | 'β' | 'ζ' | 'ξ' | 'ψ' => "",
        _ => return None,
    };
    Some((c, class))
}

// Display style in a 10pt Computer Modern article. The small sign and
// its extra rule clearance occupy 10.39996pt. TeX divides unused space
// equally above and below the base, so the upper edge depends on the
// base's height *minus* its depth. Using 0.00001em units gives
// (1.26763em + base_height - base_depth) / 2 for the ascent.
// Only emit an explicit logical box for known single-glyph metrics.
// Preserve msqrt/mroot and let the math font supply the actual strokes.
pub(super) fn display_extents(atom: &str) -> Option<(u32, u32)> {
    let axis = if let Some(digits) = atom
        .strip_prefix("<mn>")
        .and_then(|s| s.strip_suffix("</mn>"))
    {
        if !digits.bytes().any(|b| b.is_ascii_digit()) {
            return None;
        }
        64444
    } else {
        let letter = atom
            .strip_prefix("<mi>")?
            .strip_suffix("</mi>")?
            .chars()
            .next()?;
        match letter {
            'i' => 65953,
            't' => 61508,
            'A'..='Z' if letter != 'Q' => 68333,
            c if "acemnorsuvwxzαεικνπστυω".contains(c) => 43055,
            c if "gpqyγημρχ".contains(c) => 43055 - 19444,
            c if "bdhklδθϑλ".contains(c) => 69444,
            _ => return None,
        }
    };
    let height = (126763 + axis) / 2;
    Some((height, 103_999 - height))
}

fn script_token(rest: &str) -> Option<(char, &str)> {
    let (start, close) = if let Some(start) = rest.strip_prefix("<mn>") {
        (start, "</mn>")
    } else {
        (rest.strip_prefix("<mi>")?, "</mi>")
    };
    let c = start.chars().next()?;
    if !(c.is_ascii_digit() || c.is_ascii_lowercase()) {
        return None;
    }
    Some((c, start[1..].strip_prefix(close)?))
}

// In a display fraction the square in b²−4ac uses cramped text style.
// Correct a high base only when the rest of the radicand is one short
// monomial. Descenders, additional scripts and nested roots can require
// a different radical variant even after the exponent has been lowered.
pub(super) fn squared_polynomial(tag: &str) -> bool {
    let Some((letter, tail)) = tag
        .strip_prefix("<msqrt><mrow><msup>")
        .and_then(script_token)
    else {
        return false;
    };
    if !"bdhkl".contains(letter) {
        return false;
    }
    let Some(op) = tail.strip_prefix("<mn>2</mn></msup>") else {
        return false;
    };
    let Some(mut term) = op
        .strip_prefix("<mo>−</mo>")
        .or_else(|| op.strip_prefix("<mo>+</mo>"))
    else {
        return false;
    };
    for _ in 0..4 {
        let Some((token, rest)) = script_token(term) else {
            return false;
        };
        if "fgjpqy".contains(token) {
            return false;
        }
        if rest.starts_with("</mrow></msqrt>") {
            return true;
        }
        term = rest;
    }
    false
}

// A two-term radicand still uses the shortest radical, except when an
// ascender and a descender together push the total over the next size.
pub(super) fn pair_base(rest: &str) -> Option<(&str, &'static str)> {
    let (first, op) = script_token(rest.strip_prefix("<mrow>")?)?;
    let plus = op.starts_with("<mo>+</mo>");
    let (last, end) = script_token(
        op.strip_prefix("<mo>+</mo>")
            .or_else(|| op.strip_prefix("<mo>−</mo>"))?,
    )?;
    let tall = |c: char| c.is_ascii_digit() || "bdhiklt".contains(c);
    let deep = |c: char| "gpqy".contains(c);
    if "fj".contains(first)
        || "fj".contains(last)
        || (tall(first) && deep(last))
        || (deep(first) && tall(last))
    {
        return None;
    }
    let rise = if plus && (deep(first) || deep(last)) {
        " rm-pair-plus-deep"
    } else if !plus && !tall(first) && !tall(last) {
        if deep(first) || deep(last) {
            " rm-pair-deep"
        } else {
            " rm-x-height"
        }
    } else {
        ""
    };
    Some((end.strip_prefix("</mrow>")?, rise))
}

// A cramped power of an x-height letter usually remains under the
// smallest radical. Ascenders, descenders and tall powers can force a
// different variant, so leave those to the renderer.
pub(super) fn power_base(rest: &str) -> Option<(&str, &'static str)> {
    const LOW: &str = "acemnorsuvwxz";
    let (base, script) = script_token(rest.strip_prefix("<msup>")?)?;
    if !LOW.contains(base) {
        return None;
    }
    let tail = if let Some(number) = script.strip_prefix("<mn>") {
        let digits = number.bytes().take_while(u8::is_ascii_digit).count();
        if !(1..=2).contains(&digits) {
            return None;
        }
        number[digits..].strip_prefix("</mn>")?
    } else {
        let (letter, tail) = script_token(script)?;
        if !LOW.contains(letter) {
            return None;
        }
        tail
    };
    Some((
        tail.strip_prefix("</msup>")?,
        if "rvwz".contains(base) {
            " rm-power-italic"
        } else {
            ""
        },
    ))
}

// Restrict the scriptscript advance adjustment to an entire short index.
// Coefficients and constants may have two digits. Commands, punctuation
// and nested layouts must retain their own spacing.
pub(super) fn index_expression(rest: &str) -> Option<&'static str> {
    fn term(s: &str) -> Option<(char, &str)> {
        if let Some(num) = s.strip_prefix("<mn>") {
            let digits = num.bytes().take_while(u8::is_ascii_digit).count();
            return (1..=2)
                .contains(&digits)
                .then_some(('0', num[digits..].strip_prefix("</mn>")?));
        }
        script_token(s)
    }
    let (first, tail) = term(rest.strip_prefix("<mrow>")?)?;
    let (letter, op) = if first == '0' && tail.starts_with("<mi>") {
        script_token(tail)?
    } else {
        (first, tail)
    };
    if op.starts_with("</mrow></mroot>") && first != letter {
        return Some("");
    }
    let op = op.strip_prefix(r#"<mo lspace="0" rspace="0">"#)?;
    let minus = op.starts_with('−');
    let (last, end) = term(
        op.strip_prefix("+</mo>")
            .or_else(|| op.strip_prefix("−</mo>"))?,
    )?;
    if !end.starts_with("</mrow></mroot>") {
        return None;
    }
    Some(match (minus, letter == 'm' || last == 'm') {
        (false, false) => "",
        (true, false) => " rm-index-minus",
        (false, true) => " rm-index-em",
        (true, true) => " rm-index-minus rm-index-em",
    })
}

// Use the scriptscript optical size for both parts of a simple power.
// A second MathML size reduction makes the exponent much too small.
// Leave compounds, punctuation, deep scripts and non-Latin fonts alone.
pub(super) fn extended_index(rest: &str) -> Option<&'static str> {
    if let Some(s) = rest.strip_prefix("<mn>") {
        let len = s.bytes().take_while(u8::is_ascii_digit).count();
        return ((2..=4).contains(&len) && s[len..].starts_with("</mn></mroot>")).then_some("");
    }
    let (base, power) = script_token(rest.strip_prefix("<msup>")?)?;
    let (power, end) = script_token(power)?;
    if !end.starts_with("</msup></mroot>") || "fgjpqy".contains(base) || "fgjpqy".contains(power) {
        return None;
    }
    Some(if "bdhkl".contains(base) {
        " rm-degree-tall"
    } else if "it".contains(base) {
        " rm-degree-mid"
    } else if "bdhkl".contains(power) {
        " rm-power-tall"
    } else {
        ""
    })
}

// In display style a capital or ascender over a descender requests
// cmex10's 3em radical. A digit alone (1/y) still takes the 2.4em sign.
// Only accept one variable, optionally preceded by a numeric coefficient.
fn deep_ratio(root: &str) -> Option<(usize, String)> {
    let s = root.strip_prefix("<msqrt><mfrac>")?;
    let coefficient = s.strip_prefix("<mrow><mn>");
    let (top, digits) = if let Some(number) = coefficient {
        let (digits, variable) = number.split_once("</mn>")?;
        if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        (variable, digits.len())
    } else {
        (s, 0)
    };
    let (tail, _) = short_base(top)?;
    let first = top.strip_prefix("<mi>")?.as_bytes().first().copied()?;
    let height = match first {
        b'A'..=b'Z' => ".68333",
        b'b' | b'd' | b'h' | b'k' | b'l' => ".69444",
        _ => return None,
    };
    let bottom = if digits > 0 {
        tail.strip_prefix("</mrow>")?
    } else {
        tail
    };
    let lower = bottom.strip_prefix("<mi>")?.as_bytes().first().copied()?;
    if !b"gpqy".contains(&lower) {
        return None;
    }
    let (end, _) = short_base(bottom)?;
    let rest = end.strip_prefix("</mfrac></msqrt>")?;
    // The numerator and denominator use the text face including the
    // italic correction. Keep the fraction rule and root native.
    let a = super::powers::advance(first)? + digits as f32 * 0.5;
    let b = super::powers::advance(lower)?;
    let top = &s[..s.len() - bottom.len()];
    let bottom = &bottom[..bottom.len() - end.len()];
    let output = format!(
        r#"<msqrt class="rm-tall-root rm-deep-ratio"><mfrac><mpadded width="{a:.4}em" height="{height}em" depth="0">{top}</mpadded><mpadded width="{b:.4}em" height=".43055em" depth=".19444em">{bottom}</mpadded></mfrac></msqrt>"#
    );
    Some((root.len() - rest.len(), output))
}

fn fraction(s: &str) -> Option<(&str, &'static str)> {
    let (bottom, height) = short_base(s)?;
    let (end, _) = short_base(bottom)?;
    let tail = end.strip_prefix("</mfrac>")?;
    let descender = |part: &str| {
        part.strip_prefix("<mi>")
            .is_some_and(|s| s.starts_with(['g', 'p', 'q', 'y']))
    };
    let class = if height == " rm-x-height" || descender(s) {
        if descender(bottom) {
            "rm-deep-denominator"
        } else {
            "rm-low-numerator"
        }
    } else if !descender(bottom) && (s.starts_with("<mn>") || height == " rm-ascender") {
        "rm-high-numerator"
    } else {
        // Tall numerators and descending denominators may select different
        // radical variants in the two fonts. Keep native clearance there.
        return None;
    };
    Some((tail, class))
}

// Return the unconsumed suffix and whether this was a short radical.
// Only apply marks after validating every degree and closing tag.
fn chain<'a>(
    root: &'a str,
    depth: usize,
    marks: &mut Vec<(usize, &'static str)>,
) -> Option<(&'a str, bool)> {
    if depth == 0 {
        return None;
    }
    let indexed = root.starts_with("<mroot>");
    let content = root.strip_prefix(if indexed { "<mroot>" } else { "<msqrt>" })?;
    let (end, class) = if let Some(s) = content.strip_prefix("<mfrac>") {
        // The third outer radical around a fraction is assembled.
        if depth < 2 {
            return None;
        }
        fraction(s)?
    } else if let Some((tail, _)) = short_base(content) {
        (tail, "")
    } else {
        let prefix = content.strip_prefix("<mrow>");
        let child = if let Some(row) = prefix {
            let (op, _) = short_base(row)?;
            op.strip_prefix("<mo>+</mo>")
                .or_else(|| op.strip_prefix("<mo>−</mo>"))?
        } else {
            content
        };
        let (tail, short) = chain(child, depth - 1, marks)?;
        let tail = if prefix.is_some() {
            tail.strip_prefix("</mrow>")?
        } else {
            tail
        };
        (
            tail,
            if short {
                "rm-outer-short"
            } else {
                "rm-outer-tall"
            },
        )
    };
    let tail = if indexed {
        index_spacing(end)?;
        end.split_once("</mroot>")?.1
    } else {
        end.strip_prefix("</msqrt>")?
    };
    if !class.is_empty() {
        marks.push((root.len() - "<msqrt".len(), class));
    }
    Some((tail, class.is_empty()))
}

pub(super) fn mark_chains(html: String) -> String {
    if !html.starts_with(r#"<math display="block">"#)
        || (!html.contains("<mroot>") && !html.contains("<msqrt>"))
    {
        return html;
    }
    let mut out = String::new();
    let mut from = 0;
    let mut depth = 0usize;
    let mut marks = Vec::new();
    for (index, _) in html.match_indices('<') {
        let fragment = &html[index..];
        if fragment.starts_with("</") {
            depth = depth.saturating_sub(1);
            continue;
        }
        // math-core uses self-closing spaces for explicit spacing and
        // function names. A later display root is still at the same level.
        if fragment
            .split_once('>')
            .is_some_and(|(tag, _)| tag.ends_with('/'))
        {
            continue;
        }
        if depth == 1 && (fragment.starts_with("<msqrt>") || fragment.starts_with("<mroot>")) {
            if let Some((length, ratio)) = deep_ratio(fragment) {
                out.push_str(&html[from..index]);
                out.push_str(&ratio);
                from = index + length;
            } else {
                marks.clear();
                if chain(fragment, 3, &mut marks).is_some() {
                    for &(left, class) in marks.iter().rev() {
                        let at = html.len() - left;
                        out.push_str(&html[from..at]);
                        out.push_str(" class=\"rm-tall-root ");
                        out.push_str(class);
                        out.push('"');
                        from = at;
                    }
                }
            }
        }
        depth += 1;
    }
    if from == 0 {
        return html;
    }
    out.push_str(&html[from..]);
    out
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn single_inline_root_spacing_uses_the_letter_and_preserves_the_operator() {
        let html = &render(
            r"$\sqrt{V}+\sqrt{\nu}+\sqrt{j}+\sqrt{\mu}+\overline{\sqrt{A}}$",
            true,
        )[0]
        .html;
        assert_eq!(html.matches("<msqrt>").count(), 5);
        assert_eq!(html.matches("</msqrt>").count(), 5);
        assert!(
            html.contains("rm-kern-V rm-short-root rm-ascender"),
            "{html}"
        );
        assert!(
            html.contains(
                r#"rm-bar-italic rm-short-root rm-x-height" style="--rm-ic:.064em">ν</mi>"#
            )
        );
        assert!(html.contains("rm-kern-j rm-root-j"));
        assert!(html.contains("rm-descending-root\">μ</mi>"));
        assert!(html.contains("rm-root-apex\">A</mi>"));
        assert!(!html.contains("rm-root-box"));
    }

    #[test]
    fn inline_root_metrics_do_not_cross_formula_boundaries_or_script_levels() {
        for expr in [
            r"$$\sqrt{V}$$",
            r"$\sqrt[3]{V}+\sqrt{V+V}+\sqrt{\sqrt{V}}$",
            r"$x_{\sqrt{V}}+\frac{1}{\sqrt{V}}+\sqrt{V^2}$",
            r"$\hat{\sqrt{V}}+\sqrt{\text{V}}+\sqrt{\mathbf{V}}$",
        ] {
            let html = &render(expr, true)[0].html;
            assert!(html.contains("<math"), "{expr}");
            assert!(!html.contains("rm-kern-V"), "{expr}: {html}");
        }
    }

    #[test]
    fn reserve_only_known_text_height_display_radicals() {
        for (atom, height, depth) in [
            ("x", "84909", "19090"),
            ("y", "75187", "28812"),
            ("b", "98103", "05896"),
            ("A", "97548", "06451"),
            ("2", "95603", "08396"),
            (r"\theta", "98103", "05896"),
        ] {
            let html = &render(&format!(r"$$\sqrt{{{atom}}}+\sqrt[3]{{{atom}}}$$"), false)[0].html;
            let tag =
                format!(r#"<mpadded class="rm-root-box" height=".{height}em" depth=".{depth}em">"#);
            assert_eq!(html.matches(&tag).count(), 2, "{html}");
            assert!(html.contains("</msqrt></mpadded><mo>+</mo><mpadded"));
            assert!(html.contains("</mroot></mpadded></math>"));
        }
        for expr in [
            r"$\sqrt{y}$",
            r"$$\sqrt{Q}+\sqrt{\beta}+\sqrt{.}+\sqrt{字}$$",
            r"$$\frac{1}{\sqrt{x}}+\sqrt{a+b}+\sqrt[n+1]{x}+\sqrt{x^2}$$",
        ] {
            let html = &render(expr, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-root-box"),
                "{html}"
            );
        }
    }

    #[test]
    fn simple_powers_keep_their_mathml_and_complex_indices_stay_native() {
        for degree in ["n^2", "n^{2}", "2^n", "12", "1024", "k^n"] {
            let source = format!(r"$$\sqrt[{degree}]{{z}}$$");
            let html = &render(&source, false)[0].html;
            assert!(
                html.contains("rm-extended-index") && html.contains("rm-italic-base"),
                "{html}"
            );
            assert_eq!(html.contains("<msup>"), degree.contains('^'));
            assert!(!html.contains("rm-short-root"));
        }
        for degree in [
            "3", "n", "n^2+1", "n^{-2}", "n^{12}", "2.5", "12345", "n^{k^2}", "n_1", "a^α",
        ] {
            let source = format!(r"$$\sqrt[{degree}]{{x}}$$");
            let html = &render(&source, false)[0].html;
            assert!(
                html.contains("<mroot>") && !html.contains("rm-extended-index"),
                "{html}"
            );
        }
    }

    #[test]
    fn compact_polynomials_are_limited_to_direct_display_fractions() {
        for body in [
            r"x_{1,2}=\frac{-b\pm\sqrt{b^2-4ac}}{2a}",
            r"\frac{\sqrt{b^2+1}}{2}",
            r"\frac{1}{\sqrt{b^2-4ac}}",
            r"\dfrac{-h+\sqrt{h^2+4ab}}{2}",
        ] {
            let html = &render(&format!("$${body}$$"), false)[0].html;
            assert!(html.contains("rm-cramped-root"), "{html}");
            assert_eq!(html.contains("rm-flat-index"), body.contains("1,2"));
            if body.contains("1,2") {
                assert!(
                    html.contains(r#"class="rm-flat-index" width="1.65623em""#),
                    "{html}"
                );
            }
        }
        for text in [
            r"$\frac{\sqrt{b^2-4ac}}2$",
            r"$$\tfrac{\sqrt{b^2-4ac}}2$$",
            r"$$\sqrt{b^2-4ac}$$",
            r"$$\frac{\sqrt{b^2-4ay}}2$$",
            r"$$\frac{\sqrt{x^2-4ac}}2$$",
            r"$$x_{1,2,3}=\frac{\sqrt{a^2+b^2}}2$$",
            r"$$x_{a,b}=\frac{1}{2}$$",
            r"$$x_{1-2}$$",
            r"$$\frac{a^{\sqrt{b^2+1}}}{2}$$",
            r"$$\frac{\sqrt{b^2-4ac+1}}2$$",
        ] {
            let html = &render(text, true)[0].html;
            assert!(!html.contains("rm-cramped-root"), "{html}");
            // These independent, full-size indices now use exact advances.
            assert_eq!(
                html.contains("rm-flat-index"),
                text.starts_with("$$x_{"),
                "{html}"
            );
        }
    }

    #[test]
    fn a_short_radicand_power_is_measured_only_at_display_level() {
        for expr in [
            r"\sqrt[3]{x^3}",
            r"\sqrt{x^2}",
            r"1+\sqrt[n]{a^n}",
            r"\sqrt[5]{z^{10}}",
        ] {
            let html = &render(&format!("$${expr}$$"), false)[0].html;
            assert!(html.contains(r#"<msup class="rm-short-power"#), "{html}");
            assert_eq!(html.contains("rm-power-italic"), expr.contains('z'));
        }
        for expr in [
            r"$\sqrt[3]{x^3}$",
            r"$$\frac{\sqrt{x^2}}2$$",
            r"$$x^{\sqrt{a^2}}$$",
            r"$$\sqrt{\sqrt{x^2}}$$",
            r"$$\sqrt{x^{123}}$$",
            r"$$\sqrt[3]{y^3}$$",
            r"$$\sqrt{b^2}$$",
            r"$$\sqrt[n+1]{x^2}$$",
            r"$$\sqrt{x^{n+1}}$$",
            r"$$\sqrt{x^2+1}$$",
        ] {
            let html = &render(expr, true)[0].html;
            assert!(
                html.contains("<msup") && !html.contains("rm-short-power"),
                "{html}"
            );
        }
    }

    #[test]
    fn linear_degrees_and_two_term_bases_have_separate_optical_adjustments() {
        for expr in ["n+1", "n-10", "2n", "3m-1", "2k+2", "m+n"] {
            let text = format!(r"$$\sqrt[{expr}]{{x+y}}$$");
            let html = &render(&text, false)[0].html;
            assert!(
                html.contains(r#"<mrow class="rm-index-expression"#),
                "{html}"
            );
            assert!(
                html.contains("rm-italic-base") && html.contains("<mi>y</mi>"),
                "{html}"
            );
            assert_eq!(html.contains("rm-index-minus"), expr.contains('-'));
        }
        for base in ["a+b", "x-1", "2+x", "x+y", "x-y"] {
            let text = format!(r"$$\sqrt[3]{{{base}}}$$");
            let html = &render(&text, false)[0].html;
            assert!(
                html.contains("rm-short-pair") && html.contains("rm-degree"),
                "{html}"
            );
        }
        for expr in [
            r"\sqrt[n+1]{y+1}",
            r"\sqrt[n+1]{x^2}",
            r"\sqrt{f+x}",
            r"\sqrt{a+b+c}",
            r"\sqrt[2n+1]{\frac ab}",
            r"\sqrt[n_1+1]{x}",
            r"\sqrt[n+123]{x}",
            r"\sqrt[n+\alpha]{x}",
            r"\sqrt[m+n+k]{x}",
            r"\sqrt[n+1]{\text{中文}}",
        ] {
            let html = &render(&format!("$${expr}$$"), false)[0].html;
            assert!(
                html.contains("<math")
                    && !html.contains("rm-short-pair")
                    && !html.contains("rm-index-expression"),
                "{html}"
            );
        }
    }

    #[test]
    fn tall_display_ratios_keep_the_fraction_axis_and_use_the_large_sign() {
        for top in ["L", "A", "b", "l", "2h", "12L"] {
            for bottom in ["g", "p", "q", "y"] {
                let text = format!(r"$$T=2\pi\sqrt{{\frac{{{top}}}{{{bottom}}}}}$$");
                let html = &render(&text, false)[0].html;
                assert!(
                    html.contains(r#"<msqrt class="rm-tall-root rm-deep-ratio"><mfrac>"#),
                    "{html}"
                );
            }
        }
        for text in [
            r"$\sqrt{\frac{L}{g}}$",
            r"$$\sqrt{\frac{1}{y}}$$",
            r"$$\sqrt{\frac{Q}{g}}$$",
            r"$$\sqrt{\frac{L+1}{g}}$$",
            r"$$\sqrt{\frac{2h}{g^2}}$$",
            r"$$\sqrt[3]{\frac{L}{g}}$$",
            r"$$\sqrt{\sqrt{\frac{L}{g}}}$$",
            r"$$\frac{\sqrt{\frac{L}{g}}}{2}$$",
        ] {
            let html = &render(text, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-deep-ratio"),
                "{html}"
            );
        }
    }

    #[test]
    fn only_known_display_chains_get_clearance() {
        for (body, levels, class) in [
            (r"\sqrt{\sqrt{x}}", 1, "rm-outer-short"),
            (r"\,\sqrt{\sqrt{x}}", 1, "rm-outer-short"),
            (r"\sin x=\sqrt{\sqrt{x}}", 1, "rm-outer-short"),
            (r"\sqrt{1+\sqrt{1+\sqrt{2}}}", 2, "rm-outer-tall"),
            (
                r"\sqrt[3]{1+\sqrt[4]{\frac{x}{y}}}",
                2,
                "rm-deep-denominator",
            ),
            (r"\sqrt[3]{\frac{a}{b}}", 1, "rm-low-numerator"),
            (r"\sqrt{\frac{1}{2}}", 1, "rm-high-numerator"),
            (
                r"\sqrt{\frac{a}{2}}+\sqrt[3]{\sqrt{b}}",
                2,
                "rm-outer-short",
            ),
        ] {
            let html = &render(&format!("$${body}$$"), false)[0].html;
            assert_eq!(html.matches("rm-tall-root").count(), levels, "{html}");
            assert!(html.contains(class), "{html}");
            assert!(
                !render(&format!("${body}$"), true)[0]
                    .html
                    .contains("rm-tall-root")
            );
        }
        for body in [
            r"\sqrt{\frac{1}{y}}",
            r"\sqrt{\frac{x+1}{y}}",
            r"\sqrt{\sqrt{x}+\frac{x}{y}}",
            r"\sqrt[n+1]{\sqrt{\frac{x}{y}}}",
            r"\sqrt{\sqrt{\sqrt{\sqrt{a}}}}",
            r"\sqrt{\sqrt{\sqrt{\frac{x}{y}}}}",
            r"\frac{\sqrt{\sqrt{x}}}{2}",
            r"x^{\sqrt{\sqrt{x}}}",
            r"\sqrt{1+\sqrt{Q}}",
        ] {
            let html = &render(&format!("$${body}$$"), false)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-tall-root"),
                "{html}"
            );
        }
    }
}
