//! The WebView receives opaque entry keys. Only native folder selections and
//! names from a direct OS directory listing ever become filesystem paths.
pub mod create;
pub(crate) mod locate;
pub mod media;
pub mod picture;
pub mod relocate;
pub mod trash;
pub(super) mod visibility;
pub mod watch;
use super::{
    document::{Document, PAGE},
    folder_hits::{Matcher, Scan},
};
use serde_json::{Value, json};
use std::sync::{
    Arc,
    atomic::{AtomicU64, Ordering as Order},
};
use std::{
    cmp::Ordering,
    collections::{BTreeSet, HashMap},
    fs::{self, Metadata},
    io,
    path::{Component, PathBuf},
};

const LIMIT: usize = 5000;
// Independent per-directory budgets for the two display-only lists.
const AUXILIARY_LIMIT: usize = 1024;

fn natural(mut a: &[u8], mut b: &[u8]) -> Ordering {
    while let (Some(&left), Some(&right)) = (a.first(), b.first()) {
        if left.is_ascii_digit() && right.is_ascii_digit() {
            let digits = |s: &[u8]| s.iter().take_while(|c| c.is_ascii_digit()).count();
            let (x, xa) = a.split_at(digits(a));
            let (y, yb) = b.split_at(digits(b));
            let nonzero = |s: &[u8]| s.iter().take_while(|&&c| c == b'0').count();
            let (n, m) = (&x[nonzero(x)..], &y[nonzero(y)..]);
            let diff = n
                .len()
                .cmp(&m.len())
                .then(n.cmp(m))
                .then(x.len().cmp(&y.len()));
            if diff != Ordering::Equal {
                return diff;
            }
            a = xa;
            b = yb;
        } else {
            if left != right {
                return left.cmp(&right);
            }
            a = &a[1..];
            b = &b[1..];
        }
    }
    a.len().cmp(&b.len())
}

pub(crate) fn supported(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, ext)| {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "md" | "markdown" | "mdown" | "mkd" | "txt" | "mdwn" | "mkdn" | "mkdown"
        )
    })
}

fn visible(meta: &Metadata) -> bool {
    allowed_item(meta, false)
}

fn allowed_item(meta: &Metadata, _show_hidden: bool) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Never follow reparse points or expose hidden system files.
        let flags = meta.file_attributes();
        if flags & 0x400 != 0 || (flags & 0x2 != 0 && (!_show_hidden || flags & 0x4 != 0)) {
            return false;
        }
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        if !_show_hidden && meta.st_flags() & 0x8000 != 0 {
            return false;
        }
    }
    !meta.is_symlink() && (meta.is_dir() || meta.is_file())
}

fn valid_name(name: &str) -> bool {
    allowed_name(name, false)
}

fn allowed_name(name: &str, show_hidden: bool) -> bool {
    !name.is_empty()
        && !matches!(name, "." | "..")
        && (show_hidden || !name.starts_with('.'))
        && !name.contains(['/', '\\', ':'])
        && !name.contains(char::is_control)
}

fn denied() -> io::Error {
    io::ErrorKind::PermissionDenied.into()
}

#[derive(Debug, Clone)]
pub struct Location {
    root: PathBuf,
    rel: PathBuf,
    folder: bool,
    show_hidden: bool,
}

impl Location {
    fn selected(path: PathBuf) -> io::Result<Self> {
        if !path.is_absolute() || !visible(&fs::symlink_metadata(&path)?) {
            return Err(denied());
        }
        Ok(Self {
            root: path.canonicalize()?,
            rel: PathBuf::new(),
            folder: true,
            show_hidden: false,
        })
    }

    /// Opening in an independent process cannot transfer a temporary hidden
    /// grant. A sibling editor instead uses read_selected and marks it private.
    pub fn file(&self) -> io::Result<PathBuf> {
        let (path, hidden) = self.checked_visibility()?;
        if self.folder || hidden {
            return Err(denied());
        }
        Ok(path)
    }

