//! Step two: what moved. When a banner appears, everything below it slides down, and a plain
//! comparison says that the whole page changed. Here every piece of the new picture looks for
//! itself in the old one, and votes for how far it traveled.

use std::collections::HashMap;

use crate::compare::Changed;
use crate::picture::Picture;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub struct Shift { pub dx: i32, pub dy: i32 }

/// Pieces are this many pixels long in the direction of the move.
const RUN: usize = 8;
/// Nobody follows a thing across half of the page, and far matches are mostly chance.
const FAR: i32 = 400;
/// A move needs this many votes to count.
const VOTES: u32 = 12;
/// A piece that appears more often than this, such as a table line, says nothing.
const COPIES: usize = 3;
const MOST: usize = 3;

/// How to walk over a picture in lanes: the picture is cut in lanes across the move, and every
/// lane is read line by line along it.
struct Walk { lanes: usize, lane_step: usize, lines: usize, line_step: usize, wide: usize, pixel_step: usize }

/// The moves that explain most, for up and down first and then for left and right.
pub fn shifts(a: &Picture, b: &Picture, changed: &Changed) -> Vec<Shift> {
    let (w, h) = (a.width, a.height);
    let down = Walk { lanes: w / 32, lane_step: 32, lines: h, line_step: w, wide: 32, pixel_step: 1 };
    let across = Walk { lanes: h / 16, lane_step: 16 * w, lines: w, line_step: 1, wide: 16, pixel_step: w };
    let mut found: Vec<Shift> = best(a, b, changed, &down).into_iter().map(|dy| Shift { dx: 0, dy }).collect();
    found.extend(best(a, b, changed, &across).into_iter().map(|dx| Shift { dx, dy: 0 }));
    found
}

fn best(a: &Picture, b: &Picture, changed: &Changed, walk: &Walk) -> Vec<i32> {
    let mut votes: HashMap<i32, u32> = HashMap::new();
    for lane in 0..walk.lanes {
        let start = lane * walk.lane_step;
        let touched: Vec<bool> = (0..walk.lines).map(|line| (0..walk.wide).any(|k| changed.mask[start + line * walk.line_step + k * walk.pixel_step])).collect();
        if !touched.contains(&true) { continue; }
        let (old, new) = (pieces(a, start, walk), pieces(b, start, walk));
        let mut places: HashMap<u64, Vec<usize>> = HashMap::new();
        for (at, piece) in old.iter().enumerate() {
            if let Some(piece) = piece { places.entry(*piece).or_default().push(at); }
        }
        for (at, piece) in new.iter().enumerate() {
            let Some(piece) = piece else { continue };
            if old[at] == Some(*piece) || !touched[at..at + RUN].contains(&true) { continue; }
            for from in places.get(piece).filter(|p| p.len() <= COPIES).into_iter().flatten() {
                let far = at as i32 - *from as i32;
                if far.abs() <= FAR { *votes.entry(far).or_default() += 1; }
            }
        }
    }
    let mut ranked: Vec<(i32, u32)> = votes.into_iter().filter(|v| v.1 >= VOTES).collect();
    ranked.sort_by_key(|&(far, votes)| (std::cmp::Reverse(votes), far.abs(), far));
    ranked.into_iter().take(MOST).map(|v| v.0).collect()
}

/// A number for each piece of a lane, or nothing where the piece is a single flat color and could
/// be anywhere.
fn pieces(p: &Picture, start: usize, walk: &Walk) -> Vec<Option<u64>> {
    let lines: Vec<(u64, Option<u32>)> = (0..walk.lines).map(|line| {
        let first = start + line * walk.line_step;
        let (mut hash, mut flat) = (0xcbf2_9ce4_8422_2325u64, true);
        for k in 0..walk.wide {
            let pixel = p.pixels[first + k * walk.pixel_step];
            flat &= pixel == p.pixels[first];
            hash = mix(hash, pixel as u64);
        }
        (hash, flat.then_some(p.pixels[first]))
    }).collect();
    let mut out: Vec<Option<u64>> = lines.windows(RUN).map(|run| {
        if run[0].1.is_some() && run.iter().all(|line| line.1 == run[0].1) { return None; }
        Some(run.iter().fold(0, |hash, line| mix(hash, line.0)))
    }).collect();
    out.resize(walk.lines, None);
    out
}

fn mix(hash: u64, value: u64) -> u64 {
    let x = (hash ^ value).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    x ^ x >> 32
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::compare::changed;
    use crate::picture::tests::page;

    fn between(a: &Picture, b: &Picture) -> Vec<Shift> { shifts(a, b, &changed(a, b)) }

    #[test]
    fn a_page_pushed_down_is_a_move() {
        let a = page(0xffffff, &[(40, 60, 100, 9, 0x333333), (40, 90, 70, 9, 0x993333)]);
        let b = page(0xffffff, &[(40, 84, 100, 9, 0x333333), (40, 114, 70, 9, 0x993333)]);
        assert_eq!(between(&a, &b)[0], Shift { dx: 0, dy: 24 });
    }

    #[test]
    fn so_is_one_pushed_aside() {
        let a = page(0xffffff, &[(40, 60, 90, 12, 0x333333), (52, 90, 70, 12, 0x993333)]);
        let b = page(0xffffff, &[(57, 60, 90, 12, 0x333333), (69, 90, 70, 12, 0x993333)]);
        assert!(between(&a, &b).contains(&Shift { dx: 17, dy: 0 }));
    }

    #[test]
    fn something_new_is_not() {
        assert_eq!(between(&page(0xffffff, &[]), &page(0xffffff, &[(40, 60, 100, 9, 0x333333)])), []);
    }
}
