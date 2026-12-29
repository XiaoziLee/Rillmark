//! First-line Mermaid init directives. Decode only small, typed data.
//! No configuration string becomes a CSS declaration, URL or executable input.
//! Only supported options can affect the rendered diagram.
use super::options::{Alignment, Curve, Font, Style, Theme};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Init {
    theme: Option<Theme>,
    align: Option<Alignment>,
    font_family: Option<Family>,
    flowchart: Option<Flow>,
    sequence: Option<Sequence>,
    gantt: Option<Gantt>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Family {
    #[serde(rename = "system-ui", alias = "sans-serif")]
    System,
    Serif,
    Monospace,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Flow {
    curve: Curve,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Sequence {
    show_sequence_numbers: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Gantt {
    left_padding: u16,
}

pub(super) fn apply(line: &str, mut style: Style) -> Result<Style, &'static str> {
    let (keyword, body) = line
        .strip_prefix("%%{")
        .and_then(|s| s.strip_suffix("}%%"))
        .and_then(|s| s.split_once(':'))
        .ok_or("请用 %%{init: {…}}%% 包围配置")?;
    if !matches!(keyword.trim(), "init" | "initialize") {
        return Err("仅支持 init 配置");
    }
    let body = body.trim();
    if body.len() > 2048 || !body.starts_with('{') || !body.ends_with('}') || body.contains('\\') {
        return Err("请用一行不超过 2 KiB 的配置对象，禁止转义字符");
    }
    // Single-quoted names are common in existing documents. Every accepted
    // string is an exact enum or key, so free-form values are impossible.
    let init: Init = serde_json::from_str(&body.replace('\'', "\"")).map_err(
        |_| "请检查图表配置。仅支持主题、对齐、通用字体、流程图曲线、时序编号和甘特左边距",
    )?;
    if let Some(theme) = init.theme {
        style.theme = theme
    }
    if let Some(align) = init.align {
        style.align = align
    }
    if let Some(family) = init.font_family {
        style.font = match family {
            Family::System => Font::System,
            Family::Serif => Font::Serif,
            Family::Monospace => Font::Mono,
        };
    }
    if let Some(flow) = init.flowchart {
        style.curve = flow.curve
    }
    if let Some(sequence) = init.sequence {
        style.sequence_numbers = sequence.show_sequence_numbers
    }
    if let Some(gantt) = init.gantt {
        if !(75..=400).contains(&gantt.left_padding) {
            return Err("甘特图左边距需在 75 到 400 之间");
        }
        style.gantt_left_padding = Some(gantt.left_padding)
    }
    Ok(style)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::diagrams::{render, render_with_style};

    #[test]
    fn override_one_chart_without_mutating_defaults_or_source_line_numbers() {
        let style = Style {
            theme: Theme::Night,
            sequence_numbers: true,
            align: Alignment::Right,
            ..Style::default()
        };
        let local = r#"%%{init: {'theme':'forest', "sequence":{"showSequenceNumbers":false},"fontFamily":"serif"}}%%"#;
        let raw = "sequenceDiagram\nA->>B: 读取";
        let combined = format!("{local}\n{raw}");
        let chart = render_with_style("mermaid", &combined, style).unwrap();
        assert!(
            chart.contains("data-theme=\"forest\"") && chart.contains("Georgia,Songti SC,serif")
        );
        assert!(!chart.contains("1 · 读取"));
        assert!(chart.contains("data-align=\"right\""));
        let global = render_with_style("mermaid", raw, style).unwrap();
        assert!(global.contains("1 · 读取") && global.contains("data-theme=\"night\""));
        let bad = format!("{combined}\nC->>");
        assert!(render("mermaid", &bad).unwrap_err().contains("第 4 行"));
    }

    #[test]
    fn local_geometry_settings_reach_the_layout() {
        let graph = "%%{init: {'flowchart':{'curve':'step'}}}%%\ngraph LR; A-->B";
        assert!(render("mermaid", graph).unwrap().contains(" L"));
        let gantt = "%%{init: {'gantt':{'leftPadding':180}}}%%\ngantt\n任务 :a, 2026-01-02, 2d";
        assert!(
            render("mermaid", gantt)
                .unwrap()
                .contains("gantt-tick\" x=\"180\"")
        );
    }

    #[test]
    fn reject_unknown_options_scripts_extra_directives_and_path_like_fonts() {
        for bad in [
            "{'themeCSS':'url(https://example.invalid)'}",
            "{'theme':'dark','theme':'base'}",
            "{'securityLevel':'loose'}",
            "{'themeVariables':{}}",
            "{'theme':'<image>'}",
            "{'fontFamily':'file:///x'}",
            "{'flowchart':{'curve':'step','htmlLabels':true}}",
            "{'sequence':{'showSequenceNumbers':'yes'}}",
            "{'gantt':{'leftPadding':0}}",
            "[]",
        ] {
            let source = format!("%%{{init: {bad}}}%%\nflowchart LR\nA-->B");
            assert!(render("mermaid", &source).is_err(), "{bad}");
        }
        let init = "%%{init: {}}%%";
        for source in [
            format!("{init}\n{init}\ngraph LR; A"),
            format!("graph LR; A\n{init}"),
        ] {
            assert!(render("mermaid", &source).is_err());
        }
        assert!(render("sequence", &format!("{init}\nA->B: 原文")).is_err());
    }
}
