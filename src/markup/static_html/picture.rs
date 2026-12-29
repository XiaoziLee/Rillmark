//! Read a single picture as one image plus inert local alternatives. Never
//! let a browser resolve srcset, CSS or document URLs on its own.
use super::{attributes, images};
use serde::Serialize;

#[derive(Default, Serialize)]
struct Variant {
    path: String,
    dark: Option<bool>,
    reduce: Option<bool>,
    min: Option<u16>,
    max: Option<u16>,
}
impl Variant {
    fn parse(raw: &str) -> Option<Self> {
        if raw.len() > 8192 {
            return None;
        }
        let [media, src, mime] = attributes(
            raw.strip_suffix('/').unwrap_or(raw),
            ["media", "srcset", "type"],
        )?;
        let path = src?.into_owned();
        if !images::raster(&path)
            || path.contains([',', ':'])
            || path.starts_with('/')
            || path.starts_with("../")
        {
            return None;
        }
        if let Some(mime) = mime {
            let ext = path.rsplit_once('.')?.1.to_ascii_lowercase();
            let kind = if ext == "jpg" { "jpeg" } else { &ext };
            if !mime.eq_ignore_ascii_case(&format!("image/{kind}")) {
                return None;
            }
        }
        let mut result = Self {
            path,
            ..Default::default()
        };
        if let Some(media) = media {
            if media.len() > 256 {
                return None;
            }
            let media = media.to_ascii_lowercase();
            for test in media.split(" and ") {
                let (feature, value) = test
                    .trim_ascii()
                    .strip_prefix('(')?
                    .strip_suffix(')')?
                    .split_once(':')?;
                let value = value.trim_ascii();
                let pixels = || {
                    let digits = value.strip_suffix("px")?;
                    if !digits.bytes().all(|b| b.is_ascii_digit()) {
                        return None;
                    }
                    digits.parse().ok()
                };
                match feature.trim_ascii() {
                    "prefers-color-scheme"
                        if result.dark.is_none() && matches!(value, "dark" | "light") =>
                    {
                        result.dark = Some(value == "dark")
                    }
                    "prefers-reduced-motion"
                        if result.reduce.is_none()
                            && matches!(value, "reduce" | "no-preference") =>
                    {
                        result.reduce = Some(value == "reduce")
                    }
                    "min-width" if result.min.is_none() => result.min = Some(pixels()?),
                    "max-width" if result.max.is_none() => result.max = Some(pixels()?),
                    _ => return None,
                }
            }
        }
        Some(result)
    }
}

pub(super) fn read(rest: &mut &str) -> Option<String> {
    let mut variants = Vec::new();
    loop {
        let tail = rest.trim_ascii_start();
        let (head, after) = tail.strip_prefix('<')?.split_once('>')?;
        if head
            .get(..6)
            .is_some_and(|s| s.eq_ignore_ascii_case("source"))
        {
            if variants.len() >= 16 {
                return None;
            }
            variants.push(Variant::parse(&head[6..])?);
            *rest = after;
            continue;
        }
        let mut img = images::render(&tail[..head.len() + 2])?;
        let (close, after) = after.trim_ascii_start().split_once('>')?;
        if !close.trim_ascii_end().eq_ignore_ascii_case("</picture") {
            return None;
        }
        *rest = after;
        if !variants.is_empty() {
            let json = serde_json::to_string(&variants).ok()?;
            img.insert_str(
                img.len() - 1,
                &format!(r#" data-variants="{}""#, crate::markup::escape(&json)),
            );
        }
        return Some(img);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup::render;
    #[test]
    fn picture_in_paragraph_and_top_level_keep_fallback_and_offsets() {
        let picture = r#"<picture>
  <source media="(max-width: 560px) and (prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="图/甲&amp;乙.webp" type="image/webp">
  <source media='(min-width:800px)' srcset='B.JPG'/>
  <img src="./首页.png" width="100%" alt="小船🛶">
</picture>"#;
        let text = format!("<p align=\"center\">{picture}</p>\n\n{picture}\n\n## 结尾");
        let blocks = render(&text, false);
        assert_eq!(blocks.len(), 3);
        for b in &blocks[..2] {
            let html = &b.html;
            assert!(
                html.contains(
                    r#"<img data-path="./首页.png" alt="小船🛶" width="100%" data-variants="#
                ),
                "{html}"
            );
            assert!(
                !html.contains(" src=") && !html.contains("srcset") && !html.contains("<source")
            );
            assert!(html.contains("图/甲&amp;乙.webp"));
            assert!(html.contains("B.JPG"));
        }
        assert_eq!(
            blocks[2].start,
            text.split("##").next().unwrap().encode_utf16().count()
        );
        let v = Variant::parse(
            " media='(min-width:3px) and (prefers-color-scheme: DARK)' srcset='x.png'",
        )
        .unwrap();
        assert_eq!(
            (v.dark, v.reduce, v.min, v.max),
            (Some(true), None, Some(3), None)
        );
    }
    #[test]
    fn only_local_single_path_alternatives_and_one_fallback_are_allowed() {
        for body in [
            "<source srcset='a.png'>",
            "<img src='a.png'><img src='b.png'>",
            "<img src='a.png'><source srcset='b.png'>",
            "<source srcset='a.png, b.png'><img src='a.png'>",
            "<source srcset='https://example.org/a.png'><img src='a.png'>",
            "<source media='(min-width: 2px), screen' srcset='a.png'><img src='a.png'>",
            "<source media='(color: red)' srcset='a.png'><img src='a.png'>",
            "<source srcset='x.png' onerror='x'><img src='a.png'>",
            "<source srcset='a.png' type='image/svg+xml'><img src='a.png'>",
            "<source srcset='../a.png'><img src='a.png'>",
            "<img src='a.png' srcset='x'>",
            &format!("{}<img src='a.png'>", "<source srcset='x.png'>".repeat(17)),
        ] {
            let src = format!("<div><picture>{body}</picture></div>");
            assert!(super::super::render(&src).is_none(), "{src}");
        }
    }
}
