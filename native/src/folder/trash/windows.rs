//! One Windows Shell operation, in its own STA. No permanent-delete command.
//! A progress sink vetoes destructive operations before the Shell starts.
//! The independent hard-link guard covers a missing/ambiguous Shell receipt.
mod undo;
use super::guard::{self, Key, Pair, Receipt};
use ::windows::{
    Win32::{
        Foundation::E_ABORT,
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
            CoUninitialize,
        },
        UI::Shell::{
            FOF_ALLOWUNDO, FOF_NOERRORUI, FOF_SILENT, FOF_WANTNUKEWARNING, FOFX_EARLYFAILURE,
            FOFX_RECYCLEONDELETE, FileOperation, IFileOperation, IFileOperationProgressSink,
            IFileOperationProgressSink_Impl, IShellItem, SHCreateItemFromParsingName,
            TSF_DELETE_RECYCLE_IF_POSSIBLE,
        },
    },
    core::{HRESULT, PCWSTR, Ref, Result, implement},
};
use std::{
    fs::{File, OpenOptions},
    io,
    os::windows::{ffi::OsStrExt, fs::OpenOptionsExt, io::AsRawHandle},
    path::{Component, Path, Prefix},
    sync::{Arc, Mutex},
};
pub(super) use undo::Ticket;
use windows_sys::Win32::{
    Storage::FileSystem::{
        BY_HANDLE_FILE_INFORMATION, DELETE, FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_OFFLINE,
        FILE_ATTRIBUTE_READONLY, FILE_ATTRIBUTE_REPARSE_POINT, FILE_ATTRIBUTE_SYSTEM,
        FILE_DISPOSITION_INFO, FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES,
        FileDispositionInfo, GetDriveTypeW, GetFileInformationByHandle, SetFileInformationByHandle,
    },
    System::WindowsProgramming::DRIVE_FIXED,
};

fn reject() -> io::Error {
    io::Error::other("此文件无法保证安全回收，原件未移动")
}

fn handle(path: &Path, access: u32) -> io::Result<File> {
    OpenOptions::new()
        .access_mode(access)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
}
fn identity(file: &File) -> io::Result<(Key, u64)> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: file owns the live handle and info is a full writable output.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let index = (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow);
    let bad = FILE_ATTRIBUTE_DIRECTORY
        | FILE_ATTRIBUTE_REPARSE_POINT
        | FILE_ATTRIBUTE_READONLY
        | FILE_ATTRIBUTE_OFFLINE
        | FILE_ATTRIBUTE_SYSTEM;
    if info.dwFileAttributes & bad != 0 || index == 0 {
        return Err(reject());
    }
    Ok((
        Key(u64::from(info.dwVolumeSerialNumber), index),
        u64::from(info.nNumberOfLinks),
    ))
}

pub(super) fn inspect(path: &Path) -> io::Result<(Key, u64)> {
    identity(&handle(path, FILE_READ_ATTRIBUTES)?)
}

