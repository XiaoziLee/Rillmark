//! Thin Win32 adapter for the fixed associations plan. No merged-hive writes.
use super::associations::{Registry, Value};
use std::io;
use windows::{
    Win32::{
        Foundation::{
            ERROR_FILE_NOT_FOUND, ERROR_MORE_DATA, ERROR_PATH_NOT_FOUND, ERROR_SUCCESS, WIN32_ERROR,
        },
        System::Registry::*,
    },
    core::{HSTRING, PCWSTR},
};

pub struct Classes;
struct Key(HKEY);
impl Drop for Key {
    fn drop(&mut self) {
        // Only handles opened or created below reach this wrapper.
        unsafe {
            let _ = RegCloseKey(self.0);
        }
    }
}

fn root(machine: bool) -> HKEY {
    if machine {
        HKEY_LOCAL_MACHINE
    } else {
        HKEY_CURRENT_USER
    }
}
fn path(key: &str) -> HSTRING {
    HSTRING::from(format!(r"Software\Classes\{key}"))
}
fn check(code: WIN32_ERROR) -> io::Result<()> {
    if code == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(io::Error::from_raw_os_error(code.0 as i32))
    }
}
fn missing(code: WIN32_ERROR) -> bool {
    matches!(code, ERROR_FILE_NOT_FOUND | ERROR_PATH_NOT_FOUND)
}
fn open(machine: bool, key: &str, access: REG_SAM_FLAGS) -> io::Result<Option<Key>> {
    let mut raw = HKEY::default();
    let result = unsafe { RegOpenKeyExW(root(machine), &path(key), None, access, &mut raw) };
    if missing(result) {
        return Ok(None);
    }
    check(result)?;
    Ok(Some(Key(raw)))
}
fn bytes(text: &str) -> Vec<u8> {
    text.encode_utf16()
        .chain([0])
        .flat_map(u16::to_le_bytes)
        .collect()
}
fn matches_value(key: &Key, value: &Value) -> io::Result<Option<bool>> {
    let expected = bytes(&value.text);
    let mut data = vec![0; expected.len()];
    let mut size = data.len() as u32;
    let mut kind = REG_VALUE_TYPE::default();
    // A larger value cannot match. Do not allocate the reported registry size.
    let code = unsafe {
        RegQueryValueExW(
            key.0,
            &HSTRING::from(&value.name),
            None,
            Some(&mut kind),
            Some(data.as_mut_ptr()),
            Some(&mut size),
        )
    };
    if missing(code) {
        return Ok(None);
    }
    if code == ERROR_MORE_DATA {
        return Ok(Some(false));
    }
    check(code)?;
    Ok(Some(
        kind == REG_SZ && size as usize == expected.len() && data == expected,
    ))
}

impl Registry for Classes {
    fn exists(&self, machine: bool, key: &str) -> io::Result<bool> {
        Ok(open(machine, key, KEY_QUERY_VALUE)?.is_some())
    }
    fn matches(&self, machine: bool, value: &Value) -> io::Result<Option<bool>> {
        let Some(key) = open(machine, &value.key, KEY_QUERY_VALUE)? else {
            return Ok(None);
        };
        matches_value(&key, value)
    }
    fn add(&mut self, machine: bool, value: &Value, fresh_key: bool) -> io::Result<()> {
        let mut raw = HKEY::default();
        let mut disposition = REG_CREATE_KEY_DISPOSITION::default();
        let code = unsafe {
            RegCreateKeyExW(
                root(machine),
                &path(&value.key),
                None,
                PCWSTR::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_QUERY_VALUE | KEY_SET_VALUE,
                None,
                &mut raw,
                Some(&mut disposition),
            )
        };
        check(code)?;
        let key = Key(raw);
        if (fresh_key && disposition != REG_CREATED_NEW_KEY)
            || matches_value(&key, value)?.is_some()
        {
            return Err(io::Error::other("文件关联已更改，未覆盖现有设置。"));
        }
        let result = check(unsafe {
            RegSetValueExW(
                key.0,
                &HSTRING::from(&value.name),
                None,
                REG_SZ,
                Some(&bytes(&value.text)),
            )
        });
        drop(key);
        if result.is_err() && disposition == REG_CREATED_NEW_KEY {
            let _ = self.remove_empty(machine, &value.key);
        }
        result
    }
    fn remove_exact(&mut self, machine: bool, value: &Value) -> io::Result<()> {
        if self.matches(machine, value)? != Some(true) {
            return Ok(());
        }
        let Some(key) = open(machine, &value.key, KEY_QUERY_VALUE | KEY_SET_VALUE)? else {
            return Ok(());
        };
        if matches_value(&key, value)? == Some(true) {
            check(unsafe { RegDeleteValueW(key.0, &HSTRING::from(&value.name)) })?;
        }
        Ok(())
    }
    fn remove_empty(&mut self, machine: bool, key: &str) -> io::Result<()> {
        let Some(handle) = open(machine, key, KEY_QUERY_VALUE)? else {
            return Ok(());
        };
        let (mut subkeys, mut values) = (0, 0);
        check(unsafe {
            RegQueryInfoKeyW(
                handle.0,
                None,
                None,
                None,
                Some(&mut subkeys),
                None,
                None,
                Some(&mut values),
                None,
                None,
                None,
                None,
            )
        })?;
        if subkeys == 0 && values == 0 {
            check(unsafe { RegDeleteKeyW(root(machine), &path(key)) })?;
        }
        Ok(())
    }
}
