//! Only replace an existing, revalidated file, never unlink it first.
//! All temporary documents live on the same volume as the destination.
use super::Stamp;
use std::{fs::File, io, path::Path};
use tempfile::NamedTempFile;

#[cfg(unix)]
pub(super) fn stage(dir: &Path) -> io::Result<NamedTempFile> {
    NamedTempFile::new_in(dir)
}

#[cfg(unix)]
pub(super) fn commit(
    temp: NamedTempFile,
    path: &Path,
    _stamp: &Stamp,
    _locks: impl Sized,
) -> io::Result<File> {
    temp.persist(path).map_err(|e| e.error)
}

#[cfg(windows)]
pub(super) use win::{commit, stage};

#[cfg(windows)]
mod win {
    use super::*;
    use std::os::windows::{
        ffi::OsStrExt,
        fs::OpenOptionsExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    };
    use windows_sys::Win32::{
        Foundation::{
            ERROR_ALREADY_EXISTS, ERROR_CALL_NOT_IMPLEMENTED, ERROR_INVALID_FUNCTION,
            ERROR_INVALID_PARAMETER, ERROR_NOT_SUPPORTED, GetLastError, SetLastError,
        },
        Storage::FileSystem::{
            DELETE, FILE_GENERIC_READ, FILE_GENERIC_WRITE, FILE_RENAME_INFO, FileRenameInfoEx,
            SetFileInformationByHandle,
        },
        System::Threading::CreateEventW,
    };

    // Rename by handle needs DELETE access to the staged file. Do not
    // create it with FILE_ATTRIBUTE_TEMPORARY: this handle may become the
    // permanent document without passing through tempfile's persist().
    pub(in crate::document) fn stage(dir: &Path) -> io::Result<NamedTempFile> {
        tempfile::Builder::new().make_in(dir, |name| {
            File::options()
                .read(true)
                .write(true)
                .create_new(true)
                .access_mode(FILE_GENERIC_READ | FILE_GENERIC_WRITE | DELETE)
                .open(name)
        })
    }

    // Keep an independent writer slot while a legacy filesystem needs
    // the last target handle closed. Nobody waits or owns a mutex across
    // threads. The last OwnedHandle drop also releases the slot on exit.
    fn reserve(stamp: &Stamp) -> io::Result<OwnedHandle> {
        let name: Vec<_> = stamp.writer_name()?.encode_utf16().chain([0]).collect();
        // SAFETY: default security attributes, terminated UTF-16 name.
        // Read last error before any other call can change it.
        let (handle, error) = unsafe {
            SetLastError(0);
            let handle = CreateEventW(std::ptr::null(), 1, 0, name.as_ptr());
            (handle, GetLastError())
        };
        if handle.is_null() {
            return Err(io::Error::from_raw_os_error(error as i32));
        }
        // SAFETY: each successful CreateEventW returns a new owned handle.
        let slot = unsafe { OwnedHandle::from_raw_handle(handle) };
        if error == ERROR_ALREADY_EXISTS {
            return Err(io::Error::other("另一窗口正在提交保存，请稍后重试"));
        }
        Ok(slot)
    }

