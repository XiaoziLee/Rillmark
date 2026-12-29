//! Display preferences shared by the offline renderer and native SVG export.
//! Only typed options are accepted. Preserve the original source for editing.
use serde::Deserialize;

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum SequenceTheme {
    #[default]
    Simple,
    Hand,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    Auto,
    Base,
    Default,
    Dark,
    Forest,
    Neutral,
    Night,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Alignment {
    #[default]
    Center,
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Font {
    #[default]
    System,
    Serif,
    Mono,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Curve {
    #[default]
    Natural,
    Linear,
    Step,
    Basis,
}

#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Style {
    pub sequence_theme: SequenceTheme,
    pub theme: Theme,
    pub align: Alignment,
    pub font: Font,
    pub curve: Curve,
    pub sequence_numbers: bool,
    pub gantt_left_padding: Option<u16>,
}

impl Theme {
    // Colors by role: paper, ink, edge, regular fill / border, terminal
    // fill / border, decision fill / border, group / table wash, grid.
    fn palette(self) -> Option<(&'static str, [&'static str; 11])> {
        Some(match self {
            Self::Auto => return None,
            Self::Default => (
                "default",
                [
                    "#ffffff", "#25233f", "#5c5477", "#eeebff", "#887acd", "#e5f5ef", "#398271",
                    "#fff3dc", "#ac7620", "#f8f7fc", "#d4d1e2",
                ],
            ),
            Self::Base => (
                "base",
                [
                    "#fffdf8", "#402f28", "#6c5848", "#fff0df", "#c58250", "#f9f2d8", "#95712d",
                    "#fbe4dc", "#b8664e", "#f9f5ea", "#ddd3c8",
                ],
            ),
            Self::Forest => (
                "forest",
                [
                    "#f8fcf8", "#173b2e", "#3c684e", "#e5f5e6", "#54906a", "#d2f0e6", "#27755d",
                    "#fbf5d7", "#947522", "#edf6ef", "#bfd6c7",
                ],
            ),
            Self::Neutral => (
                "neutral",
                [
                    "#ffffff", "#242424", "#515151", "#f2f2f2", "#707070", "#dedede", "#464646",
                    "#fafafa", "#686868", "#f6f6f6", "#cccccc",
                ],
            ),
            Self::Dark => (
                "dark",
                [
                    "#22272e", "#f2f5fa", "#b3c6d6", "#304153", "#88b8e1", "#243e39", "#75c4ae",
                    "#4e3d28", "#e7b469", "#2b343e", "#576579",
                ],
            ),
            Self::Night => (
                "night",
                [
                    "#121829", "#e5e9fa", "#b2bada", "#303650", "#9aacee", "#193939", "#70c9be",
                    "#493136", "#e49c9a", "#20283f", "#454f6e",
                ],
            ),
        })
    }
}

impl Style {
    pub(super) fn finish(self, mut svg: String) -> String {
        if self.font != Font::System {
            let font = if self.font == Font::Serif {
                "Georgia,Songti SC,serif"
            } else {
                "ui-monospace,Consolas,monospace"
            };
            svg = svg.replacen(
                "font-family=\"system-ui,sans-serif\"",
                &format!("font-family=\"{font}\""),
                1,
            );
        }
        if self.align != Alignment::Center {
            let attr = if self.align == Alignment::Left {
                " data-align=\"left\""
            } else {
                " data-align=\"right\""
            };
            svg.insert_str(svg.find('>').unwrap(), attr);
        }
        let Some((name, colors)) = self.theme.palette() else {
            return svg;
        };
        let (header, mut rest) = svg.split_once('>').unwrap();
        let mut styled = format!(
            r#"{header} data-theme="{name}"><rect class="diagram-paper" width="100%" height="100%" fill="{}"/>"#,
            colors[0]
        );
        // Only fixed generated attributes have raw quotes. Text and titles
        // are already escaped and must stay byte-identical, including "#".
        while let Some((before, after)) = rest.split_once("=\"#") {
            styled.push_str(before);
            styled.push_str("=\"");
            let Some((value, tail)) = after.split_once('"') else {
                unreachable!()
            };
            let role = match value {
                "ffffff" | "fbfcfd" => Some(0),
                "243d40" | "315c61" | "36535a" => Some(1),
                "526d74" | "8a9fa4" | "728d9b" | "7b8a92" | "81929b" => Some(2),
                "eaf2fa" | "e3eff5" | "c9dce9" => Some(3),
                "5986ae" | "557d94" => Some(4),
                "e2f4ec" => Some(5),
                "328168" => Some(6),
                "fff5dd" => Some(7),
                "bc812c" => Some(8),
                "f5f9fb" | "eef4f6" | "dee8eb" => Some(9),
                "c9d6d9" | "c8d5d9" | "b3c7ce" | "98aeb5" => Some(10),
                _ => None,
            };
            if let Some(i) = role {
                styled.push_str(colors[i]);
            } else {
                styled.push('#');
                styled.push_str(value);
            }
            styled.push('"');
            rest = tail;
        }
        styled.push_str(rest);
        styled
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::diagrams::{render, render_with_style};

    #[test]
    fn geometry_preferences_change_only_their_own_grammars() {
        let graph = "flowchart LR\nA --> B\nA --> C\nC --> A";
        for (name, marker) in [
            ("linear", " L"),
            ("natural", " C"),
            ("step", " L"),
            ("basis", " C"),
        ] {
            let pref: Style = serde_json::from_value(serde_json::json!({"curve":name})).unwrap();
            let svg = render_with_style("mermaid", graph, pref).unwrap();
            let path = svg
                .split("class=\"diagram-edge\" d=\"")
                .nth(1)
                .unwrap()
                .split('"')
                .next()
                .unwrap();
            assert!(path.contains(marker), "{path}");
            assert_eq!(svg.matches("class=\"diagram-arrow\"").count(), 3);
        }
        let pref: Style =
            serde_json::from_str(r#"{"sequenceNumbers":true,"ganttLeftPadding":75}"#).unwrap();
        let seq =
            render_with_style("mermaid", "sequenceDiagram\nA->>B: 试\nB-->>A: 完成", pref).unwrap();
        assert!(seq.contains("1 · 试") && seq.contains("2 · 完成"));
        assert_eq!(
            render_with_style("sequence", "A->B: 试", pref).unwrap(),
            render("sequence", "A->B: 试").unwrap()
        );
        let gantt = "gantt\n校对 :a, 2026-01-02, 2d";
        let svg = render_with_style("mermaid", gantt, pref).unwrap();
        assert!(svg.contains("class=\"gantt-tick\" x=\"75\""));
        assert!(
            render_with_style(
                "mermaid",
                gantt,
                Style {
                    gantt_left_padding: Some(9),
                    ..pref
                }
            )
            .is_err()
        );
    }

    #[test]
    fn palette_covers_surface_edges_labels_and_preserves_text() {
        let raw = "graph LR; A[颜色 #243d40] --> B[保存]";
        let plain = render("mermaid", raw).unwrap();
        assert!(!plain.contains("diagram-paper"));
        for theme in ["base", "default", "forest", "neutral", "dark", "night"] {
            let pref: Style = serde_json::from_value(
                serde_json::json!({"theme":theme,"align":"right","font":"serif"}),
            )
            .unwrap();
            let svg = render_with_style("mermaid", raw, pref).unwrap();
            assert!(svg.contains("data-align=\"right\""));
            assert!(svg.contains("Georgia,Songti SC,serif"));
            assert!(svg.contains(&format!("data-theme=\"{theme}\"")));
            assert_eq!(svg.matches("diagram-paper").count(), 1);
            assert_eq!(svg.matches("#243d40").count(), 1);
            assert!(svg.contains("颜色 #243d40"));
            assert_eq!(svg.matches("diagram-edge").count(), 1);
        }
    }

    #[test]
    fn legacy_sketch_is_deterministic_and_limited_to_sequence_fences() {
        let source = "甲->乙: 读取\n乙->乙: 检查\n乙-->甲: 完成";
        let hand: Style = serde_json::from_str(r#"{"sequenceTheme":"hand"}"#).unwrap();
        let simple = render("sequence", source).unwrap();
        let sketch = render_with_style("sequence", source, hand).unwrap();
        assert_eq!(
            render_with_style("sequence", source, Style::default()).unwrap(),
            simple
        );
        assert_ne!(sketch, simple);
        assert_eq!(render_with_style("sequence", source, hand).unwrap(), sketch);
        assert_eq!(sketch.matches("diagram-sketch").count(), 4);
        assert_eq!(sketch.matches("diagram-arrow").count(), 3);
        assert_eq!(sketch.matches("diagram-lifeline").count(), 2);
        for label in ["甲", "乙", "读取", "检查", "完成"] {
            assert_eq!(sketch.matches(label).count(), simple.matches(label).count());
        }
        let other = "sequenceDiagram\n甲->>乙: 读取";
        assert_eq!(
            render_with_style("mermaid", other, hand).unwrap(),
            render("mermaid", other).unwrap()
        );
        assert!(serde_json::from_str::<Style>(r#"{"sequenceTheme":"<style>"}"#).is_err());
        assert!(serde_json::from_str::<Style>(r#"{"themeCSS":"@import"}"#).is_err());
    }
}
