use super::super::{accent, chart_label};
use super::{Card, Graph, Result};
use std::fmt::Write;

// Use the shared rank/edge router while sizing each compartment from its
// own wrapped text. All CSS classes and colors are selected by the renderer.
impl Graph {
    pub(super) fn add_card(&mut self, key: &str, name: &str, card: Card) -> Result<usize> {
        if self.nodes.iter().any(|n| n.id == key) {
            return Err("名称重复".into());
        }
        let i = self.add(key, None)?;
        let node = &mut self.nodes[i];
        node.label = chart_label(name, 232)?;
        let width = card
            .fields
            .iter()
            .map(|l| l.width)
            .max()
            .unwrap_or(0)
            .max(node.label.width)
            .max(card.subtitle.width)
            .max(132)
            + 42;
        let height = node.label.height
            + card.subtitle.height
            + 32
            + card.fields.iter().map(|l| l.height + 10).sum::<i32>()
            + if card.fields.is_empty() { 0 } else { 16 };
        node.width = width + width % 2;
        node.height = height + height % 2;
        node.card = Some(Box::new(card));
        Ok(i)
    }
}
impl Card {
    pub(super) fn draw(&self, node: &super::Node, out: &mut String, x: i32, y: i32) {
        let (width, height) = (node.width, node.height);
        let (a, b) = (x - width / 2, y - height / 2);
        let color = accent(self.tone);
        write!(out,r#"<g class="diagram-node {}"><rect x="{a}" y="{b}" width="{width}" height="{height}" rx="7" fill="{color}" fill-opacity=".08" stroke="{color}" stroke-width="1.6"/><g font-size="13">"#,self.kind).unwrap();
        let mut top = b + 12;
        self.subtitle.draw(out, x, top + self.subtitle.height / 2);
        top += self.subtitle.height + 6;
        out.push_str(r#"</g><g font-weight="650">"#);
        node.label.draw(out, x, top + node.label.height / 2);
        out.push_str("</g>");
        top += node.label.height + 14;
        if !self.fields.is_empty() {
            write!(out, r#"<path d="M{a} {top}h{width}" stroke="{color}"/>"#).unwrap();
            top += 13;
        }
        for row in &self.fields {
            row.draw(out, x, top + row.height / 2);
            top += row.height + 10;
        }
        out.push_str("</g>");
    }
}
