//! Construct a replacement beside its destination, check the next view,
//! then revalidate both paths immediately before committing the rename.
use super::{
    Document, PAGE, Patch, Stamp,
    pages::{boundary, keeps_start, page_range},
    regular, replace, save_lock,
};
use serde_json::Value;
use std::{
    fs::{self, File},
    io::{self, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;
mod export;
mod history;
mod remap;
pub use export::{ExportFile, ExportFormat};

struct Destination {
    path: PathBuf,
    // Keep the verified file locked for the lifetime of a replacement.
    existing: Option<(File, Stamp)>,
}

impl Destination {
    fn choose(source: &Document, destination: Option<&Path>, input: &File) -> io::Result<Self> {
        let path = if let Some(dest) = destination {
            let parent = dest
                .parent()
                .ok_or_else(|| io::Error::other("保存位置无效"))?
                .canonicalize()?;
            parent.join(
                dest.file_name()
                    .ok_or_else(|| io::Error::other("文件名无效"))?,
            )
        } else {
            source.path.clone()
        };
        let existing = match fs::symlink_metadata(&path) {
            Ok(meta) => {
                if !meta.is_file() || meta.permissions().readonly() {
                    return Err(io::Error::other("保存目标必须是可写的普通文件"));
                }
                let stamp = Stamp::with_meta(&path, &meta)?;
                let handle = if path == source.path {
                    input.try_clone()?
                } else {
                    save_lock::open(&path)?
                };
                if Stamp::of_file(&handle)? != stamp {
                    return Err(io::Error::other("保存目标已更改，未写入文件"));
                }
                Some((handle, stamp))
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound && path != source.path => None,
            Err(e) => return Err(e),
        };
        Ok(Self { path, existing })
    }

    fn verify(&self) -> io::Result<()> {
        if let Some((file, stamp)) = &self.existing
            && (*stamp != Stamp::at_path(&self.path)? || *stamp != Stamp::of_file(file)?)
        {
            return Err(io::Error::other("保存目标已更改，原文没有被覆盖"));
        }
        Ok(())
    }

    fn commit(&mut self, temp: NamedTempFile, input: File) -> io::Result<File> {
        self.verify()?;
        if let Some((target, stamp)) = self.existing.take() {
            replace::commit(temp, &self.path, &stamp, (target, input))
        } else {
            temp.persist_noclobber(&self.path).map_err(|e| e.error)
        }
    }
}

struct Staged {
    stable_pages: bool,
    layout: remap::Layout,
    anchor: u64,
    input: File,
    destination: Destination,
    temp: NamedTempFile,
    next: Document,
    reply: Value,
}

impl Staged {
    fn verify_temp(&self) -> io::Result<()> {
        if self.next.stamp.as_ref() != Some(&Stamp::at_path(self.temp.path())?)
            || self.next.stamp.as_ref() != Some(&Stamp::of_file(self.temp.as_file())?)
        {
            return Err(io::Error::other("保存临时文件已更改，未替换原件"));
        }
        Ok(())
    }
    fn commit(mut self, source: &Document) -> io::Result<(Document, Value)> {
        self.verify_temp()?;
        source.verify(&self.input)?;
        let written = self.destination.commit(self.temp, self.input)?;
        self.next.directory_warning = super::sync_parent(&self.next.path).is_err();
        self.next.report_directory_warning(&mut self.reply);
        // Keep the staged identity across the rename, even when a
        // compatibility layer loses the volume number on an open handle.
        self.next.stamp = self
            .next
            .stamp
            .as_ref()
            .and_then(|before| before.moved(&written, &self.next.path));
        Ok((self.next, self.reply))
    }
}

/// Keep both the original descriptor and the staged replacement until the
/// renderer supplies its final delta. Dropping this value cancels the save.
pub struct LiveSave {
    source: Document,
    file: Staged,
    history: Vec<Vec<remap::EditedPage>>,
    redo: Vec<Vec<remap::EditedPage>>,
}

pub struct PreparedSave {
    live: LiveSave,
    view: remap::Projection,
    checkpoint: Option<Vec<remap::EditedPage>>,
}

impl LiveSave {
    pub fn prepare(mut self, focus: u64, changes: Vec<Patch>) -> io::Result<PreparedSave> {
        let file = &mut self.file;
        self.source.verify(&file.input)?;
        file.verify_temp()?;
        if !file.next.is_paged() && !changes.is_empty() {
            return Err(io::Error::other(
                "文稿大小跨越分页阈值，原件未修改，请重新保存",
            ));
        }
        let view = file.layout.project(
            &mut file.input,
            self.source.size,
            file.temp.as_file_mut(),
            file.next.size,
            changes,
            file.next.is_paged().then_some(focus),
        )?;
        if let Some(point) = view.positions.iter().find(|point| point.from == focus)
            && file.reply["page"].as_u64() != Some(point.page)
        {
            let mut staged = file.next.clone();
            staged.path = file.temp.path().into();
            file.reply = staged.opened(point.page * PAGE)?;
            file.reply["saved"] = true.into();
            file.reply["name"] = file.next.name().into();
        }
        Ok(PreparedSave {
            live: self,
            view,
            checkpoint: None,
        })
    }
}

impl PreparedSave {
    /// Translate the last explicit save gesture on the very same staged
    /// layout as the draft. Only the draft represents the current editor.
    /// A checkpoint authorizes no writes and cannot replace the draft.
    pub fn with_checkpoint(mut self, changes: Option<Vec<Patch>>) -> io::Result<Self> {
        let Some(changes) = changes else {
            return Ok(self);
        };
        let file = &mut self.live.file;
        if !file.next.is_paged() {
            return Err(io::Error::other("连续保存时文稿已不再分页，请重新保存"));
        }
        let requested = file.layout.project(
            &mut file.input,
            self.live.source.size,
            file.temp.as_file_mut(),
            file.next.size,
            changes,
            None,
        )?;
        self.checkpoint = Some(requested.patches);
        Ok(self)
    }

    /// Preserve changes made after the save started, separately from the
    /// immutable contents that will become the new disk generation.
    pub fn draft(&self) -> Option<(&Document, u64, Vec<Patch>)> {
        (!self.view.patches.is_empty()).then(|| {
            (
                &self.live.file.next,
                self.live.file.reply["page"].as_u64().unwrap_or(0),
                self.view
                    .patches
                    .iter()
                    .map(|part| part.patch.clone())
                    .collect(),
            )
        })
    }

    pub fn commit(self) -> io::Result<(Document, Value)> {
        let mut file = self.live.file;
        file.reply["live"] = serde_json::to_value(&self.view)?;
        if let Some(checkpoint) = self.checkpoint {
            file.reply["live"]["checkpoint"] = serde_json::to_value(checkpoint)?;
        }
        // Only the exact, committed snapshot can authorize reuse of
        // its already verified pages in the editor's in-memory history.
        if file.stable_pages {
            file.reply["live"]["stablePages"] = true.into();
        }
        if !self.live.history.is_empty() {
            file.reply["live"]["history"] = serde_json::to_value(self.live.history)?;
        }
        if self.view.patches.is_empty() && !self.live.redo.is_empty() {
            file.reply["live"]["redo"] = serde_json::to_value(self.live.redo)?;
        }
        file.commit(&self.live.source)
    }
}

// Original page boundaries never split a CRLF. A CR and LF meeting at
// a new seam are two line breaks, including after deleting whole pages.
struct PageWriter<'a> {
    dst: &'a mut File,
    cancelled: &'a dyn Fn() -> bool,
    layout: remap::Layout,
    ends_cr: bool,
    original_anchor: u64,
    anchor: u64,
}

impl PageWriter<'_> {
    const CHUNK: usize = 1024 * 1024;

    fn check(&self) -> io::Result<()> {
        if (self.cancelled)() {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "已取消保存"));
        }
        Ok(())
    }

    fn separate(&mut self, at: u64, first: u8) -> io::Result<()> {
        if self.ends_cr && first == b'\n' {
            self.dst.write_all(b"\r")?;
            self.layout.separate(at);
            if at < self.original_anchor {
                self.anchor = self
                    .anchor
                    .checked_add(1)
                    .ok_or_else(|| io::Error::other("文件过大"))?;
            }
        }
        Ok(())
    }

    fn transfer(&mut self, src: &mut File, start: u64, end: u64) -> io::Result<()> {
        if end <= start {
            return Ok(());
        }
        // Inspect just the seam bytes; stream the rest without decoding.
        let mut edge = [0];
        if self.ends_cr {
            src.seek(SeekFrom::Start(start))?;
            src.read_exact(&mut edge)?;
            self.separate(start, edge[0])?;
        }
        src.seek(SeekFrom::Start(end - 1))?;
        src.read_exact(&mut edge)?;
        self.ends_cr = edge[0] == b'\r';
        src.seek(SeekFrom::Start(start))?;
        let mut left = end - start;
        while left != 0 {
            self.check()?;
            let count = left.min(Self::CHUNK as u64);
            let copied = io::copy(&mut src.take(count), self.dst)?;
            if copied != count {
                return Err(io::Error::other("原文读取不完整，未写入文件"));
            }
            left -= copied;
        }
        Ok(())
    }

    fn replace(&mut self, at: u64, old_len: u64, bytes: &[u8]) -> io::Result<()> {
        if let Some(&first) = bytes.first() {
            self.separate(at, first)?;
            for chunk in bytes.chunks(Self::CHUNK) {
                self.check()?;
                self.dst.write_all(chunk)?;
            }
            self.ends_cr = bytes.ends_with(b"\r");
        }
        if at < self.original_anchor {
            self.anchor = (self.anchor - old_len)
                .checked_add(bytes.len() as u64)
                .ok_or_else(|| io::Error::other("文件过大"))?;
        }
        self.layout.replace(at, old_len, bytes.len());
        Ok(())
    }
}

