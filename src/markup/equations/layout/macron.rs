//! Short accents on single symbols. A WebKit spacing macron has its
//! *own* ascender, so placing it above a variable doubles the clearance.
//! Keep a real operator for speech, plain MathML and other engines.
use std::fmt::Write;

const OPEN: &str = r#"<mover accent="true">"#;
const MARK: &str = r#"<mo stretchy="false">¯</mo>"#;

// Computer Modern math italic skew, in 1/36 em. Measured from the two
// glyph origins in the DVI for a 10pt display \bar{...}, after centering
// the accent's 0.5em advance on the nucleus including italic correction.
fn skew(c: char) -> Option<i8> {
    Some(match c {
        'h' => -1,
        'a'
        | 'b'
        | 'i'
        | 'j'
        | 'k'
        | 'm'
        | 'n'
        | 'V'
        | 'W'
        | 'Y'
        | '0'..='9'
        | 'γ'
        | 'κ'
        | 'λ'
        | 'π'
        | 'σ'
        | 'ω' => 0,
        'g' | 'u' | 'v' | 'x' | 'L' | 'U' | 'α' | 'μ' | 'ν' | 'τ' | 'υ' => 1,
        'c' | 'e' | 'o' | 'r' | 's' | 'y' | 'z' | 'D' | 'H' | 'K' | 'δ' | 'ϵ' | 'η' | 'ι' | 'χ' => {
            2
        }
        'l' | 'p' | 'q' | 't' | 'w' | 'B' | 'C' | 'E' | 'F' | 'G' | 'M' | 'N' | 'O' | 'P' | 'Q'
        | 'R' | 'S' | 'T' | 'X' | 'Z' | 'β' | 'ζ' | 'θ' | 'ρ' | 'ϕ' => 3,
        'I' | 'ξ' | 'ψ' => 4,
        'A' => 5,
        'd' | 'f' | 'J' => 6,
        _ => return None,
    })
}

fn correction(c: char) -> usize {
    // The Latin advances are shared with wide accents. Greek advances
    // below include the remaining italic correction in Latin Modern Math.
    match c {
        'β' => 53,
        'γ' => 55,
        'δ' => 39,
        'ζ' => 73,
        'θ' => 28,
        'ν' => 64,
        'ξ' => 46,
        'τ' => 114,
        'η' | 'π' | 'σ' | 'υ' | 'ψ' | 'ω' => 36,
        _ => 0,
    }
}

