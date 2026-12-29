//! A local player requests one chunk at a time. Path resolution, media type
//! checks and I/O stay in the native process, off the event loop. Only files
//! below the active document directory may be referenced by the Markdown.
use super::{
    relocate::{Identity, identity},
    visible,
};
use crate::Request;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
};

const LIMIT: u64 = 64 * 1024 * 1024;
const CHUNK: usize = 256 * 1024;
#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    id: u64,
    path: Option<String>,
    offset: u64,
}
struct Reader {
    doc: u64,
    id: u64,
    file: File,
    path: PathBuf,
    origin: Identity,
    mime: &'static str,
    offset: u64,
    length: u64,
}
#[derive(Default)]
pub struct Player {
    reader: Option<Reader>,
    busy: bool,
}
pub struct Reply {
    doc: u64,
    id: u64,
    data: io::Result<(Reader, Value)>,
}
impl std::fmt::Debug for Reply {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MediaReply")
            .field("id", &self.id)
            .finish_non_exhaustive()
    }
}
fn invalid() -> io::Error {
    io::Error::other("请使用文稿目录内可读取的本地音视频")
}
fn failure(id: u64) -> Value {
    json!({"type":"mediaData","id":id,"message":"无法读取此媒体，请检查路径、格式和大小（最多 64 MiB）"})
}
#[path = "../../../src/media_kind.rs"]
mod signature;
fn kind(ext: &str, bytes: &[u8]) -> io::Result<&'static str> {
    signature::kind(ext, bytes).ok_or_else(invalid)
}
impl Reader {
    fn open(doc: u64, id: u64, owner: &Path, path: &str) -> io::Result<Self> {
        if path.is_empty() || path.len() > 4096 {
            return Err(invalid());
        }
        let base = owner.parent().ok_or_else(invalid)?;
        let mut full = base.to_path_buf();
        let mut parts = path
            .strip_prefix("./")
            .unwrap_or(path)
            .split('/')
            .peekable();
        while let Some(part) = parts.next() {
            let part = percent_encoding::percent_decode_str(part)
                .decode_utf8()
                .map_err(|_| invalid())?;
            if part.is_empty()
                || part.starts_with('.')
                || part.ends_with(['.', ' '])
                || part.contains(['/', '\\', ':', '?', '#'])
                || part.contains(char::is_control)
            {
                return Err(invalid());
            }
            full.push(&*part);
            let meta = fs::symlink_metadata(&full)?;
            if !visible(&meta) || meta.is_dir() != parts.peek().is_some() {
                return Err(invalid());
            }
        }
        if !full.canonicalize()?.starts_with(base) {
            return Err(invalid());
        }
        let origin = identity(&full)?;
        let file = File::open(&full)?;
        let length = file.metadata()?.len();
        if !(12..=LIMIT).contains(&length) {
            return Err(invalid());
        }
        Ok(Self {
            doc,
            id,
            file,
            path: full,
            origin,
            mime: "",
            offset: 0,
            length,
        })
    }
    fn read(mut self) -> io::Result<(Self, Value)> {
        if self.offset >= self.length || identity(&self.path)? != self.origin {
            return Err(invalid());
        }
        let mut buf = vec![0; CHUNK.min((self.length - self.offset) as usize)];
        self.file.read_exact(&mut buf)?;
        if self.offset == 0 {
            let ext = self
                .path
                .extension()
                .and_then(|s| s.to_str())
                .ok_or_else(invalid)?;
            self.mime = kind(&ext.to_ascii_lowercase(), &buf)?;
        }
        if identity(&self.path)? != self.origin {
            return Err(invalid());
        }
        let data = json!({"type":"mediaData","id":self.id,"offset":self.offset,"size":self.length,
            "mime":self.mime,"data":STANDARD.encode(&buf)});
        self.offset += buf.len() as u64;
        Ok((self, data))
    }
}
impl Player {
    pub fn fetch(
        &mut self,
        q: Query,
        doc: u64,
        owner: Option<&Path>,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        let id = q.id;
        if self.busy || owner.is_none() {
            return Some(failure(id));
        }
        let prev = self.reader.take();
        let owner = owner?.to_owned();
        self.busy = true;
        std::thread::spawn(move || {
            let data = match q.path {
                Some(path) if q.offset == 0 => Reader::open(doc, id, &owner, &path),
                None => prev
                    .filter(|r| r.id == id && r.doc == doc && q.offset == r.offset)
                    .ok_or_else(invalid),
                _ => Err(invalid()),
            }
            .and_then(Reader::read);
            complete(Request::MediaReady(Box::new(Reply { doc, id, data })))
        });
        None
    }
    pub fn accept(&mut self, doc: u64, reply: Reply) -> Value {
        self.busy = false;
        if doc == reply.doc
            && let Ok((reader, data)) = reply.data
        {
            if reader.offset < reader.length {
                self.reader = Some(reader)
            }
            return data;
        }
        failure(reply.id)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        let doc = dir.join("正文.md");
        fs::write(&doc, "").unwrap();
        let file = dir.join("静 音.wav");
        let mut bytes = b"RIFF1234WAVE".to_vec();
        bytes.resize(CHUNK + 11, 0);
        fs::write(&file, bytes).unwrap();
        (tmp, doc, file)
    }
    #[test]
    fn media_reader_chunks_reject_replacement_and_mismatched_document() {
        let (_tmp, doc, file) = sample();
        let (r, v) = Reader::open(1, 3, &doc, "./静%20音.wav")
            .unwrap()
            .read()
            .unwrap();
        assert_eq!(v["mime"], "audio/wav");
        assert_eq!(r.offset, CHUNK as u64);
        let mut player = Player::default();
        let result = r.read().unwrap();
        assert_eq!(result.1["offset"], CHUNK);
        assert!(
            player.accept(
                2,
                Reply {
                    doc: 1,
                    id: 3,
                    data: Ok(result)
                }
            )["message"]
                .is_string()
        );
        let (r, _) = Reader::open(1, 3, &doc, "静 音.wav")
            .unwrap()
            .read()
            .unwrap();
        fs::write(file, b"new").unwrap();
        assert!(r.read().is_err());
    }
    #[test]
    fn media_reader_accepts_only_recognized_bounded_local_files() {
        let (_tmp, doc, file) = sample();
        for name in [
            "/tmp/静 音.wav",
            "../静 音.wav",
            "%2e%2e/静 音.wav",
            "a%2F..%2F静 音.wav",
            "file:静 音.wav",
        ] {
            assert!(Reader::open(1, 3, &doc, name).is_err())
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&file, file.with_file_name("alias.wav")).unwrap();
            assert!(Reader::open(1, 3, &doc, "alias.wav").is_err())
        }
        assert!(kind("mp4", b"RIFF1234WAVE").is_err());
        assert_eq!(kind("mp4", b"1234ftypisom").unwrap(), "video/mp4");
        File::options()
            .write(true)
            .open(&file)
            .unwrap()
            .set_len(LIMIT + 1)
            .unwrap();
        assert!(Reader::open(1, 3, &doc, "静 音.wav").is_err());
    }
}