    pub fn read_selected(&self) -> io::Result<(Document, Value, bool)> {
        if self.folder {
            return Err(denied());
        }
        let (path, before) = self.checked_visibility()?;
        let document = Document::open(&path)?;
        let view = document.opened(0)?;
        let (_, after) = self.checked_visibility()?;
        if path != document.source_path() {
            return Err(denied());
        }
        Ok((document, view, before || after))
    }
    fn checked(&self) -> io::Result<PathBuf> {
        self.checked_visibility().map(|(path, _)| path)
    }
    fn checked_visibility(&self) -> io::Result<(PathBuf, bool)> {
        let mut hidden = false;
        let mut path = self.root.clone();
        let root = fs::symlink_metadata(&path)?;
        if !visible(&root) || !root.is_dir() {
            return Err(denied());
        }
        let mut parts = self.rel.components().peekable();
        while let Some(c) = parts.next() {
            let Component::Normal(segment) = c else {
                return Err(denied());
            };
            let name = segment
                .to_str()
                .filter(|s| allowed_name(s, self.show_hidden))
                .ok_or_else(denied)?;
            path.push(segment);
            let meta = fs::symlink_metadata(&path)?;
            hidden |= self.show_hidden && (name.starts_with('.') || !visible(&meta));
            let folder = parts.peek().is_some() || self.folder;
            if !allowed_item(&meta, self.show_hidden)
                || meta.is_dir() != folder
                || (!folder && !supported(name))
            {
                return Err(denied());
            }
        }
        if path.canonicalize()? != path {
            return Err(denied());
        }
        Ok((path, hidden))
    }

    fn child(&self, item: &Entry) -> Self {
        Self {
            root: self.root.clone(),
            rel: self.rel.join(&item.name),
            folder: item.folder,
            show_hidden: self.show_hidden,
        }
    }
}

