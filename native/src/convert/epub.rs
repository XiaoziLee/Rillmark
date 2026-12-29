//! Construct the required EPUB title from visible heading text. Never pass
//! source metadata (including cover paths, templates or includes) to Pandoc.
use serde_json::{Value, json};
pub(super) mod cover;
mod publication;
pub(super) use publication::Publication;
mod style;
pub(super) use style::Style;

pub(super) fn visible(node: &Value, text: &mut String) {
    if let Some(nodes) = node.as_array() {
        for item in nodes {
            visible(item, text);
        }
        return;
    }
    let data = &node["c"];
    match node["t"].as_str().unwrap_or_default() {
        "Str" => text.push_str(data.as_str().unwrap_or_default()),
        "Code" | "Math" => text.push_str(data[1].as_str().unwrap_or_default()),
        "Space" | "SoftBreak" | "LineBreak" => text.push(' '),
        "Span" | "Link" | "Quoted" | "Cite" => visible(&data[1], text),
        "Emph" | "Underline" | "Strong" | "Strikeout" | "Superscript" | "Subscript"
        | "SmallCaps" => visible(data, text),
        _ => {}
    }
}

pub(super) fn metadata(blocks: &Value) -> Value {
    let title = blocks
        .as_array()
        .into_iter()
        .flatten()
        .find_map(|block| {
            if block["t"] != "Header" {
                return None;
            }
            let mut text = String::new();
            visible(&block["c"][2], &mut text);
            let title = text.split_whitespace().collect::<Vec<_>>().join(" ");
            (!title.is_empty()).then(|| title.chars().take(160).collect::<String>())
        })
        .unwrap_or_else(|| "文稿".to_owned());
    json!({"title":{"t":"MetaString","c":title}})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn required_title_uses_text_without_heading_attributes_or_link_targets() {
        let blocks = json!([
            {"t":"Header","c":[1,[],[]]},
            {"t":"Header","c":[2,["ignored",[],[]],[
                {"t":"Strong","c":[{"t":"Str","c":"标题 &"}]},
                {"t":"Space"},{"t":"Link","c":[[],[{"t":"Code","c":[[],"样稿"]}],["https://invalid.test","hidden"]]},
                {"t":"Note","c":[{"t":"Str","c":"hidden note"}]}
            ]]}
        ]);
        assert_eq!(
            metadata(&blocks),
            json!({"title":{"t":"MetaString","c":"标题 & 样稿"}})
        );
        assert_eq!(metadata(&json!([]))["title"]["c"], "文稿");
    }
}
