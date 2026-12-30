//! Three editable samples separated by distinct, reproducible runs.
//! Neither the JSON pipe nor the test oracle allocates a GiB of text.
use serde_json::{Value, json};
use std::fs::File;
use std::io::{self, Read, Write};
use std::path::Path;

const CHUNK: usize = 65536;

fn visit(
    parts: &[String; 3],
    gaps: [usize; 2],
    mut consume: impl FnMut(&[u8]) -> io::Result<()>,
) -> io::Result<()> {
    if gaps.iter().any(|&n| n > 512 * 1024 * 1024) {
        return Err(io::Error::other("fixture too large"));
    }
    let mut chunk = vec![b'w'; CHUNK];
    for row in chunk.chunks_mut(2048) {
        row[2044..].copy_from_slice(b"\r\n\r\n");
    }
    for (band, gap) in gaps.into_iter().enumerate() {
        consume(parts[band].as_bytes())?;
        for start in (0..gap).step_by(CHUNK) {
            let label = format!("page-{band}-{start:010} ");
            chunk[..label.len()].copy_from_slice(label.as_bytes());
            consume(&chunk[..(gap - start).min(CHUNK)])?;
        }
    }
    consume(parts[2].as_bytes())
}

pub(super) fn create(path: &Path, parts: &[String; 3], gaps: [usize; 2]) -> io::Result<()> {
    let mut file = File::create(path)?;
    visit(parts, gaps, |bytes| file.write_all(bytes))
}

pub(super) fn check(path: &Path, parts: &[String; 3], gaps: [usize; 2]) -> io::Result<Value> {
    let mut file = File::open(path)?;
    let length = file.metadata()?.len() as usize;
    let mut actual = vec![0; CHUNK];
    let mut at = 0;
    let mut mismatch = None;
    visit(parts, gaps, |bytes| {
        for expected in bytes.chunks(CHUNK) {
            let size = expected.len().min(length.saturating_sub(at));
            let read = &mut actual[..size];
            file.read_exact(read)?;
            if mismatch.is_none() && read != expected {
                let offset = read
                    .iter()
                    .zip(expected)
                    .position(|(a, b)| a != b)
                    .unwrap_or(size);
                mismatch = Some(at + offset);
            }
            at += expected.len();
        }
        Ok(())
    })?;
    if mismatch.is_none() && at != length {
        mismatch = Some(at.min(length));
    }
    Ok(json!({"length":length,"firstDifference":mismatch}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Seek, SeekFrom};
    #[test]
    fn reports_changes_between_samples_and_one_byte_length_differences() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Fixture.md");
        let parts = [
            "开头🌱".to_string(),
            "mid\r\n".repeat(18000),
            "尾".to_string(),
        ];
        let gaps = [CHUNK + 23, CHUNK * 2];
        let n = parts.iter().map(String::len).sum::<usize>() + gaps.iter().sum::<usize>();
        let first = || check(&path, &parts, gaps).unwrap()["firstDifference"].clone();
        create(&path, &parts, gaps).unwrap();
        assert!(first().is_null());
        let mut file = File::options().write(true).open(&path).unwrap();
        file.set_len(n as u64 + 1).unwrap();
        assert_eq!(first(), n);
        file.set_len(n as u64 - 1).unwrap();
        assert_eq!(first(), n - 1);
        for i in [n - CHUNK, parts[0].len() + CHUNK, parts[0].len(), 1] {
            file.seek(SeekFrom::Start(i as u64)).unwrap();
            file.write_all(&[0]).unwrap();
            assert_eq!(first(), i);
        }
        assert!(check(&path, &parts, [usize::MAX, 0]).is_err());
    }
}