    fn rename(file: &File, path: &Path) -> io::Result<()> {
        const REPLACE: u32 = 1;
        const POSIX: u32 = 2;
        let path: Vec<_> = path.as_os_str().encode_wide().collect();
        let len = u32::try_from(path.len() * 2).map_err(|_| io::ErrorKind::InvalidInput)?;
        let offset = std::mem::offset_of!(FILE_RENAME_INFO, FileName);
        let size = size_of::<FILE_RENAME_INFO>() + len as usize;
        let count = u32::try_from(size).map_err(|_| io::ErrorKind::InvalidInput)?;
        let mut buf = vec![0usize; size.div_ceil(size_of::<usize>())];
        let ptr = buf.as_mut_ptr().cast::<FILE_RENAME_INFO>();
        // SAFETY: the buffer is pointer-aligned, zero-filled, and large
        // enough for the fixed header plus the UTF-16 name and terminator.
        // FileNameLength counts bytes without the terminator. A full path
        // needs a null RootDirectory. Both buffers outlive the system call.
        let ok = unsafe {
            (*ptr).Anonymous.Flags = REPLACE | POSIX;
            (*ptr).FileNameLength = len;
            std::ptr::copy_nonoverlapping(
                path.as_ptr(),
                ptr.cast::<u8>().add(offset).cast::<u16>(),
                path.len(),
            );
            SetFileInformationByHandle(file.as_raw_handle(), FileRenameInfoEx, ptr.cast(), count)
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    fn legacy(
        temp: NamedTempFile,
        path: &Path,
        stamp: &Stamp,
        locks: impl Sized,
    ) -> io::Result<File> {
        drop(locks);
        if Stamp::at_path(path)? != *stamp
            || Stamp::at_path(temp.path())? != Stamp::of_file(temp.as_file())?
        {
            return Err(io::Error::other("提交期间文件状态已变，未替换原件"));
        }
        temp.persist(path).map_err(|e| e.error)
    }

    pub(in crate::document) fn commit(
        mut temp: NamedTempFile,
        path: &Path,
        stamp: &Stamp,
        locks: impl Sized,
    ) -> io::Result<File> {
        let _slot = reserve(stamp)?;
        if Stamp::at_path(path)? != *stamp {
            return Err(io::Error::other("保存目标已改变，原文没有被覆盖"));
        }
        match rename(temp.as_file(), path) {
            Ok(()) => {
                // The handle already refers to the committed document.
                // Never remove another file that reused the temporary name.
                temp.disable_cleanup(true);
                Ok(temp.into_parts().0)
            }
            Err(e)
                if matches!(
                    e.raw_os_error().map(|v| v as u32),
                    Some(
                        ERROR_INVALID_PARAMETER
                            | ERROR_INVALID_FUNCTION
                            | ERROR_NOT_SUPPORTED
                            | ERROR_CALL_NOT_IMPLEMENTED
                    )
                ) =>
            {
                legacy(temp, path, stamp, locks)
            }
            Err(e) => Err(e),
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use crate::document::save_lock;
        use std::{fs, io::Write};

        #[test]
        fn writer_slot_survives_target_close_and_releases_on_drop() {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("两次提交.md");
            fs::write(&path, b"old").unwrap();
            let reader = save_lock::open(&path).unwrap();
            let stamp = Stamp::of_file(&reader).unwrap();
            let slot = reserve(&stamp).unwrap();
            drop(reader);
            let next = Stamp::at_path(&path).unwrap();
            assert!(reserve(&next).is_err());
            drop(slot);
            assert!(reserve(&next).is_ok());
        }

        #[test]
        fn legacy_rechecks_the_entry_after_releasing_its_handles() {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("重试.md");
            fs::write(&path, b"old").unwrap();
            let held = save_lock::open(&path).unwrap();
            let stamp = Stamp::of_file(&held).unwrap();
            let mut temp = stage(dir.path()).unwrap();
            temp.write_all(b"user text").unwrap();
            temp.as_file().sync_all().unwrap();
            drop(held);
            fs::rename(&path, dir.path().join("original.md")).unwrap();
            fs::write(&path, b"new").unwrap();
            assert!(legacy(temp, &path, &stamp, ()).is_err());
            assert_eq!(fs::read(&path).unwrap(), b"new");
            assert_eq!(fs::read(dir.path().join("original.md")).unwrap(), b"old");
            assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
            let held = save_lock::open(&path).unwrap();
            let current = Stamp::of_file(&held).unwrap();
            let mut retry = stage(dir.path()).unwrap();
            retry.write_all(b"retried").unwrap();
            retry.as_file().sync_all().unwrap();
            let prepared = Stamp::of_file(retry.as_file()).unwrap();
            let written = legacy(retry, &path, &current, held).unwrap();
            assert_eq!(
                prepared.moved(&written, &path).unwrap(),
                Stamp::at_path(&path).unwrap()
            );
            assert_eq!(fs::read(&path).unwrap(), b"retried");
        }
    }
}
