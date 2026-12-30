//! Page numbers refer to nominal byte anchors. Actual ranges are half-open
//! and share exactly one boundary, including across CRLF or four-byte scalars.
use super::{Document, PAGE};
use std::{
    borrow::Cow,
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    ops::Range,
};

/// Nominal anchors may fall inside a scalar or a CRLF pair. For internal
/// anchors the buffer includes three bytes before and one at the anchor.
fn edge(bytes: &[u8], mut index: usize) -> usize {
    if index == 0 || index == bytes.len() {
        return index;
    }
    if bytes[index] == b'\n' && bytes[index - 1] == b'\r' {
        return index - 1;
    }
    let stop = index.saturating_sub(3);
    while index > stop && bytes[index] & 0xc0 == 0x80 {
        index -= 1;
    }
    index
}

/// Assuming no prior byte shift, does a replacement retain its canonical
/// start? A nominal anchor can be up to three bytes inside the first scalar,
/// or one byte into a CRLF. New CR/LF joins are checked by the writer.
pub(super) fn keeps_start(page: u64, start: u64, replacement: &str) -> bool {
    let Some(delta) = page.checked_mul(PAGE).and_then(|p| p.checked_sub(start)) else {
        return false;
    };
    delta <= 3
        && delta < replacement.len() as u64
        && edge(replacement.as_bytes(), delta as usize) == 0
}

pub(super) fn boundary(file: &mut File, position: u64, size: u64) -> io::Result<u64> {
    if position == 0 || position >= size {
        return Ok(position.min(size));
    }
    let start = position.saturating_sub(3);
    let mut buf = [0; 4];
    let index = (position - start) as usize;
    file.seek(SeekFrom::Start(start))?;
    file.read_exact(&mut buf[..=index])?;
    Ok(start + edge(&buf[..=index], index) as u64)
}

pub(super) fn page_range(file: &mut File, page: u64, size: u64) -> io::Result<Range<u64>> {
    let start = page
        .checked_mul(PAGE)
        .filter(|&start| start < size)
        .ok_or_else(|| io::Error::other("该页超出文件范围"))?;
    Ok(boundary(file, start, size)?..boundary(file, start.saturating_add(PAGE), size)?)
}

#[derive(Debug, serde::Serialize)]
pub struct WindowPage {
    pub page: u64,
    pub offset: u64,
    pub next: u64,
    pub text: String,
}

impl Document {
    pub fn window_range(&self, first: u64, count: u64) -> io::Result<Range<u64>> {
        if !self.is_paged() {
            return Err(io::Error::other("当前文档未分页"));
        }
        let pages = self.size.div_ceil(PAGE);
        if first >= pages || !(1..=16).contains(&count) {
            return Err(io::Error::other("读取窗口超出范围，请选择 1 到 16 页"));
        }
        Ok(first..(first + count).min(pages))
    }

    /// Read exactly the requested pages plus boundary lookaround in a single
    /// contiguous operation. Never alter the active page or normalize source.
    pub fn read_window(&self, first: u64, count: u64) -> io::Result<Vec<WindowPage>> {
        let pages = self.window_range(first, count)?;
        let base = (first * PAGE).saturating_sub(3);
        let end = pages
            .end
            .saturating_mul(PAGE)
            .saturating_add(1)
            .min(self.size);
        let mut source = self.source()?;
        let mut bytes = vec![0; (end - base) as usize];
        source.seek(SeekFrom::Start(base))?;
        source.read_exact(&mut bytes)?;
        let anchor = |page: u64| {
            let nominal = page.saturating_mul(PAGE).min(self.size);
            edge(&bytes, (nominal - base) as usize)
        };
        let mut start = anchor(first);
        let mut result = Vec::with_capacity((pages.end - first) as usize);
        for page in pages {
            let stop = anchor(page + 1);
            let text = std::str::from_utf8(&bytes[start..stop])
                .map_err(|_| io::Error::other("读取窗口内有无效的 UTF-8 文本"))?;
            result.push(WindowPage {
                page,
                offset: base + start as u64,
                next: base + stop as u64,
                text: text.to_owned(),
            });
            start = stop;
        }
        self.verify(&source)?;
        Ok(result)
    }

    pub fn is_paged(&self) -> bool {
        self.original.is_none()
    }

