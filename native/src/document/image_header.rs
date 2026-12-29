//! A distant save, recovery or reopen can replace the renderer's immutable
//! baseline with a nonzero page. Ship this generation's own front matter,
//! never the previous document's or the page containing the caret.
use super::Document;
use std::io;

impl Document {
    pub(super) fn image_header(&self) -> io::Result<String> {
        // Reading the first page also validates its stamp, UTF-8 and CRLF
        // boundary. Continuous scrolling uses read_window and skips this.
        let (_, first) = self.read_page(0)?;
        let text = first.trim_start_matches('\u{feff}');
        if !text.starts_with("---") {
            return Ok(String::new());
        }
        // Send only through the closing line. An incomplete header is
        // deliberately left open so the WebView can suspend path guessing.
        let mut lines = text.split_inclusive(['\r', '\n']);
        let mut bytes = lines.next().map_or(0, str::len);
        for line in lines {
            if !line.ends_with(['\n', '\r']) {
                break;
            }
            bytes += line.len();
            if matches!(
                line.trim_end_matches([' ', '\t', '\r', '\n']),
                "---" | "..."
            ) {
                return Ok(first[..first.len() - text.len() + bytes].into());
            }
        }
        Ok(first.into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{PAGE, Patch};
    use std::fs;

    #[test]
    fn far_save_recover_and_reopen_bind_the_right_image_header() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("文章.md");
        let header =
            "\u{feff}---\r\ntypora-root-url: ./图册\r\ntypora-copy-images-to: 材料\r\n... \r";
        let source = format!("{header}\n\n{}", "a".repeat(40 * PAGE as usize));
        fs::write(&path, &source).unwrap();
        let doc = Document::open(&path).unwrap();
        assert!(doc.opened(0).unwrap().get("imageHeader").is_none());
        assert_eq!(doc.opened(38 * PAGE).unwrap()["imageHeader"], header);
        let first = doc.read_page(0).unwrap().1.into_owned();
        let patch = Patch {
            page: 0,
            text: first.replace("图册", "插图"),
            original: first,
        };
        let recovered = doc.recovered(38, [&patch].into_iter()).unwrap();
        assert_eq!(recovered["imageHeader"], header);
        assert_eq!(recovered["patches"][0]["text"], patch.text);
        let save = doc.stage_live(0, vec![patch]).unwrap();
        let (doc, saved) = save.prepare(38, vec![]).unwrap().commit().unwrap();
        let after = header.replace("图册", "插图");
        assert_eq!(saved["page"], 38);
        assert_eq!(saved["imageHeader"], after);
        assert_eq!(doc.opened(11 * PAGE).unwrap()["imageHeader"], after);
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            source.replace("图册", "插图")
        );
        fs::write(&path, "x".repeat(40 * PAGE as usize)).unwrap();
        assert!(doc.opened(11 * PAGE).is_err());
        let fresh = Document::open(&path).unwrap();
        assert_eq!(fresh.opened(11 * PAGE).unwrap()["imageHeader"], "");
    }
}
