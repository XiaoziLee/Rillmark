//! Script on an entire delimited expression in text style. Keep the
//! original msup and take the TeX drop from the complete base box.
use super::super::super::flat_script::Script;
use super::{BoxSize, Endpoint, SignSize, sign_width};
use std::fmt::Write;

pub(super) struct Power {
    upper: Script,
    base: BoxSize,
}

impl Power {
    pub(super) fn new(
        upper: Script,
        size: Option<SignSize>,
        left: char,
        right: char,
        first: &Endpoint,
        second: Option<&Endpoint>,
    ) -> Self {
        let mut base = first.size();
        if let Some(term) = second {
            let extra = term.size();
            base.width += 12.22222 + extra.width;
            base.above = base.above.max(extra.above);
            base.below = base.below.max(extra.below);
        }
        base.width += (sign_width(left, size) + sign_width(right, size)) as f32 / 10000.;
        let below = size.map_or(2.5, SignSize::depth);
        base.above = base.above.max(5. + below);
        base.below = base.below.max(below);
        Self { upper, base }
    }

    pub(super) fn start(&self, out: &mut String) {
        let width = self.base.width / 10. + self.upper.width + 0.05;
        let height = (self.rise() / 10. + self.upper.height).max(self.base.above / 10.);
        let depth = self.base.below / 10.;
        write!(out,r#"<mpadded class="rm-fence-power" width="{width:.5}em" height="{height:.5}em" depth="{depth:.5}em"><msup><mpadded height=".43055em">"#).unwrap();
    }

    fn rise(&self) -> f32 {
        // TeX Live gives 162018sp for \fontdimen18\scriptfont2 (cmsy7).
        // A natural 7.5pt sign already yields a 5.0278pt rise.
        self.base.above - 162018. / 65536.
    }

    pub(super) fn end(&self, out: &mut String) {
        let glyph = &self.upper.body;
        // A fixed x-height nucleus gives Latin Modern Math's default
        // 3.63pt shift. Put the remainder in the 7pt script's local em.
        let offset = (self.rise() - 3.63) / 7.;
        write!(out,r#"</mpadded><mpadded depth="0" voffset="{offset:.5}em">{glyph}</mpadded></msup></mpadded>"#).unwrap();
    }
}
