//! Compare Windows rename calls on generated files only. No application data.
use std::{
    ffi::c_void,
    fs::{self, File, OpenOptions},
    io::Read,
    mem::{offset_of, size_of},
    os::windows::{ffi::OsStrExt, fs::OpenOptionsExt, io::AsRawHandle},
    path::Path,
};

type Handle = *mut c_void;
const SHARE_ALL: u32 = 7;
const DELETE_AND_READ: u32 = 0x8001_0000;
const REPLACE: u32 = 1;
const POSIX: u32 = 2;
const RENAME_INFO: u32 = 3;
const RENAME_INFO_EX: u32 = 22;
const NT_RENAME_INFO_EX: u32 = 65;
const OLD: &[u8] = b"original\r\n";
const NEW: &[u8] = b"updated\n";

#[repr(C)]
struct RenameInfo {
    flags: u32,
    root: Handle,
    bytes: u32,
    name: [u16; 1024],
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn MoveFileExW(old: *const u16, new: *const u16, flags: u32) -> i32;
    fn SetFileInformationByHandle(
        file: Handle,
        class: u32,
        data: *const RenameInfo,
        size: u32,
    ) -> i32;
    fn GetLastError() -> u32;
}

#[link(name = "ntdll")]
unsafe extern "system" {
    fn NtSetInformationFile(
        file: Handle,
        io: *mut [usize; 2],
        data: *const RenameInfo,
        size: u32,
        class: u32,
    ) -> i32;
    fn RtlNtStatusToDosError(status: i32) -> u32;
}

#[derive(Debug, Copy, Clone)]
enum Call {
    Move,
    Rename,
    RenameEx,
    RenamePosix,
    NtPosix,
}

fn attempt(call: Call, source: &Path, target: &Path) -> u32 {
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    if matches!(call, Call::Move) {
        let from = wide(source);
        let to = wide(target);
        // SAFETY: both paths are NUL-terminated and live until the call returns.
        return unsafe {
            if MoveFileExW(from.as_ptr(), to.as_ptr(), REPLACE) != 0 {
                0
            } else {
                GetLastError()
            }
        };
    }
    let file = OpenOptions::new()
        .access_mode(DELETE_AND_READ)
        .share_mode(SHARE_ALL)
        .open(source)
        .unwrap();
    let native = matches!(call, Call::NtPosix);
    let mut name = if native {
        r"\??\".encode_utf16().collect::<Vec<_>>()
    } else {
        vec![]
    };
    name.extend(target.as_os_str().encode_wide());
    let mut info = RenameInfo {
        flags: if matches!(call, Call::RenamePosix | Call::NtPosix) {
            REPLACE | POSIX
        } else {
            REPLACE
        },
        root: std::ptr::null_mut(),
        bytes: (2 * name.len()) as u32,
        name: [0; 1024],
    };
    assert!(name.len() < info.name.len());
    info.name[..name.len()].copy_from_slice(&name);
    let handle = file.as_raw_handle();
    let size = size_of::<RenameInfo>() as u32;
    // SAFETY: Windows x64 FILE_RENAME_INFO layout, bounded UTF-16 name, live
    // source and a two-word IO_STATUS_BLOCK for the synchronous NT call.
    unsafe {
        if native {
            let mut io = [0usize; 2];
            let status = NtSetInformationFile(handle, &mut io, &info, size, NT_RENAME_INFO_EX);
            if status == 0 {
                0
            } else {
                RtlNtStatusToDosError(status)
            }
        } else {
            let class = if matches!(call, Call::Rename) {
                RENAME_INFO
            } else {
                RENAME_INFO_EX
            };
            if SetFileInformationByHandle(handle, class, &info, size) != 0 {
                0
            } else {
                GetLastError()
            }
        }
    }
}

fn main() {
    assert_eq!(size_of::<usize>(), 8);
    assert_eq!(offset_of!(RenameInfo, name), 20);
    assert_eq!(
        std::env::args().nth(1).as_deref(),
        Some("--generated-files")
    );
    let dir = std::env::temp_dir().join(format!("rillmark-rename-{}", std::process::id()));
    assert!(dir.is_absolute() && dir.to_str().unwrap().starts_with(r"C:\"));
    fs::create_dir(&dir).unwrap();
    let source = dir.join("新稿.tmp");
    let target = dir.join("目标.md");
    for call in [
        Call::Move,
        Call::Rename,
        Call::RenameEx,
        Call::RenamePosix,
        Call::NtPosix,
    ] {
        for state in ["closed", "source", "target", "both", "no-delete"] {
            fs::write(&source, NEW).unwrap();
            fs::write(&target, OLD).unwrap();
            let hold = |path: &Path, flags| {
                OpenOptions::new()
                    .read(true)
                    .share_mode(flags)
                    .open(path)
                    .unwrap()
            };
            let mut staged = matches!(state, "source" | "both").then(|| hold(&source, SHARE_ALL));
            let mut prior = match state {
                "target" | "both" => Some(hold(&target, SHARE_ALL)),
                "no-delete" => Some(hold(&target, SHARE_ALL & !4)),
                _ => None,
            };
            let code = attempt(call, &source, &target);
            let verify_handle = |file: &mut File, expected: &[u8]| {
                let mut bytes = vec![];
                file.read_to_end(&mut bytes).unwrap();
                assert_eq!(bytes, expected);
            };
            if let Some(f) = &mut staged {
                verify_handle(f, NEW);
            }
            if let Some(f) = &mut prior {
                verify_handle(f, OLD);
            }
            drop((staged, prior));
            if code == 0 {
                assert!(!source.try_exists().unwrap());
                assert_eq!(fs::read(&target).unwrap(), NEW);
            } else {
                assert_eq!(fs::read(&source).unwrap(), NEW);
                assert_eq!(fs::read(&target).unwrap(), OLD);
                fs::remove_file(&source).unwrap();
            }
            fs::remove_file(&target).unwrap();
            println!("RILLMARK_RENAME {call:?} {state} {code}");
        }
    }
    fs::remove_dir(dir).unwrap();
    println!("RILLMARK_RENAME_DONE");
}
