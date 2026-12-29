//! Finder stores these two fields as property lists on the replaced inode.
//! Only consult the locked destination. A new Save As must not inherit private
//! annotations, file provenance or other unrelated attributes from the source.
use rustix::fs::{XattrFlags, fgetxattr, fgetxattr_query, fsetxattr};
use rustix::io::Errno;
use std::{fs::File, io};

const TAGS: &str = "com.apple.metadata:_kMDItemUserTags";
const COMMENT: &str = "com.apple.metadata:kMDItemFinderComment";
const MAX_FIELD: usize = 1024 * 1024;

pub(super) fn preserve(target: &File, staged: &File) -> io::Result<()> {
    for name in [TAGS, COMMENT] {
        let size = match fgetxattr_query(target, name) {
            Ok(size) => size,
            Err(Errno::NOATTR | Errno::NOTSUP | Errno::OPNOTSUPP) => continue,
            Err(err) => return Err(err.into()),
        };
        if size > MAX_FIELD {
            return Err(io::Error::other("Finder 标签或备注过大，原文件没有被覆盖"));
        }
        let mut bytes = vec![0; size.max(1)];
        let count = fgetxattr(target, name, &mut bytes[..])?;
        if count != size {
            return Err(io::Error::other("保存时 Finder 标签或备注已更改，请重试"));
        }
        fsetxattr(staged, name, &bytes[..count], XattrFlags::empty())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{Document, LIMIT, PAGE, Patch};
    use std::{fs, path::Path};

    fn write(path: &Path, key: &str, data: &[u8]) {
        let f = File::options().write(true).open(path).unwrap();
        fsetxattr(&f, key, data, XattrFlags::empty()).unwrap();
    }
    fn read(path: &Path, key: &str) -> Option<Vec<u8>> {
        let f = File::open(path).unwrap();
        let size = match fgetxattr_query(&f, key) {
            Ok(size) => size,
            Err(Errno::NOATTR) => return None,
            Err(err) => panic!("{err}"),
        };
        let mut buf = vec![0; size.max(1)];
        assert_eq!(fgetxattr(&f, key, &mut buf[..]).unwrap(), size);
        buf.truncate(size);
        Some(buf)
    }

    // A binary plist for ["蓝色\n4", "论文"]. Keep colour codes, non-UTF8 bytes and NULs.
    const BLUE: &[u8] = b"bplist00\xa2\x01\x02d\x84\xdd\x82r\x00\n\x004b\x8b\xbae\x87\x08\x0b\x14\
        \0\0\0\0\0\0\x01\x01\0\0\0\0\0\0\0\x03\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\x19";
    fn annotated(path: &Path, text: &str, note: &[u8]) {
        fs::write(path, text).unwrap();
        write(path, TAGS, BLUE);
        write(path, COMMENT, note);
    }

    #[test]
    fn ordinary_save_and_save_as_keep_only_the_destinations_annotations() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("稿件.md");
        let copy = dir.path().join("副本.md");
        let old = dir.path().join("存档.md");
        let note = "备注".repeat(400);
        annotated(&path, "原稿", note.as_bytes());
        annotated(&old, "存档", b"archive");
        let mut doc = Document::open(&path).unwrap();
        doc.save("新稿\n".into()).unwrap();
        assert_eq!(read(&path, TAGS).as_deref(), Some(BLUE));
        assert_eq!(read(&path, COMMENT).as_deref(), Some(note.as_bytes()));
        assert_eq!(fs::read_to_string(&path).unwrap(), "新稿\n");
        for dest in [&copy, &old] {
            Document::save_as(Some(&doc), dest, "另存".into()).unwrap();
            assert_eq!(fs::read_to_string(dest).unwrap(), "另存");
        }
        assert_eq!(read(&copy, TAGS), None);
        assert_eq!(read(&copy, COMMENT), None);
        assert_eq!(read(&old, COMMENT).unwrap(), b"archive");
        assert_eq!(read(&old, TAGS).as_deref(), Some(BLUE));
    }

    #[test]
    fn paged_edits_and_save_as_leave_tags_on_their_own_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("原稿.md");
        let old = dir.path().join("已有.md");
        let copy = dir.path().join("新副本.md");
        let original = format!(
            "{}🌕\r\n{}",
            "a".repeat(PAGE as usize - 1),
            "中".repeat(LIMIT as usize / 3)
        );
        annotated(&path, &original, b"private\0note");
        annotated(&old, "原文", b"archive");
        let doc = Document::open(&path).unwrap();
        let block = doc.read_page(PAGE).unwrap().1.into_owned();
        let replacement = block.replacen('中', "编辑", 1);
        let patch = Patch {
            page: 1,
            original: block,
            text: replacement,
        };
        let staged = doc.stage_live(1, vec![patch]).unwrap();
        let (doc, _) = staged.prepare(1, vec![]).unwrap().commit().unwrap();
        assert_eq!(read(&path, TAGS).as_deref(), Some(BLUE));
        assert_eq!(read(&path, COMMENT).unwrap(), b"private\0note");
        for dest in [&copy, &old] {
            doc.save_pages(Some(dest), 1, vec![]).unwrap();
        }
        let expected = original.replacen('中', "编辑", 1);
        for dest in [&path, &copy, &old] {
            assert_eq!(fs::read_to_string(dest).unwrap(), expected);
        }
        assert_eq!(read(&copy, TAGS), None);
        assert_eq!(read(&copy, COMMENT), None);
        assert_eq!(read(&old, TAGS).as_deref(), Some(BLUE));
        assert_eq!(read(&old, COMMENT).unwrap(), b"archive");
    }

    #[test]
    fn a_new_finder_comment_during_a_pending_save_is_never_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("并发.md");
        let original = "x".repeat(LIMIT as usize + 7);
        annotated(&path, &original, b"old");
        let doc = Document::open(&path).unwrap();
        let patch = Patch {
            page: 0,
            original: original[..PAGE as usize].into(),
            text: "编辑".into(),
        };
        let prepared = doc
            .stage_live(0, vec![patch])
            .unwrap()
            .prepare(0, vec![])
            .unwrap();
        write(&path, COMMENT, b"external");
        assert!(prepared.commit().is_err());
        assert_eq!(read(&path, COMMENT).unwrap(), b"external");
        assert_eq!(fs::read_to_string(&path).unwrap(), original);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