#[derive(Debug, Eq, PartialEq)]
struct Entry {
    name: String,
    lower: String,
    folder: bool,
    modified: Option<u64>,
    created: Option<u64>,
}
impl Entry {
    fn new(name: String, folder: bool) -> Self {
        Self {
            lower: name.to_lowercase(),
            name,
            folder,
            modified: None,
            created: None,
        }
    }
    fn with_times(mut self, meta: &Metadata) -> Self {
        fn epoch(value: io::Result<std::time::SystemTime>) -> Option<u64> {
            let elapsed = value.ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
            u64::try_from(elapsed.as_millis()).ok()
        }
        self.modified = epoch(meta.modified());
        self.created = epoch(meta.created());
        self
    }
}
impl Ord for Entry {
    fn cmp(&self, other: &Self) -> Ordering {
        other
            .folder
            .cmp(&self.folder)
            .then_with(|| natural(self.lower.as_bytes(), other.lower.as_bytes()))
            .then_with(|| self.name.cmp(&other.name))
            .then_with(|| self.modified.cmp(&other.modified))
            .then_with(|| self.created.cmp(&other.created))
    }
}
impl PartialOrd for Entry {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

#[derive(Default, Debug)]
struct Items {
    entries: BTreeSet<Entry>,
    // Only names and timestamps. Rasters never get document or move keys,
    // and cannot displace a document under the directory entry limit.
    pictures: BTreeSet<Entry>,
    pictures_truncated: bool,
    other_files: BTreeSet<Entry>,
    other_files_truncated: bool,
    truncated: bool,
    stamp: Option<String>,
}
impl Items {
    fn push(&mut self, item: Entry) {
        self.entries.insert(item);
        if self.entries.len() > LIMIT {
            self.truncated = true;
            self.entries.pop_last();
        }
    }
    fn scan(node: &Location) -> io::Result<Self> {
        let (path, hidden_parent) = node.checked_visibility()?;
        let mut items = Self {
            stamp: watch::stamp(&path),
            ..Self::default()
        };
        for entry in fs::read_dir(&path)? {
            let entry = entry?;
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if !allowed_name(&name, node.show_hidden) {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if !allowed_item(&meta, node.show_hidden) {
                continue;
            }
            if meta.is_dir() || supported(&name) {
                items.push(Entry::new(name, meta.is_dir()).with_times(&meta));
            } else if visible(&meta) && valid_name(&name) {
                let (set, truncated) = if picture::ext(std::path::Path::new(&name)).is_ok() {
                    (&mut items.pictures, &mut items.pictures_truncated)
                } else if !hidden_parent {
                    (&mut items.other_files, &mut items.other_files_truncated)
                } else {
                    // Permission to browse hidden manuscripts does not extend
                    // to unrelated files in those directories.
                    continue;
                };
                set.insert(Entry::new(name, false).with_times(&meta));
                if set.len() > AUXILIARY_LIMIT {
                    set.pop_last();
                    *truncated = true;
                }
            }
        }
        node.checked()?;
        Ok(items)
    }
}

#[derive(Debug)]
pub struct Listing {
    generation: u64,
    sequence: u64,
    key: String,
    result: io::Result<(Location, Items)>,
}

enum Target {
    Selection(PathBuf),
    Remembered(PathBuf),
    Child(Location),
}

pub struct Job {
    generation: u64,
    sequence: u64,
    key: String,
    target: Target,
}
impl Job {
    pub fn execute(self) -> Listing {
        let result = match self.target {
            Target::Selection(path) => Location::selected(path),
            Target::Remembered(path) => Location::selected(path.clone()).and_then(|item| {
                if item.root == path {
                    Ok(item)
                } else {
                    Err(denied())
                }
            }),
            Target::Child(node) => Ok(node),
        }
        .and_then(|node| {
            let items = Items::scan(&node)?;
            Ok((node, items))
        });
        Listing {
            generation: self.generation,
            sequence: self.sequence,
            key: self.key,
            result,
        }
    }
}

#[derive(Default)]
pub struct Workspace {
    last_create: Option<create::Undo>,
    last_move: Option<relocate::Undo>,
    last_trash: Option<trash::Undo>,
    generation: u64,
    sequence: u64,
    by_key: HashMap<String, Location>,
    by_rel: HashMap<PathBuf, String>,
    latest: HashMap<String, u64>,
    watching: Option<u64>,
    next_key: u64,
    file_request: u64,
    search_seq: Arc<AtomicU64>,
}

pub struct OpenJob {
    token: u64,
    key: String,
    location: Location,
}

#[derive(Debug)]
pub struct OpenResult {
    token: u64,
    pub hidden: bool,
    pub result: io::Result<(Document, Value)>,
}

impl OpenJob {
    pub fn execute(self) -> OpenResult {
        let mut hidden = false;
        let result = self
            .location
            .read_selected()
            .map(|(doc, mut view, temporary)| {
                hidden = temporary;
                view["entryKey"] = self.key.into();
                (doc, view)
            });
        OpenResult {
            token: self.token,
            hidden,
            result,
        }
    }
}

pub fn failure() -> Value {
    json!({"type":"folderError","message":"无法读取所选位置，请检查权限或重新选择文件夹"})
}

impl Workspace {
    fn remember(&mut self, location: Location) -> String {
        let key = self
            .by_rel
            .entry(location.rel.clone())
            .or_insert_with(|| {
                let number = self.next_key;
                self.next_key += 1;
                format!("w{}n{number}", self.generation)
            })
            .clone();
        self.by_key.insert(key.clone(), location);
        key
    }
    pub fn choose(&mut self, path: PathBuf) -> Job {
        self.stop_search();
        self.generation += 1;
        self.file_request += 1;
        self.by_key.clear();
        self.watching = None;
        self.next_key = 0;
        self.last_create = None;
        self.last_move = None;
        self.last_trash = None;
        self.by_rel.clear();
        self.latest.clear();
        self.schedule(String::new(), Target::Selection(path))
    }
    pub fn restore(&mut self, path: PathBuf) -> Job {
        let mut job = self.choose(path.clone());
        job.target = Target::Remembered(path);
        job
    }
    pub fn root_path(&self) -> Option<&std::path::Path> {
        self.by_rel
            .get(std::path::Path::new(""))
            .and_then(|k| self.by_key.get(k))
            .map(|n| n.root.as_path())
    }
    pub fn file_key(&self, path: &std::path::Path) -> Option<&str> {
        let relative = path.strip_prefix(self.root_path()?).ok()?;
        let key = self.by_rel.get(relative)?;
        self.by_key
            .get(key)
            .filter(|item| !item.folder)
            .map(|_| key.as_str())
    }
    pub fn for_window(&self, key: &str) -> io::Result<Location> {
        self.by_key
            .get(key)
            .filter(|n| !n.folder)
            .cloned()
            .ok_or_else(denied)
    }
    pub fn open_entry(&mut self, key: String) -> io::Result<OpenJob> {
        let location = self
            .by_key
            .get(&key)
            .filter(|node| !node.folder)
            .ok_or_else(denied)?
            .clone();
        self.file_request += 1;
        Ok(OpenJob {
            token: self.file_request,
            key,
            location,
        })
    }

