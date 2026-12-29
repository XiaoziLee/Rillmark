//! In text style TeX sets superscripts on a named operator relative to
//! its complete upright box. The ascenders in sin, tan and log each give
//! a different initial rise. The x-height alone is enough for cos.
use super::super::scripts;
use super::{flat_script::Script, powers};
use std::fmt::Write;

// 10pt article, TeX Live 2026, amsmath. Width, height and depth of
// \setbox0=\hbox{$\textstyle \sin$} etc. divided by 10pt.
pub(super) fn operator(name: &str) -> Option<(f32, f32, f32)> {
    Some(match name {
        "sin" => (1.22778, 0.66786, 0.),
        "cos" => (1.33889, 0.43055, 0.),
        "tan" => (1.44445, 0.61508, 0.),
        "cot" => (1.33334, 0.61508, 0.),
        "sec" => (1.28333, 0.43055, 0.),
        "csc" => (1.28333, 0.43055, 0.),
        "log" => (1.29167, 0.69444, 0.19444),
        "ln" => (0.83334, 0.69444, 0.),
        "sinh" => (1.78334, 0.69444, 0.),
        "cosh" => (1.89445, 0.69444, 0.),
        "tanh" => (2.00001, 0.69444, 0.),
        "exp" => (1.52778, 0.43055, 0.19444),
        "arcsin" => (2.56389, 0.66786, 0.),
        "arccos" => (2.675, 0.43055, 0.),
        "arctan" => (2.78056, 0.61508, 0.),
        "coth" => (1.88889, 0.69444, 0.),
        _ => return None,
    })
}

// A single argument contributes the entire math italic correction.
// Retain the original variable inside the box, including its semantics.
fn argument(raw: &str) -> Option<(&str, f32, f32, f32)> {
    let name = raw.strip_prefix("<mi>")?;
    let c = name.chars().next()?;
    let rest = name[c.len_utf8()..].strip_prefix("</mi>")?;
    rest.strip_prefix("</mrow>")?;
    let (w, h, d) = variable(c)?;
    Some((&raw[..raw.len() - rest.len()], w, h, d))
}

pub(super) fn variable(c: char) -> Option<(f32, f32, f32)> {
    let (w, h, d) = match c {
        'θ' => (0.49722, 0.69444, 0.),
        'π' => (0.60591, 0.43055, 0.),
        'α' => (0.6434, 0.43055, 0.),
        'β' => (0.6184, 0.69444, 0.19444),
        'ω' => (0.65833, 0.43055, 0.),
        'γ' => (0.57329, 0.43055, 0.19444),
        'δ' => (0.48229, 0.69444, 0.),
        'λ' => (0.58334, 0.69444, 0.),
        c if c.is_ascii_alphabetic() => {
            let (h, d) = scripts::vertical(c as u8);
            let h = if matches!(c, 'i' | 'j') { 0.65953 } else { h };
            (powers::advance(c as u8)?, h, d)
        }
        _ => return None,
    };
    Some((w, h, d))
}

const THIN: &str = r#"<mo lspace="0.1667em">&ApplyFunction;</mo>"#;
const TIGHT: &str = "<mo>&ApplyFunction;</mo>";

fn argument_size(tail: &str, out: &mut String) -> usize {
    let mut used = 0;
    if let Some((raw, w, h, d)) = tail.strip_prefix(THIN).and_then(argument) {
        write!(
            out,
            r#"{THIN}<mpadded width="{w:.5}em" height="{h:.5}em" depth="{d:.5}em">{raw}</mpadded>"#
        )
        .unwrap();
        used += THIN.len() + raw.len();
    }
    used
}

