//! Recognize one standalone media reference. Emit inert placeholders;
//! actual media is opened by explicit user action in a selected directory.
use super::escape;

#[derive(Default)]
struct Attributes<'a> {
    source: Option<&'a str>,
    alt: Option<&'a str>,
    title: Option<&'a str>,
    mime: Option<&'a str>,
    width: Option<u16>,
    height: Option<u16>,
    muted: bool,
    looping: bool,
}

fn dimension(value: &str) -> Option<u16> {
    if !value.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    value.parse().ok().filter(|n| (1..=16384).contains(n))
}

fn attributes(mut input: &str) -> Option<Attributes<'_>> {
    let mut out = Attributes::default();
    while !input.is_empty() {
        if !input.starts_with(char::is_whitespace) {
            return None;
        }
        input = input.trim_ascii_start();
        if input.is_empty() {
            break;
        }
        let n = input.bytes().take_while(u8::is_ascii_alphabetic).count();
        let (key, rest) = input.split_at(n);
        let lower = key.to_ascii_lowercase();
        let (value, tail) = if let Some(rhs) = rest.trim_ascii_start().strip_prefix('=') {
            let rhs = rhs.trim_ascii_start();
            let quote = rhs.chars().next()?;
            if matches!(quote, '"' | '\'') {
                let (value, tail) = rhs[1..].split_once(quote)?;
                (Some(value), tail)
            } else if matches!(lower.as_str(), "width" | "height") {
                let (value, tail) =
                    rhs.split_at(rhs.find(char::is_whitespace).unwrap_or(rhs.len()));
                (Some(value), tail)
            } else {
                return None;
            }
        } else {
            (None, rest)
        };
        match lower.as_str() {
            "controls" | "muted" | "playsinline" | "loop"
                if value.is_none() || value == Some("") || value == Some(&lower) =>
            {
                out.muted |= lower == "muted";
                out.looping |= lower == "loop";
            }
            "preload" if matches!(value, Some("none" | "metadata" | "auto")) => {}
            "width" if out.width.is_none() => out.width = Some(dimension(value?)?),
            "height" if out.height.is_none() => out.height = Some(dimension(value?)?),
            "alt" if out.alt.is_none() => out.alt = Some(value?),
            "title" if out.title.is_none() => out.title = Some(value?),
            "src" if out.source.is_none() => out.source = Some(value?),
            "type"
                if out.mime.is_none()
                    && value.is_some_and(|v| {
                        v.starts_with("audio/")
                            || v.starts_with("video/")
                            || v.starts_with("image/")
                    }) =>
            {
                out.mime = value;
            }
            _ => return None,
        }
        input = tail;
    }
    Some(out)
}

fn local_path(raw: &str) -> Option<std::borrow::Cow<'_, str>> {
    let path = super::images::decode(raw);
    let tail = path.strip_prefix("./").unwrap_or(&path);
    if path.len() > 4096
        || path.contains([':', '\\', '?', '#', '<', '>'])
        || path.contains(char::is_control)
        || tail
            .split('/')
            .any(|part| part.is_empty() || part.starts_with('.') || part.trim() != part)
    {
        return None;
    }
    Some(path)
}

fn player(ext: &str) -> Option<(&'static str, &'static str)> {
    match ext {
        "wav" | "mp3" | "weba" | "oga" | "ogg" | "m4a" | "flac" => Some(("audio", "音频")),
        "mp4" | "webm" | "m4v" | "ogv" => Some(("video", "视频")),
        _ => None,
    }
}

fn agrees(mime: Option<&str>, tag: &str) -> bool {
    mime.is_none_or(|value| {
        value
            .split_once('/')
            .is_some_and(|(kind, subtype)| kind == tag && !subtype.is_empty())
    })
}

