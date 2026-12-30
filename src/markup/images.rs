//! Read one restricted HTML image tag. Never forward user-supplied HTML,
//! URLs, CSS or attribute names to the browser. The usual image loader still
//! owns local path resolution, MIME checks and decoding.
use super::escape;
use std::{borrow::Cow, fmt::Write};

pub(super) fn raster(src: &str) -> bool {
    if src
        .get(..5)
        .is_some_and(|s| s.eq_ignore_ascii_case("data:"))
    {
        let Some((mime, encoded)) = src.split_once(',') else {
            return false;
        };
        if !["png", "jpeg", "gif", "webp"]
            .iter()
            .any(|kind| mime.eq_ignore_ascii_case(&format!("data:image/{kind};base64")))
        {
            return false;
        }
        let data = encoded.trim_end_matches('=');
        return !data.is_empty()
            && encoded.len() - data.len() <= 2
            && data
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/'));
    }
    // HTTPS images become inert placeholders just like Markdown images.
    // The viewer must separately validate and confirm any network request.
    if src
        .get(..8)
        .is_some_and(|s| s.eq_ignore_ascii_case("https://"))
    {
        let host = src[8..].split(['/', '?', '#']).next().unwrap_or("");
        return src.len() <= 4096
            && host.contains('.')
            && !host.contains('@')
            && !src.contains(['\\', '"', '\''])
            && !src.chars().any(|c| c.is_control() || c.is_whitespace());
    }
    // Keep local absolute addresses as inert data for the same scoped
    // preview and explicit conversion used by Markdown image references.
    let path = if src.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        && src.get(1..3) == Some(":/")
    {
        &src[3..]
    } else {
        // Match the Markdown loader's scoped parent prefix. This remains
        // inert data. Only an already selected workspace can resolve it.
        src.strip_prefix('/')
            .unwrap_or_else(|| src.trim_start_matches("../"))
    };
    src.len() <= 4096
        && src.trim() == src
        && !path.contains([':', '\\', '?', '#'])
        && !src.chars().any(char::is_control)
        && !path.split('/').any(|s| matches!(s, "" | ".."))
        && src.rsplit_once('.').is_some_and(|(_, ext)| {
            ["png", "jpg", "jpeg", "gif", "webp"]
                .iter()
                .any(|s| ext.eq_ignore_ascii_case(s))
        })
}

// Decode the attribute entities written by the editor once. Unknown entities
// are literal text and always re-escaped, including the leading ampersand.
pub(super) fn decode(s: &str) -> Cow<'_, str> {
    if !s.contains('&') {
        return Cow::Borrowed(s);
    }
    Cow::Owned(
        s.replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&apos;", "'")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&amp;", "&"),
    )
}

fn positive(value: &str, max: u16) -> Option<u16> {
    if !value.bytes().all(|ch| ch.is_ascii_digit()) {
        return None;
    }
    value.parse().ok().filter(|n| (1..=max).contains(n))
}

#[derive(Debug, Default, serde::Serialize)]
pub(crate) struct Size {
    width: Option<String>,
    height: Option<u16>,
    zoom: Option<u16>,
}

impl Size {
    fn set(&mut self, name: &str, value: &str) -> Option<()> {
        let pixels = || positive(value.strip_suffix("px").unwrap_or(value), 16384);
        match name {
            "width" if self.width.is_none() => {
                self.width = Some(match value.strip_suffix('%') {
                    Some(percent) => format!("{}%", positive(percent, 100)?),
                    None => pixels()?.to_string(),
                });
            }
            "height" if self.height.is_none() => self.height = Some(pixels()?),
            "zoom" if self.zoom.is_none() => {
                self.zoom = Some(positive(value.strip_suffix('%')?, 500)?);
            }
            _ => return None,
        }
        Some(())
    }

