//! How well letters stand out from what is really behind them.
//!
//! The scale is the one of WCAG 2.2, from 1 (invisible) to 21 (black on white). Tools that read the
//! styles of a page have to give up when the letters are on a photograph or a drawing. This looks at
//! the picture instead, so it does not matter how the background was made.

use crate::picture::Picture;
use crate::seek::Area;

/// More pixels than this do not change the answer.
const ENOUGH: usize = 20_000;
/// Two values of a channel that are this close may be the same color, softened at an edge.
const SOFT: i32 = 40;
/// Something that stands out this much can be read.
const CLEAR: f64 = 3.0;

type Color = [u8; 3];

fn split(pixel: u32) -> Color { [pixel as u8, (pixel >> 8) as u8, (pixel >> 16) as u8] }
fn near(a: Color, b: Color, by: i32) -> bool { a.iter().zip(b).all(|(&x, y)| (i32::from(x) - i32::from(y)).abs() <= by) }

fn light([r, g, b]: Color) -> f64 {
    let linear = |c: u8| {
        let c = f64::from(c) / 255.0;
        if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
    };
    0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}
fn ratio(a: f64, b: f64) -> f64 { (a.max(b) + 0.05) / (a.min(b) + 0.05) }

/// The contrast between letters and their background. `alpha` is how solid they are, from 0 to 1.
/// Nothing when the letters cannot be found there, or when they look different from what the page
/// says about them: then it is better not to judge.
pub fn contrast(picture: &Picture, area: Area, ink: u32, alpha: f64) -> Option<f64> {
    let (right, bottom) = ((area.x + area.width).min(picture.width), (area.y + area.height).min(picture.height));
    if area.x >= right || area.y >= bottom { return None; }
    let step = ((right - area.x) * (bottom - area.y)).div_ceil(ENOUGH).max(1);
    let colors: Vec<Color> = (area.y..bottom).flat_map(|y| (area.x..right).map(move |x| y * picture.width + x)).step_by(step).map(|at| split(picture.pixels[at])).collect();

    // Letters cover the smaller part of their box, so the middle value is the background.
    let back: Color = std::array::from_fn(|channel| {
        let mut values: Vec<u8> = colors.iter().map(|c| c[channel]).collect();
        let middle = values.len() / 2;
        *values.select_nth_unstable(middle).1
    });
    let solid = split(ink);
    let letters: Color = std::array::from_fn(|i| (f64::from(solid[i]) * alpha + f64::from(back[i]) * (1.0 - alpha)).round() as u8);

    let share = |test: &dyn Fn(Color) -> bool| colors.iter().filter(|&&c| test(c)).count() as f64 / colors.len() as f64;
    if share(&|c| near(c, letters, SOFT)) < 0.002 { return None; }
    let ink_light = light(letters);
    // Heavy letters can cover more than half. What is clearly not a letter tells about the background,
    // when there is enough of it.
    let others = colors.iter().filter(|&&c| !near(c, letters, SOFT)).count() as f64 / colors.len() as f64;
    let mut all: Vec<f64> = colors.iter().filter(|&&c| others < 0.3 || !near(c, letters, SOFT)).map(|&c| ratio(light(c), ink_light)).collect();
    let middle = all.len() / 2;
    let found = *all.select_nth_unstable_by(middle, f64::total_cmp).1;
    // On a plain background, anything else that is easy to see must be the real letters.
    if found < CLEAR && share(&|c| near(c, back, SOFT / 2)) > 0.6 {
        let back_light = light(back);
        if share(&|c| ratio(light(c), back_light) >= CLEAR) > 0.04 { return None; }
    }
    Some(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    const WHITE: u32 = 0xffff_ffff;
    const ALL: Area = Area { x: 0, y: 0, width: 100, height: 20 };

    /// A box with a background and thin letters, one pixel in six.
    fn paint(back: impl Fn(usize) -> u32, ink: u32) -> Picture {
        let pixels = (0..100 * 20).map(|i| if i % 6 == 0 { ink } else { back(i % 100) }).collect();
        Picture { pixels, width: 100, height: 20 }
    }
    fn gray(v: u32) -> u32 { 0xff00_0000 | v << 16 | v << 8 | v }

    #[test]
    fn the_scale_is_the_known_one() {
        let clear = contrast(&paint(|_| WHITE, gray(0)), ALL, gray(0), 1.0).unwrap();
        assert!((clear - 21.0).abs() < 0.01, "{clear}");
        // #767676 on white is the well-known edge of 4.5.
        let edge = contrast(&paint(|_| WHITE, gray(0x76)), ALL, gray(0x76), 1.0).unwrap();
        assert!((edge - 4.54).abs() < 0.01, "{edge}");
    }

    #[test]
    fn letters_can_be_half_transparent() {
        let seen = contrast(&paint(|_| WHITE, gray(204)), ALL, gray(0), 0.2).unwrap();
        assert!((seen - 1.61).abs() < 0.02, "{seen}");
    }

    #[test]
    fn a_photograph_counts_as_a_background_too() {
        let photo = |x: usize| gray(200 + (x as u32 * 7) % 50);
        assert!(contrast(&paint(photo, WHITE), ALL, WHITE, 1.0).unwrap() < 1.6);
        assert!(contrast(&paint(photo, gray(0)), ALL, gray(0), 1.0).unwrap() > 13.0);
    }

    #[test]
    fn heavy_letters_may_cover_more_than_the_background() {
        let pixels = (0..100 * 20).map(|i| if i % 3 == 0 { WHITE } else { gray(0) }).collect();
        assert!(contrast(&Picture { pixels, width: 100, height: 20 }, ALL, gray(0), 1.0).unwrap() > 20.0);
    }

    #[test]
    fn it_does_not_judge_what_it_cannot_find() {
        // The page says black, but there is no black: something covers the letters.
        assert!(contrast(&paint(|_| WHITE, WHITE), ALL, gray(0), 1.0).is_none());
        // The page says white on white, but the letters are clearly red.
        assert!(contrast(&paint(|_| WHITE, 0xff00_00c0), ALL, WHITE, 1.0).is_none());
        assert!(contrast(&paint(|_| WHITE, WHITE), Area { x: 200, y: 0, width: 5, height: 5 }, WHITE, 1.0).is_none());
    }
}
