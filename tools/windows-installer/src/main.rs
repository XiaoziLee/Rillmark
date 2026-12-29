#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(any(windows, test))]
mod associations;
#[cfg(any(windows, test))]
#[path = "../../../native/src/taskbar/identity.rs"]
mod identity;
#[cfg(any(windows, test))]
mod install;
#[cfg(windows)]
#[path = "../../../native/src/taskbar/property.rs"]
mod property;
#[cfg(windows)]
mod registry;
#[cfg(windows)]
mod shell;

#[cfg(windows)]
fn main() -> std::process::ExitCode {
    shell::run()
}

#[cfg(not(windows))]
fn main() {
    eprintln!("Use tools/windows_installer.py to cross-build the two Windows setup programs.");
}
