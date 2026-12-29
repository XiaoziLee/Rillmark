//! Use the same byte signatures for explicit local-media loads on the
//! desktop and in browsers that return an empty File.type.
pub fn kind(ext: &str, b: &[u8]) -> Option<&'static str> {
    let mp4 = b.get(4..8) == Some(b"ftyp");
    let webm = b.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]);
    match ext {
        "wav" if b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WAVE") => Some("audio/wav"),
        "mp3"
            if b.starts_with(b"ID3")
                || b.first() == Some(&0xff) && b.get(1).is_some_and(|x| x & 0xe0 == 0xe0) =>
        {
            Some("audio/mpeg")
        }
        "m4a" if mp4 => Some("audio/mp4"),
        "mp4" | "m4v" if mp4 => Some("video/mp4"),
        "webm" if webm => Some("video/webm"),
        "weba" if webm => Some("audio/webm"),
        "ogg" | "oga" if b.starts_with(b"OggS") => Some("audio/ogg"),
        "ogv" if b.starts_with(b"OggS") => Some("video/ogg"),
        "flac" if b.starts_with(b"fLaC") => Some("audio/flac"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn signatures_match_the_container_and_extension() {
        for (name, header, expected) in [
            ("wav", &b"RIFF1234WAVE"[..], "audio/wav"),
            ("mp3", b"ID3", "audio/mpeg"),
            ("mp3", &[255, 251], "audio/mpeg"),
            ("oga", b"OggS", "audio/ogg"),
            ("ogv", b"OggS", "video/ogg"),
            ("flac", b"fLaC", "audio/flac"),
            ("webm", &[26, 69, 223, 163], "video/webm"),
            ("weba", &[26, 69, 223, 163], "audio/webm"),
            ("m4a", b"0000ftyp", "audio/mp4"),
            ("m4v", b"0000ftyp", "video/mp4"),
        ] {
            assert_eq!(kind(name, header), Some(expected));
            assert!(kind(name, b"<html>not a media file").is_none());
            assert!(kind(name, &[]).is_none());
        }
        assert!(kind("wav", b"RIFF1234WEBP").is_none());
        assert!(kind("svg", b"OggS").is_none());
    }
}