impl Document {
    /// Deliberately restricted to in-place saves. Save As and recovered
    /// copies must continue through the explicit destination picker.
    pub fn stage_live(&self, page: u64, patches: Vec<Patch>) -> io::Result<LiveSave> {
        self.stage_live_until(page, patches, || false)
    }
    pub fn stage_live_until(
        &self,
        page: u64,
        patches: Vec<Patch>,
        cancelled: impl Fn() -> bool,
    ) -> io::Result<LiveSave> {
        Ok(LiveSave {
            source: self.clone(),
            history: Vec::new(),
            redo: Vec::new(),
            file: self.stage_until(None, page, patches, &cancelled)?,
        })
    }
    /// Recovery must always materialize a new file. A destination created
    /// after the dialog is also protected by Staged::commit's noclobber path.
    pub fn save_recovered_pages(
        &self,
        destination: &Path,
        page: u64,
        patches: Vec<Patch>,
    ) -> io::Result<(Document, Value)> {
        let existing = || io::Error::other("恢复副本需要另存为新文件，请选择未使用的文件名");
        if destination.try_exists()? {
            return Err(existing());
        }
        let staged = self.stage(Some(destination), page, patches)?;
        if staged.destination.existing.is_some() {
            return Err(existing());
        }
        staged.commit(self)
    }