    /// A request uses page * PAGE, not the previous page's actual end.
    pub fn read_page(&self, requested: u64) -> io::Result<(u64, Cow<'_, str>)> {
        if let Some(text) = &self.original {
            return Ok((0, Cow::Borrowed(text)));
        }
        let mut source = self.source()?;
        let range = page_range(&mut source, requested / PAGE, self.size)?;
        let mut bytes = vec![0; (range.end - range.start) as usize];
        source.seek(SeekFrom::Start(range.start))?;
        source.read_exact(&mut bytes)?;
        self.verify(&source)?;
        let text =
            String::from_utf8(bytes).map_err(|_| io::Error::other("该页不是有效的 UTF-8 文本"))?;
        Ok((range.start, Cow::Owned(text)))
    }
}

#[derive(Default)]
struct ScanBuffer {
    data: Vec<u8>,
    base: u64,
}

impl ScanBuffer {
    /// Adjacent windows share the three bytes before a page anchor and
    /// the byte at it. Keep the descriptor streaming at its current offset.
    fn fill(&mut self, file: &mut (impl Read + Seek), range: Range<u64>) -> io::Result<()> {
        const SEAM: usize = 4;
        let len = self.data.len();
        let carry = if len >= SEAM && self.base + len as u64 == range.start + SEAM as u64 {
            self.data.copy_within(len - SEAM.., 0);
            SEAM
        } else {
            self.data.clear();
            file.seek(SeekFrom::Start(range.start))?;
            0
        };
        self.data.resize((range.end - range.start) as usize, 0);
        if let Err(error) = file.read_exact(&mut self.data[carry..]) {
            // Neither the partial bytes nor the descriptor position is
            // suitable for reusing the seam on a retry.
            self.data.clear();
            return Err(error);
        }
        self.base = range.start;
        Ok(())
    }
}

/// Reuse one descriptor and one bounded read window for a long scan. Keep
/// three leading bytes and one trailing byte to evaluate the exact same
/// boundaries as the interactive reader, even on a reverse scan.
pub(crate) struct ScanWindow<'a> {
    doc: &'a Document,
    file: File,
    buffer: ScanBuffer,
}
impl<'a> ScanWindow<'a> {
    pub(crate) fn new(doc: &'a Document) -> io::Result<Self> {
        Ok(Self {
            doc,
            file: doc.source()?,
            buffer: ScanBuffer::default(),
        })
    }
    pub(crate) fn verify(&self) -> io::Result<()> {
        self.doc.verify(&self.file)
    }
    pub(crate) fn page(&mut self, id: u64) -> io::Result<&[u8]> {
        const BATCH: u64 = 16 * PAGE;
        let at = id
            .checked_mul(PAGE)
            .filter(|&i| i < self.doc.size)
            .ok_or_else(|| io::Error::other("文件页超出范围"))?;
        let end = (at + PAGE).min(self.doc.size);
        let block = at / BATCH * BATCH;
        let base = block.saturating_sub(3);
        if self.buffer.data.is_empty() || self.buffer.base != base {
            self.verify()?;
            let limit = (block + BATCH + 1).min(self.doc.size);
            self.buffer.fill(&mut self.file, base..limit)?;
        }
        let bytes = &self.buffer.data;
        let index = |anchor: u64| edge(bytes, (anchor - base) as usize);
        Ok(&bytes[index(at)..index(end)])
    }
}
#[cfg(test)]
mod scan_tests {
    use super::*;

