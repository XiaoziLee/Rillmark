//! Optical widths for direct Roman text subscripts. Keep a whole label
//! as one text run so copy, selection and speech still operate on words.
use super::roots;
use std::fmt::Write;

// CM Roman's optical 7pt advances differ by letter from a uniformly
// scaled Latin Modern face. The values are thousandths of a script em,
// from TeX Live 2026 x_{\text{a}} through x_{\text{z}} at 10pt. Group
// short words by average advance so the text remains one selectable run.
fn subscript_class(tag: &str) -> Option<&'static str> {
    if roots::paired_indices(tag) {
        return Some("rm-index-pair");
    }
    let raw = tag.strip_prefix("<msub><mi>")?;
    if !raw.as_bytes().first()?.is_ascii_alphabetic() {
        return None;
    }
    let body = raw[1..].strip_prefix("</mi>")?;
    let (value, close, full_size) = if let Some(text) =
        body.strip_prefix(r#"<mrow displaystyle="false" scriptlevel="0"><mtext>"#)
    {
        (text, "</mtext></mrow></msub>", true)
    } else {
        (body.strip_prefix("<mtext>")?, "</mtext></msub>", false)
    };
    let (text, tail) = value.split_at(value.find('<')?);
    if !tail.starts_with(close) {
        return None;
    }
    if !(1..=16).contains(&text.len()) || !text.bytes().all(|c| c.is_ascii_lowercase()) {
        return None;
    }
    if full_size {
        // A full-size text box follows TeX's subscript drop constraint:
        // max(1.5pt, box height - .8 x-height). A tall letter must clear
        // the base. Round letters can add a small depth of their own.
        // Let the native shaper decide the height of font-specific ligatures.
        if text.contains("fi") || text.contains("fl") {
            return None;
        }
        let tall = text.bytes().any(|c| b"bdfhijklt".contains(&c));
        let descender = text.bytes().any(|c| b"gjpqy".contains(&c));
        let rounded = text.bytes().any(|c| b"abcdeostuvw".contains(&c));
        if text.ends_with('f') {
            return Some("rm-box-tall rm-box-depth rm-box-final-f");
        }
        return match (tall, descender, rounded) {
            (true, false, false) => Some("rm-box-tall"),
            (true, _, _) => Some("rm-box-tall rm-box-depth"),
            (false, true, _) => Some("rm-box-descender"),
            (false, false, true) => Some("rm-box-round"),
            _ => Some("rm-box-flat"),
        };
    }
    const ADVANCE: [usize; 26] = [
        60, 66, 55, 66, 55, 39, 60, 66, 37, 39, 63, 37, 97, 66, 60, 66, 63, 45, 50, 48, 66, 63, 84,
        63, 63, 55,
    ];
    let letters = text
        .bytes()
        .map(|c| ADVANCE[(c - b'a') as usize])
        .sum::<usize>();
    // Account once for the fixed gap after the script and allow for
    // common kerned pairs and ligatures in TeX's text face.
    let pairs = text
        .as_bytes()
        .windows(2)
        .filter(|p| matches!(*p, b"av" | b"ff" | b"fi" | b"fl"))
        .count();
    let spacing = (letters + 8 * (text.len() - 1) - 26 * pairs) / text.len();
    Some(match spacing {
        ..=46 => "rm-label rm-label-tight",
        47..=57 => "rm-label rm-label-narrow",
        58..=65 => "rm-label",
        66..=72 => "rm-label rm-label-medium",
        73..=84 => "rm-label rm-label-wide",
        _ => "rm-label rm-label-widest",
    })
}

