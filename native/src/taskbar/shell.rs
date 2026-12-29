//! Task links point only at the installed program. No destinations, recent
//! categories, file arguments, paths from an editor or pin requests are added.
use super::{Task, installation, property, transaction};
use windows::{
    Win32::{
        Storage::EnhancedStorage::{PKEY_AppUserModel_ID, PKEY_Title},
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
            CoUninitialize,
        },
        UI::Shell::{
            Common::{IObjectArray, IObjectCollection},
            DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW,
            ShellLink,
        },
    },
    core::{HSTRING, Interface, Result},
};

pub fn publish(id: &'static str) {
    // Shell integration is optional. Never block paint, save or close on a
    // registry policy, missing shell or a concurrent instance building a list.
    let _ = std::thread::Builder::new()
        .name("jump-list".into())
        .spawn(move || {
            let Ok(exe) = std::env::current_exe() else {
                return;
            };
            if installation(&exe) != Some(id) {
                return;
            }
            // This dedicated thread owns its STA. All interface pointers are
            // released inside register() before uninitializing the apartment.
            unsafe {
                if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() {
                    let _ = register(&HSTRING::from(exe.as_os_str()), id);
                    CoUninitialize();
                }
            }
        });
}

fn task_link(file: &HSTRING, id: &str, task: Task) -> Result<IShellLinkW> {
    let link: IShellLinkW = unsafe { CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)? };
    unsafe {
        link.SetPath(file)?;
        link.SetIconLocation(file, 0)?;
        link.SetArguments(&HSTRING::from(task.option))?;
    }
    property::set(&link, &PKEY_Title, task.title)?;
    property::set(&link, &PKEY_AppUserModel_ID, id)?;
    Ok(link)
}

fn register(file: &HSTRING, id: &str) -> Result<()> {
    unsafe {
        let list: ICustomDestinationList =
            CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
        list.SetAppID(&HSTRING::from(id))?;
        let objects: IObjectCollection =
            CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
        let array: IObjectArray = objects.cast()?;
        let mut slots = 0;
        // BeginList returns removed destinations. Never enumerate or re-add
        // them, even if the shell has a history for this application.
        let _: IObjectArray = list.BeginList(&mut slots)?;
        transaction(
            |task| objects.AddObject(&task_link(file, id, task)?),
            || {
                list.AddUserTasks(&array)?;
                list.CommitList()
            },
            || {
                let _ = list.AbortList();
            },
        )
    }
}