pub(super) fn remove_spare(path: &Path, key: Key) -> io::Result<()> {
    // Only ever called for the app-created second name. Use one handle for
    // the last identity check and unlink, even if the pathname changes.
    let file = handle(path, FILE_READ_ATTRIBUTES | DELETE)?;
    let (actual, n) = identity(&file)?;
    if key != actual || n < 2 {
        return Err(reject());
    }
    let disposition = FILE_DISPOSITION_INFO { DeleteFile: true };
    // SAFETY: the matching temporary link is still open. The typed input
    // structure and its exact byte count live through the synchronous call.
    if unsafe {
        SetFileInformationByHandle(
            file.as_raw_handle(),
            FileDispositionInfo,
            (&raw const disposition).cast(),
            size_of::<FILE_DISPOSITION_INFO>() as u32,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

fn shell_path(path: &Path) -> io::Result<Vec<u16>> {
    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return Err(reject());
    };
    let letter = match prefix.kind() {
        Prefix::Disk(x) | Prefix::VerbatimDisk(x) => x,
        _ => return Err(reject()),
    };
    if parts.next() != Some(Component::RootDir) {
        return Err(reject());
    }
    let root = [u16::from(letter), 58, 92, 0];
    // SAFETY: root is an owned NUL-terminated local drive root.
    if unsafe { GetDriveTypeW(root.as_ptr()) } != DRIVE_FIXED {
        return Err(reject());
    }
    let mut wide = root[..3].to_vec();
    for component in parts {
        let Component::Normal(name) = component else {
            return Err(reject());
        };
        if wide.len() > 3 {
            wide.push(92)
        }
        let start = wide.len();
        wide.extend(name.encode_wide());
        if wide.len() > 240
            || wide.len() == start
            || wide[start..]
                .iter()
                .any(|n| matches!(n, 0..=31 | 42 | 47 | 58 | 63 | 92))
            || matches!(wide.last(), Some(32 | 46))
        {
            return Err(reject());
        }
    }
    wide.push(0);
    Ok(wide)
}

#[implement(IFileOperationProgressSink)]
struct RecycleOnly {
    state: Arc<Receipt>,
    pair: Pair,
    recycled: Arc<Mutex<Option<undo::Recycled>>>,
}
fn veto() -> Result<()> {
    Err(E_ABORT.into())
}

#[allow(non_snake_case)]
impl IFileOperationProgressSink_Impl for RecycleOnly_Impl {
    fn PreDeleteItem(&self, flags: u32, item: Ref<IShellItem>) -> Result<()> {
        let can_recycle = !item.is_null() && flags & TSF_DELETE_RECYCLE_IF_POSSIBLE.0 as u32 != 0;
        if !self.state.approve(can_recycle, self.pair.intact()) {
            return veto();
        }
        Ok(())
    }
    fn PostDeleteItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        hr: HRESULT,
        created: Ref<IShellItem>,
    ) -> Result<()> {
        if !self.state.record(hr.is_ok(), !created.is_null()) {
            return veto();
        }
        // A valid recycle receipt can still lack the capabilities needed
        // for an app undo. Never treat that as a failed recycle.
        if let Some(item) = created.as_ref()
            && let Some(id) = undo::Recycled::capture(item)
            && let Ok(mut result) = self.recycled.lock()
        {
            *result = Some(id);
        }
        Ok(())
    }
    fn StartOperations(&self) -> Result<()> {
        Ok(())
    }
    fn FinishOperations(&self, hr: HRESULT) -> Result<()> {
        hr.ok()
    }
    fn UpdateProgress(&self, _: u32, _: u32) -> Result<()> {
        Ok(())
    }
    fn ResetTimer(&self) -> Result<()> {
        Ok(())
    }
    fn PauseTimer(&self) -> Result<()> {
        Ok(())
    }
    fn ResumeTimer(&self) -> Result<()> {
        Ok(())
    }
    fn PreRenameItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> Result<()> {
        veto()
    }
    fn PostRenameItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> Result<()> {
        veto()
    }
    fn PreMoveItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
    ) -> Result<()> {
        veto()
    }
    fn PostMoveItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> Result<()> {
        veto()
    }
    fn PreCopyItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
    ) -> Result<()> {
        veto()
    }
    fn PostCopyItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> Result<()> {
        veto()
    }
    fn PreNewItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> Result<()> {
        veto()
    }
    fn PostNewItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: &PCWSTR,
        _: u32,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> Result<()> {
        veto()
    }
}

fn recycle(path: &[u16], pair: Pair) -> Result<Option<undo::Recycled>> {
    let state = Arc::new(Receipt::default());
    let recycled = Arc::new(Mutex::new(None));
    let sink: IFileOperationProgressSink = RecycleOnly {
        state: state.clone(),
        pair,
        recycled: recycled.clone(),
    }
    .into();
    // SAFETY: this thread owns an initialized STA, path is NUL-terminated
    // and every COM pointer is released before leaving the apartment.
    unsafe {
        let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(path.as_ptr()), None)?;
        let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
        op.SetOperationFlags(
            FOFX_RECYCLEONDELETE
                | FOF_ALLOWUNDO
                | FOF_WANTNUKEWARNING
                | FOF_NOERRORUI
                | FOFX_EARLYFAILURE
                | FOF_SILENT,
        )?;
        op.DeleteItem(&item, &sink)?;
        op.PerformOperations()?;
        if !state.confirmed(op.GetAnyOperationsAborted()?.as_bool()) {
            return Err(E_ABORT.into());
        }
        Ok(recycled.lock().ok().and_then(|mut id| id.take()))
    }
}

// No COM pointers cross an apartment boundary. A worker returns only
// ordinary owned data, including an opaque copy of a Shell identifier.
fn apartment<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Option<T> {
    std::thread::Builder::new()
        .name("recycle-file".into())
        .spawn(move || {
            // SAFETY: this new thread has its own STA and balances every
            // successful CoInitializeEx after dropping all interface pointers.
            unsafe {
                CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().ok()?;
                let result = f().ok();
                CoUninitialize();
                result
            }
        })
        .ok()?
        .join()
        .ok()?
}

pub(super) fn send(path: &Path, folder: bool) -> io::Result<Option<super::Receipt>> {
    if folder {
        return Err(reject());
    }
    let name = shell_path(path)?;
    let mut pending = None;
    guard::run(path, |pair| {
        let pair = pair.clone();
        let key = pair.key;
        if let Some(item) = apartment(move || recycle(&name, pair)) {
            pending = item.map(|id| (id, key));
            true
        } else {
            false
        }
    })?;
    // Final verification must happen after the guard has removed its
    // spare hard link. The recycled file should now have just one name.
    Ok(pending.and_then(|(id, key)| id.receipt(path, key)))
}
