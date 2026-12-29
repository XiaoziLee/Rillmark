//! Run with cargo run --locked --release --example first_read.
//! Measures hot-cache file I/O and UTF-8 validation, never UI latency.
use rillmark_native::document::Document;
use std::{
    hint::black_box,
    io::{self, Write},
    path::Path,
    time::{Duration, Instant},
};

const MIB: usize = 1 << 20;
const SAMPLES: usize = 100;

fn chunk(multiline: bool) -> Vec<u8> {
    let line = if multiline {
        "## 首段读取基准 🌲 **Rillmark** 12345 | 一二三 | example\n"
    } else {
        "## 首段读取基准 🌲 **Rillmark** 12345 | 一二三 | example "
    };
    let mut content = line.repeat(MIB / line.len()).into_bytes();
    content.resize(MIB, b' ');
    content
}

fn measure(path: &Path) -> io::Result<(Duration, usize)> {
    let start = Instant::now();
    let doc = Document::open(black_box(path))?;
    let (_, page) = doc.read_page(0)?;
    let size = black_box(page.as_ref()).len();
    Ok((start.elapsed(), size))
}

fn percentile(sorted: &[Duration], p: usize) -> Duration {
    sorted[(p * sorted.len()).div_ceil(100) - 1]
}

fn main() -> io::Result<()> {
    println!("MiB,layout,bytes_returned,samples,p50_us,p95_us");
    for mib in [1, 100, 1024] {
        for multiline in [true, false] {
            let mut file = tempfile::NamedTempFile::new()?;
            let buf = chunk(multiline);
            for _ in 0..mib {
                file.write_all(&buf)?;
            }
            file.as_file().sync_all()?;
            assert_eq!(file.as_file().metadata()?.len(), (mib * MIB) as u64);
            let (_, bytes) = measure(file.path())?;
            assert!(if mib == 1 {
                bytes == MIB
            } else {
                (65533..=65536).contains(&bytes)
            });
            let mut times = Vec::with_capacity(SAMPLES);
            for _ in 0..SAMPLES {
                let (time, size) = measure(file.path())?;
                assert_eq!(size, bytes);
                times.push(time);
            }
            times.sort_unstable();
            let us = |p| percentile(&times, p).as_secs_f64() * 1e6;
            let layout = if multiline { "short-lines" } else { "one-line" };
            println!(
                "{mib},{layout},{bytes},{SAMPLES},{:.2},{:.2}",
                us(50),
                us(95)
            );
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_binary_megabyte_samples_and_nearest_rank() {
        for multiline in [false, true] {
            let buf = chunk(multiline);
            assert_eq!(buf.len(), MIB);
            let text = str::from_utf8(&buf).unwrap();
            assert_eq!(text.contains('\n'), multiline);
        }
        let times: Vec<_> = (1..=100).map(Duration::from_micros).collect();
        assert_eq!(percentile(&times, 95), Duration::from_micros(95));
    }
}
