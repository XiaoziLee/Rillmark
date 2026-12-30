//! Boundaries of generated large operators. Math-core emits zero side
//! spacing on an edge that touches a delimiter, operator, or the end of
//! the row. A plain adjacent operand asks for TeX's thin space instead.
//! Keep all other attributes, including explicit limits, untouched.
pub(super) struct Spacing {
    pub(super) before: bool,
    pub(super) after: bool,
}

impl Spacing {
    pub(super) fn follows_fraction(tail: &str) -> bool {
        let Some(head) = tail
            .strip_prefix("<munderover>")
            .or_else(|| tail.strip_prefix("<munder>"))
            .or_else(|| tail.strip_prefix("<mover>"))
            .or_else(|| tail.strip_prefix("<msubsup>"))
        else {
            return false;
        };
        Self::read(head).is_some_and(|(gap, body)| gap.before && body.starts_with(['∑', '∏', '∫']))
    }

    // The ordinary sign following a fractional operand uses the same
    // text-style glue as the sign before a coefficient. Relations take
    // 5mu instead of 4mu. Explicitly spaced and terminal signs already
    // carry attributes, so this only accepts bare operators.
    pub(super) fn fraction_sign(tail: &str) -> Option<(&str, &'static str, &str)> {
        let (sign, rest) = tail.strip_prefix("<mo>")?.split_once("</mo>")?;
        let gap = match sign {
            "+" | "−" => ".222222em",
            "=" => ".277778em",
            _ => return None,
        };
        Some((sign, gap, rest))
    }

    pub(super) fn after_fraction<'a>(tail: &'a str, out: &mut String) -> &'a str {
        let Some((sign, gap, rest)) = Self::fraction_sign(tail) else {
            return tail;
        };
        use std::fmt::Write;
        write!(out, r#"<mo lspace="{gap}" rspace="{gap}">{sign}</mo>"#).unwrap();
        rest
    }

    // Blink rounds its default binary space to device units. The
    // resulting glue around a + or - before the coefficient changes
    // with font size. Preserve the exact text-style 4mu on both edges.
    pub(super) fn write_prefix(&self, before: &str, out: &mut String) {
        let atom = if before.ends_with("</mn>") {
            Some("<mn>")
        } else if before.ends_with("</mi>") {
            Some("<mi>")
        } else {
            None
        };
        if self.before
            && let Some(tag) = atom
            && let Some((prefix, atom)) = before.rsplit_once(tag)
            && let Some((head, sign)) = prefix.rsplit_once("<mo>")
            && matches!(sign, "+</mo>" | "−</mo>")
        {
            out.push_str(head);
            out.push_str(r#"<mo lspace=".222222em" rspace=".222222em">"#);
            out.push_str(sign);
            out.push_str(tag);
            out.push_str(atom);
        } else {
            out.push_str(before);
        }
    }

    pub(super) fn read(src: &str) -> Option<(Self, &str)> {
        let (attrs, body) = src.strip_prefix("<mo")?.split_once('>')?;
        let (before, after) = match attrs {
            "" => (true, true),
            r#" lspace="0""# => (false, true),
            r#" rspace="0""# => (true, false),
            r#" lspace="0" rspace="0""# => (false, false),
            _ => return None,
        };
        Some((Self { before, after }, body))
    }

    pub(super) fn width(&self) -> f32 {
        f32::from(u8::from(self.before) + u8::from(self.after)) / 6.
    }

    pub(super) fn inset(&self) -> &'static str {
        if self.before {
            r#" lspace=".166667em""#
        } else {
            ""
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn coefficients_keep_exact_binary_spacing_and_fraction_metrics() {
        let h = &render(
            r"$1+2\prod_{k=1}^n k^2$，$1-a\sum_{i=1}^n x_i$，$\frac12\int_0^1 x$",
            true,
        )[0]
        .html;
        assert_eq!(
            h.matches(r#"<mo lspace=".222222em" rspace=".222222em">"#)
                .count(),
            2,
            "{h}"
        );
        assert!(h.contains(r#"<mfrac><mpadded width="0.56945em""#), "{h}");
        let plain = &render(r"$1+2$，$-2\sum_{i=1}^n x$，$1+\sum_{i=1}^n x$", true)[0].html;
        assert!(!plain.contains(".222222em"), "{plain}");
    }

    #[test]
    fn a_coefficient_adds_a_single_thin_space_before_a_large_operator() {
        for (op, name) in [
            (r"\sum_{i=1}^n", "series"),
            (r"\prod_{k=1}^n", "series"),
            (r"\int_0^1", "integral"),
        ] {
            let width = |left: &str, right: &str| {
                let src = format!("${left}{op}{right}$");
                let html = &render(&src, true)[0].html;
                let term = html
                    .split_once(&format!(r#"class="rm-inline-{name}""#))
                    .unwrap_or_else(|| panic!("{src} {html}"))
                    .1
                    .split_once('>')
                    .unwrap()
                    .0;
                assert_eq!(
                    term.contains(r#"lspace=".166667em""#),
                    left == "2",
                    "{src} {html}"
                );
                term.split_once(r#"width=""#)
                    .unwrap()
                    .1
                    .split_once("em\"")
                    .unwrap()
                    .0
                    .parse::<f64>()
                    .unwrap()
            };
            let plain = width("", "");
            for (left, right, spaces) in [
                ("2", "", 1.),
                ("2", " x", 2.),
                ("2", "(x)", 1.),
                ("2", "=x", 1.),
                ("1+", " x", 1.),
                ("1=", " x", 1.),
                ("(", " x)", 1.),
                ("", " x", 1.),
            ] {
                assert!(
                    (width(left, right) - plain - spaces / 6.).abs() < 0.00002,
                    "{left}{op}{right}"
                );
            }
        }
    }

    #[test]
    fn adjacent_operators_do_not_double_the_inset_or_override_explicit_limits() {
        for src in [
            r"$2\sum_{i=1}^n\prod_{k=1}^n x_k$",
            r"$2\int_0^1\int_0^1 x$",
        ] {
            let html = &render(src, true)[0].html;
            assert_eq!(html.matches(r#"lspace=".166667em""#).count(), 1, "{html}");
        }
        for src in [
            r"$2\sum\limits_{i=1}^n x$",
            r"$2\int\limits_0^1 x$",
            r"$$2\sum_{i=1}^n x$$",
            r"$\frac{2\int_0^1 x}{b}$",
        ] {
            let html = &render(src, true)[0].html;
            assert!(
                !html.contains("rm-inline-series") && !html.contains("rm-inline-integral"),
                "{src} {html}"
            );
        }
    }
}
