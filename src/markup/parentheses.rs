//! Match \(...\) using the original escaped Markdown text events. The
//! viewport and renderer must agree even when TeX contains emphasis, a
//! decoded entity, a second opening delimiter or a complete dollar pair.
use super::{Event, Range, Tag};

#[derive(Default)]
pub(crate) struct Parens {
    open: Option<(usize, usize, usize)>,
}

pub(crate) enum Delimiter {
    Open,
    Close { at: usize, body: Range<usize> },
}

impl Parens {
    pub(crate) fn pending(&self) -> bool {
        self.open.is_some()
    }

    // The caller's slot remembers where to replace intermediate Markdown
    // events (or their ranges) once both delimiters have been confirmed.
    pub(crate) fn observe(
        &mut self,
        text: &str,
        event: &Event<'_>,
        span: &Range<usize>,
        depth: usize,
        slot: usize,
    ) -> Option<Delimiter> {
        if self.open.is_some_and(|(_, _, level)| depth < level)
            || matches!(
                event,
                Event::HardBreak
                    | Event::SoftBreak
                    | Event::Code(_)
                    | Event::InlineHtml(_)
                    | Event::Start(Tag::CodeBlock(_) | Tag::Image { .. })
            )
        {
            self.open = None;
        }
        let Event::Text(value) = event else {
            return None;
        };
        if !value.starts_with(['(', ')'])
            || value.as_ref() != &text[span.clone()]
            || text[..span.start]
                .bytes()
                .rev()
                .take_while(|b| *b == b'\\')
                .count()
                % 2
                != 1
        {
            return None;
        }
        if value.starts_with('(') {
            self.open = Some((slot, span.start + 1, depth));
            return Some(Delimiter::Open);
        }
        let (at, start, level) = self.open?;
        if level != depth || span.start <= start + 1 {
            return None;
        }
        self.open = None;
        Some(Delimiter::Close {
            at,
            body: start..span.start - 1,
        })
    }
}