    pub fn save_pages(
        &self,
        destination: Option<&Path>,
        page: u64,
        patches: Vec<Patch>,
    ) -> io::Result<(Document, Value)> {
        self.stage(destination, page, patches)?.commit(self)
    }

    fn stage(
        &self,
        destination: Option<&Path>,
        page: u64,
        patches: Vec<Patch>,
    ) -> io::Result<Staged> {
        let mut staged = self.stage_until(destination, page, patches, &|| false)?;
        // A blocking Save As has no post-snapshot edits. The old page
        // origin is already in the staged reply. Translate its byte offset
        // using the same logical text as a live save, without another read.
        let reply = &mut staged.reply;
        if staged.next.is_paged()
            && let Some(start) = reply["offset"].as_u64()
            && let Some(offset) = staged.anchor.checked_sub(start)
            && let Ok(relative) = usize::try_from(offset)
            && let Some(prefix) = reply["text"].as_str().and_then(|s| s.get(..relative))
            && let Some(target) = reply["page"].as_u64()
        {
            reply["savedAnchor"] = serde_json::to_value(remap::Position {
                from: page,
                page: target,
                offset: remap::units(prefix, target == 0),
            })?;
        }
        Ok(staged)
    }

    fn stage_until(
        &self,
        destination: Option<&Path>,
        page: u64,
        mut patches: Vec<Patch>,
        cancelled: &dyn Fn() -> bool,
    ) -> io::Result<Staged> {
        if !self.is_paged() {
            return Err(io::Error::other("只支持分段文档保存"));
        }
        patches.sort_unstable_by_key(|p| p.page);
        if patches.windows(2).any(|pair| pair[0].page == pair[1].page) {
            return Err(io::Error::other("存在重复的修改页，无法保存"));
        }
        regular(&self.path)?;
        let mut input = save_lock::open(&self.path)?;
        self.verify(&input)?;
        let anchor = page_range(&mut input, page, self.size)?.start;
        let destination = Destination::choose(self, destination, &input)?;
        let mut temp = replace::stage(destination.path.parent().unwrap())?;
        let mut output = PageWriter {
            dst: temp.as_file_mut(),
            cancelled,
            layout: remap::Layout::default(),
            original_anchor: anchor,
            anchor,
            ends_cr: false,
        };
        let mut cursor = 0;
        let mut stable_pages = !patches.is_empty();
        let mut buf = Vec::new();
        for patch in patches {
            output.check()?;
            let range = page_range(&mut input, patch.page, self.size)?;
            let len = (range.end - range.start) as usize;
            buf.resize(len, 0);
            input.seek(SeekFrom::Start(range.start))?;
            input.read_exact(&mut buf)?;
            if buf != patch.original.as_bytes() {
                return Err(io::Error::other(format!(
                    "第 {} 页原文发生变化，未覆盖文件",
                    patch.page + 1
                )));
            }
            stable_pages &=
                len == patch.text.len() && keeps_start(patch.page, range.start, &patch.text);
            output.transfer(&mut input, cursor, range.start)?;
            output.replace(range.start, len as u64, patch.text.as_bytes())?;
            cursor = range.end;
        }
        output.transfer(&mut input, cursor, self.size)?;
        output.check()?;
        let anchor = output.anchor;
        let layout = output.layout;
        // Preserve current permissions on replacement. A new copy inherits
        // the source's file mode, except a read-only original stays read-only
        // while a new copy can be written by its creator.
        let mode = match &destination.existing {
            Some((target, _)) => {
                #[cfg(target_os = "macos")]
                super::finder_metadata::preserve(target, temp.as_file())?;
                target.metadata()?.permissions()
            }
            None => input.metadata()?.permissions(),
        };
        if !mode.readonly() {
            temp.as_file().set_permissions(mode)?;
        }
        temp.as_file().sync_all()?;

        // Validate the resulting page before changing the user's file, even
        // when edits shrink it below the normal-document threshold.
        let mut next = Self::open(temp.path())?;
        let mut nominal = 0;
        if next.is_paged() {
            let at = anchor.min(next.size - 1);
            nominal = at / PAGE * PAGE;
            if let Some(after) = nominal.checked_add(PAGE)
                && after < next.size
                && boundary(temp.as_file_mut(), after, next.size)? <= at
            {
                nominal = after;
            }
        }
        let mut reply = next.opened(nominal)?;
        next.path = destination.path.clone();
        reply["name"] = next.name().into();
        reply["saved"] = true.into();
        // Equal lengths alone do not exclude an inserted CR at a newly
        // adjacent CR/LF. With every patch length unchanged, such a join
        // necessarily increases the final size.
        Ok(Staged {
            stable_pages: stable_pages && next.size == self.size && next.is_paged(),
            layout,
            anchor,
            input,
            destination,
            temp,
            next,
            reply,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::LIMIT;
    use tempfile::TempDir;

    fn source() -> (TempDir, Document, String) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("原文.md");
        let mut text = String::from("\u{feff}");
        text.push_str(&"a".repeat(PAGE as usize - 4));
        text.push_str("\r\n");
        text.push_str(&"🌕甲".repeat(310000));
        fs::write(&path, &text).unwrap();
        let doc = Document::open(&path).unwrap();
        (dir, doc, text)
    }
    #[test]
    fn only_verified_unchanged_boundaries_authorize_snapshot_history() {
        let (dir, doc, original) = source();
        let first = doc.read_page(PAGE).unwrap().1.into_owned();
        assert!(first.starts_with("\r\n"));
        let same = first.replacen('甲', "乙", 1);
        let live = doc.stage_live(1, vec![patch(&doc, 1, &same)]).unwrap();
        let (doc, reply) = live.prepare(1, vec![]).unwrap().commit().unwrap();
        assert_eq!(reply["live"]["stablePages"], true);
        assert_eq!(
            fs::read_to_string(&doc.path).unwrap(),
            original.replacen('甲', "乙", 1)
        );
        // Same length but converting the crossing CRLF to plain bytes
        // moves the canonical start forward by one.
        let changed = same.replacen("\r\n", "ab", 1);
        let unstable = doc.stage_live(1, vec![patch(&doc, 1, &changed)]).unwrap();
        assert!(!unstable.file.stable_pages);
        drop(unstable);
        let mut bytes = vec![b'x'; 35 * PAGE as usize];
        let edge = PAGE as usize - 2;
        bytes[edge..edge + 4].copy_from_slice("🌿".as_bytes());
        bytes[2 * PAGE as usize - 1] = b'\r';
        let path = dir.path().join("边界.md");
        fs::write(&path, &bytes).unwrap();
        let doc = Document::open(&path).unwrap();
        let p1 = doc.read_page(PAGE).unwrap().1.into_owned();
        let p2 = doc.read_page(PAGE * 2).unwrap().1.into_owned();
        for (page, text, stable) in [
            (1, p1.replacen('🌿', "🌕", 1), true),
            (1, p1.replacen('🌿', "abcd", 1), false),
            (2, p2.replacen('x', "\n", 1), false),
            (2, p2.replacen('x', "yy", 1), false),
        ] {
            let save = doc
                .stage_live(page, vec![patch(&doc, page, &text)])
                .unwrap();
            assert_eq!(save.file.stable_pages, stable);
        }
        // Net-zero size changes can still shift an interior page.
        let save = doc
            .stage_live(
                1,
                vec![patch(&doc, 1, &format!("{p1}a")), patch(&doc, 2, &p2[1..])],
            )
            .unwrap();
        assert_eq!(save.file.next.size, doc.size);
        assert!(!save.file.stable_pages);
        assert_eq!(fs::read(path).unwrap(), bytes);
    }

    #[test]
    fn pending_save_permits_fresh_readers_but_not_a_second_writer() {
        let (dir, doc, original) = source();
        let independent = Document::open(&doc.path).unwrap();
        let first = doc.stage_live(2, vec![patch(&doc, 2, "新稿🌿\n")]).unwrap();
        for page in [0, 17, 1, 30, 2] {
            let (at, part) = independent.read_page(page * PAGE).unwrap();
            assert!(original[at as usize..].starts_with(part.as_ref()));
        }
        assert!(independent.stage_live(17, vec![]).is_err());
        let prepared = first.prepare(17, vec![]).unwrap();
        assert_eq!(fs::read(&doc.path).unwrap(), original.as_bytes());
        assert!(independent.save_pages(None, 17, vec![]).is_err());
        drop(prepared);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        let other = independent
            .stage_live(1, vec![patch(&independent, 1, "另存")])
            .unwrap();
        other.prepare(1, vec![]).unwrap().commit().unwrap();
        assert!(doc.stage_live(0, vec![]).is_err());
        assert_ne!(fs::read(&doc.path).unwrap(), original.as_bytes());
    }

    #[test]
    fn cancellation_stops_an_unmodified_range_and_releases_the_lock() {
        let (tmp, doc, text) = source();
        let polls = std::cell::Cell::new(0);
        let result = doc.stage_live_until(0, vec![], || {
            polls.set(polls.get() + 1);
            polls.get() == 2
        });
        assert_eq!(result.err().unwrap().kind(), io::ErrorKind::Interrupted);
        assert_eq!(polls.get(), 2);
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), text);
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
        assert!(doc.stage_live(0, vec![]).is_ok());
    }
    #[test]
    fn live_save_keeps_late_focus_on_untouched_text_after_repagination() {
        for followup in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("移动选区.md");
            let tail = "最后一行🌕";
            let source = "a".repeat(40 * PAGE as usize) + tail;
            fs::write(&path, source).unwrap();
            let doc = Document::open(&path).unwrap();
            let extra = "\r\n甲🌕";
            let first = "a".repeat(2 * PAGE as usize);
            let penultimate = "a".repeat(PAGE as usize) + extra;
            let saved = doc
                .stage_live(
                    0,
                    vec![patch(&doc, 0, &first), patch(&doc, 39, &penultimate)],
                )
                .unwrap();
            // Move the caret from page 0 to 40 while the save runs. The
            // snapshot inserted a page and four normalized UTF-16 units.
            let edits = if followup {
                vec![Patch {
                    page: 0,
                    original: first.clone(),
                    text: first.clone() + "后",
                }]
            } else {
                vec![]
            };
            let ready = saved.prepare(40, edits).unwrap();
            assert_eq!(ready.draft().is_some(), followup);
            let (_, msg) = ready.commit().unwrap();
            assert_eq!(msg["page"], 41);
            assert_eq!(msg["text"], format!("{extra}{tail}"));
            let positions = msg["live"]["positions"].as_array().unwrap();
            assert!(
                positions
                    .iter()
                    .any(|p| p["from"] == 40 && p["page"] == 41 && p["offset"] == 4)
            );
            let patches = msg["live"]["patches"].as_array().unwrap();
            assert_eq!(!patches.is_empty(), followup);
            assert!(patches.iter().all(|p| p["page"] != 41));
            assert_eq!(
                fs::read_to_string(&path).unwrap(),
                "a".repeat(41 * PAGE as usize) + extra + tail
            );
        }
    }
    #[test]
    fn focus_tracks_delta_in_a_shared_page_and_does_not_duplicate_edits() {
        let (_dir, doc, _) = source();
        let first = "\u{feff}甲\r\n";
        let staged = doc.stage_live(2, vec![patch(&doc, 0, first)]).unwrap();
        let delta = Patch {
            page: 0,
            original: first.into(),
            text: "\u{feff}🌕\r\n甲".into(),
        };
        let ready = staged.prepare(1, vec![delta]).unwrap();
        let (_, msg) = ready.commit().unwrap();
        let points = msg["live"]["positions"].as_array().unwrap();
        assert_eq!(points.len(), 2);
        assert_eq!(points[1]["from"], 1);
        assert_eq!(points[1]["page"], 0);
        assert_eq!(points[1]["offset"], 4);
        assert_eq!(msg["live"]["patches"].as_array().unwrap().len(), 1);
    }
    #[test]
    fn staged_snapshot_and_followup_save_have_distinct_bytes() {
        let (_dir, doc, source) = source();
        let inserted = "a".repeat(90_000);
        let snap = vec![patch(&doc, 0, &inserted), patch(&doc, 3, "正文")];
        let mut expected = source.clone();
        let mut input = doc.source().unwrap();
        let tail = page_range(&mut input, 3, doc.size).unwrap();
        let front = page_range(&mut input, 0, doc.size).unwrap();
        // No need to pin the target to compute expected byte ranges.
        // Keeping an independent handle is covered in its own test below.
        drop(input);
        let file = doc.stage_live(3, snap).unwrap();
        let changes = vec![Patch {
            page: 3,
            original: "正文".into(),
            text: "正文\r\n键入🪐".into(),
        }];
        let ready = file.prepare(3, changes).unwrap();
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), source);
        let (_, page, changes) = ready.draft().unwrap();
        let (next, msg) = ready.commit().unwrap();
        expected.replace_range(tail.start as usize..tail.end as usize, "正文");
        expected.replace_range(front.start as usize..front.end as usize, &inserted);
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), expected);
        assert_eq!(msg["live"]["positions"][0]["from"], 3);
        assert_eq!(msg["page"], page);
        assert_eq!(
            msg["live"]["patches"].as_array().unwrap().len(),
            changes.len()
        );
        next.save_pages(None, page, changes).unwrap();
        assert_eq!(
            fs::read_to_string(&doc.path).unwrap(),
            expected.replace("正文", "正文\r\n键入🪐")
        );
    }
    #[test]
    fn reader_during_commit_keeps_old_bytes_and_allows_an_exact_retry() {
        let (dir, doc, source) = source();
        let mut reader = doc.source().unwrap();
        let range = page_range(&mut reader, 3, doc.size).unwrap();
        let changes = vec![patch(&doc, 3, "提交时快照🌕\r\n")];
        let mut expected = source.clone();
        expected.replace_range(range.start as usize..range.end as usize, &changes[0].text);
        let save = || {
            doc.stage_live(3, changes.clone())
                .unwrap()
                .prepare(3, vec![])
                .unwrap()
                .commit()
        };
        let attempt = save();
        let mut read = Vec::new();
        reader.rewind().unwrap();
        reader.read_to_end(&mut read).unwrap();
        assert_eq!(read, source.as_bytes());
        drop(reader);
        let (saved, _) = match attempt {
            Ok(saved) => saved,
            #[cfg(windows)]
            Err(e) if matches!(e.raw_os_error(), Some(5 | 32)) => {
                // Legacy rename APIs can reject an open destination. The
                // original and its version must remain valid for retry.
                assert_eq!(fs::read(&doc.path).unwrap(), source.as_bytes());
                assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
                assert!(doc.source().is_ok());
                save().unwrap()
            }
            Err(error) => panic!("unexpected commit error: {error}"),
        };
        assert_eq!(fs::read(&doc.path).unwrap(), expected.as_bytes());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        assert!(doc.source().is_err());
        let (offset, actual) = saved.read_page(3 * PAGE).unwrap();
        assert!(expected[offset as usize..].starts_with(actual.as_ref()));
        assert_eq!(saved.check_disk()(), crate::document::DiskState::Current);
    }

    #[test]
    fn drop_bad_delta_and_late_replacement_never_commit() {
        let (dir, doc, content) = source();
        let stage = || doc.stage_live(0, vec![patch(&doc, 1, "first")]).unwrap();
        drop(stage());
        assert!(stage().prepare(1, vec![patch(&doc, 1, "wrong")]).is_err());
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), content);
        let ready = stage().prepare(1, vec![]).unwrap();
        let other = dir.path().join("old");
        fs::rename(&doc.path, &other).unwrap();
        fs::write(&doc.path, "external").unwrap();
        assert!(ready.commit().is_err());
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), "external");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }
    fn patch(doc: &Document, page: u64, text: &str) -> Patch {
        Patch {
            page,
            text: text.into(),
            original: doc.read_page(page * PAGE).unwrap().1.into_owned(),
        }
    }

    #[test]
    fn preserves_distinct_breaks_at_edited_seams_and_existing_crlf() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("eol.md");
        let n = PAGE as usize;
        let a = format!("{}\r", "x".repeat(n - 1));
        let b = format!("\n{}", "b".repeat(n - 1));
        let full = "a".repeat(n);
        let suffix = "z".repeat(crate::document::LIMIT as usize + 1);
        let check = |prefix: String, edits: &[(u64, &str)], want: String| {
            fs::write(&path, prefix + &suffix).unwrap();
            let doc = Document::open(&path).unwrap();
            let patches = edits
                .iter()
                .map(|&(i, text)| patch(&doc, i, text))
                .collect();
            doc.save_pages(None, 0, patches).unwrap();
            assert!(fs::read_to_string(&path).unwrap() == want + &suffix);
        };
        check(format!("{a}{full}"), &[(1, "\n右")], format!("{a}\r\n右"));
        check(format!("{full}{b}"), &[(0, "左\r")], format!("左\r\r{b}"));
        check(
            format!("{full}{full}"),
            &[(1, "\n右"), (0, "左\r")],
            "左\r\r\n右".into(),
        );
        check(
            format!("{a}{full}{full}{b}"),
            &[(1, ""), (2, "")],
            format!("{a}\r{b}"),
        );
        check(format!("{a}{b}"), &[], format!("{a}{b}"));
        check(format!("{a}{b}"), &[(0, "左\r")], format!("左\r\r{b}"));
        check(format!("{full}{b}"), &[(0, "左\r\n")], format!("左\r\n{b}"));
    }

    #[test]
    fn joining_line_breaks_before_the_selected_page_preserves_its_anchor() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("anchor.md");
        let n = PAGE as usize;
        let data = format!(
            "{}\r{}目标{}",
            "a".repeat(n - 1),
            "b".repeat(n),
            "z".repeat(crate::document::LIMIT as usize)
        );
        fs::write(&path, data).unwrap();
        let doc = Document::open(&path).unwrap();
        // The new text is one byte shorter, but its leading LF needs a CR.
        let edits = vec![patch(&doc, 1, &format!("\n{}", "y".repeat(n - 2)))];
        let (_, reply) = doc.save_pages(None, 2, edits).unwrap();
        assert_eq!(reply["page"], 2);
        assert_eq!(
            reply["savedAnchor"],
            serde_json::json!({"from":2,"page":2,"offset":0})
        );
        assert!(reply["text"].as_str().unwrap().starts_with("目标"));
    }

    #[test]
    fn blocking_save_reports_the_original_page_start_in_logical_units() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cells.md");
        let original = format!(
            "{}| cell |{}",
            "a".repeat(PAGE as usize),
            "z".repeat(LIMIT as usize + 1)
        );
        fs::write(&path, &original).unwrap();
        let doc = Document::open(&path).unwrap();
        for (page, prefix) in [(0, "\u{feff}"), (1, "")] {
            let prior = format!("{}{prefix}甲🌏\r\n", "x".repeat(page * PAGE as usize));
            let out = dir.path().join(format!("{page}.md"));
            let (_, reply) = doc
                .save_pages(Some(&out), 1, vec![patch(&doc, 0, &prior)])
                .unwrap();
            assert_eq!(
                reply["savedAnchor"],
                serde_json::json!({"from":1,"page":page,"offset":4})
            );
            assert!(
                reply["text"]
                    .as_str()
                    .unwrap()
                    .starts_with(&format!("{prefix}甲🌏\r\n| cell |"))
            );
        }
        assert_eq!(fs::read_to_string(path).unwrap(), original);
    }

    #[test]
    fn patches_in_reverse_order_preserve_all_other_bytes_and_follow_shifted_page() {
        let (_dir, doc, mut original) = source();
        let patches = vec![patch(&doc, 3, "目标"), patch(&doc, 0, &"新".repeat(49000))];
        let mut src = doc.source().unwrap();
        for p in &patches {
            let r = page_range(&mut src, p.page, doc.size).unwrap();
            original.replace_range(r.start as usize..r.end as usize, &p.text);
        }
        let (saved, reply) = doc.save_pages(None, 3, patches).unwrap();
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), original);
        assert_eq!(reply["saved"], true);
        assert_eq!(reply["paged"], false);
        assert_eq!(reply["name"], "原文.md");
        assert!(reply["text"].as_str().unwrap().contains("目标"));
        assert!(saved.read_page(0).is_ok());
    }

    #[test]
    fn save_as_and_shrink_switch_to_whole_document() {
        let (dir, doc, original) = source();
        let out = dir.path().join("副本.md");
        let patches = (0..doc.size.div_ceil(PAGE))
            .map(|page| patch(&doc, page, if page == 0 { "𠜎" } else { "" }))
            .collect();
        let (mut saved, reply) = doc.save_pages(Some(&out), 4, patches).unwrap();
        assert_eq!(reply["large"], false);
        assert_eq!(reply["text"], "𠜎");
        assert_eq!(reply["page"], 0);
        assert_eq!(reply["name"], "副本.md");
        saved.save("全文更新".into()).unwrap();
        assert_eq!(fs::read_to_string(out).unwrap(), "全文更新");
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), original);
        assert!(saved.save_pages(None, 0, Vec::new()).is_err());
    }

    #[test]
    fn duplicate_wrong_text_or_invalid_index_never_replaces_file() {
        let (dir, doc, text) = source();
        let good = patch(&doc, 0, "first");
        let bad = Patch {
            original: "stale".into(),
            ..good.clone()
        };
        assert!(doc.save_pages(None, 0, vec![good.clone(), good]).is_err());
        assert!(doc.save_pages(None, 0, vec![bad]).is_err());
        assert!(doc.save_pages(None, u64::MAX, vec![]).is_err());
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), text);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn changed_input_or_racing_destination_aborts_the_staged_save() {
        let (dir, doc, original) = source();
        let out = dir.path().join("副本.md");
        let staged = doc.stage(Some(&out), 0, vec![]).unwrap();
        fs::write(&out, "new").unwrap();
        assert!(staged.commit(&doc).is_err());
        assert_eq!(fs::read_to_string(&out).unwrap(), "new");
        let staged = doc.stage(Some(&out), 0, vec![]).unwrap();
        let other = dir.path().join("replacement.md");
        fs::write(&other, "other").unwrap();
        fs::rename(&other, &out).unwrap();
        assert!(staged.commit(&doc).is_err());
        assert_eq!(fs::read_to_string(&out).unwrap(), "other");
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), original);
        let staged = doc
            .stage(None, 0, vec![patch(&doc, 0, "replacement")])
            .unwrap();
        fs::write(&other, "other original").unwrap();
        fs::rename(&other, &doc.path).unwrap();
        assert!(staged.commit(&doc).is_err());
        assert_eq!(fs::read_to_string(&doc.path).unwrap(), "other original");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[cfg(unix)]
    #[test]
    fn preserves_mode_and_refuses_readonly_overwrite() {
        use std::os::unix::fs::PermissionsExt;
        let (_dir, doc, _) = source();
        fs::set_permissions(&doc.path, fs::Permissions::from_mode(0o640)).unwrap();
        let doc = Document::open(&doc.path).unwrap();
        let (new, _) = doc.save_pages(None, 0, vec![]).unwrap();
        assert_eq!(
            fs::metadata(&new.path).unwrap().permissions().mode() & 0o777,
            0o640
        );
        assert!(new.size > LIMIT);
        fs::set_permissions(&new.path, fs::Permissions::from_mode(0o440)).unwrap();
        let doc = Document::open(&new.path).unwrap();
        assert!(doc.save_pages(None, 0, vec![]).is_err());
    }
}
