//! Keep the 4 MiB boundary fixture and append 96 distinct 1 MiB blocks.
//! Do not allocate another full-size string for each expected revision.
use std::{
    fs::File,
    io::{Read, Write},
    path::Path,
};

const MIB: usize = 1 << 20;
const INPUT: &str = "/inputs/large-edit.block";

pub struct Document<'a> {
    path: &'a str,
    block: Option<Vec<u8>>,
}

impl<'a> Document<'a> {
    pub fn new(path: &'a str, original: &str) -> Self {
        let block = Path::new(INPUT).is_file().then(|| {
            assert_eq!(path, "/home/probe/edge.md");
            assert!(Path::new("/inputs/emoji.md").is_file());
            assert_eq!(original.len(), 4 * MIB);
            let bytes = std::fs::read(INPUT).unwrap();
            assert_eq!(bytes.len(), MIB);
            assert!(bytes.starts_with(b"\r\nblock 0000\r\n"));
            bytes
        });
        let doc = Self { path, block };
        let mut out = File::create_new(path).unwrap();
        doc.chunks(original, |_, bytes| out.write_all(bytes).unwrap());
        drop(out);
        doc
    }

    pub fn large(&self) -> bool {
        self.block.is_some()
    }

    fn chunks(&self, head: &str, mut visit: impl FnMut(usize, &[u8])) {
        visit(0, head.as_bytes());
        if let Some(mut block) = self.block.clone() {
            for index in 4..100 {
                block[8..12].copy_from_slice(format!("{index:04}").as_bytes());
                visit(head.len() + (index - 4) * MIB, &block);
            }
        }
    }

    pub fn verify(&self, head: &str) -> usize {
        let mut file = File::open(self.path).unwrap();
        let size = head.len() + if self.large() { 96 * MIB } else { 0 };
        assert_eq!(file.metadata().unwrap().len(), size as u64);
        let mut buffer = vec![0; head.len().max(MIB)];
        self.chunks(head, |offset, bytes| {
            let slice = &mut buffer[..bytes.len()];
            file.read_exact(slice).unwrap();
            if slice != bytes {
                let i = slice.iter().zip(bytes).position(|(a, b)| a != b).unwrap();
                panic!("saved bytes differ at offset {}", offset + i);
            }
        });
        assert_eq!(file.read(&mut [0]).unwrap(), 0);
        size
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tail_offsets_follow_the_edited_prefix_not_the_original_page_boundary() {
        let mut seed = vec![b'x'; MIB];
        seed[..14].copy_from_slice(b"\r\nblock 0000\r\n");
        let document = Document {
            path: "",
            block: Some(seed),
        };
        for removed in [0, 15, 14] {
            let head = "x".repeat(4 * MIB - removed);
            let mut next = 0;
            let mut index = 4;
            document.chunks(&head, |offset, block| {
                assert_eq!(offset, next);
                if offset != 0 {
                    assert_eq!(block.len(), MIB);
                    assert_eq!(&block[..14], format!("\r\nblock {index:04}\r\n").as_bytes());
                    index += 1;
                }
                next += block.len();
            });
            assert_eq!(index, 100);
            assert_eq!(next, 100 * MIB - removed);
        }
    }
}
