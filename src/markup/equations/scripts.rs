//! Script metrics for plain Latin variables. Measured with TeX Live 2026,
//! 10pt article: \setbox0=\hbox{$\scriptstyle a$} then \the\wd0, \the\ht0,
//! \the\dp0, divided by 7pt. Widths include the math italic correction.
pub(super) fn advance(c: u8) -> f32 {
    // Advances in 1/10,000 of a script em, a-z then A-Z.
    const WIDTHS: [u16; 52] = [
        6197, 5024, 5105, 5947, 5420, 6692, 5932, 6688, 4042, 5305, 6315, 3671, 10137, 7062, 5639,
        5889, 5595, 5612, 5392, 4315, 6754, 6073, 8533, 6478, 6153, 5868, 8591, 9119, 8894, 9648,
        8937, 8783, 8894, 10121, 5840, 7264, 10300, 7837, 11966, 10121, 8997, 8811, 8997, 8657,
        7562, 8285, 8855, 9206, 12282, 10146, 9176, 8484,
    ];
    let i = if c.is_ascii_lowercase() {
        c - b'a'
    } else {
        c - b'A' + 26
    };
    f32::from(WIDTHS[usize::from(i)]) / 10000.0
}

pub(super) fn vertical(c: u8) -> (f32, f32) {
    let h = match c {
        b'b' | b'd' | b'f' | b'h' | b'k' | b'l' => 0.69444,
        b'i' | b'j' => 0.66170,
        b't' => 0.61508,
        b'A'..=b'Z' => 0.68333,
        _ => 0.43056,
    };
    let d = if b"fgjpqyQ".contains(&c) {
        0.19444
    } else {
        0.0
    };
    (h, d)
}
