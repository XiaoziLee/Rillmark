//! Superscripts attached directly to a fixed closing parenthesis.
//! The box for \left(...\right)^n is measured by fractions::delimiters.
use super::{flat_script::Script, function_power, spacing::Spacing};
use std::fmt::Write;

pub(super) const CLOSE: &str = r#"<msup><mo stretchy="false">)</mo>"#;
pub(super) const ARGUMENT: &str = r#"<mrow><mo stretchy="false">(</mo>"#;
const OPEN: &str = r#"<mo stretchy="false">(</mo>"#;

// An ordinary variable before the parenthesis retains its italic
// correction. For example F and g both need this space in F(g)^2.
// Copy explicit styles, unfamiliar atoms and scripts unmodified.
fn before_paren(text: &str, out: &mut String) {
    if let Some(stem) = text.strip_suffix("</mi>")
        && let Some((at, c)) = stem.char_indices().next_back()
        && let Some(left) = stem[..at].strip_suffix("<mi>")
        && let Some((w, _, _)) = function_power::variable(c)
    {
        out.push_str(left);
        write!(out, r#"<mpadded width="{w:.5}em"><mi>{c}</mi></mpadded>"#).unwrap();
    } else {
        out.push_str(text);
    }
}

fn prefix(before: &str, out: &mut String) {
    let Some((head, body)) = before.rsplit_once(OPEN) else {
        out.push_str(before);
        return;
    };
    if body.contains("<mo ") || body.contains("</mrow>") {
        out.push_str(before);
        return;
    }
    // TeX includes the terminal kern in an upright name. In log this
    // is .13887pt after g at 10pt. Retain ApplyFunction and its row.
    const END: &str = "</mi></mrow><mo>&ApplyFunction;</mo><mrow>";
    if let Some((before, name)) = head
        .strip_suffix(END)
        .and_then(|s| s.rsplit_once("<mrow><mspace/><mi>"))
        && let Some((width, _, _)) = function_power::operator(name)
    {
        out.push_str(before);
        write!(out,r#"<mpadded width="{width:.5}em"><mrow><mspace/><mi>{name}</mi></mrow></mpadded><mo>&ApplyFunction;</mo><mrow>"#).unwrap();
    } else {
        before_paren(head, out);
    }
    out.push_str(OPEN);
    // For a plain binary +/- use TeX's 4mu glue on each side. Blink
    // otherwise rounds the font size to a CSS pixel before spacing.
    if let Some(at) = body.rfind("<mo>")
        && (body[at..].starts_with("<mo>+</mo>") || body[at..].starts_with("<mo>−</mo>"))
        && (body[..at].ends_with("</mi>") || body[..at].ends_with("</mn>"))
        && !body.contains("<mrow")
        && !body.contains("<ms")
    {
        before_paren(&body[..at], out);
        let right = Spacing::after_fraction(&body[at..], out);
        before_paren(right, out);
    } else {
        before_paren(body, out);
    }
}

// In plain parentheses f(x)^n the script belongs to the closing
// delimiter alone. A \left...\right group is a different math atom:
// its complete size contributes to the shift.
pub(super) fn mark(before: &str, tag: &str, out: &mut String) -> Option<usize> {
    let body = tag.strip_prefix(CLOSE)?;
    let mut upper = Script::default();
    let tail = upper.read(body)?.strip_prefix("</msup>")?;
    let width = 0.388889 + upper.width + 0.05;
    let height = (0.362892 + upper.height).max(0.75);
    prefix(before, out);
    write!(out,r#"<mpadded class="rm-close-power" width="{width:.5}em" height="{height:.5}em" depth=".25em"><msup><mpadded width=".38889em" height=".43055em"><mo stretchy="false">)</mo></mpadded><mpadded depth="0">{}</mpadded></msup></mpadded>"#,upper.body).unwrap();
    Some(tag.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn upright_log_name_keeps_its_kern_before_a_closing_power() {
        let html = &render(r"$\log(x)^2$", true)[0].html;
        assert!(
            html.contains(r#"width="1.29167em"><mrow><mspace/><mi>log</mi>"#),
            "{html}"
        );
        assert_eq!(html.matches("&ApplyFunction;").count(), 1);
    }
    #[test]
    fn the_exponent_is_on_the_delimiter_and_does_not_take_its_height() {
        for (tex, w, h) in [
            ("f(x)^2", 8.37503, 8.14003),
            ("(x)^n", 9.33223, 7.5),
            ("g(t)^{n+1}", 19.45727, 8.14003),
            (r"\sin(x)^2", 8.37503, 8.14003),
            (r"\sin^2(x)^2", 8.37503, 8.14003),
            (r"\log_{10}(x)^2", 8.37503, 8.14003),
            (r"(x_i)^2", 8.37503, 8.14003),
            (r"(x^2)^2", 8.37503, 8.14003),
        ] {
            let html = &render(&format!("${tex}$"), true)[0].html;
            let wrapper = html
                .split_once("rm-close-power")
                .unwrap_or_else(|| panic!("{tex} {html}"))
                .1;
            assert_eq!(html.matches("rm-close-power").count(), 1);
            for (key, pt) in [("width", w), ("height", h)] {
                let value = wrapper
                    .split_once(&format!(r#"{key}=""#))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f32>()
                    .unwrap();
                assert!((10. * value - pt).abs() < 0.002, "{tex} {html}");
            }
            assert_eq!(
                html.matches("<mpadded").count(),
                html.matches("</mpadded>").count()
            );
            assert_eq!(html.matches("<msup>").count(), tex.matches('^').count());
            assert_eq!(html.matches(")</mo>").count(), 1);
        }
    }
    #[test]
    fn explicit_delimiter_groups_and_scripts_keep_the_native_sizes() {
        for tex in [
            r"$$f(x)^2$$",
            r"$\displaystyle f(x)^2$",
            r"$f(x)^{i\,j}$",
            r"$f(x)^{2^k}$",
            r"$\frac{f(x)^2}{2}$",
            r"$\sqrt{f(x)^2}$",
            r"$\left(x\right)^2$",
            r"$x^{f(t)^2}$",
            r"$(x)_i^2$",
        ] {
            let h = &render(tex, true)[0].html;
            assert!(
                h.contains("<math") && !h.contains("rm-close-power"),
                "{tex} {h}"
            );
        }
    }
}
