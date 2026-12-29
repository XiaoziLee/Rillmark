//! Read-only benchmark adapter for tests/bench/first-find.mjs. The path is
//! supplied by the launcher, never by the page. All messages use one file.
use rillmark_native::{
    document::{Document, PAGE, PageIndex},
    scan::{Find, find},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    env,
    io::{self, BufRead, Write},
    path::Path,
    time::Instant,
};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Request {
    Open,
    ReadWindow { id: u64, first: u64, count: u64 },
    ReadIndex { id: u64, first: u64, count: u64 },
    FindPages { request: Find },
    ReadThrough,
}

fn elapsed(start: Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1000.0
}

struct Sample {
    doc: Document,
    index: PageIndex,
}

impl Sample {
    fn open(path: &Path) -> io::Result<(Self, Value)> {
        let start = Instant::now();
        let doc = Document::open(path)?;
        let mut first = doc.opened(0)?;
        first["rustMs"] = elapsed(start).into();
        first["documentId"] = 1.into();
        let index = PageIndex::new(&doc)?;
        Ok((Self { doc, index }, first))
    }

    fn run(&self, req: Request) -> io::Result<Value> {
        let start = Instant::now();
        match req {
            Request::Open => Err(io::Error::other("start a new process for each document")),
            Request::FindPages { request } => {
                let mut result = find(&self.doc, request)?;
                result["rustMs"] = elapsed(start).into();
                Ok(result)
            }
            Request::ReadWindow { id, first, count } => {
                let pages = self.doc.read_window(first, count)?;
                let ms = elapsed(start);
                Ok(json!({"type":"windowData","id":id,"pages":pages,"documentId":1,"rustMs":ms}))
            }
            Request::ReadIndex { id, first, count } => {
                let pages = self.index.read(first, count)?;
                let ms = elapsed(start);
                Ok(json!({"type":"indexData","id":id,"pages":pages,"documentId":1,"rustMs":ms}))
            }
            // Control measurement only. This decodes and owns every page in
            // bounded batches, unlike the scanner's byte-oriented fast path.
            Request::ReadThrough => {
                let mut size = 0;
                let mut batches = 0;
                for first in (0..self.doc.size().div_ceil(PAGE)).step_by(16) {
                    for page in self.doc.read_window(first, 16)? {
                        if size != page.offset {
                            return Err(io::Error::other("discontinuous window"));
                        }
                        size += page.text.len() as u64;
                    }
                    batches += 1;
                }
                Ok(json!({"bytes":size,"batches":batches,"rustMs":elapsed(start)}))
            }
        }
    }
}

fn main() -> io::Result<()> {
    let path = env::args_os()
        .nth(1)
        .ok_or_else(|| io::Error::other("missing sample"))?;
    let mut lines = io::stdin().lock().lines();
    let mut output = io::stdout().lock();
    let mut send = |reply: Value| {
        serde_json::to_writer(&mut output, &reply)?;
        output.write_all(b"\n")?;
        output.flush()
    };
    let Some(first) = lines.next() else {
        return Ok(());
    };
    if !matches!(serde_json::from_str(&first?)?, Request::Open) {
        return Err(io::Error::other("open must be the first request"));
    }
    let (sample, first) = Sample::open(Path::new(&path))?;
    send(first)?;
    for line in lines {
        send(sample.run(serde_json::from_str(&line?)?)?)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_real_seams_and_returns_utf16_positions() {
        let mut file = tempfile::NamedTempFile::new().unwrap();
        let prefix = "a".repeat(PAGE as usize * 32 - 1);
        write!(file, "{prefix}🌱\r\n末尾").unwrap();
        let (sample, first) = Sample::open(file.path()).unwrap();
        assert_eq!(first["documentId"], 1);
        assert_eq!(first["next"], PAGE);
        let rows = sample.run(Request::ReadThrough).unwrap();
        assert_eq!(rows["batches"], 3);
        assert_eq!(rows["bytes"], sample.doc.size());
        let query = serde_json::from_value(json!({"op":"findPages","request":{
            "query":"a🌱\n末尾","reverse":false,"id":9,"page":0,"start":0,"patches":[]
        }}))
        .unwrap();
        let result = sample.run(query).unwrap();
        assert_eq!(result["id"], 9);
        assert_eq!(
            result["hit"],
            json!({"page":31,"start":PAGE-2,"endPage":32,"end":5})
        );
        assert!(result["rustMs"].is_number());
    }
}
