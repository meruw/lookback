//! Step one: which pixels look different, leaving out the soft edges that browsers draw around
//! letters and curves. Follows pixelmatch 8 (see `color`), so both give the same count.

use crate::color::{Eye, brighter};
use crate::picture::Picture;

pub struct Changed {
    /// One entry per pixel: true when it looks different.
    pub mask: Vec<bool>,
    pub count: u32,
}

pub fn changed(a: &Picture, b: &Picture) -> Changed {
    let (width, mut mask, mut count, mut eye) = (a.width, vec![false; a.pixels.len()], 0, None);
    for y in 0..a.height {
        let row = y * width..(y + 1) * width;
        // Most lines of two versions are the same, and comparing them whole is much faster.
        if a.pixels[row.clone()] == b.pixels[row.clone()] { continue; }
        let eye = eye.get_or_insert_with(Eye::new);
        for i in row {
            if a.pixels[i] == b.pixels[i] || !eye.can_tell(a.pixels[i], b.pixels[i]) { continue; }
            let x = i % width;
            if !soft_edge(a, b, x, y) && !soft_edge(b, a, x, y) {
                mask[i] = true;
                count += 1;
            }
        }
    }
    Changed { mask, count }
}

/// Whether a pixel only softens an edge: it sits between a darker and a brighter neighbor, and one
/// of those belongs to a flat area in both pictures. After V. Vysniauskas, "Anti-aliased Pixel and
/// Intensity Slope Detector", 2009.
fn soft_edge(here: &Picture, other: &Picture, x: usize, y: usize) -> bool {
    let (width, center) = (here.width, here.pixels[y * here.width + x]);
    let mut same = u32::from(on_border(here, x, y));
    let (mut darkest, mut brightest) = ((0.0, 0, 0), (0.0, 0, 0));
    for nx in x.saturating_sub(1)..=(x + 1).min(width - 1) {
        for ny in y.saturating_sub(1)..=(y + 1).min(here.height - 1) {
            if (nx, ny) == (x, y) { continue; }
            let delta = brighter(center, here.pixels[ny * width + nx]);
            if delta == 0.0 {
                same += 1;
                if same > 2 { return false; }
            } else if delta < darkest.0 {
                darkest = (delta, nx, ny);
            } else if delta > brightest.0 {
                brightest = (delta, nx, ny);
            }
        }
    }
    if darkest.0 == 0.0 || brightest.0 == 0.0 { return false; }
    [darkest, brightest].into_iter().any(|(_, x, y)| in_flat_area(here, x, y) && in_flat_area(other, x, y))
}

/// Whether three or more neighbors have exactly this color.
fn in_flat_area(p: &Picture, x: usize, y: usize) -> bool {
    let value = p.pixels[y * p.width + x];
    let mut same = u32::from(on_border(p, x, y));
    for nx in x.saturating_sub(1)..=(x + 1).min(p.width - 1) {
        for ny in y.saturating_sub(1)..=(y + 1).min(p.height - 1) {
            if (nx, ny) != (x, y) && p.pixels[ny * p.width + nx] == value { same += 1; }
        }
    }
    same > 2
}

fn on_border(p: &Picture, x: usize, y: usize) -> bool {
    x == 0 || y == 0 || x == p.width - 1 || y == p.height - 1
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::picture::tests::page;

    #[test]
    fn counts_exactly_what_changed() {
        let a = page(0xffffff, &[]);
        assert_eq!(changed(&a, &page(0xffffff, &[])).count, 0);
        let found = changed(&a, &page(0xffffff, &[(20, 30, 40, 10, 0x2020c0)]));
        assert_eq!(found.count, 400);
        assert!(found.mask[30 * 320 + 20] && !found.mask[29 * 320 + 20]);
    }
}