    // An image can use an ancestor of the document directory only when its
    // owning document still matches a live key in the selected tree.
    pub fn image_scope(&self, key: &str) -> io::Result<(PathBuf, PathBuf)> {
        let item = self
            .by_key
            .get(key)
            .filter(|item| !item.folder)
            .ok_or_else(denied)?;
        Ok((item.root.clone(), item.checked()?))
    }

    pub fn current(&self, opened: &OpenResult) -> bool {
        self.file_request == opened.token
    }

    pub fn list(&mut self, key: String) -> io::Result<Job> {
        let node = self
            .by_key
            .get(&key)
            .filter(|n| n.folder)
            .ok_or_else(denied)?
            .clone();
        Ok(self.schedule(key, Target::Child(node)))
    }
    fn schedule(&mut self, key: String, target: Target) -> Job {
        self.sequence += 1;
        self.latest.insert(key.clone(), self.sequence);
        Job {
            generation: self.generation,
            sequence: self.sequence,
            key,
            target,
        }
    }
    pub fn accept(&mut self, list: Listing) -> Option<Value> {
        if list.generation != self.generation || self.latest.get(&list.key) != Some(&list.sequence)
        {
            return None;
        }
        self.latest.remove(&list.key);
        let Ok((node, items)) = list.result else {
            return Some(failure());
        };
        Some(self.describe(node, items))
    }
    fn describe(&mut self, node: Location, items: Items) -> Value {
        let root = node.rel.as_os_str().is_empty();
        let path = node.root.join(&node.rel);
        let name = path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy();
        let key = self.remember(node.clone());
        let entries: Vec<_> = items
            .entries
            .into_iter()
            .map(|item| {
                let key = self.remember(node.child(&item));
                json!({"name":item.name,"key":key,"folder":item.folder,"modified":item.modified,"created":item.created})
            })
            .collect();
        let pictures:Vec<_>=items.pictures.into_iter().map(|p|json!({
            "name":p.name,"modified":p.modified,"created":p.created,"folder":false,"picture":true
        })).collect();
        // Do not register these entries with remember(). No document,
        // search, rename or move command can resolve them from the listing.
        let other_files: Vec<_> = items
            .other_files
            .into_iter()
            .map(|p| {
                json!({
                    "name":p.name,"modified":p.modified,"created":p.created
                })
            })
            .collect();
        json!({"type":"folder","pictures":pictures,"picturesTruncated":items.pictures_truncated,"name":name,"root":root,"key":key,"entries":entries,"showHidden":node.show_hidden,
            "otherFiles":other_files,"otherFilesTruncated":items.other_files_truncated,
            "truncated":items.truncated,"stamp":items.stamp,"trash":trash::platform()})
    }
}

pub struct SearchJob {
    node: Location,
    id: u64,
    seq: u64,
    live: Arc<AtomicU64>,
    matcher: Matcher,
}

#[derive(Debug)]
pub struct Matches {
    id: u64,
    seq: u64,
    result: io::Result<Scan>,
}

pub fn search_failure(id: u64) -> Value {
    json!({"type":"entryMatches","id":id,"failed":true})
}

impl Workspace {
    pub fn stop_search(&self) -> u64 {
        self.search_seq.fetch_add(1, Order::Relaxed) + 1
    }

