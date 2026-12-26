//! Step three: the places where something really changed. The picture is cut in small tiles. A
//! changed tile is let go when what it shows came from somewhere else and what it showed before is
//! somewhere else now. The rest is gathered into regions.

use std::collections::HashMap;

use crate::compare::Changed;
use crate::motion::Shift;
use crate::picture::Picture;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Kind { Changed = 0, New = 1, Gone = 2 }

#[derive(Debug)]
pub struct Region { pub kind: Kind, pub left: usize, pub top: usize, pub right: usize, pub bottom: usize, pub pixels: u32 }

pub struct Found {
    pub regions: Vec<Region>,
    /// Changed pixels that a move explains, and the move that explains most of them.
    pub moved: u32,
    pub shift: Shift,
}

const TILE: usize = 8;
/// Tiles this close belong together: letters of a word, or a box and what is in it.
const NEAR: usize = 3;
/// Smaller than this is dust.
const LEAST: u32 = 24;
const MOST: usize = 24;

/// What a tile shows in one of the two pictures.
#[derive(Clone, Copy)]
struct Side {
    /// Its color, when it has only one.
    flat: Option<u32>,
    /// The same content is in the other picture, moved.
    elsewhere: bool,
}

struct Tile { pixels: u32, before: Side, after: Side }

pub fn find(a: &Picture, b: &Picture, changed: &Changed, shifts: &[Shift]) -> Found {
    let (columns, rows) = (a.width.div_ceil(TILE), a.height.div_ceil(TILE));
    let (mut open, mut moved, mut by) = (HashMap::new(), 0, vec![0u32; shifts.len()]);
    for row in 0..rows {
        for column in 0..columns {
            let Some((tile, shift)) = judge(a, b, changed, shifts, column, row) else { continue };
            let settled = match (tile.before.flat, tile.after.flat) {
                (Some(_), Some(_)) | (None, None) => tile.before.elsewhere && tile.after.elsewhere,
                (Some(_), None) => tile.after.elsewhere,
                (None, Some(_)) => tile.before.elsewhere,
            };
            if settled {
                moved += tile.pixels;
                if let Some(s) = shift { by[s] += tile.pixels; }
            } else {
                open.insert((column, row), tile);
            }
        }
    }
    let shift = (0..shifts.len()).max_by_key(|&s| (by[s], std::cmp::Reverse(s))).filter(|&s| by[s] > 0).map_or(Shift::default(), |s| shifts[s]);

    let mut regions = Vec::new();
    let mut waiting: Vec<_> = open.keys().copied().collect();
    waiting.sort_by_key(|&(column, row)| (row, column));
    let mut taken = vec![false; columns * rows];
    for first in waiting {
        if taken[first.1 * columns + first.0] { continue; }
        taken[first.1 * columns + first.0] = true;
        let mut group = vec![first];
        let mut next = 0;
        while next < group.len() {
            let (column, row) = group[next];
            next += 1;
            for r in row.saturating_sub(NEAR)..=(row + NEAR).min(rows - 1) {
                for c in column.saturating_sub(NEAR)..=(column + NEAR).min(columns - 1) {
                    if !taken[r * columns + c] && open.contains_key(&(c, r)) {
                        taken[r * columns + c] = true;
                        group.push((c, r));
                    }
                }
            }
        }
        regions.extend(outline(a, b, changed, &open, &group));
    }
    regions.sort_by_key(|r| (std::cmp::Reverse(r.pixels), r.top, r.left));
    regions.truncate(MOST);
    Found { regions, moved, shift }
}

/// Looks at one tile. Nothing when none of its pixels changed.
fn judge(a: &Picture, b: &Picture, changed: &Changed, shifts: &[Shift], column: usize, row: usize) -> Option<(Tile, Option<usize>)> {
    let (left, top) = (column * TILE, row * TILE);
    let (right, bottom) = ((left + TILE).min(a.width), (top + TILE).min(a.height));
    let places = || (top..bottom).flat_map(move |y| (left..right).map(move |x| (x, y)));
    let pixels = places().filter(|&(x, y)| changed.mask[y * a.width + x]).count() as u32;
    if pixels == 0 { return None; }
    let flat = |p: &Picture| {
        let first = p.pixels[top * p.width + left];
        (top..bottom).all(|y| p.pixels[y * p.width + left..y * p.width + right].iter().all(|&v| v == first)).then_some(first)
    };
    // A move may cut a tile in two, so a few pixels may stay unexplained.
    let spare = pixels / 16;
    let same = |here: &Picture, there: &Picture, dx: i32, dy: i32| {
        let mut wrong = 0;
        places().filter(|&(x, y)| changed.mask[y * a.width + x]).all(|(x, y)| {
            let (fx, fy) = (x as i32 + dx, y as i32 + dy);
            // The page goes on below the picture, so what slid in from there, or down to it, cannot
            // be checked. There is nothing above it or beside it.
            let below = fy >= a.height as i32 && fx >= 0 && fx < a.width as i32;
            let inside = fy >= 0 && fy < a.height as i32 && fx >= 0 && fx < a.width as i32;
            if !below && !(inside && there.pixels[fy as usize * a.width + fx as usize] == here.pixels[y * a.width + x]) { wrong += 1; }
            wrong <= spare
        })
    };
    let came = shifts.iter().position(|s| same(b, a, -s.dx, -s.dy));
    let went = shifts.iter().position(|s| same(a, b, s.dx, s.dy));
    Some((Tile {
        pixels,
        before: Side { flat: flat(a), elsewhere: went.is_some() },
        after: Side { flat: flat(b), elsewhere: came.is_some() },
    }, came.or(went)))
}