    #[derive(Default)]
    struct Trace {
        file: io::Cursor<Vec<u8>>,
        seeks: usize,
        read: usize,
    }
    impl Read for Trace {
        fn read(&mut self, bytes: &mut [u8]) -> io::Result<usize> {
            let count = self.file.read(bytes)?;
            self.read += count;
            Ok(count)
        }
    }
    impl Seek for Trace {
        fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
            self.seeks += 1;
            self.file.seek(pos)
        }
    }

    #[test]
    fn consecutive_windows_read_each_byte_once_and_realign_on_jumps() {
        let mut input = Trace::default();
        input.file.get_mut().extend(0..=80);
        let mut buffer = ScanBuffer::default();
        for block in (0u64..=80).step_by(16) {
            let range = block.saturating_sub(3)..(block + 17).min(81);
            buffer.fill(&mut input, range.clone()).unwrap();
            assert_eq!(
                buffer.data,
                &input.file.get_ref()[range.start as usize..range.end as usize]
            );
        }
        assert_eq!((input.seeks, input.read), (1, 81));
        for range in [13..33, 61..81, 29..49] {
            buffer.fill(&mut input, range.clone()).unwrap();
            assert_eq!(
                buffer.data,
                &input.file.get_ref()[range.start as usize..range.end as usize]
            );
        }
        assert_eq!((input.seeks, input.read), (4, 141));
    }

    #[test]
    fn failed_refill_never_reuses_a_partial_window() {
        let mut input = Trace::default();
        input.file.get_mut().extend(0..25);
        let mut buffer = ScanBuffer::default();
        buffer.fill(&mut input, 0..17).unwrap();
        assert_eq!(
            buffer.fill(&mut input, 13..33).unwrap_err().kind(),
            io::ErrorKind::UnexpectedEof
        );
        assert!(buffer.data.is_empty());
        input.file.get_mut().extend(25..49);
        buffer.fill(&mut input, 13..33).unwrap();
        buffer.fill(&mut input, 29..49).unwrap();
        assert_eq!(buffer.data, &input.file.get_ref()[29..49]);
        assert_eq!(input.seeks, 2);
    }

    #[test]
    fn bounded_windows_preserve_real_byte_ranges_and_original_text() {
        let f = tempfile::NamedTempFile::new().unwrap();
        let mut bytes = vec![b'a'; super::super::LIMIT as usize + 2];
        bytes[..3].copy_from_slice("\u{feff}".as_bytes());
        for (page, before, token) in [
            (1, 1, "\r\n"),
            (15, 1, "字"),
            (16, 2, "🧪"),
            (17, 3, "🎶"),
            (32, 1, "\r\n"),
        ] {
            let start = page * PAGE as usize - before;
            bytes[start..start + token.len()].copy_from_slice(token.as_bytes());
        }
        std::fs::write(f.path(), &bytes).unwrap();
        let doc = Document::open(f.path()).unwrap();
        for (first, count) in [(0, 16), (1, 16), (14, 4), (16, 1), (17, 16), (32, 16)] {
            let rows = doc.read_window(first, count).unwrap();
            assert_eq!(rows.len() as u64, count.min(33 - first));
            let mut next = rows[0].offset;
            for (row, page) in rows.iter().zip(first..) {
                assert_eq!((row.page, row.offset), (page, next));
                assert_eq!(row.next, row.offset + row.text.len() as u64);
                assert_eq!(
                    row.text.as_bytes(),
                    &bytes[row.offset as usize..row.next as usize]
                );
                let (actual, text) = doc.read_page(page * PAGE).unwrap();
                assert_eq!(row.offset, actual);
                assert_eq!(row.text, text);
                next = row.next;
            }
        }
    }

    #[test]
    fn no_partial_window_on_invalid_input_bad_text_or_file_change() {
        let f = tempfile::NamedTempFile::new().unwrap();
        assert!(Document::open(f.path()).unwrap().read_window(0, 1).is_err());
        let mut bytes = vec![b'x'; super::super::LIMIT as usize + 1];
        bytes[PAGE as usize + 100] = 0xff;
        std::fs::write(f.path(), &bytes).unwrap();
        let doc = Document::open(f.path()).unwrap();
        for (first, count) in [
            (0, 0),
            (1, 17),
            (0, u64::MAX),
            (u64::MAX, 1),
            (33, 1),
            (0, 2),
        ] {
            assert!(doc.read_window(first, count).is_err());
        }
        assert!(doc.read_window(0, 1).is_ok());
        f.as_file().set_len(0).unwrap();
        assert!(doc.read_window(0, 1).is_err());
    }

    #[test]
    fn windows_agree_with_interactive_pages_in_both_directions() {
        let f = tempfile::NamedTempFile::new().unwrap();
        let mut bytes = vec![b' '; super::super::LIMIT as usize + 77];
        for (i, token) in [
            (1, "\r\n"),
            (15, "汉"),
            (16, "🧪"),
            (17, "\r\n"),
            (32, "💡"),
        ] {
            let start = i * PAGE as usize - 1;
            bytes[start..start + token.len()].copy_from_slice(token.as_bytes());
        }
        std::fs::write(f.path(), bytes).unwrap();
        let doc = Document::open(f.path()).unwrap();
        let mut scan = ScanWindow::new(&doc).unwrap();
        for page in (0..33).chain((0..33).rev()) {
            assert_eq!(
                scan.page(page).unwrap(),
                doc.read_page(page * PAGE).unwrap().1.as_bytes()
            );
        }
    }
}
