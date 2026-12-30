//! Lower indices on single-letter bases in text and display terms.
//! Retain <msub> and the original glyphs, including the dot on i and j.
use super::flat_script::Script;
use super::variable::Variable;
use std::fmt::Write;

// Computer Modern metrics in 1/10000 em. TeX omits the base's italic
// correction before a subscript. BASE is cmmi10 a-z followed by A-Z.
// SCRIPT is cmmi7 a-z and one cmr7 digit, including 0.5pt script space.
// Reproduce via 10pt article, \setbox0=\hbox{$\displaystyle x_n$}.
// Vary the base with n fixed (subtract 5.44333pt), then the index with
// x fixed (subtract 5.71527pt). Round widths only after subtracting.
const BASE: [u16; 52] = [
    5286, 4292, 4328, 5205, 4656, 4896, 4770, 5762, 3445, 4118, 5206, 2984, 8780, 6002, 4847, 5031,
    4464, 4512, 4688, 3611, 5725, 4847, 7159, 5715, 4903, 4651, 7500, 7585, 7147, 8279, 7382, 6431,
    7862, 8313, 4396, 5545, 8493, 6806, 9701, 8035, 7628, 6420, 7906, 7593, 6132, 5844, 6828, 5833,
    9444, 8285, 5806, 6826,
];
const SCRIPT: [u16; 27] = [
    4838, 4017, 4074, 4663, 4294, 5184, 4652, 5182, 3329, 4214, 4920, 3069, 7596, 5443, 4447, 4622,
    4416, 4428, 4274, 3521, 5228, 4751, 6473, 5035, 4807, 4608, 4486,
];

// The same atom can be a top-level term or one end of a fenced sum.
// Keep one source of metrics for both placements.
enum Label {
    Single(u8),
    Flat(Script),
}

pub(super) struct Index {
    base: Variable,
    index: Label,
    width: f32,
}

pub(super) fn advance(base: u8) -> Option<u16> {
    match base {
        b'a'..=b'z' => Some(BASE[(base - b'a') as usize]),
        b'A'..=b'Z' => Some(BASE[26 + (base - b'A') as usize]),
        _ => None,
    }
}

impl Index {
    pub(super) fn read(tag: &str) -> Option<(Self, &str)> {
        let (base, sub) = Variable::read(tag.strip_prefix("<msub>")?)?;
        let base_width = base.lower;
        if let Some((label, tail)) = Script::compound(sub) {
            let width = f32::from(base_width) / 1000. + 10. * label.width + 0.5;
            return Some((
                Self {
                    base,
                    index: Label::Flat(label),
                    width,
                },
                tail.strip_prefix("</msub>")?,
            ));
        }
        let glyph = sub
            .strip_prefix("<mi>")
            .or_else(|| sub.strip_prefix("<mn>"))?;
        let index = *glyph.as_bytes().first()?;
        let (ending, script_width) = match index {
            b'a'..=b'z' if sub.starts_with("<mi>") => {
                ("</mi></msub>", SCRIPT[(index - b'a') as usize])
            }
            b'0'..=b'9' if sub.starts_with("<mn>") => ("</mn></msub>", SCRIPT[26]),
            _ => return None,
        };
        let tail = glyph[1..].strip_prefix(ending)?;
        Some((
            Self {
                base,
                index: Label::Single(index),
                width: f32::from(base_width + script_width) / 1000.,
            },
            tail,
        ))
    }

    pub(super) fn width(&self) -> f32 {
        self.width
    }

    pub(super) fn top(&self) -> u32 {
        self.base.top
    }

    // A descending index crosses the bottom of a natural-sized sign
    // by .3611 pt. Preserve that depth even when a power follows.
    pub(super) fn depth(&self) -> f32 {
        let base = self.base.depth * 10.;
        let label = match &self.index {
            Label::Single(c) if b"fgjpqy".contains(c) => 1.3611,
            Label::Single(_) => 0.,
            Label::Flat(label) => return base.max(10. * (drop_for(label) + label.depth)),
        };
        base.max(1.5 + label)
    }

