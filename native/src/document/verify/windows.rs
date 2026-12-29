//! Keep the 128-bit ID on ReFS and NTFS when available. A filesystem
//! exposing only the older 64-bit index gets a distinct representation.
use std::{fs::File, io, os::windows::io::AsRawHandle};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_ID_INFO, FileIdInfo, GetFileInformationByHandle,
    GetFileInformationByHandleEx,
};

#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub(super) enum FileKey {
    Id(u64, [u8; 16]),
    Index(u32, u64),
}

pub(super) fn key(file: &File) -> io::Result<FileKey> {
    let handle = file.as_raw_handle();
    let mut id = FILE_ID_INFO::default();
    // SAFETY: the borrowed file keeps the handle alive. FileIdInfo writes
    // exactly one FILE_ID_INFO to the aligned output buffer.
    if unsafe {
        GetFileInformationByHandleEx(
            handle,
            FileIdInfo,
            (&raw mut id).cast(),
            size_of::<FILE_ID_INFO>() as u32,
        )
    } != 0
        && id.FileId.Identifier != [0; 16]
    {
        return Ok(FileKey::Id(id.VolumeSerialNumber, id.FileId.Identifier));
    }
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: same live handle and a writable buffer of the required type.
    if unsafe { GetFileInformationByHandle(handle, &mut info) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let index = u64::from(info.nFileIndexHigh) << 32 | u64::from(info.nFileIndexLow);
    if index == 0 {
        return Err(io::Error::other(
            "无法确认文件标识，请将文稿复制到本地再打开",
        ));
    }
    Ok(FileKey::Index(info.dwVolumeSerialNumber, index))
}

// Some compatibility layers lose the volume serial on the original open
// handle after a rename. Require independent confirmation from the path,
// exact pre-move identity, and matching post-move handle metadata. Never
// accept zero as a wildcard in normal reads, saves or recovery.
pub(super) fn reconcile(
    before: &super::Stamp,
    mut handle: super::Stamp,
    path: &super::Stamp,
) -> Option<super::Stamp> {
    let lost_volume = match (&before.key, &handle.key) {
        (Some(FileKey::Id(v, a)), Some(FileKey::Id(0, b))) => *v != 0 && a == b,
        (Some(FileKey::Index(v, a)), Some(FileKey::Index(0, b))) => *v != 0 && a == b,
        _ => false,
    };
    if !lost_volume || !before.after_rename(path) {
        return None;
    }
    handle.key.clone_from(&before.key);
    (handle == *path).then_some(handle)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{DiskState, Document, LIMIT, Origin, Stamp};
    use std::fs;

    #[test]
    fn different_file_id_rejects_matching_legacy_metadata() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("同名.md");
        let mut bytes = vec![b'a'; LIMIT as usize + 12];
        fs::write(&path, &bytes).unwrap();
        let mut doc = Document::open(&path).unwrap();
        let held = File::open(&path).unwrap();
        let old_key = key(&held).unwrap();
        fs::rename(&path, dir.path().join("原件.md")).unwrap();
        *bytes.last_mut().unwrap() = b'b';
        fs::write(&path, &bytes).unwrap();
        let now = Stamp::at_path(&path).unwrap();
        assert_ne!(now.key.as_ref(), Some(&old_key));
        // Some test filesystems cannot round-trip the creation time.
        // Simulate a sync client preserving *every* legacy attribute,
        // while leaving both real file identities intact.
        doc.stamp = Some(Stamp {
            key: Some(old_key),
            ..now.clone()
        });
        let origin = Origin::capture(&doc).unwrap();
        assert!(matches!(doc.check_disk()(), DiskState::Modified { .. }));
        assert!(doc.verify(&held).is_err());
        assert!(doc.read_page(0).is_err());
        assert!(doc.save_pages(None, 0, vec![]).is_err());
        assert!(origin.reopen_transition().is_err());
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }

    #[test]
    fn only_pending_rename_accepts_creation_time_and_archive_changes() {
        use windows_sys::Win32::Storage::FileSystem::{
            FILE_ATTRIBUTE_ARCHIVE, FILE_ATTRIBUTE_READONLY,
        };
        let file = tempfile::NamedTempFile::new().unwrap();
        let before = Stamp::of_file(file.as_file()).unwrap();
        let mut after = before.clone();
        after.identity.0 ^= 1;
        after.identity.2 ^= FILE_ATTRIBUTE_ARCHIVE;
        assert!(!before.recovers(&after, false));
        assert!(before.recovers(&after, true));
        for field in 0..5 {
            let mut other = after.clone();
            match field {
                0 => other.identity.1 ^= 1,
                1 => other.size += 1,
                2 => other.identity.2 ^= FILE_ATTRIBUTE_READONLY,
                3 => other.key = None,
                _ => other.modified = None,
            }
            assert!(!before.recovers(&other, true));
        }
    }

    #[test]
    fn renamed_handle_needs_matching_path_and_premove_identity() {
        let file = tempfile::NamedTempFile::new().unwrap();
        let mut before = Stamp::of_file(file.as_file()).unwrap();
        before.key = Some(FileKey::Id(7, [42; 16]));
        let mut seen = before.clone();
        seen.key = Some(FileKey::Id(0, [42; 16]));
        assert!(!before.same_file(&seen));
        assert_eq!(
            reconcile(&before, seen.clone(), &before),
            Some(before.clone())
        );
        for field in 0..6 {
            let mut path = before.clone();
            let mut descriptor = seen.clone();
            match field {
                0 => path.key = Some(FileKey::Id(8, [42; 16])),
                1 => descriptor.key = Some(FileKey::Id(0, [43; 16])),
                2 => descriptor.key = Some(FileKey::Id(6, [42; 16])),
                3 => descriptor.key = Some(FileKey::Index(0, 42)),
                4 => descriptor.identity.0 ^= 1,
                _ => {
                    descriptor.size += 1;
                    path.size += 1;
                }
            }
            assert!(reconcile(&before, descriptor, &path).is_none());
        }
    }

    #[test]
    fn legacy_windows_origin_reopens_once_with_a_fresh_key() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("草稿.md");
        fs::write(&path, vec![b'a'; LIMIT as usize + 12]).unwrap();
        let doc = Document::open(&path).unwrap();
        let mut legacy = serde_json::to_value(Origin::capture(&doc).unwrap()).unwrap();
        let key = legacy["stamp"]
            .as_object_mut()
            .unwrap()
            .remove("key")
            .unwrap();
        assert!(!key.is_null());
        let reopen = |value| serde_json::from_value::<Origin>(value).unwrap().reopen();
        let recovered = reopen(legacy.clone()).unwrap();
        assert_eq!(recovered.position_revision(), doc.position_revision());
        assert_eq!(
            serde_json::to_value(Origin::capture(&recovered).unwrap()).unwrap()["stamp"]["key"],
            key
        );
        legacy["stamp"]["size"] = (LIMIT + 123).into();
        assert!(reopen(legacy).is_err());
    }
}
