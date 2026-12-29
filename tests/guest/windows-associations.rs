//! Read only our test installer entries in the disposable user's Classes.
//! The fixture never sets a default application or writes registry keys.
fn expected(exe: &str, token: &str) -> Vec<(String, String, String)> {
    let mut rows = vec![];
    let mut add = |key: &str, name: &str, text: &str| {
        rows.push((key.to_owned(), name.to_owned(), text.to_owned()))
    };
    let prog = "Rillmark.User.Markdown";
    let folder = r"Directory\shell\Rillmark.OpenFolder";
    let icon = format!(r#""{exe}",0"#);
    let owner = format!("{exe}|{token}");
    add(prog, "RillmarkInstaller", &owner);
    add(prog, "", "Markdown 文档");
    add(prog, "AppUserModelID", "Local.Rillmark.Desktop.User");
    add(&format!(r"{prog}\DefaultIcon"), "", &icon);
    add(
        &format!(r"{prog}\shell\open\command"),
        "",
        &format!(r#""{exe}" "%1""#),
    );
    for ext in ["md", "markdown", "mdown", "mkd", "mdwn", "mkdn", "mkdown"] {
        add(&format!(r".{ext}\OpenWithProgids"), prog, "");
    }
    add(r".md\ShellNew", "RillmarkInstaller", &owner);
    add(r".md\ShellNew", "NullFile", "");
    add(folder, "RillmarkInstaller", &owner);
    add(folder, "", "用 Rillmark 打开文件夹");
    add(folder, "Icon", &icon);
    add(folder, "MultiSelectModel", "Single");
    add(folder, "NeverDefault", "");
    add(
        &format!(r"{folder}\command"),
        "",
        &format!(r#""{exe}" -- "%1""#),
    );
    rows
}

#[cfg(windows)]
fn read(key: &str, name: &str) -> Option<String> {
    #[link(name = "advapi32")]
    unsafe extern "system" {
        fn RegGetValueW(
            hkey: isize,
            key: *const u16,
            name: *const u16,
            flags: u32,
            kind: *mut u32,
            data: *mut std::ffi::c_void,
            bytes: *mut u32,
        ) -> i32;
    }
    let encode = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<_>>();
    let key = encode(&format!(r"Software\Classes\{key}"));
    let name = encode(name);
    let mut kind = 0;
    let mut value = [0u16; 8192];
    let mut bytes = std::mem::size_of_val(&value) as u32;
    // Both strings are NUL-terminated. The stack buffer outlives the call
    // and its capacity is given to the read-only API in bytes.
    let result = unsafe {
        RegGetValueW(
            0x80000001u32 as i32 as isize,
            key.as_ptr(),
            name.as_ptr(),
            2,
            &mut kind,
            value.as_mut_ptr().cast(),
            &mut bytes,
        )
    };
    match result {
        2 | 3 => return None,
        0 => {}
        error => panic!("registry query returned {error}"),
    }
    assert_eq!(kind, 1);
    assert!(bytes >= 2 && bytes % 2 == 0);
    let end = bytes as usize / 2 - 1;
    assert_eq!(value[end], 0);
    Some(String::from_utf16(&value[..end]).unwrap())
}

#[cfg(windows)]
fn main() {
    use std::{env, fs};
    let phase = env::args().nth(1).unwrap();
    assert!(matches!(phase.as_str(), "clean" | "installed" | "removed"));
    let installed = phase == "installed";
    let app = std::path::PathBuf::from(env::var_os("LOCALAPPDATA").unwrap())
        .join("Programs")
        .join("Rillmark");
    let receipt = app.join("rillmark-shell.id");
    let token = if installed {
        let token = fs::read_to_string(receipt).unwrap();
        assert!(token.len() == 32 && token.bytes().all(|c| c.is_ascii_hexdigit()));
        token
    } else {
        assert!(!receipt.try_exists().unwrap());
        String::new()
    };
    let rows = expected(app.join("Rillmark.exe").to_str().unwrap(), &token);
    assert_eq!(rows.len(), 20);
    for (i, (key, name, text)) in rows.into_iter().enumerate() {
        assert!(
            read(&key, &name) == installed.then_some(text),
            "invalid association {i} at {phase}"
        );
    }
    // A fresh prefix has no per-user default for these suffixes. Keep it
    // that way, independently of machine-wide classes in the guest image.
    for suffix in [
        ".md",
        ".markdown",
        ".mdown",
        ".mkd",
        ".mdwn",
        ".mkdn",
        ".mkdown",
    ] {
        assert!(read(suffix, "").is_none(), "default was set for {suffix}");
    }
    println!("RILLMARK_SETUP_REG {phase} 20 7");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn commands_are_quoted_and_explicitly_non_default() {
        let rows = expected(r"C:\用户 空格\Rillmark.exe", "test");
        assert_eq!(rows.len(), 20);
        assert_eq!(rows[4].2, r#""C:\用户 空格\Rillmark.exe" "%1""#);
        assert_eq!(rows[19].2, r#""C:\用户 空格\Rillmark.exe" -- "%1""#);
        assert_eq!(
            rows.iter()
                .filter(|(key, _, _)| key.ends_with(r"\OpenWithProgids"))
                .count(),
            7
        );
        assert!(!rows.iter().any(|(key, _, _)| key == ".md"));
        assert_eq!(
            rows.iter()
                .filter(|(_, name, _)| name == "RillmarkInstaller")
                .count(),
            3
        );
    }
}
