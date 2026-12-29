//! Slow local acceptance test. Actual disk I/O, no sparse files.
use rillmark_native::{
    document::{Document, PAGE, Patch},
    scan::{Find, find},
};
use std::{
    fs::File,
    io::{Read, Write},
    time::Instant,
};

#[test]
#[ignore = "writes two files of about 1 GiB each, then removes the temporary directory"]
fn full_gibibyte_find_change_save_verify() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("完整性测试.md");
    let mut file = File::create(&path).unwrap();
    const N: u64 = 16384;
    let unit = "中文 Rust 🧪\r\n".as_bytes();
    let mut bytes = unit.repeat(PAGE as usize / unit.len());
    bytes.resize(PAGE as usize, b' ');
    for _ in 0..N {
        file.write_all(&bytes).unwrap()
    }
    file.sync_all().unwrap();
    drop(file);
    let input = Document::open(&path).unwrap();
    assert_eq!(input.size(), 1 << 30);
    let pages = [0, N / 2, N - 1];
    let mut edits = Vec::new();
    for (id, page) in pages.into_iter().enumerate() {
        let (_, s) = input.read_page(page * PAGE).unwrap();
        let modified = match id {
            0 => format!("文稿开头\n{s}"),
            1 => s.replacen("中文", "更改后的段落", 1),
            _ => format!("{s}末尾定位测试"),
        };
        edits.push(Patch {
            page,
            original: s.into_owned(),
            text: modified,
        });
    }
    let start = Instant::now();
    let result = find(
        &input,
        Find {
            id: 1,
            page: 0,
            start: 0,
            reverse: false,
            patches: edits.clone(),
            query: "末尾定位测试".to_string(),
        },
    )
    .unwrap();
    assert_eq!(result["hit"]["page"], N - 1);
    let scan_time = start.elapsed();
    let start = Instant::now();
    let (saved, reply) = input.save_pages(None, N / 2, edits.clone()).unwrap();
    let save_time = start.elapsed();
    assert_eq!(reply["saved"], true);
    assert!(saved.size() > 1 << 30);
    let mut file = File::open(&path).unwrap();
    let mut buffer = Vec::new();
    for page in 0..N {
        let expected = edits
            .iter()
            .find(|e| e.page == page)
            .map_or(&bytes[..], |p| p.text.as_bytes());
        buffer.resize(expected.len(), 0);
        file.read_exact(&mut buffer).unwrap();
        assert!(
            buffer.as_slice() == expected,
            "page {page} did not match expected bytes"
        );
    }
    assert_eq!(file.read(&mut [0; 1]).unwrap(), 0);
    eprintln!(
        "1 GiB: full scan {scan_time:?}, save {save_time:?}, verified {} bytes",
        saved.size()
    );
}
