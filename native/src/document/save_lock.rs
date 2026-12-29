//! The writer makes a separate file. Its input must stay readable by
//! independent page, search and index handles until the final rename.
use std::{fs::File, io};

// Deny other write handles throughout staging, even on filesystems that
// do not enforce all byte-range locks. Existing writers make the open fail.
// SHARE_DELETE is required to revalidate a replacement at commit time.
pub(super) fn open(path: &std::path::Path) -> io::Result<File> {
    let mut options = File::options();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_DELETE, FILE_SHARE_READ};
        options.share_mode(FILE_SHARE_DELETE | FILE_SHARE_READ);
    }
    let file = options.open(path)?;
    lock(&file)?;
    Ok(file)
}

pub(super) fn lock(file: &File) -> io::Result<()> {
    acquire(file).map_err(|_| io::Error::other("文件正在使用，无法取得保存锁。请稍后重试"))
}

#[cfg(not(windows))]
fn acquire(file: &File) -> io::Result<()> {
    file.try_lock().map_err(Into::into)
}

#[cfg(windows)]
fn acquire(file: &File) -> io::Result<()> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::{
        Storage::FileSystem::{LOCKFILE_EXCLUSIVE_LOCK, LOCKFILE_FAIL_IMMEDIATELY, LockFileEx},
        System::IO::{OVERLAPPED, OVERLAPPED_0, OVERLAPPED_0_0},
    };

    // Windows enforces byte locks even on other handles in this process.
    // Take the exclusive writer slot beyond the data and a shared lock on
    // the contents. Readers may continue, competing writers cannot enter.
    // Both ranges stay within signed file offsets. On failure the caller
    // drops the fresh descriptor, releasing any lock already acquired.
    const SLOT: u64 = (i64::MAX - 1) as u64;
    if file.metadata()?.len() > SLOT {
        return Err(io::ErrorKind::FileTooLarge.into());
    }
    for (start, len, mode) in [(SLOT, 1, LOCKFILE_EXCLUSIVE_LOCK), (0, SLOT, 0)] {
        let mut at = OVERLAPPED {
            Anonymous: OVERLAPPED_0 {
                Anonymous: OVERLAPPED_0_0 {
                    Offset: start as u32,
                    OffsetHigh: (start >> 32) as u32,
                },
            },
            ..Default::default()
        };
        // SAFETY: File::open supplies a live synchronous handle. The
        // zero-initialized OVERLAPPED stays valid for this nonwaiting call.
        let ok = unsafe {
            LockFileEx(
                file.as_raw_handle(),
                mode | LOCKFILE_FAIL_IMMEDIATELY,
                0,
                len as u32,
                (len >> 32) as u32,
                &mut at,
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn save_open_excludes_existing_and_new_writers_without_blocking_reads() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("冲突.md");
        std::fs::write(&path, "保留原稿").unwrap();
        let writer = || File::options().write(true).open(&path);
        let existing = writer().unwrap();
        assert!(open(&path).is_err());
        drop(existing);
        let held = open(&path).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "保留原稿");
        assert!(writer().is_err());
        assert!(open(&path).is_err());
        drop(held);
        assert!(writer().is_ok());
        assert_eq!(std::fs::read_to_string(path).unwrap(), "保留原稿");
    }

    #[test]
    fn other_windows_handles_can_read_but_not_write_locked_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("并行.md");
        std::fs::write(&path, "首段\r\n末段🌿").unwrap();
        let reader = File::open(&path).unwrap();
        let mut writer = File::options().write(true).open(&path).unwrap();
        lock(&reader).unwrap();
        let mut second = File::open(&path).unwrap();
        let mut text = String::new();
        second.read_to_string(&mut text).unwrap();
        assert_eq!(text, "首段\r\n末段🌿");
        assert!(lock(&second).is_err());
        assert!(writer.write_all("新".as_bytes()).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        drop(reader);
        writer.write_all("新".as_bytes()).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "新段\r\n末段🌿");
    }
}
