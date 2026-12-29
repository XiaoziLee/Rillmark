//! Keep only the opaque identifier of the Shell item supplied by the
//! completed recycle operation. Never enumerate the bin, parse its private
//! metadata, or infer an item from its original name.
use super::{
    super::{Identity, Receipt, Url, denied, identity, stage},
    Key, apartment, handle, inspect, shell_path,
};
use ::windows::{
    Win32::{
        Foundation::E_ABORT,
        System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, CoTaskMemFree},
        UI::Shell::{
            FOF_NOERRORUI, FOF_RENAMEONCOLLISION, FOF_SILENT, FOFX_EARLYFAILURE,
            FOLDERID_RecycleBinFolder, FileOperation, IFileOperation, IFileOperationProgressSink,
            ILGetSize, ILIsParent, IShellItem, SHCreateItemFromIDList, SHCreateItemFromParsingName,
            SHGetIDListFromObject, SHGetKnownFolderIDList, SIGDN_FILESYSPATH,
        },
    },
    core::{PCWSTR, Result, w},
};
use std::{
    ffi::OsString,
    io,
    os::windows::{ffi::OsStringExt, io::AsRawHandle},
    path::{Path, PathBuf},
};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_BASIC_INFO, FILE_READ_ATTRIBUTES, FileBasicInfo, GetFileInformationByHandleEx,
};

// Pair the volume and file index with NTFS change time. A rewrite followed
// by restoring the old last-write time must invalidate the receipt too.
fn stamp(path: &Path, key: Key) -> io::Result<i64> {
    let file = handle(path, FILE_READ_ATTRIBUTES)?;
    if super::identity(&file)? != (key, 1) {
        return Err(denied());
    }
    let mut info = FILE_BASIC_INFO::default();
    // SAFETY: the handle remains open and the output buffer exactly matches
    // the requested information class.
    if unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            FileBasicInfo,
            (&raw mut info).cast(),
            size_of::<FILE_BASIC_INFO>() as u32,
        )
    } == 0
        || info.ChangeTime <= 0
    {
        return Err(denied());
    }
    Ok(info.ChangeTime)
}

#[derive(Clone)]
pub(super) struct Recycled(Vec<u32>);
impl Recycled {
    pub(super) fn capture(item: &IShellItem) -> Option<Self> {
        // SAFETY: the post-delete callback owns item for this call. The
        // PIDL and its size come from the Shell. Copy exactly the returned
        // bytes to aligned, owned memory and release the Shell allocation.
        unsafe {
            let list = SHGetIDListFromObject(item).ok()?;
            if list.is_null() {
                return None;
            }
            let size = ILGetSize(Some(list)) as usize;
            let result = (3..=65536).contains(&size).then(|| {
                let mut words = vec![0u32; size.div_ceil(4)];
                std::ptr::copy_nonoverlapping(list.cast::<u8>(), words.as_mut_ptr().cast(), size);
                Self(words)
            });
            CoTaskMemFree(Some(list.cast()));
            result
        }
    }

    fn resolve(&self) -> Result<(IShellItem, PathBuf)> {
        // SAFETY: list is a private, immutable copy of a complete Shell
        // PIDL with its terminator. Both task-allocated results are freed
        // inside this apartment. No virtual parsing name is used as a path.
        unsafe {
            let list = self.0.as_ptr().cast();
            let root = SHGetKnownFolderIDList(&FOLDERID_RecycleBinFolder, 0, None)?;
            if root.is_null() {
                return Err(E_ABORT.into());
            }
            let recycled = ILIsParent(root, list, true).as_bool();
            CoTaskMemFree(Some(root.cast()));
            if !recycled {
                return Err(E_ABORT.into());
            }
            let item: IShellItem = SHCreateItemFromIDList(list)?;
            let name = item.GetDisplayName(SIGDN_FILESYSPATH)?;
            if name.is_null() {
                return Err(E_ABORT.into());
            }
            let path = PathBuf::from(OsString::from_wide(name.as_wide()));
            CoTaskMemFree(Some(name.0.cast()));
            shell_path(&path).map_err(|_| E_ABORT)?;
            Ok((item, path.canonicalize().map_err(|_| E_ABORT)?))
        }
    }

    pub(super) fn receipt(self, original: &Path, key: Key) -> Option<Receipt> {
        let id = self.clone();
        let bin = apartment(move || id.resolve().map(|(_, path)| path))?;
        if bin == original {
            return None;
        }
        let change = stamp(&bin, key).ok()?;
        Some(Receipt {
            url: Url::from_file_path(&bin).ok()?,
            ticket: Some(Ticket {
                original: original.to_owned(),
                bin,
                id: self,
                key,
                change,
            }),
        })
    }
}

#[derive(Clone)]
pub(in super::super) struct Ticket {
    original: PathBuf,
    bin: PathBuf,
    id: Recycled,
    key: Key,
    change: i64,
}
impl Ticket {
    pub(in super::super) fn verify(&self, path: &Path) -> io::Result<()> {
        if path != self.bin || stamp(path, self.key)? != self.change {
            return Err(denied());
        }
        Ok(())
    }
    fn move_to(&self, dir: &Path) -> Result<()> {
        if dir.canonicalize().map_err(|_| E_ABORT)? != dir {
            return Err(E_ABORT.into());
        }
        let directory = shell_path(dir).map_err(|_| E_ABORT)?;
        let (item, path) = self.id.resolve()?;
        // SAFETY: the STA owns all COM references and the NUL-terminated
        // destination path until the operation completes. Queue a single
        // move, never a direct write to the requested final destination.
        unsafe {
            let destination: IShellItem =
                SHCreateItemFromParsingName(PCWSTR(directory.as_ptr()), None)?;
            let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
            op.SetOperationFlags(
                FOF_NOERRORUI | FOFX_EARLYFAILURE | FOF_SILENT | FOF_RENAMEONCOLLISION,
            )?;
            op.MoveItem(
                &item,
                &destination,
                w!("restored"),
                None::<&IFileOperationProgressSink>,
            )?;
            self.verify(&path).map_err(|_| E_ABORT)?;
            op.PerformOperations()?;
            if op.GetAnyOperationsAborted()?.as_bool() {
                return Err(E_ABORT.into());
            }
        }
        Ok(())
    }
    pub(in super::super) fn restore(&self, target: &Path, expected: &Identity) -> io::Result<()> {
        if self.original != target {
            return Err(denied());
        }
        let parent = target.parent().ok_or_else(denied)?;
        let before = identity(parent)?;
        stage::restore(
            &self.bin,
            target,
            |dir| {
                let job = self.clone();
                let dir = dir.to_owned();
                apartment(move || job.move_to(&dir)).is_some()
            },
            |file| {
                identity(parent).is_ok_and(|now| now.same_node(&before))
                    && inspect(file).is_ok_and(|id| id == (self.key, 1))
                    && identity(file).is_ok_and(|now| now.same_moved(expected))
            },
        )
    }
}
