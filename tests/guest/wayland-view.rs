//! Fixed logical sample grids on the two nested Weston outputs.
pub struct Grid {
    pub left: i32,
    pub top: i32,
    pub step_x: i32,
    pub step_y: i32,
}

impl Grid {
    pub const COLUMNS: i32 = 120;
    pub const ROWS: i32 = 74;

    pub fn new(scale: i32, backdrop: bool) -> Self {
        assert!(matches!(scale, 1 | 2));
        // The 405px-wide import dialog is centered. Its body may be as
        // bright as the page; measure the dimming layer on its left.
        let (x, step) = if backdrop { (112, 2) } else { (340, 3) };
        Self {
            left: x * scale,
            top: 260 * scale,
            step_x: step * scale,
            step_y: 3 * scale,
        }
    }

    pub fn width(&self) -> u32 {
        (self.step_x * (Self::COLUMNS - 1) + 1) as u32
    }
    pub fn height(&self) -> u32 {
        (self.step_y * (Self::ROWS - 1) + 1) as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_scales_sample_identical_logical_pixels_within_bounds() {
        for backdrop in [true, false] {
            let first = Grid::new(1, backdrop);
            let second = Grid::new(2, backdrop);
            let mut count = 0;
            for y in 0..Grid::ROWS {
                for x in 0..Grid::COLUMNS {
                    let at = |g: &Grid| {
                        assert!(x * g.step_x < g.width() as i32);
                        assert!(y * g.step_y < g.height() as i32);
                        (g.left + x * g.step_x, g.top + y * g.step_y)
                    };
                    let (a, b) = at(&first);
                    assert_eq!(at(&second), (2 * a, 2 * b));
                    assert!(a < 1152 && b < 768);
                    if backdrop {
                        assert!(a < (1152 - 405) / 2);
                    }
                    count += 1;
                }
            }
            assert_eq!(count, 8880);
        }
    }

    #[test]
    #[should_panic]
    fn refuses_unsupported_output_size() {
        Grid::new(3, false);
    }
}