// For log the descender of g pushes the lower index down by .19444em
// plus cmsy7's sub_drop of .05em. If both scripts are present, use
// TeX's larger sub2 and the usual four-rule clearance test.
pub(super) fn log_indices(before: &str, tag: &str, out: &mut String) -> Option<usize> {
    let (head, name) = if let Some(head) = tag.strip_prefix("<msub>") {
        (head, "msub")
    } else {
        (tag.strip_prefix("<msubsup>")?, "msubsup")
    };
    let head = head.strip_prefix("<mrow><mspace/><mi>log</mi></mrow>")?;
    let mut lower = Script::default();
    let mut upper = Script::default();
    let tail = lower.read(head)?;
    let tail = if name == "msub" {
        tail.strip_prefix("</msub>")?
    } else {
        upper.read(tail)?.strip_prefix("</msubsup>")?
    };
    if !tail.starts_with(THIN) && !tail.starts_with(TIGHT) {
        return None;
    }
    let (base, h, d) = operator("log")?;
    let (rise, drop) = if name == "msub" {
        (0., d + 0.05)
    } else {
        super::pair::clearance(&lower, &upper, h - 0.24722)
    };
    let w = base + lower.width.max(upper.width) + 0.05;
    let height = h.max(rise + upper.height);
    let depth = drop + lower.depth;
    let low = (0.247 - drop) / 0.7;
    out.push_str(before);
    write!(out,r#"<mpadded class="rm-log-index" width="{w:.5}em" height="{height:.5}em" depth="{depth:.5}em"><{name}><mpadded width="{base:.5}em" height=".43055em" depth="0"><mrow><mspace/><mi>log</mi></mrow></mpadded><mpadded height=".25em" depth="0" voffset="{low:.5}em">{}</mpadded>"#,lower.body).unwrap();
    if name == "msubsup" {
        let lift = (rise - 0.363) / 0.7;
        write!(
            out,
            r#"<mpadded height=".25em" depth="0" voffset="{lift:.5}em">{}</mpadded>"#,
            upper.body
        )
        .unwrap();
    }
    write!(out, "</{name}></mpadded>").unwrap();
    Some(tag.len() - tail.len() + argument_size(tail, out))
}

pub(super) fn mark(before: &str, tag: &str, out: &mut String) -> Option<usize> {
    let (name, label) = tag
        .strip_prefix("<msup><mrow><mspace/><mi>")?
        .split_once("</mi></mrow>")?;
    let (base, h, depth) = operator(name)?;
    let mut power = Script::default();
    let tail = power.read(label)?.strip_prefix("</msup>")?;
    if !tail.starts_with(THIN) && !tail.starts_with(TIGHT) {
        return None;
    }

    // The 7pt sup_drop is 2.4722pt. MathML normally raises an exponent by
    // .363em. Apply only the remaining difference in the exponent's units.
    let rise = (h - 0.24722).max(0.362892);
    let lift = (rise - 0.363) / 0.7;
    let width = base + power.width + 0.05;
    let height = h.max(power.height + rise);
    out.push_str(before);
    write!(out,r#"<mpadded class="rm-function-power" width="{width:.5}em" height="{height:.5}em" depth="{depth:.5}em"><msup><mpadded width="{base:.5}em" height=".43055em"><mrow><mspace/><mi>{name}</mi></mrow></mpadded><mpadded depth="0" voffset="{lift:.5}em">{}</mpadded></msup></mpadded>"#,power.body).unwrap();
    Some(tag.len() - tail.len() + argument_size(tail, out))
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn logarithm_uses_its_descender_and_one_pair_of_mathematical_scripts() {
        for (tex, width, above, below) in [
            (r"\log_2 x", 17.40282, 6.94444, 2.44443),
            (r"\log_{10} x", 21.38895, 6.94444, 2.44443),
            (r"\log_2^2 x", 17.40282, 8.98335, 2.47217),
            (r"\log_{10}^2 x", 21.38895, 8.98335, 2.47217),
            (r"\log_a^2 b", 17.75459, 8.98335, 2.47217),
            (r"\log_i^j x", 17.13026, 9.43745, 2.78741),
            (r"\log_{n+1}^j x", 28.48507, 9.43745, 3.49994),
        ] {
            let html = &render(&format!("${tex}$"), true)[0].html;
            let wrapper = html.split_once("rm-log-index").unwrap().1;
            for (key, pt) in [("width", width), ("height", above), ("depth", below)] {
                let v = wrapper
                    .split_once(&format!(r#"{key}=""#))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f32>()
                    .unwrap();
                assert!((10. * v - pt).abs() < 0.002, "{tex} {html}");
            }
            assert_eq!(html.matches("&ApplyFunction;").count(), 1);
        }
        for source in [
            r"$\log_{2^n}x$",
            r"$$\log_2^2 x$$",
            r"$\ln_2 x$",
            r"$\log_{\beta}x$",
            r"$\sqrt{\log_2 x}$",
        ] {
            let html = &render(source, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-log-index"),
                "{source} {html}"
            );
        }
    }

    #[test]
    fn named_powers_raise_the_script_from_the_complete_roman_name() {
        for (tex, width, height) in [
            (r"\sin^2 x", 16.76393, 8.71750),
            (r"\cos^2 x", 17.87503, 8.14003),
            (r"\tan^2 x", 18.93062, 8.18970),
            (r"\log^2 x", 17.40282, 8.98335),
            (r"\sin^{n+1} x", 27.84617, 8.71750),
            (r"\sin^{-1} x", 23.01394, 8.71750),
        ] {
            let html = &render(&format!("${tex}$"), true)[0].html;
            let wrapper = html.split_once("rm-function-power").unwrap().1;
            for (key, pt) in [("width", width), ("height", height)] {
                let v = wrapper
                    .split_once(&format!(r#"{key}=""#))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f32>()
                    .unwrap();
                assert!((10. * v - pt).abs() < 0.001, "{tex} {html}");
            }
            assert_eq!(html.matches("&ApplyFunction;").count(), 1);
            assert_eq!(
                html.matches("<mpadded").count(),
                html.matches("</mpadded>").count()
            );
        }
        let both = &render(r"$\sin^2 x_i+\cos^2\theta$", true)[0].html;
        assert_eq!(both.matches("rm-function-power").count(), 2, "{both}");
        assert!(
            both.contains("rm-single-index") && both.contains("<mi>θ</mi>"),
            "{both}"
        );
    }

    #[test]
    fn keep_unknown_nested_or_explicit_function_layout_native() {
        for source in [
            r"$$\sin^2 x$$",
            r"$\displaystyle\cos^2 x$",
            r"$\sin^{\alpha} x$",
            r"$\sin^{i\,j}x$",
            r"$\sin^{2^x} x$",
            r"$\sqrt{\sin^2 x}$",
            r"$\frac{\sin^2 x}{2}$",
            r"$\operatorname{erf}^2 x$",
            r"$\mathrm{sin}^2 x$",
            r"$\log_2^2 x$",
        ] {
            let html = &render(source, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-function-power"),
                "{source} {html}"
            );
        }
    }
}
