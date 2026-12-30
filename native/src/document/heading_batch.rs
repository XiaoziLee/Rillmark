//! Bounded scans of the current snapshot with original-byte edit checks.
use super::{Document, PAGE, Patch, ScanWindow};
use crate::headings::{Heading, Scanner};
use std::{collections::BTreeMap, io};

impl Document {
    pub fn headings(
        &self,
        first: u64,
        count: u64,
        scanner: &mut Scanner,
        patches: Vec<Patch>,
    ) -> io::Result<(Vec<Heading>, u64)> {
        let mut result = Vec::new();
        let mut title_bytes = 0;
        let next = self.each_piece(first, count, patches, |page, text, last| {
            let previous = result.len();
            scanner.feed(page, 0, text, last, &mut result);
            title_bytes += result[previous..]
                .iter()
                .map(|row| row.source.len())
                .sum::<usize>();
            result.len() < 2048 && title_bytes < 128 * 1024
        })?;
        Ok((result, next))
    }

    pub fn metrics(
        &self,
        first: u64,
        count: u64,
        mut metrics: crate::metrics::Metrics,
        lines_only: bool,
        patches: Vec<Patch>,
    ) -> io::Result<Vec<crate::metrics::Metrics>> {
        let mut rows = Vec::new();
        self.each_piece(first, count, patches, |page, text, _| {
            metrics.feed(page, text, lines_only);
            rows.push(metrics.clone());
            true
        })?;
        Ok(rows)
    }

    pub(super) fn each_piece(
        &self,
        first: u64,
        count: u64,
        patches: Vec<Patch>,
        mut visit: impl FnMut(u64, &str, bool) -> bool,
    ) -> io::Result<u64> {
        let total = self.size().div_ceil(PAGE);
        if !self.is_paged() || first >= total || !(1..=128).contains(&count) {
            return Err(io::Error::other("扫描范围无效"));
        }
        let end = (first + count).min(total);
        let mut edited = BTreeMap::new();
        for patch in patches {
            if !(first..end).contains(&patch.page) || edited.insert(patch.page, patch).is_some() {
                return Err(io::Error::other("修改范围无效"));
            }
        }
        let mut scan = ScanWindow::new(self)?;
        let mut next = first;
        for page in first..end {
            let raw = scan.page(page)?;
            let text = if let Some(patch) = edited.get(&page) {
                if patch.original.as_bytes() != raw {
                    return Err(io::Error::other("磁盘文件已更改，请重新打开文档"));
                }
                patch.text.as_str()
            } else {
                std::str::from_utf8(raw)
                    .map_err(|_| io::Error::other("文档中有无效的 UTF-8 文本"))?
            };
            next = page + 1;
            if !visit(page, text, next == total) {
                break;
            }
        }
        scan.verify()?;
        Ok(next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::LIMIT;

    #[test]
    fn scan_headings_checks_patches_and_bridges_boundaries() {
        let file = tempfile::NamedTempFile::new().unwrap();
        let first = format!("{}\n# 开", "a".repeat(PAGE as usize - 6));
        std::fs::write(file.path(), format!("{first}始\n")).unwrap();
        file.as_file().set_len(LIMIT + 1).unwrap();
        let doc = Document::open(file.path()).unwrap();
        let mut scanner = Scanner::default();
        let (rows, next) = doc.headings(0, 1, &mut scanner, vec![]).unwrap();
        assert!(rows.is_empty());
        let (rows, next) = doc.headings(next, 128, &mut scanner, vec![]).unwrap();
        assert_eq!(next, 33);
        assert_eq!(
            (&*rows[0].source, rows[0].page, rows[0].offset),
            ("开始", 0, PAGE as usize - 5)
        );
        let edit = Patch {
            page: 0,
            original: first,
            text: "## 新标题\n".into(),
        };
        let (rows, _) = doc
            .headings(0, 1, &mut Scanner::default(), vec![edit.clone()])
            .unwrap();
        assert_eq!(rows[0].source, "新标题");
        let bad = Patch {
            original: "不匹配".into(),
            ..edit.clone()
        };
        for patches in [vec![edit.clone(), edit], vec![bad]] {
            assert!(
                doc.headings(0, 1, &mut Scanner::default(), patches)
                    .is_err()
            );
        }
        assert!(doc.headings(0, 129, &mut scanner, vec![]).is_err());
    }
}
