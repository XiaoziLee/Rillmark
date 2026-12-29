//! Append an outline and document information to one explicitly selected
//! print output. Never re-encode content streams or write to the input path.
use crate::document::Stamp;
use lopdf::{
    Dictionary, Document, IncrementalDocument, LoadOptions, Object, ObjectId, dictionary,
    text_string,
};
use serde::Deserialize;
use std::{
    fs::{self, File},
    io::{BufWriter, Read, Write},
    path::Path,
};
const SESSION: &[u8] = b"urn:rillmark:print:";
const INVALID: &str = "无法读取 PDF 结构，请重新打印完整文稿";
const MISMATCH: &str = "该 PDF 与本次打印不匹配，或标题定位信息不完整";
const MAX_BYTES: usize = 128 * 1024 * 1024;
type Result<T> = std::result::Result<T, &'static str>;
trait Pdf<T> {
    fn pdf(self) -> Result<T>;
}
impl<T> Pdf<T> for lopdf::Result<T> {
    fn pdf(self) -> Result<T> {
        self.map_err(|_| INVALID)
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    level: u8,
    title: String,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Fields {
    title: String,
    author: String,
    subject: String,
    creator: String,
    keywords: String,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    stamp: String,
    fields: Fields,
    headings: Vec<Entry>,
}
impl Plan {
    pub fn has_headings(&self) -> bool {
        !self.headings.is_empty()
    }

    pub fn check(&self) -> Result<()> {
        if self.stamp.len() != 32
            || !self.stamp.bytes().all(|b| b.is_ascii_hexdigit())
            || self.headings.len() > 20000
            || self.headings.iter().any(|e| {
                !(1..=6).contains(&e.level)
                    || e.title.trim().is_empty()
                    || e.title.len() > 4096
                    || e.title.contains('\0')
            })
            || self.headings.iter().map(|e| e.title.len()).sum::<usize>() > 4 * 1024 * 1024
        {
            return Err("书签信息无效或过长");
        }
        if self
            .fields
            .pairs()
            .iter()
            .any(|(_, v)| v.len() > 2048 || v.contains('\0'))
        {
            return Err("文稿信息过长或无效");
        }
        Ok(())
    }
}
impl Fields {
    fn pairs(&self) -> [(&str, &str); 5] {
        [
            ("Title", &self.title),
            ("Author", &self.author),
            ("Subject", &self.subject),
            ("Creator", &self.creator),
            ("Keywords", &self.keywords),
        ]
    }
}

fn validate(doc: &Document) -> Result<()> {
    if doc.is_encrypted() || doc.encryption_state.is_some() || doc.trailer.has(b"Encrypt") {
        return Err("不处理加密 PDF");
    }
    if doc.xref_recovery.is_some() || doc.xref_start == 0 || doc.max_id > 1_000_000 {
        return Err(INVALID);
    }
    let root = doc.catalog().pdf()?;
    if root.has(b"Perms")
        || root.has(b"AcroForm")
        || root.has(b"DSS")
        || doc
            .objects
            .values()
            .filter_map(|o| o.as_dict().ok())
            .any(|d| {
                d.has(b"ByteRange")
                    || d.has_type(b"Sig")
                    || d.has_type(b"DocTimeStamp")
                    || d.get(b"FT").and_then(Object::as_name).ok() == Some(b"Sig")
            })
    {
        return Err("不处理签名或表单 PDF");
    }
    if root.has(b"Outlines") {
        return Err("已有书签，为保留原目录未生成副本");
    }
    if root.has(b"Metadata") {
        return Err("已有嵌入的文档属性，未生成副本");
    }
    Ok(())
}

// Get only our own invisible link controls. Existing ordinary links, local
// destinations, and annotations stay as their original direct or indirect values.
fn marker(doc: &Document, link: &Object, prefix: &[u8]) -> Result<Option<(usize, f64, f64)>> {
    let dict = doc.dereference(link).pdf()?.1.as_dict().pdf()?;
    if dict.get(b"Subtype").and_then(Object::as_name).ok() != Some(b"Link") || !dict.has(b"A") {
        return Ok(None);
    }
    let act = dict.get_deref(b"A", doc).pdf()?.as_dict().pdf()?;
    if act.get(b"S").and_then(Object::as_name).ok() != Some(b"URI") {
        return Ok(None);
    }
    let uri = act.get_deref(b"URI", doc).pdf()?.as_str().pdf()?;
    if !uri.starts_with(SESSION) {
        return Ok(None);
    }
    let i = uri
        .strip_prefix(prefix)
        .and_then(|part| std::str::from_utf8(part).ok())
        .and_then(|part| part.parse().ok())
        .ok_or(MISMATCH)?;
    let rect = dict.get_deref(b"Rect", doc).pdf()?.as_array().pdf()?;
    let [x0, y0, x1, y1] = rect.as_slice() else {
        return Err(INVALID);
    };
    let x = x0.as_float_f64().pdf()?.min(x1.as_float_f64().pdf()?);
    let y = y0.as_float_f64().pdf()?.max(y1.as_float_f64().pdf()?);
    if !x.is_finite() || !y.is_finite() {
        return Err(INVALID);
    }
    Ok(Some((i, x, y)))
}

fn collect(doc: &Document, update: &mut Document, plan: &Plan) -> Result<Vec<Object>> {
    let prefix = format!("urn:rillmark:print:{}:", plan.stamp);
    let mut destinations = vec![Object::Null; plan.headings.len().max(1)];
    let mut page_numbers = vec![0; destinations.len()];
    for (number, page) in doc.get_pages() {
        let source = doc.get_dictionary(page).pdf()?;
        if !source.has(b"Annots") {
            continue;
        }
        let links = source.get_deref(b"Annots", doc).pdf()?.as_array().pdf()?;
        let mut keep = Vec::new();
        for link in links {
            if let Some((index, x, y)) = marker(doc, link, prefix.as_bytes())? {
                let entry = destinations.get_mut(index).ok_or(MISMATCH)?;
                if !matches!(entry, Object::Null) {
                    return Err(MISMATCH);
                }
                *entry = Object::Array(vec![
                    page.into(),
                    "XYZ".into(),
                    x.into(),
                    y.into(),
                    0.into(),
                ]);
                page_numbers[index] = number;
            } else {
                keep.push(link.clone())
            }
        }
        if keep.len() != links.len() {
            let mut dictionary = source.clone();
            if keep.is_empty() {
                dictionary.remove(b"Annots");
            } else {
                dictionary.set("Annots", keep)
            }
            update.set_object(page, dictionary);
        }
    }
    if page_numbers.contains(&0) || !page_numbers.is_sorted() {
        return Err(MISMATCH);
    }
    Ok(destinations)
}

// An omitted intermediate level attaches to the closest shallower heading.
// At most six nested calls. Count reflects visible descendants, not siblings.
fn children(
    doc: &mut Document,
    plan: &Plan,
    spots: &[Object],
    i: &mut usize,
    level: u8,
    parent: ObjectId,
) -> Result<()> {
    let begin = *i;
    let mut last = None;
    while let Some(h) = plan.headings.get(*i).filter(|h| h.level > level) {
        let id = doc.add_object(
            dictionary! {"Parent"=>parent,"Title"=>text_string(&h.title),"Dest"=>spots[*i].clone()},
        );
        if let Some(prev) = last {
            doc.get_dictionary_mut(prev).pdf()?.set("Next", id);
            doc.get_dictionary_mut(id).pdf()?.set("Prev", prev);
        } else {
            doc.get_dictionary_mut(parent).pdf()?.set("First", id)
        }
        last = Some(id);
        *i += 1;
        children(doc, plan, spots, i, h.level, id)?;
    }
    if let Some(last) = last {
        let row = doc.get_dictionary_mut(parent).pdf()?;
        row.set("Last", last);
        row.set("Count", (*i - begin) as i64);
    }
    Ok(())
}

fn prepare(bytes: Vec<u8>, plan: &Plan) -> Result<IncrementalDocument> {
    plan.check()?;
    if bytes.len() > MAX_BYTES || !bytes.starts_with(b"%PDF-") {
        return Err("请选择不超过 128 MiB 的 PDF");
    }
    if memchr::memmem::find(&bytes, b"/Encrypt").is_some() {
        return Err("不处理加密 PDF");
    }
    let options = LoadOptions {
        strict: true,
        max_decompressed_size: Some(16 * 1024 * 1024),
        ..Default::default()
    };
    let doc = Document::load_mem_with_options(&bytes, options).pdf()?;
    validate(&doc)?;
    let mut changes = Document::new_from_prev(&doc);
    let spots = collect(&doc, &mut changes, plan)?;
    if !plan.headings.is_empty() {
        let id = changes.add_object(dictionary! {"Type"=>"Outlines"});
        children(&mut changes, plan, &spots, &mut 0, 0, id)?;
        let mut catalog = doc.catalog().pdf()?.clone();
        catalog.set("Outlines", id);
        if !catalog.has(b"PageMode") {
            catalog.set("PageMode", "UseOutlines")
        }
        changes.set_object(
            doc.trailer.get(b"Root").pdf()?.as_reference().pdf()?,
            catalog,
        );
    }
    let mut info = if doc.trailer.has(b"Info") {
        doc.trailer
            .get_deref(b"Info", &doc)
            .pdf()?
            .as_dict()
            .pdf()?
            .clone()
    } else {
        Dictionary::new()
    };
    for (key, value) in plan.fields.pairs() {
        if !value.is_empty() {
            info.set(key, text_string(value))
        }
    }
    let id = changes.add_object(info);
    changes.trailer.set("Info", id);
    let mut increment = IncrementalDocument::create_from(bytes, doc);
    increment.new_document = changes;
    Ok(increment)
}

fn pdf_name(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
}

fn snapshot(path: &Path) -> Result<Stamp> {
    let meta = fs::symlink_metadata(path).map_err(|_| "无法读取选中的 PDF")?;
    if !meta.is_file() || meta.len() > MAX_BYTES as u64 || !pdf_name(path) {
        return Err("请选择不超过 128 MiB 的普通 PDF 文件");
    }
    Ok(Stamp::of(&meta))
}

// The publication step must remain no-clobber even if a new file appears
// after the save picker returns. A failed write only removes our staging file.
pub fn save_copy(input: &Path, output: &Path, plan: &Plan) -> Result<()> {
    plan.check()?;
    if !pdf_name(output) {
        return Err("副本文件名需以 .pdf 结尾");
    }
    const NEW: &str = "请选择新的 PDF 文件名，原件和已有文件均不会被覆盖";
    if output.try_exists().map_err(|_| NEW)? {
        return Err(NEW);
    }
    let before = snapshot(input)?;
    let source = File::open(input).map_err(|_| "无法读取 PDF")?;
    const CHANGED: &str = "选中的 PDF 已变更，请重试";
    if Stamp::of(&source.metadata().map_err(|_| CHANGED)?) != before {
        return Err(CHANGED);
    }
    let mut bytes = Vec::new();
    source
        .take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "未能完整读取 PDF")?;
    let mut revision = prepare(bytes, plan)?;
    let dir = output.parent().ok_or(NEW)?;
    const WRITE: &str = "无法写入 PDF 副本，请检查目录权限和可用空间";
    let mut stage = tempfile::NamedTempFile::new_in(dir).map_err(|_| WRITE)?;
    {
        let mut writer = BufWriter::new(&mut stage);
        revision
            .save_to(&mut writer)
            .and_then(|_| writer.flush())
            .map_err(|_| WRITE)?;
    }
    stage.as_file().sync_all().map_err(|_| WRITE)?;
    if before != snapshot(input)? {
        return Err(CHANGED);
    }
    stage.persist_noclobber(output).map_err(|e| {
        if e.error.kind() == std::io::ErrorKind::AlreadyExists {
            NEW
        } else {
            WRITE
        }
    })?;
    Ok(())
}

#[cfg(test)]
mod tests;
