//! Shared by the installer and installed editor. A fixed identifier keeps
//! document names, profile paths and transient build versions out of the ID.
pub const MARKER: &str = "rillmark-taskbar.id";

pub fn app_id(machine: bool) -> &'static str {
    if machine {
        "Local.Rillmark.Desktop.Machine"
    } else {
        "Local.Rillmark.Desktop.User"
    }
}