    pub fn search(
        &self,
        key: &str,
        id: u64,
        query: &str,
        sensitive: bool,
        whole: bool,
        regex: bool,
    ) -> io::Result<SearchJob> {
        let node = self
            .by_key
            .get(key)
            .filter(|n| !n.folder)
            .ok_or_else(denied)?
            .clone();
        Ok(SearchJob {
            node,
            id,
            seq: self.stop_search(),
            live: self.search_seq.clone(),
            matcher: Matcher::new(query, sensitive, whole, regex).map_err(io::Error::other)?,
        })
    }

    pub fn matches(&self, reply: Matches) -> Option<Value> {
        if reply.seq != self.search_seq.load(Order::Relaxed) {
            return None;
        }
        Some(match reply.result {
            Ok(scan) => {
                json!({"type":"entryMatches","id":reply.id,"hits":scan.hits,"limited":scan.limited,"stopped":scan.stopped})
            }
            Err(_) => search_failure(reply.id),
        })
    }
}

fn normalized(text: &str, page: u64) -> String {
    let raw = if page == 0 {
        text.strip_prefix('\u{feff}').unwrap_or(text)
    } else {
        text
    };
    raw.replace("\r\n", "\n").replace('\r', "\n")
}

impl SearchJob {
    fn run(&self) -> io::Result<Scan> {
        if self.live.load(Order::Relaxed) != self.seq {
            return Err(denied());
        }
        let doc = Document::open(&self.node.checked()?)?;
        if !doc.is_paged() {
            let (_, text) = doc.read_page(0)?;
            return Ok(self.matcher.scan(0, &normalized(&text, 0), "", "", 0, 32));
        }
        let total = doc.size().div_ceil(PAGE);
        let mut scan = Scan::default();
        let mut left = String::new();
        let mut prior = String::new();
        for first in (0..total).step_by(8) {
            if self.live.load(Order::Relaxed) != self.seq {
                return Err(denied());
            }
            for item in doc.read_window(first, 8)? {
                if self.live.load(Order::Relaxed) != self.seq {
                    return Err(denied());
                }
                let current = normalized(&item.text, item.page);
                if item.page > 0 {
                    let part = self.matcher.scan(
                        item.page - 1,
                        &prior,
                        &left,
                        &current,
                        scan.skip,
                        32 - scan.hits.len(),
                    );
                    scan.hits.extend(part.hits);
                    scan.limited |= part.limited;
                    scan.stopped = part.stopped;
                    scan.skip = part.skip;
                    if scan.stopped || scan.hits.len() >= 32 {
                        return Ok(scan);
                    }
                    left.clear();
                    left.extend(prior.chars().next_back());
                }
                prior = current;
            }
        }
        let part = self.matcher.scan(
            total - 1,
            &prior,
            &left,
            "",
            scan.skip,
            32 - scan.hits.len(),
        );
        scan.hits.extend(part.hits);
        scan.limited |= part.limited;
        scan.stopped = part.stopped;
        Ok(scan)
    }

    pub fn execute(self) -> Matches {
        let result = self
            .run()
            .and_then(|hits| self.node.checked().map(|_| hits));
        Matches {
            id: self.id,
            seq: self.seq,
            result,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn folder_regex_carries_word_context_through_real_disk_windows_and_can_stop() {
        let tmp = tempfile::tempdir().unwrap();
        let mut text = " ".repeat(PAGE as usize - 4);
        text.push_str("Cafe\u{301}。");
        text.push_str(&" ".repeat(PAGE as usize * 8 - text.len() - 3));
        text.push_str("分词，");
        text.push_str(&" ".repeat(2 * 1024 * 1024));
        text.push_str("\r\n词。");
        fs::write(tmp.path().join("词.md"), text).unwrap();
        let mut ws = Workspace::default();
        let loaded = ws.choose(tmp.path().into()).execute();
        let rows = ws.accept(loaded).unwrap();
        let key = rows["entries"][0]["key"].as_str().unwrap();
        let search = |query| ws.search(key, 3, query, false, true, true).unwrap();
        let matched = ws.matches(search(r"cafe\p{M}+").execute()).unwrap();
        assert_eq!(matched["hits"][0]["matched"], "Cafe\u{301}");
        assert_eq!(matched["hits"][0]["endPage"], 1);
        assert_eq!(matched["hits"][0]["end"], 1);
        let words = ws.matches(search("词").execute()).unwrap();
        assert_eq!(words["hits"].as_array().unwrap().len(), 1);
        assert_eq!(words["hits"][0]["page"], 40);
        assert!(ws.search(key, 3, "[", true, false, true).is_err());
        let old = search("词");
        ws.stop_search();
        assert!(old.run().is_err());
        assert!(ws.matches(old.execute()).is_none());
    }

    #[test]
    fn listing_returns_nullable_millisecond_times_without_content() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("note.md");
        fs::write(&path, "私有正文").unwrap();
        let file = fs::File::options().write(true).open(path).unwrap();
        let when = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1672502400);
        file.set_modified(when).unwrap();
        let mut ws = Workspace::default();
        let result = ws.choose(tmp.path().into()).execute();
        let rows = ws.accept(result).unwrap();
        let row = &rows["entries"][0];
        assert_eq!(row["modified"], 1672502400000_u64);
        assert!(row["created"].is_null() || row["created"].is_u64());
        assert!(!rows.to_string().contains("私有正文"));
    }