// cmr10.tfm, via "tftopl $(kpsewhich cmr10.tfm)", ligature/kern table.
// Measure in 1/36 em units. Include the width change of each ff pair.
// The 7pt text variant has a different optical size and separate rules.
fn roman_kern(text: &str) -> i32 {
    let mut count = 0;
    let mut rest = text.as_bytes();
    while let [first, second, ..] = rest {
        count += match (*first, *second) {
            (b'k' | b'v', b'a') => -2,
            (b'k' | b'v' | b'w', b'e' | b'o' | b'c')
            | (b'w', b'a')
            | (b'y', b'o' | b'e' | b'a')
            | (b'h' | b'm' | b'n', b't' | b'u' | b'b' | b'y' | b'v' | b'w')
            | (b'c', b'h' | b'k')
            | (b'b' | b'o' | b'p', b'x')
            | (b'a' | b'b' | b'o' | b'p', b'v')
            | (b'a' | b'b' | b'o' | b'p' | b't', b'y')
            | (b'a' | b'b' | b'o' | b'p' | b't' | b'u', b'w') => -1,
            (b'b' | b'o' | b'p', b'e' | b'o' | b'd' | b'c' | b'q') | (b'g', b'j') => 1,
            (b'a' | b'b' | b'o' | b'p', b'j') => 2,
            (b'f', b'f') => {
                rest = &rest[1..];
                -1
            }
            _ => 0,
        };
        rest = &rest[1..];
    }
    count
}

pub(super) fn mark(before: &str, tag: &str, out: &mut String) -> Option<usize> {
    let class = subscript_class(tag)?;
    let start = "<msub".len();
    if class == "rm-index-pair" {
        out.push_str(before);
        out.push_str(r#"<msub class="rm-index-pair""#);
        return Some(start);
    }
    // subscript_class accepts only one ASCII letter with one plain
    // lower-case label (1..=16). No nested subscript may end this one.
    let base = tag.strip_prefix("<msub><mi>")?.chars().next()?;
    let (script, tail) = tag.split_once("</msub>")?;
    let text = script.split_once("<mtext>")?.1.split_once("</mtext>")?.0;
    let end = tag.len() - tail.len();
    let label = &tag[start..end];
    let short = "acemnorsuvwxz".contains(base);
    out.push_str(before);
    if short {
        // A flat lowercase base sets the x-height. Its subscript drops
        // by 1.5pt plus any descender in the 7pt or 10pt Roman face.
        out.push_str(r#"<mpadded class="rm-script-low" height=".43055em""#);
        if !class.starts_with("rm-box-tall") {
            let descender = text.bytes().any(|c| b"gjpqy".contains(&c));
            out.push_str(if !descender {
                r#" depth=".15em""#
            } else if class == "rm-box-descender" {
                r#" depth=".34444em""#
            } else {
                r#" depth=".28611em""#
            });
        }
        out.push('>');
    }
    write!(out, r#"<msub class="{class}""#).unwrap();
    if let Some((prefix, suffix)) = label.split_once("<mrow ")
        && let kern = roman_kern(text)
        && kern != 0
    {
        // mtext does not expose individual pairs. Spread the total
        // advance over this short word. The CSS value is numeric only.
        let tracking = f64::from(kern) / (36 * text.len()) as f64;
        write!(
            out,
            r#"{prefix}<mrow style="letter-spacing:{tracking:.5}em" {suffix}"#
        )
        .unwrap();
    } else {
        out.push_str(label);
    }
    if short {
        out.push_str("</mpadded>");
    }
    Some(end)
}

#[cfg(test)]
mod tests {
    use super::roman_kern;
    use crate::markup::render;

    #[test]
    fn text_pair_advances_count_ligatures_once() {
        for (value, kern) in [
            ("avg", -1),
            ("average", -2),
            ("avail", -3),
            ("eff", -1),
            ("fff", -1),
            ("ffff", -2),
            ("boost", 2),
            ("peak", 1),
            ("max", 0),
        ] {
            assert_eq!(roman_kern(value), kern, "{value}");
        }
    }

    #[test]
    fn only_validated_full_size_labels_receive_numeric_tracking() {
        let html = &render(r"$$x_{\mbox{avg}}+T_{\mbox{boost}}+v_{\text{avg}}$$", false)[0].html;
        assert_eq!(html.matches("letter-spacing:").count(), 2, "{html}");
        for value in ["-0.00926em", "0.01111em"] {
            assert!(html.contains(value), "{html}");
        }
        assert_eq!(html.matches("<mtext>avg</mtext>").count(), 2);
        for sample in [
            r"$x_{\mbox{avg}}$",
            r"$$x_{\textnormal{avg}}$$",
            r"$$x_{\mbox{avg 2}}$$",
            r"$$x_{\mbox{中文}}$$",
            r"$$x_{\mbox{<avg>}}$$",
        ] {
            assert!(!render(sample, true)[0].html.contains("letter-spacing:"));
        }
    }
}