/// The box around a group of tiles, and whether something appeared, went away or changed there.
fn outline(a: &Picture, b: &Picture, changed: &Changed, open: &HashMap<(usize, usize), Tile>, group: &[(usize, usize)]) -> Option<Region> {
    let (mut left, mut top, mut right, mut bottom, mut pixels) = (usize::MAX, usize::MAX, 0, 0, 0);
    for &(column, row) in group {
        for y in row * TILE..((row + 1) * TILE).min(a.height) {
            for x in column * TILE..((column + 1) * TILE).min(a.width) {
                if !changed.mask[y * a.width + x] { continue; }
                (left, top, right, bottom) = (left.min(x), top.min(y), right.max(x + 1), bottom.max(y + 1));
                pixels += 1;
            }
        }
    }
    if pixels < LEAST { return None; }
    let empty = |p: &Picture, side: fn(&Tile) -> Side| {
        let around = around(p, left, top, right, bottom);
        let bare = group.iter().filter(|at| { let s = side(&open[at]); s.flat == around || (s.flat.is_none() && s.elsewhere) }).count();
        around.is_some() && bare * 10 >= group.len() * 9
    };
    let kind = match (empty(a, |t| t.before), empty(b, |t| t.after)) {
        (true, false) => Kind::New,
        (false, true) => Kind::Gone,
        _ => Kind::Changed,
    };
    Some(Region { kind, left, top, right, bottom, pixels })
}

/// The most common color just outside a box.
fn around(p: &Picture, left: usize, top: usize, right: usize, bottom: usize) -> Option<u32> {
    let mut seen: HashMap<u32, usize> = HashMap::new();
    let mut look = |x: i64, y: i64| {
        if x >= 0 && y >= 0 && x < p.width as i64 && y < p.height as i64 { *seen.entry(p.pixels[y as usize * p.width + x as usize]).or_default() += 1; }
    };
    let (l, t, r, d) = (left as i64 - 3, top as i64 - 3, right as i64 + 2, bottom as i64 + 2);
    for x in l..=r { look(x, t); look(x, d); }
    for y in t..=d { look(l, y); look(r, y); }
    seen.into_iter().max_by_key(|&(color, times)| (times, color)).map(|s| s.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::compare::changed;
    use crate::motion::shifts;
    use crate::picture::tests::page;

    const TEXT: (usize, usize, usize, usize, u32) = (40, 60, 100, 9, 0x333333);

    fn between(a: &Picture, b: &Picture) -> Found { let c = changed(a, b); find(a, b, &c, &shifts(a, b, &c)) }
    fn boxes(f: &Found) -> Vec<(Kind, usize, usize, usize, usize)> { f.regions.iter().map(|r| (r.kind, r.left, r.top, r.right, r.bottom)).collect() }

    #[test]
    fn something_that_appears_is_new_and_the_other_way_round_gone() {
        let (a, b) = (page(0xffffff, &[TEXT]), page(0xffffff, &[TEXT, (200, 100, 60, 50, 0x5b7d2f)]));
        assert_eq!(boxes(&between(&a, &b)), [(Kind::New, 200, 100, 260, 150)]);
        assert_eq!(boxes(&between(&b, &a)), [(Kind::Gone, 200, 100, 260, 150)]);
    }

    #[test]
    fn a_thing_with_another_color_changed() {
        let (a, b) = (page(0xffffff, &[(200, 100, 60, 50, 0x5b7d2f)]), page(0xffffff, &[(200, 100, 60, 50, 0x2020c0)]));
        assert_eq!(boxes(&between(&a, &b)), [(Kind::Changed, 200, 100, 260, 150)]);
    }

    #[test]
    fn what_a_banner_pushes_down_is_not_a_change() {
        let more = [(40, 90, 70, 9, 0x993333), (40, 120, 90, 9, 0x339933), (40, 150, 50, 9, 0x333399)];
        let a = page(0xffffff, &[TEXT, more[0], more[1], more[2]]);
        let down = |s: (usize, usize, usize, usize, u32)| (s.0, s.1 + 32, s.2, s.3, s.4);
        let b = page(0xffffff, &[(0, 0, 320, 32, 0x20a0f0), down(TEXT), down(more[0]), down(more[1]), down(more[2])]);
        let found = between(&a, &b);
        assert_eq!(boxes(&found), [(Kind::New, 0, 0, 320, 32)]);
        assert_eq!(found.shift, Shift { dx: 0, dy: 32 });
        assert!(found.moved > 1000);
    }

    #[test]
    fn far_places_stay_apart_and_dust_is_left_out() {
        let (a, b) = (page(0xffffff, &[]), page(0xffffff, &[(10, 10, 30, 30, 0), (250, 180, 40, 30, 0), (150, 100, 2, 2, 0)]));
        assert_eq!(boxes(&between(&a, &b)), [(Kind::New, 250, 180, 290, 210), (Kind::New, 10, 10, 40, 40)]);
    }
}
