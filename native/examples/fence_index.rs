//! Measure a fresh native index over 64 MiB of short lines in one fence.
//! Run with cargo run --locked --release --example fence_index.
use rillmark_native::document::{Document, PAGE, PageIndex};
use std::{
    io::{self, Write},
    time::Instant,
};

const PAGES: u64 = 1024;
const WIDTH: usize = 32;

fn measure(label: &str, endings: &[&str]) -> io::Result<()> {
    let mut file = tempfile::NamedTempFile::new()?;
    let rows = PAGE as usize / WIDTH;
    let mut chunk = Vec::new();
    for i in 0..rows {
        let end = endings[i % endings.len()].as_bytes();
        chunk.extend_from_slice(b"let n = 1;");
        chunk.resize((i + 1) * WIDTH - end.len(), b' ');
        chunk.extend_from_slice(end);
    }
    for page in 0..PAGES {
        let mut buf = chunk.clone();
        if page == 0 {
            buf[..10].copy_from_slice(b"~~~rust   ");
        }
        file.write_all(&buf)?;
    }
    file.write_all(b"~~~\n\n### After\n")?;
    let doc = Document::open(file.path())?;
    let mut times = Vec::new();
    for _ in 0..7 {
        let index = PageIndex::new(&doc)?;
        let start = Instant::now();
        let result = index.read(PAGES, 1)?;
        times.push(start.elapsed().as_micros());
        let row = &result[0];
        assert_eq!(row.line, rows as u64 * PAGES + 1);
        assert_eq!(row.offset, PAGES * PAGE);
        assert_eq!(row.breaks, 3);
        assert_eq!(
            (&*row.fence, &*row.language, row.column),
            ("~~~", "rust", 0)
        );
    }
    times.sort_unstable();
    println!("{label},{},{},{}", rows as u64 * PAGES, times[3], times[6]);
    Ok(())
}

fn main() -> io::Result<()> {
    println!("endings,lines,median_us,max_us");
    measure("LF", &["\n"])?;
    measure("CRLF", &["\r\n"])?;
    measure("mixed", &["\r", "\n", "\r\n", "\n"])
}
