// Both link.exe and LLVM-MinGW accept Win32 .res files. Emit the same
// numeric RESOURCEHEADER records as '1 ICON "Rillmark.ico"', without
// requiring a host resource compiler for MSVC or cross-target checks.
fn record(out: &mut Vec<u8>, kind: u16, id: u16, data: &[u8]) {
    let flags: u32 = match kind {
        3 => 0x0409_1010,
        14 => 0x0409_1030,
        _ => 0, // Required empty header
    };
    for field in [
        data.len() as u32,
        32,
        u32::from(kind) << 16 | 0xffff,
        u32::from(id) << 16 | 0xffff,
        0,
        flags,
        0,
        0,
    ] {
        out.extend(field.to_le_bytes());
    }
    out.extend(data);
    out.resize(out.len().next_multiple_of(4), 0);
}

fn windows_icon(ico: &[u8]) -> Vec<u8> {
    assert_eq!(ico.get(..4), Some([0, 0, 1, 0].as_slice()));
    let count = u16::from_le_bytes([ico[4], ico[5]]);
    assert!(count > 0);
    let mut resource = Vec::new();
    record(&mut resource, 0, 0, &[]);
    let mut group = ico[..6].to_vec();
    for id in 1..=count {
        let pos = 6 + usize::from(id - 1) * 16;
        let entry = &ico[pos..pos + 16];
        let size = u32::from_le_bytes(entry[8..12].try_into().unwrap()) as usize;
        let offset = u32::from_le_bytes(entry[12..16].try_into().unwrap()) as usize;
        record(&mut resource, 3, id, &ico[offset..][..size]);
        // RT_GROUP_ICON replaces each file offset with an RT_ICON ordinal.
        group.extend(&entry[..12]);
        group.extend(id.to_le_bytes());
    }
    record(&mut resource, 14, 1, &group);
    resource
}

fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let icon = "../assets/Rillmark.ico";
        println!("cargo:rerun-if-changed={icon}");
        let output =
            std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("Rillmark.res");
        let bytes = std::fs::read(icon).expect("read Windows application icon");
        std::fs::write(&output, windows_icon(&bytes)).expect("write Windows icon resources");
        println!(
            "cargo:rustc-link-arg-bin=rillmark-native={}",
            output.display()
        );
    }
    let ui = "../dist/index.html";
    println!("cargo:rerun-if-changed={ui}");
    println!("cargo:rustc-check-cfg=cfg(editor_built)");
    if std::path::Path::new(ui).is_file() {
        println!("cargo:rustc-cfg=editor_built");
    } else {
        println!("cargo:warning=Build dist/index.html before packaging the desktop editor.");
    }
}