    pub(super) fn write(&self, out: &mut String) {
        let Self { base, index, width } = self;
        let height = self.top();
        let depth = self.depth();
        // In TeX the index drops 1.5pt even below a descending y. Mask
        // that depth only while placing the script. Restore it in the
        // outer box. Latin Modern's .247em drop needs .097em less here.
        let base_width = base.lower;
        match index {
            Label::Single(_) => {
                let d = if depth > 2. {
                    ".28611"
                } else if depth > 1.5 {
                    ".19444"
                } else {
                    ".15"
                };
                write!(out,r#"<mpadded class="rm-single-index" width="{:.4}em" height=".{height}em" depth="{d}em"><msub>"#,width/10.).unwrap();
            }
            Label::Flat(_) => {
                write!(out,r#"<mpadded class="rm-flat-index" width="{:.5}em" height=".{height}em" depth="{:.5}em"><msub>"#,width/10.,depth/10.).unwrap();
            }
        }
        write!(
            out,
            r#"<mpadded width=".{base_width}em" depth="0">{base}</mpadded>"#
        )
        .unwrap();
        match index {
            Label::Single(c) => {
                let tag = if c.is_ascii_digit() { "mn" } else { "mi" };
                write!(
                    out,
                    r#"<mpadded height=".6em" voffset=".1285em"><{tag}>{}</{tag}>"#,
                    char::from(*c)
                )
                .unwrap();
            }
            Label::Flat(label) => {
                let offset = (0.247 - drop_for(label)) / 0.7;
                write!(
                    out,
                    r#"<mpadded height=".6em" voffset="{offset:.5}em" width="{:.5}em">{}"#,
                    label.width / 0.7,
                    label.body
                )
                .unwrap();
            }
        }
        out.push_str("</mpadded></msub></mpadded>");
    }
}

// TeX places an unpaired lower script no higher than 0.8 x-heights
// above the baseline. A parallel sign needs a little more than sub1.
pub(super) fn drop_for(label: &Script) -> f32 {
    0.15_f32.max(label.height - 0.8 * 0.430554)
}

pub(super) fn mark(before: &str, tag: &str, out: &mut String) -> Option<usize> {
    let (index, tail) = Index::read(tag)?;
    out.push_str(before);
    index.write(out);
    Some(tag.len() - tail.len())
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn operator_indices_use_script_advance_and_no_binary_spaces() {
        for (tex, sign, width, depth) in [
            (r"x_\pm", "±", 12.46529, 2.33333),
            (r"x_\ast", "∗", 10.3125, 1.49998),
            (r"y_\mp", "∓", 11.65283, 2.33333),
            (r"x_\parallel", "∥", 10.3125, 3.55557),
            (r"v_{i\pm1}", "±", 18.41266, 2.33333),
            (r"q_{\pm 1}", "±", 15.20027, 2.33333),
        ] {
            for delim in ["$", "$$"] {
                let h = &render(&format!("{delim}{tex}{delim}"), true)[0].html;
                assert!(
                    h.contains(&format!(r#"<mo lspace="0" rspace="0">{sign}</mo>"#)),
                    "{tex} {h}"
                );
                for (name, pt) in [("width", width), ("depth", depth)] {
                    let actual = h
                        .split_once(&format!("{name}=\""))
                        .unwrap_or_else(|| panic!("{tex} {name} {h}"))
                        .1
                        .split_once("em")
                        .unwrap()
                        .0
                        .parse::<f32>()
                        .unwrap();
                    assert!((10. * actual - pt).abs() < 0.002, "{tex} {h}");
                }
            }
        }
        let h = &render(r"$x_\pm\pm y_{\mp}$", true)[0].html;
        assert_eq!(h.matches("<mo>±</mo>").count(), 1, "{h}");
        assert_eq!(h.matches("rm-flat-index").count(), 2, "{h}");
        for tex in [r"$x_{+\,1}$", r"$x_{\sum}$", r"$x_{\frac{1}{2}}$"] {
            assert!(
                !render(tex, true)[0].html.contains("rm-flat-index"),
                "{tex}"
            );
        }
    }

    #[test]
    fn simple_indices_keep_mathml_and_reserve_base_and_script_descenders() {
        let text = r"$$x_n+y_n+x_j+T_1+\lim_{n\to\infty}a_n$$";
        let html = &render(text, false)[0].html;
        assert_eq!(html.matches("rm-single-index").count(), 5, "{html}");
        assert_eq!(html.matches("<msub>").count(), 5);
        assert!(html.contains(r#"width="1.1158em" height=".43055em" depth=".15em""#));
        assert!(html.contains(r#"width="1.0346em" height=".43055em" depth=".19444em""#));
        assert!(html.contains(r#"depth=".28611em""#));
        assert!(html.contains(r#"<mn>1</mn></mpadded></msub>"#));
        assert!(html.contains("rm-approach-infinite"));
    }

    #[test]
    fn text_and_display_lower_indices_use_the_same_optical_size() {
        for expr in ["x_n", "p_j", "y_1", "T_k", "x_n+y_n=z_n"] {
            let inline = &render(&format!("中文 ${expr}$ words"), true)[0].html;
            let display = &render(&format!("$${expr}$$"), false)[0].html;
            let inner = display
                .split_once("<math display=\"block\">")
                .unwrap()
                .1
                .split_once("</math>")
                .unwrap()
                .0;
            assert!(
                inner.contains("rm-single-index") && inline.contains(inner),
                "{display} {inline}"
            );
        }
    }

    #[test]
    fn flat_lower_indices_preserve_atoms_and_both_descenders() {
        for (tex, width, depth) in [
            ("a_{ij}", 12.32874, 2.86108),
            ("x_{i+1}", 19.1696, 2.33333),
            ("y_{2i}", 12.21823, 1.94444),
            ("x_{2n-1}", 25.38087, 2.33333),
            ("a_{100}", 17.74428, 1.49998),
        ] {
            let h = &render(&format!("$${tex}$$"), false)[0].html;
            let inner = h
                .split_once(r#"<math display="block">"#)
                .unwrap()
                .1
                .split_once("</math>")
                .unwrap()
                .0;
            assert!(
                inner.contains("rm-flat-index")
                    && render(&format!("示例 ${tex}$ test"), true)[0]
                        .html
                        .contains(inner),
                "{h}"
            );
            let attr = inner.split_once('>').unwrap().0;
            for (name, pt) in [("width", width), ("depth", depth)] {
                let val = attr
                    .split_once(&format!("{name}=\""))
                    .unwrap()
                    .1
                    .split_once("em")
                    .unwrap()
                    .0
                    .parse::<f32>()
                    .unwrap();
                assert!((10. * val - pt).abs() < 0.002, "{h}");
            }
            assert_eq!(inner.matches("<msub>").count(), 1);
            assert_eq!(
                inner.matches("<mpadded").count(),
                inner.matches("</mpadded>").count()
            );
            if tex.ends_with("100}") {
                assert!(inner.contains("<mn>100</mn>"));
            }
        }
        for tex in [
            r"x_{i+j+k+n}",
            r"x_{1111111}",
            r"x_{i+\aleph}",
            r"x_{i\,j}",
            r"x_{j+2}^2",
            r"x_{j^2}",
            r"\sqrt{\sqrt{x_{i+1}}}",
            r"\frac{x_{ij}}{a}",
        ] {
            let h = &render(&format!("${tex}$"), true)[0].html;
            assert!(
                h.contains("<math") && !h.contains("rm-flat-index"),
                "{tex} {h}"
            );
        }
    }

    #[test]
    fn nested_and_multi_atom_indices_keep_their_original_structure() {
        let src = r"$\sqrt{x_n}+\frac{p_j}{y_i}+x_{i+1}+x_n^2$";
        let h = &render(src, true)[0].html;
        assert_eq!(h.matches("rm-single-index").count(), 1, "{h}");
        assert_eq!(h.matches("rm-flat-index").count(), 1, "{h}");
        assert_eq!(h.matches("rm-frac-index").count(), 2, "{h}");
        assert_eq!(h.matches("<msubsup>").count(), 1, "{h}");
        for sample in [
            r"$\sqrt[3]{x_n}+\frac{p_j}{y_i}+x_{i+1}+x_n^2$",
            r"$$\sqrt{x_i}+\frac{a_n}{2}+\sum_{k=1}^n x_k^2$$",
            r"$$x_{i+1}+x_{10}+x_{ij}+x_I+x_\alpha+\mathbf{b}_k+x_{\text{n}}$$",
            r"$$\mathrm{x}_i+\operatorname{lim}_i+\sum_i^n$$",
        ] {
            let html = &render(sample, true)[0].html;
            assert!(
                html.contains("<math") && !html.contains("rm-single-index"),
                "{html}"
            );
        }
    }
}
