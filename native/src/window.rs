//! Independent, bounded reads for continuous editing. Jobs carry both the
//! renderer identity and the native file generation. No job owns an edit lock.
use super::{
    Request,
    document::{Document, PageIndex},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{io, sync::Arc};

const IN_FLIGHT: usize = 4;

#[derive(Debug, Deserialize, Clone, Copy)]
pub struct Span {
    pub id: u64,
    #[serde(default, deserialize_with = "unsigned")]
    first: Option<u64>,
    #[serde(default, deserialize_with = "unsigned")]
    count: Option<u64>,
}

// Retain the correlation id for negative, fractional or missing bounds.
fn unsigned<'de, D: serde::Deserializer<'de>>(de: D) -> Result<Option<u64>, D::Error> {
    Ok(Value::deserialize(de)?.as_u64())
}

#[derive(Debug, Clone, Copy)]
pub struct Query {
    pub span: Span,
    pub document_id: u64,
    pub version: u64,
    pub channel: Channel,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Channel {
    Text,
    Index,
    Headings,
    Metrics,
    Math,
    References,
}

pub enum Scan {
    Index(Vec<super::document::Patch>, bool),
    Math(
        Option<Box<super::document::MathCursor>>,
        Vec<super::document::Patch>,
    ),
    References(
        Option<Box<super::document::ScanCursor>>,
        Vec<super::document::Patch>,
    ),
    Headings(
        Box<rillmark_native::headings::Scanner>,
        Vec<super::document::Patch>,
    ),
    Metrics(
        rillmark_native::metrics::Metrics,
        bool,
        Vec<super::document::Patch>,
    ),
}

#[derive(Serialize)]
struct Response<T> {
    #[serde(rename = "type")]
    kind: &'static str,
    id: u64,
    #[serde(rename = "documentId")]
    document_id: u64,
    pages: T,
}

impl Query {
    fn kind(self) -> &'static str {
        match self.channel {
            Channel::Text => "windowData",
            Channel::Index => "indexData",
            Channel::Headings => "headingData",
            Channel::Metrics => "metricsData",
            Channel::Math => "mathData",
            Channel::References => "referenceData",
        }
    }

    pub fn error(self, message: impl std::fmt::Display) -> Value {
        json!({"type":self.kind(), "id":self.span.id, "documentId":self.document_id,
               "message":message.to_string()})
    }

    fn encode(self, pages: impl Serialize) -> io::Result<String> {
        // Serialize on the worker too. Escaped text can be several times the
        // original size and would otherwise stall the window's event loop.
        Ok(serde_json::to_string(&Response {
            kind: self.kind(),
            id: self.span.id,
            document_id: self.document_id,
            pages,
        })?)
    }
}

#[derive(Debug)]
pub struct Done {
    query: Query,
    json: String,
}

#[derive(Default)]
pub struct Queue {
    // A long index walk must never occupy a text read slot.
    pending: [usize; 6],
    index: Option<Arc<PageIndex>>,
}

impl Drop for Queue {
    fn drop(&mut self) {
        if let Some(index) = &self.index {
            index.cancel();
        }
    }
}

impl Queue {
    pub fn start(
        &mut self,
        query: Query,
        doc: Option<&Document>,
        scan: Option<Scan>,
        complete: impl FnOnce(Request) + Send + 'static,
    ) -> Option<Value> {
        let Some(doc) = doc.filter(|d| d.is_paged()) else {
            return Some(query.error("当前文档未分页"));
        };
        let (Some(first), Some(count)) = (query.span.first, query.span.count) else {
            return Some(query.error("读取窗口需要有效的起始页和页数"));
        };
        if (scan.is_none() || query.channel == Channel::Index)
            && let Err(error) = doc.window_range(first, count)
        {
            return Some(query.error(error));
        }
        let slot = query.channel as usize;
        if self.pending[slot] >= IN_FLIGHT {
            return Some(query.error("正在读取其他窗口，请稍后重试"));
        }
        let index = if query.channel == Channel::Index {
            if self.index.is_none() {
                self.index = match PageIndex::new(doc) {
                    Ok(index) => Some(Arc::new(index)),
                    Err(e) => return Some(query.error(e)),
                };
            }
            self.index.clone()
        } else {
            None
        };
        let doc = doc.clone();
        let worker = std::thread::Builder::new()
            .name(query.kind().into())
            .spawn(move || {
                let json = std::panic::catch_unwind(|| {
                    if let Some(task) = scan {
                        match task {
                            Scan::Index(patches,with_math) => {
                                let index = index.ok_or_else(||io::Error::other("索引不可用"))?;
                                if with_math {
                                    query.encode(index.lookup(first, count, patches, true)?)
                                } else {
                                    query.encode(index.read_edited(first,count,patches)?)
                                }
                            }
                            Scan::Math(cursor, patches) =>
                                query.encode(doc.math_pages(first, count, cursor.map(|c| *c), patches)?),
                            Scan::References(cursor, patches) =>
                                query.encode(doc.reference_pages(first, count, cursor.map(|c| *c), patches)?),
                            Scan::Headings(mut scanner,patches) => {
                                let (rows,next) = doc.headings(first,count,&mut scanner,patches)?;
                                Ok(json!({"type":"headingData","id":query.span.id,"documentId":query.document_id,
                                      "scanner":scanner,"next":next,"headings":rows}).to_string())
                            }
                            Scan::Metrics(metrics,lines_only,patches) =>
                                query.encode(doc.metrics(first,count,metrics,lines_only,patches)?),
                        }
                    } else if let Some(index) = index {
                        query.encode(index.read(first, count)?)
                    } else {
                        query.encode(doc.read_window(first, count)?)
                    }
                })
                .unwrap_or_else(|_| Err(io::Error::other("读取窗口中断")))
                .unwrap_or_else(|error| query.error(error).to_string());
                complete(Request::WindowDone(Done { query, json }));
            });
        if worker.is_err() {
            return Some(query.error("暂时无法读取窗口"));
        }
        self.pending[slot] += 1;
        None
    }

    pub fn finish(&mut self, done: Done, document_id: u64, version: u64) -> String {
        let query = done.query;
        if query.version != version || query.document_id != document_id {
            return query.error("文档已更改").to_string();
        }
        self.pending[query.channel as usize] -= 1;
        done.json
    }
}