    #[test]
    fn folder_rasters_are_name_only_and_do_not_consume_document_keys() {
        let temp = tempfile::tempdir().unwrap();
        for name in [
            "说明.md",
            "图10.PNG",
            "图2.jpeg",
            "a.mp4",
            "可执行.svg",
            ".hidden.png",
            "x.webp",
            "bad.png.txt",
        ] {
            fs::write(temp.path().join(name), "未读取的内容").unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(temp.path().join("图2.jpeg"), temp.path().join("link.png"))
            .unwrap();
        let mut ws = Workspace::default();
        let result = ws.choose(temp.path().to_owned()).execute();
        let view = ws.accept(result).unwrap();
        let photos = view["pictures"].as_array().unwrap();
        assert_eq!(view["entries"].as_array().unwrap().len(), 2);
        assert_eq!(photos.len(), 3);
        assert!(
            photos
                .iter()
                .all(|row| row["picture"] == true && row.get("key").is_none())
        );
        assert!(!view.to_string().contains("未读取的内容"));
        assert_eq!(view["picturesTruncated"], false);
        for i in 0..1024 {
            fs::write(temp.path().join(format!("sample{i}.jpg")), "").unwrap();
        }
        let result = ws.choose(temp.path().to_owned()).execute();
        let large = ws.accept(result).unwrap();
        assert_eq!(large["pictures"].as_array().unwrap().len(), 1024);
        assert_eq!(large["entries"].as_array().unwrap().len(), 2);
        assert_eq!(large["picturesTruncated"], true);
        assert_eq!(large["truncated"], false);
    }

    #[test]
    fn other_files_are_metadata_only_even_when_hidden_documents_are_enabled() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        for name in [
            "笔记.md",
            "乐曲.mp3",
            "脚本.js",
            "README",
            ".secret.zip",
            "图.png",
        ] {
            fs::write(root.join(name), "不可读取的正文").unwrap();
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::{PermissionsExt, symlink};
            symlink(root.join("脚本.js"), root.join("link.js")).unwrap();
            fs::set_permissions(root.join("脚本.js"), fs::Permissions::from_mode(0o000)).unwrap();
        }
        fs::create_dir(root.join(".内部")).unwrap();
        fs::write(root.join(".内部/文稿.md"), "").unwrap();
        fs::write(root.join(".内部/附件.zip"), "").unwrap();
        let mut ws = Workspace::default();
        let first = ws.choose(root.clone()).execute();
        let key = ws.accept(first).unwrap()["key"]
            .as_str()
            .unwrap()
            .to_owned();
        let job = ws.visibility(&key, true, |_| true).unwrap().unwrap();
        let view = ws.accept(job.execute()).unwrap();
        let files = view["otherFiles"].as_array().unwrap();
        assert_eq!(files.len(), 3);
        for file in files {
            assert_eq!(file.as_object().unwrap().len(), 3);
            let name = file["name"].as_str().unwrap();
            assert!(matches!(name, "README" | "乐曲.mp3" | "脚本.js"));
            assert!(file.get("created").is_some() && file.get("modified").is_some());
            assert!(!ws.by_rel.contains_key(std::path::Path::new(name)));
            assert!(ws.open_entry(name.into()).is_err());
            assert!(ws.search(name, 1, "乐曲", false, false, false).is_err());
        }
        assert_eq!(ws.by_key.len(), 3); // root, hidden folder, manuscript
        assert!(!view.to_string().contains("不可读取的正文"));
        assert_eq!(view["otherFilesTruncated"], false);
        let child = ws
            .list(view["entries"][0]["key"].as_str().unwrap().into())
            .unwrap();
        let nested = ws.accept(child.execute()).unwrap();
        assert_eq!(nested["entries"][0]["name"], "文稿.md");
        assert_eq!(nested["otherFiles"], json!([]));
    }

