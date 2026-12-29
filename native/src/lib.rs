//! File I/O shared by the desktop editor and standalone measurements.
pub mod convert;
pub mod document;
#[cfg(target_os = "macos")]
pub mod finder_images;
pub mod headings;
mod image;
pub mod metrics;
pub mod pdf_copy;
pub mod scan;

pub mod uploader;