pub(super) fn variable(out: &mut String, tag: &str, c: char, extra: &str) {
    let correction = correction(c);
    if c.is_ascii_alphabetic() {
        write!(out, r#"<mi class="rm-kern-{c}{extra}">{c}</mi>"#).unwrap();
    } else if correction > 0 {
        write!(
            out,
            r#"<mi class="rm-bar-italic{extra}" style="--rm-ic:.{correction:03}em">{c}</mi>"#
        )
        .unwrap();
    } else if let Some(class) = extra.strip_prefix(' ') {
        write!(out, r#"<mi class="{class}">{c}</mi>"#).unwrap();
    } else {
        write!(out, "<{tag}>{c}</{tag}>").unwrap();
    }
}

pub(super) fn emit(source: &str, before: &str, out: &mut String) -> Option<usize> {
    let tail = source.strip_prefix(OPEN)?;
    let (tag, body) = if let Some(s) = tail.strip_prefix("<mi>") {
        ("mi", s)
    } else {
        ("mn", tail.strip_prefix("<mn>")?)
    };
    let c = body.chars().next()?;
    let skew = skew(c)?;
    let rest = body[c.len_utf8()..].strip_prefix(if tag == "mi" { "</mi>" } else { "</mn>" })?;
    // Only identify the observed single-operator output. In particular,
    // a stretchy wide hat and the arrow on a group have different metrics.
    let (mark, tail) = rest.split_once("</mo>")?;
    let tail = tail.strip_prefix("</mover>")?;
    let consumed = source.len() - tail.len();
    let kind = match mark {
        r#"<mo stretchy="false">⃗"# => "vec",
        r#"<mo stretchy="false">ˆ"# => "hat",
        r#"<mo stretchy="false">˜"# => "tilde",
        r#"<mo stretchy="false">ˇ"# => "check",
        "<mo>˙" => "dot",
        "<mo>¨" => "ddot",
        "<mo>´" => "acute",
        "<mo>`" => "grave",
        "<mo>˘" => "breve",
        r#"<mo stretchy="false">¯"# => "bar",
        _ => return None,
    };
    let correction = correction(c);
    if kind != "bar" {
        out.push_str(before);
        let kern = if c.is_ascii_alphabetic() {
            format!(" rm-kern-{c}")
        } else if correction > 0 {
            " rm-bar-italic".to_string()
        } else {
            String::new()
        };
        write!(out,r#"<mover accent="true" class="rm-fixed-mark rm-mark-{kind}{kern}" style="--rm-skew:{skew}"#).unwrap();
        if correction > 0 {
            write!(out, ";--rm-ic:.{correction:03}em").unwrap();
        }
        out.push_str(r#"">"#);
        out.push_str(&source[OPEN.len()..consumed]);
        return Some(consumed);
    }
    let height = match c {
        'b'
        | 'd'
        | 'h'
        | 'i'
        | 'j'
        | 'k'
        | 'l'
        | 'B'
        | 'D'..='F'
        | 'H'..='N'
        | 'P'
        | 'R'
        | 'T'..='Z'
        | 'ζ'
        | 'λ'
        | 'ξ'
        | 'ϕ'
        | 'ψ' => ".098",
        _ => ".078",
    };
    out.push_str(before);
    out.push_str(OPEN);
    variable(out, tag, c, "");
    write!(out,r#"<mrow class="rm-macron" style="--rm-skew:{skew}">{MARK}<mspace width="0" height="{height}em"></mspace><mtext aria-hidden="true"></mtext></mrow></mover>"#).unwrap();
    Some(consumed)
}

#[cfg(test)]
mod tests {
    use crate::markup::render;
    #[test]
    fn short_accents_use_the_base_skew_and_leave_plain_mathml_readable() {
        let expr =
            r"\vec v+\dot r+\ddot{\theta}+\hat{A}+\tilde p+\check x+\acute a+\grave 1+\breve f";
        for delim in ["$", "$"] {
            let html = &render(&format!("{delim}{expr}{delim}"), true)[0].html;
            for mark in [
                "vec", "dot", "ddot", "hat", "tilde", "check", "acute", "grave", "breve",
            ] {
                assert!(html.contains(&format!("rm-mark-{mark}")), "{mark}: {html}");
            }
            assert_eq!(html.matches("rm-fixed-mark").count(), 9);
            assert!(html.contains(r#"rm-mark-hat rm-kern-A" style="--rm-skew:5""#));
            assert!(html.contains(r#"<mi>θ</mi><mo>¨</mo>"#));
            assert!(html.contains(r#"<mi>v</mi><mo stretchy="false">⃗</mo>"#));
            assert_eq!(
                html.matches("<mover").count(),
                html.matches("</mover>").count()
            );
        }
    }
    #[test]
    fn no_fixed_mark_on_a_wide_compound_or_literal_expression() {
        let expr = r"$$\widehat{x}+\vec{AB}+\dot{x+y}+\hat{\frac12}+\tilde{23}+\text{ˆ˙˜˘}$$";
        let html = &render(expr, false)[0].html;
        assert!(
            html.contains("<mfrac>") && html.contains("<mtext>ˆ˙˜˘</mtext>"),
            "{html}"
        );
        assert!(!html.contains("rm-fixed-mark"), "{html}");
    }
    #[test]
    fn fixed_bars_retain_the_operator_and_do_not_capture_compound_bases() {
        let source = r"$$\bar{v}+\bar{x}_n+\bar{A}+\bar{\tau}+\bar{1}+\overline{v}+\bar{xy}+\bar{\frac{1}{2}}$$";
        let html = &render(source, false)[0].html;
        assert_eq!(html.matches("rm-macron").count(), 5, "{html}");
        assert_eq!(html.matches(super::MARK).count(), 7);
        assert!(html.contains("--rm-skew:5"));
        assert!(html.contains("--rm-ic:.114em"));
        assert!(html.contains("<mfrac>"));
        assert_eq!(
            html.matches("<mover").count(),
            html.matches("</mover>").count()
        );
    }
}
