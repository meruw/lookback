//! Whether an eye could tell two colors apart.
//!
//! The rule and its numbers are those of pixelmatch 8, so both give the same count:
//! https://github.com/mapbox/pixelmatch, Copyright (c) 2025, Mapbox (see LICENSE-pixelmatch). Colors
//! are compared in OKLab (Björn Ottosson, 2020) with the HyAB distance (Abasi et al., 2019).

/// The largest distance that still counts as the same color. Black and white are 1 apart.
const LIMIT: f64 = 0.1;

const STEPS: usize = 4096;
/// Below this step the cube root bends too much to draw a straight line between two entries.
const EXACT: usize = 8;
const REMEMBERED_BITS: u32 = 12;

const TOE_1: f64 = 0.206;
const TOE_2: f64 = 0.03;
const TOE_3: f64 = (1.0 + TOE_1) / (1.0 + TOE_2);

#[derive(Clone, Copy, Default)]
struct Seen { long: f64, medium: f64, short: f64, light: f64 }

pub struct Eye {
    linear: [f64; 256],
    roots: Vec<f64>,
    /// The last colors that were worked out. Pages use few colors, so most are found here.
    remembered: Vec<(u32, Seen)>,
}

impl Eye {
    pub fn new() -> Eye {
        let linear = std::array::from_fn(|i| {
            let c = i as f64 / 255.0;
            if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
        });
        let roots = (0..STEPS + 2).map(|i| (i as f64 / STEPS as f64).cbrt()).collect();
        Eye { linear, roots, remembered: vec![(0, Seen::default()); 1 << REMEMBERED_BITS] }
    }

    pub fn can_tell(&mut self, a: u32, b: u32) -> bool {
        let (a, b) = (self.see(a), self.see(b));
        let rest = LIMIT - (a.light - b.light).abs();
        if rest < 0.0 { return true; }
        let (l, m, s) = (a.long - b.long, a.medium - b.medium, a.short - b.short);
        let green_red = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
        let blue_yellow = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
        green_red * green_red + blue_yellow * blue_yellow > rest * rest
    }

    fn see(&mut self, color: u32) -> Seen {
        let slot = (color.wrapping_mul(0x9e37_79b1) >> (32 - REMEMBERED_BITS)) as usize;
        let (known, seen) = self.remembered[slot];
        // Every pixel has 255 in its highest byte, so an empty slot never matches.
        if known == color { return seen; }
        let [r, g, b] = [0, 8, 16].map(|shift| self.linear[(color >> shift & 255) as usize]);
        let long = self.root(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        let medium = self.root(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        let short = self.root(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        let lightness = 0.2104542553 * long + 0.7936177850 * medium - 0.0040720468 * short;
        let x = TOE_3 * lightness - TOE_1;
        let light = 0.5 * (x + (x * x + 4.0 * TOE_2 * TOE_3 * lightness).sqrt());
        let seen = Seen { long, medium, short, light };
        self.remembered[slot] = (color, seen);
        seen
    }

    fn root(&self, x: f64) -> f64 {
        let at = x * STEPS as f64;
        let i = at as usize;
        if i < EXACT { return x.cbrt(); }
        self.roots[i] + (self.roots[i + 1] - self.roots[i]) * (at - i as f64)
    }
}

/// How much brighter `a` is than `b`.
pub fn brighter(a: u32, b: u32) -> f64 {
    let part = |shift: u32| (a >> shift & 255) as f64 - (b >> shift & 255) as f64;
    part(0) * 0.29889531 + part(8) * 0.58662247 + part(16) * 0.11448223
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_clear_differences_count() {
        let mut eye = Eye::new();
        let (white, almost, black, red) = (0xffff_ffff, 0xfffa_fafa, 0xff00_0000, 0xff00_00ff);
        assert!(!eye.can_tell(white, almost));
        assert!(!eye.can_tell(black, 0xff05_0505));
        assert!(eye.can_tell(white, black));
        assert!(eye.can_tell(red, black));
        assert!(eye.can_tell(0xff80_8080, 0xff80_80c0));
    }
}