    #[test]
    fn other_file_limit_is_independent_and_refreshes_without_issuing_keys() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        for index in (0..=AUXILIARY_LIMIT).rev() {
            fs::write(path.join(format!("file{index}.bin")), [0xff]).unwrap();
        }
        fs::write(path.join("文稿.md"), "").unwrap();
        fs::write(path.join("图片.jpg"), "").unwrap();
        let mut ws = Workspace::default();
        let job = ws.choose(path.to_path_buf());
        let first = ws.accept(job.execute()).unwrap();
        let files = first["otherFiles"].as_array().unwrap();
        assert_eq!(files.len(), AUXILIARY_LIMIT);
        assert_eq!(files[2]["name"], "file2.bin");
        assert_eq!(files.last().unwrap()["name"], "file1023.bin");
        assert_eq!(first["otherFilesTruncated"], true);
        assert_eq!(first["picturesTruncated"], false);
        assert_eq!(first["truncated"], false);
        assert_eq!(first["pictures"][0]["name"], "图片.jpg");
        assert_eq!(first["entries"][0]["name"], "文稿.md");
        fs::remove_file(path.join("file0.bin")).unwrap();
        let request = serde_json::from_value(json!({"id":17,"key":first["key"]})).unwrap();
        let update = ws.watch(request).unwrap().execute();
        let fresh = ws.finish_watch(update);
        assert_eq!(fresh["entries"], first["entries"]);
        assert_eq!(fresh["pictures"], first["pictures"]);
        assert_eq!(fresh["otherFiles"][0]["name"], "file1.bin");
        assert_eq!(fresh["otherFilesTruncated"], false);
        assert_eq!(ws.by_key.len(), 2);
    }

