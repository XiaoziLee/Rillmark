//! Minimal offline inflater for WebViews lacking DecompressionStream.
//! The only input is the editor module embedded by build.sh.
use miniz_oxide::inflate::decompress_slice_iter_to_slice;
use std::cell::RefCell;

const MAX_MODULE: usize = 16 * 1024 * 1024;
thread_local! {
    static DATA: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static CORE: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn decode(input: &[u8], output: &mut [u8]) -> bool {
    !output.is_empty()
        && decompress_slice_iter_to_slice(output, [input].into_iter(), true, false)
            == Ok(output.len())
}

#[unsafe(no_mangle)]
pub extern "C" fn allocate(len: usize) -> *mut u8 {
    if !(1..=MAX_MODULE).contains(&len) {
        return std::ptr::null_mut();
    }
    DATA.with_borrow_mut(|input| {
        input.resize(len, 0);
        input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn unpack(len: usize) -> *const u8 {
    if !(1..=MAX_MODULE).contains(&len) {
        return std::ptr::null();
    }
    CORE.with_borrow_mut(|output| {
        output.resize(len, 0);
        if DATA.with_borrow(|input| decode(input, output)) {
            output.as_ptr()
        } else {
            std::ptr::null()
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_exact_output_and_checksum() {
        let data = [120, 156, 203, 72, 205, 201, 201, 7, 0, 6, 44, 2, 21];
        let mut output = [0; 5];
        assert!(decode(&data, &mut output));
        assert_eq!(&output, b"hello");
        assert!(!decode(&data, &mut [0; 4]));
        assert!(!decode(&data, &mut [0; 6]));
        assert!(!decode(&data[..10], &mut output));
        let mut corrupted = data;
        corrupted[12] ^= 1;
        assert!(!decode(&corrupted, &mut output));
    }

    #[test]
    fn limits_buffers_and_returns_only_verified_bytes() {
        for bad in [0, MAX_MODULE + 1, usize::MAX] {
            assert!(allocate(bad).is_null());
            assert!(unpack(bad).is_null());
        }
        assert!(!allocate(13).is_null());
        assert!(unpack(5).is_null());
        DATA.with_borrow_mut(|data| {
            data.copy_from_slice(&[120, 156, 203, 72, 205, 201, 201, 7, 0, 6, 44, 2, 21])
        });
        assert!(!unpack(5).is_null());
        CORE.with_borrow(|output| assert_eq!(output, b"hello"));
    }
}
