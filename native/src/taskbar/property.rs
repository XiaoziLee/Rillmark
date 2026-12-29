use windows::{
    Win32::{
        Foundation::PROPERTYKEY,
        System::{Com::StructuredStorage::*, Variant::VT_LPWSTR},
        UI::Shell::{IShellLinkW, PropertiesSystem::IPropertyStore, SHStrDupW},
    },
    core::{HSTRING, Interface, Result},
};

/// The shell expects a VT_LPWSTR for both AppUserModel.ID and System.Title.
pub fn set(link: &IShellLinkW, key: &PROPERTYKEY, text: &str) -> Result<()> {
    let store: IPropertyStore = link.cast()?;
    // SHStrDupW allocates with the COM task allocator. PROPVARIANT's Drop
    // releases it through PropVariantClear on both success and failure.
    let text = unsafe { SHStrDupW(&HSTRING::from(text))? };
    let value = PROPVARIANT {
        Anonymous: PROPVARIANT_0 {
            Anonymous: std::mem::ManuallyDrop::new(PROPVARIANT_0_0 {
                vt: VT_LPWSTR,
                Anonymous: PROPVARIANT_0_0_0 { pwszVal: text },
                ..Default::default()
            }),
        },
    };
    unsafe {
        store.SetValue(key, &value)?;
        store.Commit()
    }
}