    #[test]
    fn one_level_only_natural_order_and_no_raw_paths() {
        let tmp = tempfile::tempdir().unwrap();
        for name in [
            "笔记10.txt",
            "笔记2.MD",
            "x.html",
            "ignore.exe",
            ".hidden.md",
        ] {
            fs::write(tmp.path().join(name), "").unwrap();
        }
        fs::create_dir(tmp.path().join("z")).unwrap();
        fs::write(tmp.path().join("z/child.md"), "").unwrap();
        let mut ws = Workspace::default();
        let result = ws.choose(tmp.path().to_path_buf()).execute();
        let first = ws.accept(result).unwrap();
        assert_eq!(first["root"], true);
        let entries = first["entries"].as_array().unwrap();
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0]["name"], "z");
        assert_eq!(entries[1]["name"], "笔记2.MD");
        assert_eq!(entries[2]["name"], "笔记10.txt");
        assert!(!first.to_string().contains("child.md"));
        assert!(
            !first
                .to_string()
                .contains(tmp.path().parent().unwrap().to_str().unwrap())
        );
        for invalid in ["../z", "/tmp", "z", entries[1]["key"].as_str().unwrap()] {
            assert!(ws.list(invalid.into()).is_err());
        }
        let key = entries[0]["key"].as_str().unwrap().to_owned();
        let result = ws.list(key.clone()).unwrap().execute();
        let child = ws.accept(result).unwrap();
        assert_eq!(child["root"], false);
        assert_eq!(child["key"], key);
        assert_eq!(child["entries"][0]["name"], "child.md");
    }

    #[test]
    fn bounded_order_keeps_late_directories_and_unbounded_numbers() {
        let mut items = Items::default();
        for i in (1..=LIMIT).rev() {
            items.push(Entry::new(format!("file{i}.md"), false));
        }
        assert!(!items.truncated);
        items.push(Entry::new("z".into(), true));
        assert!(items.truncated);
        assert_eq!(items.entries.len(), LIMIT);
        assert_eq!(items.entries.first().unwrap().name, "z");
        assert_eq!(items.entries.last().unwrap().name, "file4999.md");
        assert_eq!(natural(b"09", b"10"), Ordering::Less);
        assert_eq!(
            natural(b"12345678901234567890123", b"98765432101234567890"),
            Ordering::Greater
        );
    }

    #[test]
    fn stale_root_and_reordered_list_replies_are_ignored() {
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let mut ws = Workspace::default();
        let old = ws.choose(first.path().to_owned()).execute();
        let new = ws.choose(second.path().to_owned()).execute();
        assert!(ws.accept(old).is_none());
        let key = ws.accept(new).unwrap()["key"].as_str().unwrap().to_owned();
        let slow = ws.list(key.clone()).unwrap().execute();
        let fast = ws.list(key.clone()).unwrap().execute();
        assert!(ws.accept(fast).is_some());
        assert!(ws.accept(slow).is_none());
        ws.choose(first.path().to_owned());
        assert!(ws.list(key).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_are_excluded_and_replacement_before_expansion_is_rejected() {
        use std::os::unix::fs::symlink;
        let tmp = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        fs::create_dir(tmp.path().join("sub")).unwrap();
        symlink(outside.path(), tmp.path().join("link")).unwrap();
        let mut ws = Workspace::default();
        let result = ws.choose(tmp.path().to_path_buf()).execute();
        let msg = ws.accept(result).unwrap();
        assert_eq!(msg["entries"].as_array().unwrap().len(), 1);
        let key = msg["entries"][0]["key"].as_str().unwrap().to_owned();
        fs::remove_dir(tmp.path().join("sub")).unwrap();
        symlink(outside.path(), tmp.path().join("sub")).unwrap();
        let result = ws.list(key).unwrap().execute();
        assert_eq!(ws.accept(result).unwrap()["type"], "folderError");
        let result = ws.choose(tmp.path().join("link")).execute();
        assert_eq!(ws.accept(result).unwrap()["type"], "folderError");
    }

    #[test]
    fn opens_only_the_latest_authorized_leaf_and_never_a_supplied_path() {
        let dir = tempfile::tempdir().unwrap();
        let note = dir.path().join("01.md");
        fs::write(&note, "# 笔记").unwrap();
        let mut ws = Workspace::default();
        let listing = ws.choose(dir.path().to_owned()).execute();
        let msg = ws.accept(listing).unwrap();
        for key in [
            "../01.md",
            note.to_str().unwrap(),
            msg["key"].as_str().unwrap(),
        ] {
            assert!(ws.open_entry(key.into()).is_err());
        }
        let key = msg["entries"][0]["key"].as_str().unwrap().to_owned();
        let old = ws.open_entry(key.clone()).unwrap().execute();
        let next = ws.open_entry(key.clone()).unwrap().execute();
        assert!(!ws.current(&old));
        assert!(ws.current(&next));
        let response = next.result.as_ref().unwrap();
        assert_eq!(response.1["entryKey"], key);
        assert_eq!(response.1["text"], "# 笔记");
        ws.choose(dir.path().to_owned());
        assert!(!ws.current(&next));
        assert!(ws.open_entry(key).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn swapped_file_link_is_not_opened() {
        let dir = tempfile::tempdir().unwrap();
        let other = tempfile::NamedTempFile::new().unwrap();
        let note = dir.path().join("01.md");
        fs::write(&note, "original").unwrap();
        let mut ws = Workspace::default();
        let listing = ws.choose(dir.path().to_owned()).execute();
        let msg = ws.accept(listing).unwrap();
        let key = msg["entries"][0]["key"].as_str().unwrap().to_owned();
        let job = ws.open_entry(key).unwrap();
        fs::remove_file(&note).unwrap();
        std::os::unix::fs::symlink(other.path(), note).unwrap();
        assert!(job.execute().result.is_err());
    }
}
