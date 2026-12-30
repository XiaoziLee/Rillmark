//! Adjacent 7pt atoms in a top-level fraction. A radical or a sized
//! fence measures its own extent and keeps the simpler argument grammar.
use super::super::{flat_script::greek_points, variable::UPRIGHT};
use super::{Argument, Label, Script, Term, power_extent, surds::Root};
use std::fmt::{Display, Write};

// A script-style base has two advances. The superscript receives
// the italic correction. The subscript starts at the bare glyph edge.
#[derive(Clone, Copy)]
pub(super) struct Nucleus {
    pub(super) size: (f32, f32, f32),
    pub(super) lower: f32,
}

impl Nucleus {
    fn fixed(size: (f32, f32, f32)) -> Self {
        Self {
            size,
            lower: size.0,
        }
    }

    fn symbol(size: (f32, f32, f32), c: char) -> Self {
        // pdfTeX 10pt article, scriptstyle. Subtract the 3.40283pt
        // width of a 5pt zero and .5pt script space from each x_0.
        let lower = match c {
            'β' => 4.53441,
            'γ' => 4.20052,
            'δ' => 3.63474,
            'ζ' => 3.63890,
            'η' => 4.12018,
            'θ' => 3.80901,
            'ν' => 4.00928,
            'ξ' => 3.63890,
            'π' => 4.67632,
            'ϖ' => 6.64971,
            'σ' => 4.63394,
            'ς' => 3.07467,
            'τ' => 3.68787,
            'υ' => 4.43059,
            'ψ' => 5.29170,
            'ω' => 5.03777,
            '𝜕' => 4.27048,
            _ => size.0,
        };
        Self { size, lower }
    }

    pub(super) fn measure(self, script: Option<Script>, cramped: bool) -> (f32, f32, f32) {
        let (w, h, d) = self.size;
        match script {
            None => self.size,
            Some(Script::Power(c)) => (w + c.width() + 0.5, h.max(power_extent(c, cramped)), d),
            Some(Script::Index(c)) => (
                self.lower + c.width() + 0.5,
                h,
                d.max(c.lowering().0 + c.depth()),
            ),
            Some(Script::Pair(low, high)) => {
                let m = super::pair::metrics(self.size, self.lower, low, high, cramped);
                (m.width, m.height, m.depth)
            }
        }
    }

    pub(super) fn write(
        self,
        glyph: impl Display,
        script: Option<Script>,
        denom: bool,
        out: &mut String,
    ) {
        let (base, height, depth) = self.size;
        match script {
            None => {
                let (w, h, d) = (base / 7., height / 7., depth / 7.);
                write!(out,r#"<mpadded width="{w:.5}em" height="{h:.5}em" depth="{d:.5}em">{glyph}</mpadded>"#).unwrap();
            }
            Some(Script::Power(label)) => {
                let rise = if denom { "-.0046" } else { ".09536" };
                let h = height.max(power_extent(label, denom));
                write_script((base, h, depth), glyph, label, true, rise, out);
            }
            Some(Script::Index(label)) => {
                let (drop, shift) = label.lowering();
                let d = depth.max(drop + label.depth());
                write_script((self.lower, height, d), glyph, label, false, shift, out);
            }
            Some(Script::Pair(low, high)) => {
                super::pair::write(self.size, self.lower, glyph, low, high, denom, out)
            }
        }
    }
}

fn write_atom(
    size: (f32, f32, f32),
    glyph: impl Display,
    script: Option<Script>,
    denom: bool,
    out: &mut String,
) {
    Nucleus::fixed(size).write(glyph, script, denom, out);
}

fn write_script(
    (base, h, depth): (f32, f32, f32),
    glyph: impl Display,
    label: Label,
    upper: bool,
    vpos: impl Display,
    out: &mut String,
) {
    let (kind, node) = if upper {
        ("power", "msup")
    } else {
        ("index", "msub")
    };
    let width = (base + label.width() + 0.5) / 7.;
    let (h, d, base) = (h / 7., depth / 7., base / 7.);
    write!(out,r#"<mpadded class="rm-frac-{kind}" width="{width:.5}em" height="{h:.5}em" depth="{d:.5}em"><{node}>"#).unwrap();
    write!(
        out,
        r#"<mpadded width="{base:.5}em" height=".43055em" depth="0">{glyph}</mpadded>"#
    )
    .unwrap();
    write!(
        out,
        r#"<mpadded height=".6em" depth="0" voffset="{vpos}em">"#
    )
    .unwrap();
    label.write(out);
    write!(out, "</mpadded></{node}></mpadded>").unwrap();
}

pub(super) struct Symbol<'a> {
    glyph: &'a str,
    nucleus: Nucleus,
    script: Option<Script<'a>>,
}
impl<'a> Symbol<'a> {
    fn greek(start: &'a str) -> Option<(&'a str, Nucleus, &'a str)> {
        let (body, end, upright) = match start.strip_prefix(UPRIGHT) {
            Some(body) => (body, "</mi></mrow>", true),
            None => (start.strip_prefix("<mi>")?, "</mi>", false),
        };
        let c = body.chars().next()?;
        if c.is_uppercase() != upright {
            return None;
        }
        let metrics = greek_points(c)?;
        let rest = body[c.len_utf8()..].strip_prefix(end)?;
        Some((
            &start[..start.len() - rest.len()],
            Nucleus::symbol(metrics, c),
            rest,
        ))
    }

    fn base(start: &'a str) -> Option<((&'a str, Nucleus), &'a str)> {
        // TeX Live 2026, 10pt article, \hbox{$\scriptstyle ...$}.
        // Only the exact generated atoms may be copied into the output.
        let (glyph, nucleus, rest) = [
            (
                r#"<mo lspace="0" rspace="0">𝜕</mo>"#,
                Nucleus::symbol((4.70103, 4.86110, 0.), '𝜕'),
            ),
            ("<mo>𝜕</mo>", Nucleus::symbol((4.70103, 4.86110, 0.), '𝜕')),
            (
                r#"<mrow><mspace/><mi mathvariant="normal">d</mi></mrow>"#,
                Nucleus::fixed((4.41669, 4.86110, 0.)),
            ),
        ]
        .into_iter()
        .find_map(|(g, m)| start.strip_prefix(g).map(|tail| (g, m, tail)))
        .or_else(|| Self::greek(start))?;
        Some(((glyph, nucleus), rest))
    }

    fn read(src: &'a str) -> Option<(Self, &'a str)> {
        let ((glyph, nucleus), script, rest) = Script::read(src, Self::base)?;
        Some((
            Self {
                glyph,
                nucleus,
                script,
            },
            rest,
        ))
    }