pub(super) fn render(source: &str) -> Option<String> {
    let raw = source.trim_ascii().strip_prefix('<')?;
    if raw.len() > 8192 {
        return None;
    }
    let (first, rest) = raw.split_once('>')?;
    let n = first.bytes().take_while(u8::is_ascii_alphabetic).count();
    let source_tag = first[..n].to_ascii_lowercase();
    let args = &first[n..];
    // Only project a local file reference. Never instantiate a document,
    // plug-in, iframe, or nested fallback markup from the author's HTML.
    let mut alternatives = Vec::new();
    let attrs = match source_tag.as_str() {
        "embed" if rest.is_empty() => attributes(args.strip_suffix('/').unwrap_or(args))?,
        "iframe" if rest.trim_ascii().eq_ignore_ascii_case("</iframe>") => attributes(args)?,
        "audio" | "video" => {
            let (inside, last) = rest.rsplit_once("</")?;
            if !last.eq_ignore_ascii_case(&format!("{source_tag}>")) {
                return None;
            }
            let mut attrs = attributes(args)?;
            let mut inside = inside.trim_ascii();
            let nested = attrs.source.is_none();
            while inside
                .get(..7)
                .is_some_and(|s| s.eq_ignore_ascii_case("<source"))
            {
                if !nested || alternatives.len() >= 7 {
                    return None;
                }
                let (part, tail) = inside[7..].split_once('>')?;
                let inner = attributes(part.strip_suffix('/').unwrap_or(part))?;
                // All child paths must be local and of the enclosing kind.
                // Only attributes on the parent can change playback options.
                if !agrees(inner.mime, &source_tag) || attrs.mime.is_some() && inner.mime.is_some()
                {
                    return None;
                }
                let src = inner.source?;
                if attrs.source.is_none() {
                    attrs.source = Some(src);
                } else {
                    let path = local_path(src)?;
                    let ext = path.rsplit_once('.')?.1.to_ascii_lowercase();
                    if player(&ext)?.0 != source_tag {
                        return None;
                    }
                    alternatives.push(path);
                }
                inside = tail.trim_ascii_start();
            }
            if inside.contains(['<', '>']) {
                return None;
            }
            attrs
        }
        _ => return None,
    };
    let path = local_path(attrs.source?)?;
    let name = path.rsplit('/').next()?;
    let ext = name.rsplit_once('.')?.1.to_ascii_lowercase();
    if matches!(source_tag.as_str(), "iframe" | "embed")
        && matches!(ext.as_str(), "png" | "gif" | "jpg" | "jpeg" | "webp")
    {
        let subtype = if ext == "jpg" { "jpeg" } else { &ext };
        if attrs
            .mime
            .is_some_and(|mime| mime.strip_prefix("image/") != Some(subtype))
        {
            return None;
        }
        let alt = attrs.alt.map(super::images::decode);
        let title = attrs.title.map(super::images::decode);
        if alt
            .iter()
            .chain(&title)
            .any(|s| s.contains(char::is_control))
        {
            return None;
        }
        let image = super::images::framed(
            &path,
            alt.as_deref().or(title.as_deref()).unwrap_or("图片"),
            title.as_deref(),
            attrs.width,
            attrs.height,
        )?;
        return Some(format!("<p>{image}</p>"));
    }
    if attrs.title.is_some() || attrs.alt.is_some() {
        return None;
    }
    let (tag, label) = player(&ext)?;
    if !matches!(source_tag.as_str(), "iframe" | "embed") && source_tag != tag
        || !agrees(attrs.mime, tag)
    {
        return None;
    }
    let mut options = String::new();
    if !alternatives.is_empty() {
        let encoded = serde_json::to_string(&alternatives).ok()?;
        options.push_str(&format!(
            r#" data-media-alternatives="{}""#,
            escape(&encoded)
        ));
    }
    if tag == "video" {
        if let Some(width) = attrs.width {
            options.push_str(&format!(r#" data-player-width="{width}""#));
        }
        if let Some(height) = attrs.height {
            options.push_str(&format!(r#" data-player-height="{height}""#));
        }
    }
    if attrs.muted {
        options.push_str(" data-player-muted");
    }
    if attrs.looping {
        options.push_str(" data-player-loop");
    }
    Some(format!(
        r#"<p><span class="local-media" data-media="{tag}" data-media-path="{}"{options}>{label} · {}</span></p>"#,
        escape(&path),
        escape(name)
    ))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn source_choices_remain_inert_ordered_and_require_valid_local_siblings() {
        let tag = r#"<audio loop><source src="音/a.mp3" type="audio/mpeg">
<SOURCE src='备份/A&amp;B.wav' type='audio/wav' />
<source src='带&quot;引号.ogg' muted>播放器不可用</audio>"#;
        let html = render(tag).unwrap();
        assert!(html.contains(r#"data-media-path="音/a.mp3""#));
        assert!(html.contains(r#"data-media-alternatives="[&quot;备份/A&amp;B.wav&quot;,&quot;带\&quot;引号.ogg&quot;]""#), "{html}");
        assert!(html.contains("data-player-loop") && !html.contains("data-player-muted"));
        assert!(!html.contains(" src=") && !html.contains("<source"));
        let video = "<video controls><source src='a.webm'><source src='b.mp4'></video>";
        assert!(render(video).unwrap().contains("data-media-alternatives"));
        assert!(
            !render("<audio><source src='x.wav'></audio>")
                .unwrap()
                .contains("alternatives")
        );
        for other in [
            "<source src='../a.wav'>",
            "<source src='https://host/a.wav'>",
            "<source src='a.mp4'>",
            "<source src='a.wav' type='video/webm'>",
            "<source src='a.wav' onerror='alert()'>",
            "<source src='a.wav' src='b.wav'>",
            "<source>",
            "<script>bad()</script>",
            "fallback<source src='b.mp3'>",
        ] {
            let candidate = format!("<audio><source src='a.mp3'>{other}</audio>");
            assert!(render(&candidate).is_none(), "{candidate}");
        }
        assert!(render("<audio src='x.mp3'><source src='y.mp3'></audio>").is_none());
        let many = |n| format!("<audio>{}</audio>", "<source src='x.wav'>".repeat(n));
        assert!(render(&many(8)).is_some());
        assert!(render(&many(9)).is_none());
    }

    #[test]
    fn standalone_local_raster_frames_reuse_the_inert_image_loader() {
        let source = "<embed type='image/jpeg' src='./附件/A&amp;B.JPG' width=240 alt='示例' />\n\n<iframe src='插图.webp' title='图 &quot;一&quot;' height='120'></iframe>\n\n# 后文";
        let blocks = super::super::render(source, false);
        assert_eq!(blocks.len(), 3);
        assert_eq!(
            blocks[0].html,
            r#"<p><img data-path="./附件/A&amp;B.JPG" alt="示例" width="240"></p>"#
        );
        assert!(blocks[1].html.contains(r#"data-path="插图.webp" alt="图 &quot;一&quot;" title="图 &quot;一&quot;" height="120""#));
        assert_eq!(
            blocks[2].start,
            source.split('#').next().unwrap().encode_utf16().count()
        );
        for bad in [
            "<iframe src='https://example.org/a.jpg'></iframe>",
            "<iframe src='../a.jpg'></iframe>",
            "<iframe src='a.svg'></iframe>",
            "<iframe src='a.png'>后备</iframe>",
            "<embed src='图.png' type='image/jpeg'>",
            "<embed src='图.png' alt='一' alt='二'>",
            "<embed src='图.gif' onload='do()'>",
            "<embed src='.隐藏/图.png'>",
            "<embed src='other.html'>",
            "<video src='图.png'></video>",
        ] {
            assert!(render(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn preserve_bounded_dimensions_and_playback_options_without_activating_media() {
        for tag in [
            "<video muted loop width=320 height='0180'><source type='video/mp4' src='a.mp4'></video>",
            "<iframe width='320' height=180 muted loop='loop' src='a.mp4'></iframe>",
            "<embed width=320 height='180' muted='' loop src='a.mp4'/>",
        ] {
            let html = render(tag).unwrap();
            assert!(html.contains(r#"data-player-width="320" data-player-height="180" data-player-muted data-player-loop"#));
            assert!(!html.contains(" src="));
        }
        let audio = render("<audio width=5 muted controls src='a.wav'></audio>").unwrap();
        assert!(audio.contains("data-player-muted"));
        assert!(!audio.contains("data-player-width"));
        let child =
            render("<video width='640'><source width='8' loop src='a.mp4'></video>").unwrap();
        assert!(child.contains(r#"data-player-width="640""#));
        assert!(!child.contains("data-player-loop"));
        for bad in [
            "width=0",
            "width=33px",
            "height=-5",
            "width='2;display:none'",
            "width=640 width=200",
            "height='16385'",
            "loop='false'",
            "muted=true",
        ] {
            assert!(
                render(&format!("<video src='a.mp4' {bad}></video>")).is_none(),
                "{bad}"
            );
        }
    }

    #[test]
    fn local_media_only_project_inert_standalone_quoted_references() {
        let text = "<audio controls src='录音/静 音.wav'></audio>\n\n<video controls width=\"400\"><source src=\"demo.mp4\" type=\"video/mp4\">说明</video>\n\n# 结尾";
        let b = super::super::render(text, false);
        assert_eq!(b.len(), 3);
        assert!(b[0].html.contains("data-media=\"audio\""), "{}", b[0].html);
        assert!(b[1].html.contains("data-media-path=\"demo.mp4\""));
        assert!(b.iter().all(|b| !b.html.contains(" src=")));
        assert_eq!(
            b[2].start,
            text.split('#').next().unwrap().encode_utf16().count()
        );
        assert!(
            render("<audio controls src='./a&amp;b.wav'></audio>")
                .unwrap()
                .contains("a&amp;b.wav")
        );
    }
    #[test]
    fn embed_and_frame_only_delegate_standalone_relative_media_to_the_local_player() {
        let text = "<embed src='录音/a&amp;b.wav' type='audio/wav' />\n\n<IFRAME width='600' src='本地.MP4'> </IFRAME>\n\n# 后文";
        let blocks = super::super::render(text, false);
        assert_eq!(blocks.len(), 3);
        assert!(
            blocks[0]
                .html
                .contains("data-media-path=\"录音/a&amp;b.wav\"")
        );
        assert!(blocks[1].html.contains("data-media=\"video\""));
        assert!(blocks.iter().all(|b| !b.html.contains(" src=")));
        assert_eq!(
            blocks[2].start,
            text.split('#').next().unwrap().encode_utf16().count()
        );
        for rejected in [
            "<embed src='a.wav' type='video/mp4'>",
            "<embed src='a.mp4' type='application/pdf'>",
            "<embed src='a.wav' src='b.wav'>",
            "<embed src='a.wav'><embed src='b.wav'>",
            "<embed src='a.wav' autoplay>",
            "<embed src='../a.wav'>",
            "<iframe src='x.html'></iframe>",
            "<iframe src='x.wav' srcdoc='text'></iframe>",
            "<iframe src='x.wav'>other</iframe>",
            "<iframe src='https://host/clip.mp4'></iframe>",
            "<iframe src='a.mp4' onload='x()'></iframe>",
            "<iframe src='a.mp4'></iframe> prose",
        ] {
            assert!(render(rejected).is_none(), "{rejected}");
        }
    }

    #[test]
    fn local_media_rejects_scripts_autoplay_bad_types_and_absolute_paths() {
        for path in [
            "a.mov",
            "../a.wav",
            "/a.wav",
            "//host/a.wav",
            "https://e.org/a.wav",
            "a.exe",
            ".a.wav",
        ] {
            assert!(render(&format!("<audio src='{path}'></audio>")).is_none());
        }
        for attr in [
            "autoplay",
            "onplay='do()'",
            "src='b.wav'",
            "style='display:none'",
        ] {
            assert!(render(&format!("<audio src='a.wav' {attr}></audio>")).is_none());
        }
        assert!(render("<video src='x.mp4'><script>code</script></video>").is_none());
    }
}