    fn append(&self, output: &mut String) {
        if let Some(w) = &self.width {
            write!(output, r#" width="{w}""#).unwrap();
        }
        // The viewer's responsive stylesheet normally sets height:auto.
        // Use a canonical numeric override only for explicitly sized images.
        let mut style = String::new();
        if let Some(h) = self.height {
            write!(output, r#" height="{h}""#).unwrap();
            write!(style, "height:{h}px;").unwrap();
        }
        if let Some(z) = self.zoom {
            write!(style, "zoom:{z}%;").unwrap();
        }
        if !style.is_empty() {
            write!(output, r#" style="{style}""#).unwrap();
        }
    }
}

pub(crate) struct Parsed<'a> {
    pub path: Cow<'a, str>,
    pub address: std::ops::Range<usize>,
    pub alt: Cow<'a, str>,
    pub title: Option<Cow<'a, str>>,
    pub label: Option<std::ops::Range<usize>>,
    pub size: Size,
}

pub(super) fn render(raw: &str) -> Option<String> {
    let img = parse(raw)?;
    Some(project(&img.path, &img.alt, img.title.as_deref(), img.size))
}

// Reading and typing views accept exactly the same restricted image tag.
// Retain the source interval before decoding entities in its caption.
pub(crate) fn parse(raw: &str) -> Option<Parsed<'_>> {
    let mut label = None;
    let tag = raw.trim().strip_suffix('>')?;
    if !tag.get(..4)?.eq_ignore_ascii_case("<img") {
        return None;
    }
    let mut rest = tag[4..].strip_suffix('/').unwrap_or(&tag[4..]);
    let (mut src, mut alt, mut title) = (None, None, None);
    let mut size = Size::default();
    let mut styled = false;
    while !rest.is_empty() {
        let attrs = rest.trim_ascii_start();
        if attrs.is_empty() {
            break;
        }
        if attrs.len() == rest.len() {
            return None;
        }
        let (name, rhs) = attrs.split_once('=')?;
        let name = name.trim_ascii_end().to_ascii_lowercase();
        let rhs = rhs.trim_ascii_start();
        let quote = rhs.chars().next()?;
        let value;
        if matches!(quote, '"' | '\'') {
            (value, rest) = rhs[1..].split_once(quote)?;
        } else if matches!(name.as_str(), "width" | "height") {
            (value, rest) = rhs.split_at(rhs.find(char::is_whitespace).unwrap_or(rhs.len()));
        } else {
            return None;
        }
        if value.contains(['<', '>', '\r', '\n', '\0']) {
            return None;
        }
        match name.as_str() {
            "src" if src.is_none() => {
                let start = value.as_ptr().addr() - raw.as_ptr().addr();
                src = Some((decode(value), start..start + value.len()));
            }
            "alt" if alt.is_none() => {
                // A quoted value is always a subslice of the original tag.
                let start = value.as_ptr().addr() - raw.as_ptr().addr();
                label = Some(start..start + value.len());
                alt = Some(decode(value));
            }
            "title" if title.is_none() => title = Some(decode(value)),
            "width" | "height" => size.set(&name, value)?,
            "style" if !styled => {
                styled = true;
                for item in value.split(';').map(str::trim).filter(|s| !s.is_empty()) {
                    let (property, arg) = item.split_once(':')?;
                    size.set(property.trim(), arg.trim())?;
                }
            }
            _ => return None,
        }
    }
    let (path, address) = src?;
    raster(&path).then(|| Parsed {
        path,
        address,
        alt: alt.unwrap_or_default(),
        title,
        label,
        size,
    })
}

// Render a local raster reference from one complete embed or frame with
// exactly the same attribute escaping, size limits and path rules as img.
pub(super) fn framed(
    path: &str,
    alt: &str,
    title: Option<&str>,
    width: Option<u16>,
    height: Option<u16>,
) -> Option<String> {
    let size = Size {
        width: width.map(|w| w.to_string()),
        height,
        zoom: None,
    };
    raster(path).then(|| project(path, alt, title, size))
}

fn project(src: &str, alt: &str, title: Option<&str>, size: Size) -> String {
    let mut img = format!(r#"<img data-path="{}" alt="{}""#, escape(src), escape(alt));
    if let Some(title) = title {
        write!(img, r#" title="{}""#, escape(title)).unwrap();
    }
    size.append(&mut img);
    img.push('>');
    img
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::markup;

    #[test]
    fn sizes_in_standalone_and_inline_tags_are_canonical_and_inert() {
        let src = r#"<IMG width="50%" alt='图 &amp; &quot;一&quot;' src="./图 A.PNG" height=120 />

正文 <img src='b.webp' title="🙂" style="zoom: 75%;" /> 结尾"#;
        let blocks = markup::render(src, true);
        assert_eq!(blocks.len(), 2);
        assert_eq!(
            blocks[0].html,
            r#"<p><img data-path="./图 A.PNG" alt="图 &amp; &quot;一&quot;" width="50%" height="120" style="height:120px;"></p>"#
        );
        assert!(
            blocks[1].html.contains(
                r#"正文 <img data-path="b.webp" alt="" title="🙂" style="zoom:75%;"> 结尾"#
            )
        );
        assert_eq!(blocks[1].end, src.encode_utf16().count());
        let html =
            render(r#"<img src="data:image/png;base64,ABCD" style="width:42px;height:30px">"#)
                .unwrap();
        assert!(html.contains(r#"width="42" height="30""#));
        assert!(!html.contains("src="));
    }

    #[test]
    fn local_absolute_paths_are_only_attributes_and_keep_width() {
        for path in ["/home/书 稿/图.png", "D:/Images/a%20b.png"] {
            let tag = render(&format!("<img src='{path}' width='45%'>")).unwrap();
            assert!(tag.contains(&format!("data-path=\"{path}\"")));
            assert!(!tag.contains(" src="));
            assert!(tag.contains("width=\"45%\""));
        }
        for path in [
            "C://host/a.jpg",
            "C:/../a.png",
            "F:/some:stream.gif",
            "/:/boot.png",
        ] {
            assert!(render(&format!("<img src='{path}'>")).is_none());
        }
    }

    #[test]
    fn parent_prefixes_are_data_for_the_scoped_workspace_loader_only() {
        for path in ["../a.gif", "../../图/B.jpg"] {
            let tag = render(&format!("<img src='{path}' width='180' alt='图'>")).unwrap();
            assert_eq!(
                tag,
                format!(r#"<img data-path="{path}" alt="图" width="180">"#)
            );
        }
    }

    #[test]
    fn https_placeholders_keep_size_and_never_gain_a_live_source() {
        let output =
            render(r#"<img src='https://example.org/a.png?x=1&amp;y=2' width=80 alt='例'>"#)
                .unwrap();
        assert_eq!(
            output,
            r#"<img data-path="https://example.org/a.png?x=1&amp;y=2" alt="例" width="80">"#
        );
        let text = "图 <img src='https://example.org/a.png'> 结束";
        let block = &markup::render(text, false)[0];
        assert!(
            block
                .html
                .contains("data-path=\"https://example.org/a.png\"")
        );
        assert!(!block.html.contains(" src="));
    }

    #[test]
    fn unsupported_tags_remain_literal() {
        for source in [
            "<img src='http://example.org/a.png'>",
            "<img src='https://user@example.org/a.png'>",
            "<img src='https://example.org/a.png' onload='bad()'>",
            "<img src='https:///abc.png'>",
            "<img src='//host/a.jpg'>",
            "<img src='file:///tmp/a.png'>",
            "<img src='a/../b.gif'>",
            "<img src='/../a.gif'>",
            "<img src='..//a.gif'>",
            "<img src='javascript:a.png'>",
            "<img src='data:image/svg+xml;base64,AAAA'>",
            "<img src='data:image/png;base64,A!B'>",
            "<img src='a.png' onerror='x'>",
            "<img src='a.png' srcset='b.png'>",
            "<img src='a.png'SRC='b.png'>",
            "<img src='a.png' SRC='b.png'>",
            "<img src='a.png' width='101%'>",
            "<img src='a.png' style='zoom:50%;position:fixed'>",
            "<img src='a.png' style='height:url(x)'>",
            "<img src='a.png' width='-1'>",
            "<img src='a.png' height='0'>",
            "<img src='a.png' height='99999'>",
            "<img src='a.png' width='1' style='width:50%'>",
            "<img src='a.png'> <script>alert(1)</script>",
            "图🙂",
            "<图/>",
        ] {
            assert!(render(source).is_none(), "{source}");
        }
        let quoted = markup::render(
            "\x60<img src='a.png'>\x60\n\n~~~\n<img src='b.jpg'>\n~~~",
            false,
        );
        assert!(quoted.iter().all(|b| !b.html.contains("<img ")));
    }
}