    fn measure(&self, cramped: bool) -> (f32, f32, f32) {
        self.nucleus.measure(self.script, cramped)
    }

    fn write(&self, denom: bool, out: &mut String) {
        // A bare partial in a numerator can inherit binary-operator
        // spacing through mpadded in Blink. It is the whole argument.
        let glyph = match self.glyph {
            "<mo>𝜕</mo>" => r#"<mo lspace="0" rspace="0">𝜕</mo>"#,
            other => other,
        };
        self.nucleus.write(glyph, self.script, denom, out);
    }
}

// Ordinary 7pt Computer Modern delimiters, measured with pdfTeX in
// scriptstyle. A scalable delimiter has a different layout path.
#[derive(Clone, Copy)]
pub(super) enum Fixed {
    Round,
    Square,
    Brace,
    Floor,
    Ceiling,
    Angle,
    Absolute,
    Norm,
    Vert,
    DoubleVert,
}

impl Fixed {
    fn open(src: &str) -> Option<(Self, &str)> {
        // Distinguish the explicit left/right commands from the ordinary
        // vertical strokes. Never pair one form with a different closer.
        if let Some(open) = src.strip_prefix(r#"<mo stretchy="false" "#) {
            for (prefix, kind) in [
                (r#"form="prefix">|</mo>"#, Self::Absolute),
                (r#"form="prefix">‖</mo>"#, Self::Norm),
                (r#"lspace="0" rspace="0">|</mo>"#, Self::Vert),
                (r#"lspace="0" rspace="0">‖</mo>"#, Self::DoubleVert),
            ] {
                if let Some(tail) = open.strip_prefix(prefix) {
                    return Some((kind, tail));
                }
            }
        }
        let rest = src.strip_prefix(r#"<mo stretchy="false">"#)?;
        let sign = rest.chars().next()?;
        let pair = match sign {
            '(' => Self::Round,
            '[' => Self::Square,
            '{' => Self::Brace,
            '⌊' => Self::Floor,
            '⌈' => Self::Ceiling,
            '⟨' => Self::Angle,
            _ => return None,
        };
        Some((pair, rest[sign.len_utf8()..].strip_prefix("</mo>")?))
    }

    fn close(self) -> &'static str {
        match self {
            Self::Round => r#"<mo stretchy="false">)</mo>"#,
            Self::Square => r#"<mo stretchy="false">]</mo>"#,
            Self::Brace => r#"<mo stretchy="false">}</mo>"#,
            Self::Floor => r#"<mo stretchy="false">⌋</mo>"#,
            Self::Ceiling => r#"<mo stretchy="false">⌉</mo>"#,
            Self::Angle => r#"<mo stretchy="false">⟩</mo>"#,
            Self::Absolute => r#"<mo stretchy="false" form="postfix">|</mo>"#,
            Self::Norm => r#"<mo stretchy="false" form="postfix">‖</mo>"#,
            Self::Vert => r#"<mo stretchy="false" lspace="0" rspace="0">|</mo>"#,
            Self::DoubleVert => r#"<mo stretchy="false" lspace="0" rspace="0">‖</mo>"#,
        }
    }

    fn width(self) -> f32 {
        match self {
            Self::Round => 3.12502,
            Self::Square => 2.26390,
            // cmsy7, pdfTeX 10pt article, \hbox{$\scriptstyle\lbrace$}.
            Self::Brace | Self::Norm | Self::DoubleVert => 4.09723,
            Self::Absolute | Self::Vert => 2.375,
            Self::Floor | Self::Ceiling => 3.66667,
            Self::Angle => 3.23611,
        }
    }

    fn metrics(self) -> (f32, f32, f32) {
        (self.width(), 5.25, 1.75)
    }

    // Only the closing glyph takes scripts. Fixed fences do not grow
    // to the height of an enclosed index or exponent.
    fn closing(self, script: Option<Script>, cramped: bool) -> (f32, f32, f32) {
        Nucleus::fixed(self.metrics()).measure(script, cramped)
    }

    fn paint(self, c: char, right: bool, script: Option<Script>, denom: bool, out: &mut String) {
        let metrics = self.metrics();
        // Centre the Latin Modern Math outlines inside the wider cmsy7
        // boxes. Read the original advances from the font's hmtx table.
        let advance = match c {
            '|' => Some(0.278),
            '‖' => Some(0.398),
            '⌊' | '⌋' | '⌈' | '⌉' => Some(0.444),
            '⟨' | '⟩' => Some(0.389),
            _ => None,
        };
        if let Some(advance) = advance {
            let pad = (self.width() / 7. - advance) * 0.5;
            let form = match self {
                Self::Absolute | Self::Norm if right => r#" form="postfix""#,
                Self::Absolute | Self::Norm => r#" form="prefix""#,
                _ => "",
            };
            write_atom(
                metrics,
                format_args!(
                    r#"<mpadded lspace="{pad:.5}em"><mo stretchy="false"{form} lspace="0" rspace="0">{c}</mo></mpadded>"#
                ),
                script,
                denom,
                out,
            );
        } else {
            write_atom(
                metrics,
                format_args!(r#"<mo stretchy="false" lspace="0" rspace="0">{c}</mo>"#),
                script,
                denom,
                out,
            );
        }
    }
}

// MathML keeps decimal numbers in one mn. Retain every digit, including
// leading and trailing zeros. cmr7 digits have equal widths. The decimal
// point is the narrower cmmi7 glyph and has no extra punctuation glue.
pub(super) struct Number<'a> {
    text: &'a str,
    nucleus: Nucleus,
    script: Option<Script<'a>>,
}
impl<'a> Number<'a> {
    fn base(src: &'a str) -> Option<((&'a str, Nucleus), &'a str)> {
        let (text, rest) = src.strip_prefix("<mn>")?.split_once("</mn>")?;
        let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
        let width = match text.split_once('.') {
            Some((a, b)) if digits(a) && digits(b) => 3.98613 * (a.len() + b.len()) as f32 + 2.375,
            None if text.len() > 1 && digits(text) => 3.98613 * text.len() as f32,
            _ => return None,
        };
        // The script attaches to the final digit. All digits in cmr7
        // have zero italic correction, so the entire mn is one nucleus.
        Some(((text, Nucleus::fixed((width, 4.51111, 0.))), rest))
    }

    fn read(src: &'a str) -> Option<(Self, &'a str)> {
        let ((text, nucleus), script, rest) = Script::read(src, Self::base)?;
        Some((
            Self {
                text,
                nucleus,
                script,
            },
            rest,
        ))
    }

    fn measure(&self, cramped: bool) -> (f32, f32, f32) {
        self.nucleus.measure(self.script, cramped)
    }

    fn write(&self, denom: bool, out: &mut String) {
        self.nucleus.write(
            format_args!("<mn>{}</mn>", self.text),
            self.script,
            denom,
            out,
        );
    }
}

pub(super) enum Factor<'a> {
    Term(Term<'a>),
    Number(Number<'a>),
    Factorial,
    Root(Root<'a>),
    Symbol(Symbol<'a>),
    Function(Box<Function<'a>>),
    Group(Fixed, Series<'a>, Option<Script<'a>>),
}
impl<'a> Factor<'a> {
    fn digits(&self) -> bool {
        matches!(self, Self::Number(n) if n.script.is_none())
            || matches!(self, Self::Term(t) if t.base.is_ascii_digit() && t.script.is_none())
    }

    fn read(src: &'a str) -> Option<(Self, &'a str)> {
        if let Some((t, rest)) = Term::read(src) {
            return Some((Self::Term(t), rest));
        }
        if let Some((n, rest)) = Number::read(src) {
            return Some((Self::Number(n), rest));
        }
        let (s, rest) = Symbol::read(src)?;
        Some((Self::Symbol(s), rest))
    }
    fn product(src: &'a str, first: bool, depth: u8) -> Option<(Self, &'a str)> {
        if let Some(atom) = Self::read(src) {
            return Some(atom);
        }
        if depth == 0
            && let Some((root, rest)) = Root::read(src)
        {
            return Some((Self::Root(root), rest));
        }
        // Ordinary TeX delimiters are consecutive atoms. A script
        // attaches to the closing glyph, not to a stretching fence.
        if let Some((pair, inner)) = Fixed::open(src) {
            // Keep the recursive fast path bounded. If a fence, operator
            // or exponent fails, the entire fraction keeps its MathML.
            if depth >= 4 {
                return None;
            }
            let close = pair.close();
            let mut end = None;
            let (group, _) = Series::terms(inner, depth + 1, |s| {
                end = Script::read(s, |body| Some(((), body.strip_prefix(close)?)));
                end.is_some()
            })?;
            let ((), script, rest) = end?;
            return Some((Self::Group(pair, group, script), rest));
        }
        // Function arguments can contain groups but never recurse into
        // another function. Only match functions in top-level products.
        if depth != 0 {
            return None;
        }
        let src = if first {
            src
        } else {
            // Only match the automatic Ord-Op spacing from the parser.
            // Explicit TeX spaces have different MathML and stay intact.
            src.strip_prefix(r#"<mspace width="0.1667em"/>"#)?
        };
        let (f, rest) = Function::read(src)?;
        Some((Self::Function(Box::new(f)), rest))
    }
    fn write(&self, next: Option<u8>, denom: bool, out: &mut String) {
        match self {
            Self::Term(t) => t.write_factor(next, denom, out),
            Self::Number(n) => n.write(denom, out),
            Self::Root(root) => root.write(out),
            Self::Factorial => write_atom(
                FACTORIAL,
                r#"<mo form="postfix" lspace="0" rspace="0">!</mo>"#,
                None,
                denom,
                out,
            ),
            Self::Symbol(s) => s.write(denom, out),
            Self::Function(f) => f.write(next, denom, out),
            Self::Group(pair, g, script) => g.fenced(*pair, *script, denom, out),
        }
    }
}

mod function;
use function::Function;

// Explicit \, and \thinspace between runs of digits are 3mu in cmsy7,
// not one sixth of a scaled text em. Keep both original mn tokens.
// cmr7 factorial, including the ascender above the x-height.
const FACTORIAL: (f32, f32, f32) = (2.2639, 4.8611, 0.);
const THIN: char = '\u{2009}';
const THREE_MU: f32 = 1.36574;
const SCRIPT_SPACE: &str = r#"<mspace width="0.19511em"/>"#;

// One script-style list. There is no binary-operator glue in this style.
// Only the fixed zero-space operators from the MathML writer qualify.
pub(super) struct Series<'a>(Vec<(Option<char>, Factor<'a>)>);

impl<'a> Series<'a> {
    fn read(src: &'a str, close: &str, depth: u8) -> Option<(Self, &'a str)> {
        let (items, tail) = Self::terms(src, depth, |s| s.starts_with(close))?;
        Some((items, tail.strip_prefix(close)?))
    }

    // Accept only the same bounded series of measurable script terms
    // under a radical. Depth one excludes another root or a function.
    pub(super) fn radicand(src: &'a str) -> Option<(Self, &'a str)> {
        // A single upright Greek capital is itself an mrow. Recognize
        // the complete atom before stripping a multi-term wrapper.
        if let Some((term, rest)) = Factor::read(src) {
            return Some((Self(vec![(None, term)]), rest));
        }
        Self::read(src.strip_prefix("<mrow>")?, "</mrow>", 1)
    }

    // The same 7pt advances apply inside a fixed fence and beneath a
    // radical. Height and depth choose the radical sign and its clearance.
    fn operator_box(op: char) -> Option<(f32, f32, f32)> {
        Some(match op {
            THIN => (THREE_MU, 0., 0.),
            '+' => (6.1389, 4.33334, 0.83334),
            '−' | '±' | '∓' | '×' | '÷' => (6.25, 4.33334, 0.83334),
            '⋅' => (2.375, 3.25694, 0.),
            '∗' | '∘' => (4.09723, 3.25694, 0.),
            '/' => (4.09723, 5.25, 1.75),
            ',' => (2.375, 0.80556, 1.3611),
            _ => return None,
        })
    }

    pub(super) fn root_metrics(&self) -> Option<(f32, f32, f32)> {
        let (mut width, mut h, mut d) = (0., 0_f32, 0_f32);
        for (i, (sign, factor)) in self.0.iter().enumerate() {
            if let Some(op) = sign {
                let (w, up, down) = Self::operator_box(*op)?;
                width += w;
                h = h.max(up);
                d = d.max(down);
            }
            let (w, up, down) = match factor {
                // The radicand is cramped on both sides of the fraction.
                Factor::Term(t) => t.measure(self.next_base(i), true),
                Factor::Number(n) => n.measure(true),
                Factor::Symbol(s) => s.measure(true),
                Factor::Factorial => FACTORIAL,
                Factor::Group(pair, row, script) => {
                    let (inner, h, d) = row.root_metrics()?;
                    let (w, up, down) = pair.closing(*script, true);
                    (pair.width() + inner + w, h.max(up), d.max(down))
                }
                _ => return None,
            };
            width += w;
            h = h.max(up);
            d = d.max(down);
        }
        Some((width, h, d))
    }

    fn terms(
        mut src: &'a str,
        depth: u8,
        mut done: impl FnMut(&'a str) -> bool,
    ) -> Option<(Self, &'a str)> {
        let mut terms: Vec<(Option<char>, Factor<'a>)> = Vec::new();
        // A fourth mixed partial has four pairs of adjacent factors.
        // Reject longer lists in their entirety, never style a prefix.
        while terms.len() < 8 {
            // A partial derivative is also emitted as a zero-space mo.
            // Leave all nonoperators intact for the factor parser.
            let (sign, rest) = if let Some(t) = src.strip_prefix(r#"<mo lspace="0" rspace="0">"#)
                && let Some(op) = t.chars().next()
                && (matches!(op, '+' | '−' | '±' | '∓')
                    || !terms.is_empty() && matches!(op, '×' | '⋅' | '÷' | '∗' | '∘' | '/'))
            {
                (Some(op), t[op.len_utf8()..].strip_prefix("</mo>")?)
            } else if let Some(tail) = src.strip_prefix(r#"<mspace width="0.16666667em"/>"#)
                && terms.last().is_some_and(|(_, f)| f.digits())
            {
                (Some(THIN), tail)
            } else if depth > 0
                && !terms.is_empty()
                && let Some(tail) = src.strip_prefix(r#"<mo rspace="0">,</mo>"#)
            {
                // Punctuation has no extra glue in script style. Accept
                // separators only between terms of a complete fenced group.
                (Some(','), tail)
            } else {
                (None, src)
            };
            // Factorials are postfix atoms. Only accept a complete suffix
            // directly after a factor, including another factorial in n!!.
            let (factor, tail) = if sign.is_none()
                && !terms.is_empty()
                && let Some(tail) = rest.strip_prefix(r#"<mo form="postfix">!</mo>"#)
            {
                (Factor::Factorial, tail)
            } else {
                Factor::product(rest, terms.is_empty() && sign.is_none(), depth)?
            };
            if sign == Some(THIN) && !factor.digits() {
                return None;
            }
            terms.push((sign, factor));
            if done(tail) {
                return Some((Self(terms), tail));
            }
            src = tail;
        }
        None
    }

    // Nested groups can include dozens of independently rounded MathML
    // boxes. Give the enclosing pair one advance computed in TeX points
    // so the bar stays centered at small text sizes.
    fn advance(&self, pair: Fixed, script: Option<Script>, denom: bool) -> Option<f32> {
        let width = pair.width() + pair.closing(script, denom).0;
        Some(width + self.inner_advance(denom)?)
    }

    fn has_slash(&self) -> bool {
        self.0.iter().any(|(op, factor)| {
            *op == Some('/') || matches!(factor, Factor::Group(_, row, _) if row.has_slash())
        })
    }

    fn inner_advance(&self, denom: bool) -> Option<f32> {
        let mut width = 0.;
        for (i, (sign, factor)) in self.0.iter().enumerate() {
            if let Some(op) = sign {
                width += Self::operator_box(*op)?.0;
            }
            width += match factor {
                Factor::Term(t) => t.measure(self.next_base(i), denom).0,
                Factor::Number(n) => n.measure(denom).0,
                Factor::Factorial => FACTORIAL.0,
                Factor::Symbol(s) => s.measure(denom).0,
                Factor::Group(f, g, p) => g.advance(*f, *p, denom)?,
                Factor::Root(root) => root.advance(),
                Factor::Function(_) => return None,
            };
        }
        Some(width)
    }

    fn fenced(&self, pair: Fixed, script: Option<Script>, denom: bool, out: &mut String) {
        // Each fixed pair has identical metrics on both sides. The script
        // still uses the surrounding numerator or denominator style.
        let (left, right, class) = match pair {
            Fixed::Round => ('(', ')', "rm-frac-parens"),
            Fixed::Square => ('[', ']', "rm-frac-brackets"),
            Fixed::Brace => ('{', '}', "rm-frac-braces"),
            Fixed::Floor => ('⌊', '⌋', "rm-frac-floor"),
            Fixed::Ceiling => ('⌈', '⌉', "rm-frac-ceiling"),
            Fixed::Angle => ('⟨', '⟩', "rm-frac-angle"),
            Fixed::Absolute | Fixed::Vert => ('|', '|', "rm-frac-abs"),
            Fixed::Norm | Fixed::DoubleVert => ('‖', '‖', "rm-frac-norm"),
        };
        let close = if self
            .0
            .iter()
            .any(|(sign, factor)| *sign == Some(THIN) || matches!(factor, Factor::Group(..)))
            && let Some(width) = self.advance(pair, script, denom)
        {
            write!(
                out,
                r#"<mpadded class="{class}" width="{:.5}em">"#,
                width / 7.
            )
            .unwrap();
            "</mpadded>"
        } else {
            write!(out, r#"<mrow class="{class}">"#).unwrap();
            "</mrow>"
        };
        pair.paint(left, false, None, denom, out);
        self.write(denom, out);
        pair.paint(right, true, script, denom, out);
        out.push_str(close);
    }

    fn next_base(&self, i: usize) -> Option<u8> {
        match self.0.get(i + 1) {
            Some((None, Factor::Term(t))) => Some(t.base),
            _ => None,
        }
    }

    pub(super) fn write(&self, denom: bool, out: &mut String) {
        for (i, (sign, factor)) in self.0.iter().enumerate() {
            if let Some(s) = sign {
                // cmsy7 dots are much narrower and shallower than the
                // other binary operators. No inter-atom glue in 7pt type.
                match s {
                    &THIN => out.push_str(SCRIPT_SPACE),
                    // The 7pt slash spans both sides of the baseline and
                    // never stretches to the height of an adjacent group.
                    '/' => write_atom(
                        Self::operator_box(*s).unwrap(),
                        r#"<mo stretchy="false" lspace="0" rspace="0">/</mo>"#,
                        None,
                        denom,
                        out,
                    ),
                    ',' => write_atom(
                        // cmmi7 comma. Its descender can extend below the
                        // baseline even when both coordinates are upright.
                        Self::operator_box(*s).unwrap(),
                        r#"<mo lspace="0" rspace="0">,</mo>"#,
                        None,
                        denom,
                        out,
                    ),
                    '⋅' | '∗' | '∘' => {
                        write_atom(
                            Self::operator_box(*s).unwrap(),
                            format_args!(r#"<mo lspace="0" rspace="0">{s}</mo>"#),
                            None,
                            denom,
                            out,
                        );
                    }
                    _ => Argument::write_sign(*s, out),
                }
            } else if i != 0 && matches!(factor, Factor::Function(_)) {
                out.push_str(SCRIPT_SPACE);
            }
            // Italic kern pairs never cross an operator.
            factor.write(self.next_base(i), denom, out);
        }
    }
}

pub(super) enum InlineArgument<'a> {
    Simple(Argument<'a>),
    Root(Root<'a>),
    Number(Number<'a>),
    Symbol(Symbol<'a>),
    Function(Function<'a>),
    Series(Series<'a>),
}

impl<'a> InlineArgument<'a> {
    pub(super) fn read(src: &'a str) -> Option<(Self, &'a str)> {
        if let Some((root, rest)) = Root::read(src) {
            return Some((Self::Root(root), rest));
        }
        if let Some((arg, rest)) = Argument::read(src) {
            return Some((Self::Simple(arg), rest));
        }
        if let Some((n, rest)) = Number::read(src) {
            return Some((Self::Number(n), rest));
        }
        if let Some((s, rest)) = Symbol::read(src) {
            return Some((Self::Symbol(s), rest));
        }
        if let Some((f, rest)) = Function::read(src) {
            return Some((Self::Function(f), rest));
        }
        let (series, tail) = Series::read(src.strip_prefix("<mrow>")?, "</mrow>", 0)?;
        if series.0.len() == 1
            && series.0[0].0.is_none()
            && !matches!(series.0[0].1, Factor::Group(..))
        {
            return None;
        }
        Some((Self::Series(series), tail))
    }

    pub(super) fn needs_metrics(&self) -> bool {
        match self {
            Self::Simple(arg) => arg.scripted(),
            _ => true,
        }
    }

    pub(super) fn write(&self, denom: bool, out: &mut String) {
        match self {
            Self::Simple(arg) => arg.write(denom, out),
            Self::Root(root) => root.write(out),
            Self::Number(n) => n.write(denom, out),
            Self::Symbol(s) => s.write(denom, out),
            Self::Function(f) => f.write(None, denom, out),
            Self::Series(series) => {
                // Sum a quotient (including fixed groups) in TeX points
                // before the host rounds each advance to its layout grid.
                let measured = series.has_slash()
                    || series.0.iter().any(|(sign, factor)| {
                        *sign == Some(THIN) || matches!(factor, Factor::Root(_))
                    });
                let width = measured.then(|| series.inner_advance(denom)).flatten();
                if let Some(w) = width {
                    write!(out, r#"<mpadded width="{:.5}em">"#, w / 7.).unwrap();
                }
                out.push_str(if series.0.iter().any(|(sign, _)| sign.is_some()) {
                    r#"<mrow class="rm-frac-series">"#
                } else {
                    r#"<mrow class="rm-frac-product">"#
                });
                series.write(denom, out);
                out.push_str("</mrow>");
                if width.is_some() {
                    out.push_str("</mpadded>");
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn lower_and_upper_indices_do_not_share_a_greek_italic_correction() {
        // pdfTeX scriptstyle. The tau correction is large enough to
        // change which script defines the rightmost visible edge.
        for (input, width, height, depth) in [
            ("<msub><mi>σ</mi><mi>i</mi></msub>", 7.80179, 3.01389, 1.),
            (
                "<msub><mi>τ</mi><mi>j</mi></msub>",
                7.42372,
                3.01389,
                1.97221,
            ),
            (
                "<msub><mi>β</mi><mi>i</mi></msub>",
                7.70226,
                4.86110,
                1.3611,
            ),
            ("<msub><mo>𝜕</mo><mi>i</mi></msub>", 7.43832, 4.86110, 1.),
            (
                "<msubsup><mi>τ</mi><mi>j</mi><mn>2</mn></msubsup>",
                8.39973,
                6.2400,
                2.9722,
            ),
        ] {
            let (base, tail) = super::Symbol::read(input).unwrap();
            assert!(tail.is_empty());
            let (w, h, d) = base.measure(false);
            assert!(
                (w - width).abs() < 0.001
                    && (h - height).abs() < 0.001
                    && (d - depth).abs() < 0.001,
                "{input} {w} {h} {d}"
            );
        }
    }

    #[test]
    fn unsupported_symbol_scripts_keep_the_complete_native_expression() {
        for invalid in [
            "<msub><mi>σ</mi><mi>i</mi></msup>",
            "<msub><mi>σ</mi><mo>+</mo></msub>",
            "<msubsup><mi>τ</mi><mi>j</mi></msubsup>",
            "<msubsup><mi>σ</mi><mi>i</mi><mn>1.2</mn></msubsup>",
            "<msub><mi>Δ</mi><mn>2</mn></msub>",
        ] {
            assert!(super::Symbol::read(invalid).is_none(), "{invalid}");
        }
        let html = &render(r"$\frac{\sqrt{\sigma_i^{n+1+m}}}{\tau_i}$", true)[0].html;
        assert!(
            html.contains("<msubsup>") && html.contains('σ') && html.contains('τ'),
            "{html}"
        );
        assert!(!html.contains("rm-script-root"), "{html}");
    }

    #[test]
    fn thin_digit_groups_preserve_precision_and_do_not_restyle_other_spaces() {
        let html = &render(r"$\frac{-1\,234.560\,00}{\sqrt{10\thinspace 000}}$", true)[0].html;
        assert_eq!(html.matches(super::SCRIPT_SPACE).count(), 3, "{html}");
        for digits in ["1", "234.560", "00", "10", "000"] {
            assert!(html.contains(&format!("<mn>{digits}</mn>")), "{html}");
        }
        assert!(html.contains("rm-script-root"));
        for tex in [
            r"$\frac{1\,x}{2}$",
            r"$\frac{a\,2}{b}$",
            r"$\frac{1\,\,000}{2}$",
            r"$\frac{1\;000}{2}$",
            r"$\frac{1\,2^2}{3}$",
            r"$\frac{4\,000}{a\,c}$",
        ] {
            let raw = &render(tex, true)[0].html;
            assert!(
                raw.contains("<mspace") && !raw.contains(super::SCRIPT_SPACE),
                "{tex} {raw}"
            );
        }
    }

    #[test]
    fn decimal_and_integer_runs_keep_the_original_digits_and_one_number_box() {
        let h = &render(r"$\frac{007}{2.00}$", true)[0].html;
        assert!(
            h.contains(r#"width="1.70834em""#) && h.contains("<mn>007</mn>"),
            "{h}"
        );
        assert!(
            h.contains(r#"width="2.04763em""#) && h.contains("<mn>2.00</mn>"),
            "{h}"
        );
        for malformed in ["1.", ".1", "1.2.3", "1a", "1 2", ""] {
            let node = format!("<mn>{malformed}</mn>");
            assert!(super::Number::read(&node).is_none());
        }
    }

    #[test]
    fn numeric_bases_keep_the_full_token_and_use_the_script_of_each_argument() {
        let h = &render(r"$\frac{1.20\times10^{-03}}{0.50^{+10}}$", true)[0].html;
        for digits in ["1.20", "10", "03", "0.50"] {
            assert!(h.contains(&format!("<mn>{digits}</mn>")), "{h}");
        }
        assert_eq!(h.matches("rm-frac-power").count(), 2, "{h}");
        assert!(
            h.contains(r#"voffset=".09536em""#) && h.contains(r#"voffset="-.0046em""#),
            "{h}"
        );
        let h = &render(r"$\frac{10_2^3}{\sqrt{10^{-6}}}$", true)[0].html;
        assert!(
            h.contains("rm-frac-pair") && h.contains("rm-script-root"),
            "{h}"
        );
        for invalid in [
            "<msup><mn>10.</mn><mn>2</mn></msup>",
            "<msup><mn>10</mn><mn>2</mn></msub>",
            "<msub><mn>10</mn></msub>",
        ] {
            assert!(super::Number::read(invalid).is_none(), "{invalid}");
        }
        for tex in [r"$\frac{10^{a_b}}{2}$", r"$\frac{10^3\,12}{2}$"] {
            let raw = &render(tex, true)[0].html;
            assert!(
                raw.contains("<msup>") && !raw.contains("rm-frac-power"),
                "{tex} {raw}"
            );
        }
    }

    #[test]
    fn factorials_stay_after_their_factor_in_products_and_double_factorials() {
        let h = &render(r"$\frac{n!!}{k!(n-k)!}$", true)[0].html;
        let mark = r#"width="0.32341em" height="0.69444em" depth="0.00000em"><mo form="postfix" lspace="0" rspace="0">!</mo>"#;
        assert_eq!(h.matches(mark).count(), 4, "{h}");
        assert!(h.find("</mi>").unwrap() < h.find(mark).unwrap());
        let h = &render(r"$\frac{10!}{(12-k)!}$", true)[0].html;
        assert_eq!(h.matches(mark).count(), 2, "{h}");
        assert!(h.contains("<mn>10</mn>") && h.contains("<mn>12</mn>"));
        for tex in [r"$\frac{!n}{2}$", r"$\frac{x+!}{2}$", r"$\frac{n\,!}{2}$"] {
            assert!(!render(tex, true)[0].html.contains(mark), "{tex}");
        }
    }

    #[test]
    fn compound_quotients_use_one_unrounded_advance_per_argument() {
        // Subtract both 1.2pt null delimiters from the pdfTeX width.
        for (expr, width) in [
            ("a/b+c/d", 32.3243),
            ("(a+b)/(c-d)", 46.97714),
            (r"\lfloor n/2\rfloor", 22.76003),
            ("(1/x+1/y)", 39.79713),
        ] {
            let tex = format!(r"$\frac{{{expr}}}{{{expr}}}$");
            let html = &render(&tex, true)[0].html;
            let measured: Vec<f32> = html
                .split(r#"<mpadded width=""#)
                .skip(1)
                .filter_map(|s| s.split_once(r#"em"><mrow"#)?.0.parse().ok())
                .collect();
            assert_eq!(measured.len(), 2, "{tex} {html}");
            for w in measured {
                assert!((7. * w + 2.4 - width).abs() < 0.001, "{tex} {w}");
            }
        }
    }

    #[test]
    fn inline_division_in_a_fraction_preserves_the_slash_and_its_depth() {
        let h = &render(r"$\frac{\lfloor(n-1)/2\rfloor}{a/b}$", true)[0].html;
        let slash = r#"width="0.58532em" height="0.75000em" depth="0.25000em"><mo stretchy="false" lspace="0" rspace="0">/</mo>"#;
        assert_eq!(h.matches(slash).count(), 2, "{h}");
        for malformed in [r"$\frac{/x}{2}$", r"$\frac{x/}{2}$", r"$\frac{x//y}{2}$"] {
            let h = &render(malformed, true)[0].html;
            assert!(!h.contains(slash), "{h}");
        }
    }

    #[test]
    fn closing_sign_scripts_stay_on_the_sign_and_follow_the_fraction_style() {
        let h = &render(r"$\frac{\lVert(x+y)_i\rVert_2^2}{[x+y]_{j}^2}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-index").count(), 1, "{h}");
        assert_eq!(h.matches("rm-frac-pair").count(), 2);
        assert_eq!(h.matches("<msubsup>").count(), 2);
        assert!(h.contains(r#")</mo></mpadded><mpadded height=".6em""#));
        assert!(h.contains(r#"]</mo></mpadded><mpadded height=".25em""#));
        assert!(
            h.contains(r#"width="1.14287em" height="0.89143em" depth="0.28571em""#),
            "{h}"
        );
        assert!(h.contains(r#"voffset="-0.11043em""#), "{h}");
    }

    #[test]
    fn malformed_and_scalable_group_scripts_keep_native_mathml() {
        for src in [
            r"$\frac{\left|x\right|_2}{2}$",
            r"$\frac{\lvert x\rVert_2^2}{2}$",
            r"$\frac{|x|_{abcd}}{2}$",
            r"$\frac{|x|_{ijk}^2}{2}$",
        ] {
            let h = &render(src, true)[0].html;
            assert!(
                !h.contains("rm-frac-abs") && !h.contains("rm-frac-pair"),
                "{src} {h}"
            );
        }
        for tail in [
            "<msub>]</mo><mi>i</mi></msup>",
            "<msubsup>]</mo><mi>i</mi></msubsup>",
        ] {
            assert!(super::Script::read(tail, |s| Some(((), s.strip_prefix("]</mo>")?))).is_none());
        }
    }

    #[test]
    fn paired_absolute_values_and_norms_keep_their_width_and_orientation() {
        let h = &render(r"$\frac{\lvert\lVert u\rVert-y\rvert}{|x|+\|v\|^2}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-abs").count(), 2, "{h}");
        assert_eq!(h.matches("rm-frac-norm").count(), 2);
        assert_eq!(h.matches("rm-frac-power").count(), 1);
        assert_eq!(h.matches(r#"form="prefix""#).count(), 2);
        assert_eq!(h.matches(r#"form="postfix""#).count(), 2);
        assert!(h.contains(r#"lspace="0.03064em""#) && h.contains(r#"lspace="0.09366em""#));
    }

    #[test]
    fn mismatched_unpaired_and_resizable_bars_do_not_gain_fixed_metrics() {
        for tex in [
            r"$\frac{|x}{|y|}$",
            r"$\frac{\lvert x\rVert}{2}$",
            r"$\frac{\lVert u|}{2}$",
            r"$\frac{\lvert x|}{2}$",
            r"$\frac{\left|x+y\right|}{2}$",
            r"$\frac{x\mid y}{2}$",
            r"$\frac{\|x\,y\|}{2}$",
            r"$$\frac{|x|}{\lVert y\rVert}$$",
        ] {
            let h = &render(tex, true)[0].html;
            assert!(
                !h.contains("rm-frac-abs") && !h.contains("rm-frac-norm"),
                "{tex} {h}"
            );
        }
    }
    #[test]
    fn script_operators_preserve_the_original_glyph_and_omit_binary_glue() {
        let h = &render(r"$\frac{-b\pm x\cdot y}{2\times a\div z}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-series").count(), 2, "{h}");
        assert_eq!(h.matches(r#"width=".89286em""#).count(), 4);
        assert!(h.contains(r#"width="0.33929em""#));
        for op in ['−', '±', '⋅', '×', '÷'] {
            assert!(h.contains(&format!(r#"<mo lspace="0" rspace="0">{op}</mo>"#)));
        }
        for tex in [
            r"$\frac{x\cdot}{2}$",
            r"$\frac{\times x}{2}$",
            r"$\frac{x\,\div y}{z}$",
            r"$\frac{x\cdot\times y}{2}$",
            r"$$\frac{x\cdot y}{2}$$",
        ] {
            assert!(!render(tex, true)[0].html.contains("rm-frac-series"));
        }
    }

    #[test]
    fn fixed_groups_pair_fences_and_keep_the_power_on_the_closer() {
        let h = &render(r"$\frac{(x-1)^2(x+1)}{2(a+b)^{n+1}}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-parens").count(), 3, "{h}");
        assert_eq!(h.matches("rm-frac-power").count(), 2);
        assert_eq!(h.matches(")</mo></mpadded><mpadded").count(), 2);
        assert!(h.contains("-.0046em") && h.contains(".09536em"));
        for tex in [
            r"$\frac{(x+y}{2}$",
            r"$\frac{x+)}{2}$",
            r"$\frac{()x}{2}$",
            r"$\frac{(x+)}{2}$",
            r"$\frac{(x\,y)}{2}$",
            r"$\frac{\left(x+y\right)}{2}$",
            r"$\frac{(((((x+y)))))}{2}$",
            r"$\frac{((x+y))}{(1+(a-b)}$",
            r"$\frac{(1+(a\,b))}{2}$",
            r"$\frac{(1+(a+))}{2}$",
            r"$\frac{(x+y)}{(a+b+c+d+e+f+g+h+i)}$",
            r"$$\frac{(x+y)^2}{2}$$",
        ] {
            assert!(
                !render(tex, true)[0].html.contains("rm-frac-parens"),
                "{tex}"
            );
        }
    }

    #[test]
    fn fixed_square_groups_must_close_in_order_before_measuring_the_fraction() {
        let h = &render(r"$\frac{[(x+1)^2]^n}{(1+[a-b])}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-brackets").count(), 2, "{h}");
        assert_eq!(h.matches("rm-frac-parens").count(), 2);
        assert_eq!(h.matches("rm-frac-power").count(), 2);
        assert!(h.contains(r#"mpadded class="rm-frac-brackets" width="#));
        for tex in [
            r"$\frac{[x)}{2}$",
            r"$\frac{[(a+b])}{2}$",
            r"$\frac{[]}{[x]}$",
            r"$\frac{[x]}{[a+b}$",
            r"$\frac{[x\,y]}{2}$",
            r"$\frac{[x]}{\left[y\right]}$",
            r"$\frac{[[[(x+[y])]]]}{2}$",
            r"$$\frac{[x+y]^2}{2}$$",
        ] {
            assert!(
                !render(tex, true)[0].html.contains("rm-frac-brackets"),
                "{tex}"
            );
        }
    }

    #[test]
    fn inner_products_keep_punctuation_inside_matched_fixed_groups() {
        let h = &render(r"$\frac{\langle x_i,y_j\rangle^2}{[(u,v),w]}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-angle").count(), 1, "{h}");
        assert_eq!(h.matches(r#"<mo lspace="0" rspace="0">,</mo>"#).count(), 3);
        assert!(h.contains(r#"mpadded class="rm-frac-brackets" width="#));
        for tex in [
            r"$\frac{\langle x,y]}{2}$",
            r"$\frac{\langle x,,y\rangle}{2}$",
            r"$\frac{\langle ,y\rangle}{2}$",
            r"$\frac{\langle x,\rangle}{2}$",
            r"$\frac{\langle x,\,y\rangle}{2}$",
            r"$\frac{\langle x,y\rangle}{a,b}$",
            r"$\frac{\left\langle x,y\right\rangle}{2}$",
            r"$$\frac{\langle x,y\rangle}{2}$$",
        ] {
            assert!(
                !render(tex, true)[0].html.contains("rm-frac-angle"),
                "{tex}"
            );
        }
    }

    #[test]
    fn floor_and_ceiling_match_only_their_own_closer_and_keep_scripts() {
        let html = &render(
            r"$\frac{\lfloor x_i\rfloor^2}{\lceil\lfloor y\rfloor\rceil}$",
            true,
        )[0]
        .html;
        assert_eq!(html.matches("rm-frac-floor").count(), 2, "{html}");
        assert_eq!(html.matches("rm-frac-ceiling").count(), 1);
        assert!(html.contains("rm-frac-power") && html.contains("rm-frac-index"));
        assert_eq!(html.matches(r#"lspace="0.03991em""#).count(), 6);
        for tex in [
            r"$\frac{\lfloor x\rceil}{2}$",
            r"$\frac{\lceil y\rfloor}{2}$",
            r"$\frac{\lfloor\rfloor}{\lceil y\rceil}$",
            r"$\frac{\lfloor x\rfloor}{\left\lceil y\right\rceil}$",
            r"$$\frac{\lceil x\rceil}{2}$$",
        ] {
            let h = &render(tex, true)[0].html;
            assert!(
                !h.contains("rm-frac-floor") && !h.contains("rm-frac-ceiling"),
                "{tex}"
            );
        }
    }

    #[test]
    fn literal_braces_match_the_named_pair_and_leave_tex_grouping_invisible() {
        let h = &render(r"$\frac{\{[x-y]^2\}^n}{\lbrace (1+x)\rbrace}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-braces").count(), 2, "{h}");
        assert_eq!(h.matches("rm-frac-brackets").count(), 1);
        assert_eq!(h.matches("rm-frac-parens").count(), 1);
        assert_eq!(h.matches("rm-frac-power").count(), 2);
        assert!(h.contains(r#"mpadded class="rm-frac-braces" width="#));
        for tex in [
            r"$\frac{{x+y}}{2}$",
            r"$\frac{\{x]}{2}$",
            r"$\frac{\{[x\}]}{2}$",
            r"$\frac{\{\}}{\{y\}}$",
            r"$\frac{\{x\}}{\left\{y\right\}}$",
            r"$\frac{\{x\,y\}}{2}$",
            r"$$\frac{\{a+b\}^2}{2}$$",
        ] {
            assert!(
                !render(tex, true)[0].html.contains("rm-frac-braces"),
                "{tex}"
            );
        }
    }

    #[test]
    fn nested_groups_keep_the_power_on_each_matching_close() {
        let nested = &render(r"$\frac{((x+y))}{(1+(x-1)^2)^2}$", true)[0].html;
        assert_eq!(nested.matches("rm-frac-parens").count(), 4, "{nested}");
        assert_eq!(nested.matches("rm-frac-power").count(), 2, "{nested}");
        let deep = &render(r"$\frac{(a+(b+(c+(d+e))))}{2}$", true)[0].html;
        assert_eq!(deep.matches("rm-frac-parens").count(), 4, "{deep}");
        assert_eq!(deep.matches("+</mo>").count(), 4);
        assert!(deep.contains(r#"mpadded class="rm-frac-parens" width="#));
    }

    #[test]
    fn signed_rows_preserve_terms_without_adding_binary_or_function_spacing() {
        let h = &render(r"$\frac{-x^2+2xy-y^2}{1-\cos x}$", true)[0].html;
        assert_eq!(h.matches("rm-frac-series").count(), 2, "{h}");
        assert_eq!(h.matches("rm-frac-power").count(), 2);
        assert_eq!(h.matches("−</mo>").count(), 3);
        assert_eq!(h.matches("0.19511em").count(), 1);
        assert_eq!(h.matches("&ApplyFunction;").count(), 1);
        for src in [
            r"$\frac{x+}{2}$",
            r"$\frac{x+\,y+z}{2}$",
            r"$\frac{a+b+c+d+e+f+g+h+i}{x}$",
        ] {
            assert!(
                !render(src, true)[0].html.contains("rm-frac-series"),
                "{src}"
            );
        }
    }
    #[test]
    fn adjacent_calls_keep_their_own_arguments_and_one_gap_per_operator() {
        let html = &render(r"$\frac{2\sin x\cos y}{\sin^2 x\cos^2 y}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-product").count(), 2, "{html}");
        assert_eq!(html.matches("&ApplyFunction;").count(), 4);
        assert_eq!(html.matches(r#"<mspace width="0.19511em"/>"#).count(), 3);
        assert_eq!(html.matches(r#"lspace="0.19511em""#).count(), 4);
        for tex in [
            r"$\frac{2\,\sin x}{2}$",
            r"$\frac{\sin x\,\cos y}{2}$",
            r"$\frac{\sin xabcdefgh}{2}$",
        ] {
            let h = &render(tex, true)[0].html;
            assert!(
                h.contains("&ApplyFunction;") && !h.contains("rm-frac-product"),
                "{h}"
            );
        }
    }
    #[test]
    fn standalone_partial_is_an_unspaced_fraction_argument() {
        for tex in [r"$\frac{\partial}{\partial x}$", r"$\frac{1}{\partial}$"] {
            let html = &render(tex, true)[0].html;
            assert!(!html.contains("<mo>𝜕</mo>"), "{html}");
            assert!(
                html.contains(r#"<mo lspace="0" rspace="0">𝜕</mo>"#),
                "{html}"
            );
        }
    }

    #[test]
    fn greek_variables_keep_their_case_and_optical_size_in_ratios() {
        let h = &render(r"$\omega=\frac{\Delta\theta}{\Delta t}$", true)[0].html;
        assert_eq!(
            h.matches(r#"mathvariant="normal">Δ</mi>"#).count(),
            2,
            "{h}"
        );
        assert_eq!(h.matches("0.93850em").count(), 2, "{h}");
        assert!(h.contains("0.57490em") && h.contains("<mi>θ</mi>"), "{h}");
        assert!(h.contains("rm-frac-variable"), "{h}");
        for s in [
            r"$\frac{\mathrm{A}}{\Delta t}$",
            r"$\frac{\Delta\, x}{\Delta t}$",
            r"$\frac{2\pi\,r}{T}$",
        ] {
            assert!(!render(s, true)[0].html.contains("rm-frac-product"), "{s}");
        }
    }

    #[test]
    fn differential_signs_keep_their_own_width_and_script_style() {
        for (tex, width) in [
            (r"$\frac{\partial^2 f}{\partial x^2}$", "0.67158"),
            (r"$\frac{\mathrm{d}^2 y}{\mathrm{d}x^2}$", "0.63096"),
        ] {
            let h = &render(tex, true)[0].html;
            assert_eq!(h.matches("rm-frac-power").count(), 2, "{h}");
            assert_eq!(
                h.matches(&format!(r#"width="{width}em""#)).count(),
                2,
                "{h}"
            );
        }
        for tex in [
            r"$\frac{\partial\,f}{\partial x}$",
            r"$\frac{\partial u}{\partial x\,\partial y}$",
            r"$\frac{\mathrm{dx}}{dy}$",
            r"$$\frac{\partial f}{\partial t}$$",
        ] {
            assert!(
                !render(tex, true)[0].html.contains("rm-frac-product"),
                "{tex}"
            );
        }
    }

    #[test]
    fn mixed_partials_and_products_use_all_factors_in_source_order() {
        let html = &render(r"$\frac{\partial^3 f}{\partial x^2\partial y}$", true)[0].html;
        assert_eq!(html.matches("rm-frac-product").count(), 2, "{html}");
        assert_eq!(html.matches("𝜕</mo>").count(), 3);
        assert_eq!(html.matches("rm-frac-power").count(), 2);
        assert!(html.contains(r#"voffset=".09536em""#) && html.contains(r#"voffset="-.0046em""#));
        for src in [
            r"$\frac{abc}{dx}$",
            r"$\frac{2\pi r}{T}$",
            r"$\frac{1}{\partial w\partial x\partial y\partial z}$",
        ] {
            let h = &render(src, true)[0].html;
            assert!(h.contains("rm-frac-product"), "{src} {h}");
        }
        for src in [
            r"$\frac{abc}{x+y+z+w+a+b+c+d+e}$",
            r"$\frac{2\pi r}{abc\,d}$",
            r"$\frac{abc}{xy\,\cdot z}$",
            r"$\frac{abcdefghi}{dx}$",
            r"$$\frac{2\pi r}{T}$$",
        ] {
            let h = &render(src, true)[0].html;
            assert!(
                h.contains("<math") && !h.contains("rm-frac-product"),
                "{src} {h}"
            );
        }
    }
}
