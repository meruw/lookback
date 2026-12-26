//! Finds one thing again in other pictures. Somebody points at a drawing: `trace` works out where it
//! starts and ends, and `seek` looks for it in every version, wherever it is by then. Pictures on a
//! shared page went through a lossy format, so nothing here expects two pixels to be exactly equal.

use crate::picture::Picture;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Area { pub x: usize, pub y: usize, pub width: usize, pub height: usize }

const TILE: usize = 8;
/// Two colors this close, per channel, are the same one after a lossy format.
const CLOSE: i32 = 10;
/// Something larger than this part of the picture is the page itself.
const PAGE: f64 = 0.4;
/// A plain surface is background from one part in this many of the picture.
const SURFACE: usize = 16;

fn channels(pixel: u32) -> [i32; 3] { [(pixel & 255) as i32, (pixel >> 8 & 255) as i32, (pixel >> 16 & 255) as i32] }
fn close(a: u32, b: u32) -> bool { channels(a).iter().zip(channels(b)).all(|(x, y)| (x - y).abs() <= CLOSE) }

/// The thing at a point, or nothing when there is only background.
///
/// The picture is cut in tiles. Large plain surfaces, also when they fade from one color to another
/// as a sky does, are background. What hangs together between them is one thing.
pub fn trace(p: &Picture, x: usize, y: usize) -> Option<Area> {
    if x >= p.width || y >= p.height { return None; }
    let grid = Grid::new(p);
    let count = grid.tiles.len();
    let mut background = vec![false; count];
    let mut seen = vec![false; count];
    for start in 0..count {
        if seen[start] || grid.tiles[start].is_none() { continue; }
        let surface = grid.grow(start, |from, to| matches!((grid.tiles[from], grid.tiles[to]), (Some(a), Some(b)) if close(a, b)));
        let large = surface.len() * SURFACE >= count;
        for i in surface { seen[i] = true; background[i] = large; }
    }
    let at = y / TILE * grid.columns + x / TILE;
    let start = if background[at] { grid.near(at).find(|&i| !background[i])? } else { at };
    let whole = grid.around(&grid.grow(start, |_, to| !background[to]));
    // Things that touch can fill the page together. Then only the part under the point counts.
    whole.or_else(|| match grid.tiles[start] {
        Some(_) => grid.around(&grid.grow(start, |from, to| matches!((grid.tiles[from], grid.tiles[to]), (Some(a), Some(b)) if close(a, b)))),
        None => grid.around(&grid.grow(start, |_, to| grid.tiles[to].is_none())),
    })
}

/// The picture in tiles. Every tile has one color, or is busy: an edge, letters, part of a photo.
struct Grid<'a> { tiles: Vec<Option<u32>>, columns: usize, rows: usize, picture: &'a Picture }

impl Grid<'_> {
    fn new(p: &Picture) -> Grid<'_> {
        let (columns, rows) = (p.width.div_ceil(TILE), p.height.div_ceil(TILE));
        let tiles = (0..rows * columns).map(|i| {
            let (left, top) = (i % columns * TILE, i / columns * TILE);
            let first = p.pixels[top * p.width + left];
            let flat = (top..(top + TILE).min(p.height)).all(|y| (left..(left + TILE).min(p.width)).all(|x| close(first, p.pixels[y * p.width + x])));
            flat.then_some(first)
        }).collect();
        Grid { tiles, columns, rows, picture: p }
    }

    fn near(&self, at: usize) -> impl Iterator<Item = usize> + use<> {
        let (c, r, columns, rows) = (at % self.columns, at / self.columns, self.columns, self.rows);
        (r.saturating_sub(1)..=(r + 1).min(rows - 1)).flat_map(move |r| (c.saturating_sub(1)..=(c + 1).min(columns - 1)).map(move |c| r * columns + c))
    }

    /// Everything that hangs together with one tile.
    fn grow(&self, start: usize, joins: impl Fn(usize, usize) -> bool) -> Vec<usize> {
        let mut taken = vec![false; self.tiles.len()];
        let mut group = vec![start];
        taken[start] = true;
        let mut next = 0;
        while next < group.len() {
            let from = group[next];
            next += 1;
            for to in self.near(from) {
                if !taken[to] && joins(from, to) { taken[to] = true; group.push(to); }
            }
        }
        group
    }

    /// The box around some tiles, unless it is almost the whole picture.
    fn around(&self, group: &[usize]) -> Option<Area> {
        let (mut left, mut top, mut right, mut bottom) = (usize::MAX, usize::MAX, 0, 0);
        for i in group {
            let (c, r) = (i % self.columns, i / self.columns);
            (left, top, right, bottom) = (left.min(c), top.min(r), right.max(c + 1), bottom.max(r + 1));
        }
        let (x, y) = (left * TILE, top * TILE);
        let area = Area { x, y, width: (right * TILE).min(self.picture.width) - x, height: (bottom * TILE).min(self.picture.height) - y };
        ((area.width * area.height) as f64 <= (self.picture.width * self.picture.height) as f64 * PAGE).then_some(area)
    }
}

/// Sums of all pixels above and to the left, so that the average of any box costs four lookups.
struct Sums { sums: Vec<[u32; 3]>, line: usize }

impl Sums {
    fn new(p: &Picture) -> Sums {
        let line = p.width + 1;
        let mut sums = vec![[0u32; 3]; line * (p.height + 1)];
        for y in 0..p.height {
            let mut row = [0u32; 3];
            for x in 0..p.width {
                let pixel = channels(p.pixels[y * p.width + x]);
                for c in 0..3 {
                    row[c] += pixel[c] as u32;
                    sums[(y + 1) * line + x + 1][c] = sums[y * line + x + 1][c].wrapping_add(row[c]);
                }
            }
        }
        Sums { sums, line }
    }

    fn mean(&self, x: usize, y: usize, size: usize) -> [i32; 3] {
        let at = |x: usize, y: usize| &self.sums[y * self.line + x];
        let (a, b, c, d) = (at(x, y), at(x + size, y), at(x, y + size), at(x + size, y + size));
        std::array::from_fn(|i| (d[i].wrapping_sub(b[i]).wrapping_sub(c[i]).wrapping_add(a[i]) / (size * size) as u32) as i32)
    }
}

/// Pictures looked at first: this many averages of the thing are compared at every place.
const CELLS: usize = 144;
/// Pixels compared when the place is almost known.
const SAMPLES: usize = 1600;
const FIRST: usize = 8;

pub struct Match { pub x: usize, pub y: usize, /** Mean distance per color, from 0 to 255. */ pub distance: f64, pub found: bool }

/// The best place for a part of one picture in another one. Nothing when the part is a flat color,
/// which would fit anywhere.
pub fn seek(from: &Picture, part: Area, to: &Picture) -> Option<Match> {
    let whole = place(from, part, to);
    if whole.as_ref().is_some_and(|m| m.found) || part.height < 48 { return whole; }
    // The lower edge of the screen may cut it. Then its upper half is enough, but only down there.
    let half = place(from, Area { height: part.height / 2, ..part }, to);
    half.filter(|m| m.found && m.y + part.height > to.height).or(whole)
}

fn place(from: &Picture, part: Area, to: &Picture) -> Option<Match> {
    let Area { x: left, y: top, width, height } = part;
    if width < 4 || height < 4 || left + width > from.width || top + height > from.height || width > to.width || height > to.height { return None; }
    let points = samples(width, height);
    let mean = { let mut m = [0i64; 3]; for &(x, y) in &points { let c = channels(from.pixels[(top + y) * from.width + left + x]); for i in 0..3 { m[i] += c[i] as i64; } } m.map(|v| (v / points.len() as i64) as i32) };
    let contrast = points.iter().map(|&(x, y)| { let c = channels(from.pixels[(top + y) * from.width + left + x]); (0..3).map(|i| (c[i] - mean[i]).abs()).sum::<i32>() }).sum::<i32>() as f64 / (points.len() * 3) as f64;
    if contrast < 1.5 { return None; }

    // First roughly: averages of small squares, at every fourth pixel.
    let cell = ((width * height) as f64 / CELLS as f64).sqrt().ceil().max(4.0) as usize;
    let (cell, step) = (cell.min(width).min(height), 4);
    let (own, all) = (Sums::new(from), Sums::new(to));
    let cells: Vec<(usize, usize, [i32; 3])> = (0..height / cell).flat_map(|r| (0..width / cell).map(move |c| (c * cell, r * cell))).map(|(x, y)| (x, y, own.mean(left + x, top + y, cell))).collect();
    let mut best: Vec<(i32, usize, usize)> = Vec::new();
    for y in (0..=to.height - height).step_by(step) {
        for x in (0..=to.width - width).step_by(step) {
            let limit = if best.len() < FIRST { i32::MAX } else { best[FIRST - 1].0 };
            let mut sum = 0;
            for &(cx, cy, color) in &cells {
                let here = all.mean(x + cx, y + cy, cell);
                sum += (0..3).map(|i| (here[i] - color[i]).abs()).sum::<i32>();
                if sum >= limit { break; }
            }
            if sum < limit {
                // Neighbors of a good place are good too. One of them is enough.
                if let Some(near) = best.iter_mut().find(|b| b.1.abs_diff(x) <= step * 2 && b.2.abs_diff(y) <= step * 2) {
                    if sum < near.0 { *near = (sum, x, y); }
                } else {
                    best.push((sum, x, y));
                }
                best.sort_unstable();
                best.truncate(FIRST);
            }
        }
    }

    // Then exactly: pixel by pixel around the best places.
    let mut exact: Option<(i64, usize, usize)> = None;
    for &(_, bx, by) in &best {
        for y in by.saturating_sub(step)..=(by + step).min(to.height - height) {
            for x in bx.saturating_sub(step)..=(bx + step).min(to.width - width) {
                let limit = exact.map_or(i64::MAX, |e| e.0);
                let mut sum = 0i64;
                for &(px, py) in &points {
                    let (a, b) = (channels(from.pixels[(top + py) * from.width + left + px]), channels(to.pixels[(y + py) * to.width + x + px]));
                    sum += (0..3).map(|i| (a[i] - b[i]).abs() as i64).sum::<i64>();
                    if sum >= limit { break; }
                }
                if sum < limit { exact = Some((sum, x, y)); }
            }
        }
    }
    exact.map(|(sum, x, y)| {
        let distance = sum as f64 / (points.len() * 3) as f64;
        // A blurred copy of something plain differs little from anything plain, so the bar follows
        // how much there is to see.
        Match { x, y, distance, found: distance <= (contrast * 0.35).clamp(1.2, 14.0) }
    })
}

/// How different the same thing looks in two pictures, from 0 to 255.
pub fn unlike(a: &Picture, from: Area, b: &Picture, to: Area) -> f64 {
    let inside = |p: &Picture, s: Area| s.width > 0 && s.height > 0 && s.x + s.width <= p.width && s.y + s.height <= p.height;
    if !inside(a, from) || !inside(b, to) { return 255.0; }
    let (width, height) = (from.width.min(to.width), from.height.min(to.height));
    if from.width.abs_diff(to.width) > 2 + width / 20 || from.height.abs_diff(to.height) > 2 + height / 20 { return 255.0; }
    let points = samples(width, height);
    let sum: i64 = points.iter().map(|&(x, y)| {
        let (p, q) = (channels(a.pixels[(from.y + y) * a.width + from.x + x]), channels(b.pixels[(to.y + y) * b.width + to.x + x]));
        (0..3).map(|i| (p[i] - q[i]).abs() as i64).sum::<i64>()
    }).sum();
    sum as f64 / (points.len() * 3) as f64
}

/// Places spread evenly over a box, all of them when it is small.
fn samples(width: usize, height: usize) -> Vec<(usize, usize)> {
    let step = ((width * height) as f64 / SAMPLES as f64).sqrt().max(1.0);
    let line = |n: usize| (0..).map(move |i| (i as f64 * step) as usize).take_while(move |&v| v < n);
    line(height).flat_map(|y| line(width).map(move |x| (x, y))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::picture::tests::page;

    const CREAM: u32 = 0xe4eff3;
    /// A house with a door and a window.
    fn house(x: usize, y: usize) -> [(usize, usize, usize, usize, u32); 4] {
        [(x, y, 64, 48, 0x2f7d5b), (x + 8, y + 20, 14, 28, 0x2b58e2), (x + 34, y + 10, 18, 16, 0xffffff), (x, y, 64, 6, 0x303030)]
    }

    #[test]
    fn a_thing_ends_where_the_background_starts() {
        let p = page(CREAM, &house(80, 64));
        let found = trace(&p, 100, 80).unwrap();
        assert!(found.x <= 80 && found.y <= 64 && found.x + found.width >= 144 && found.y + found.height >= 112, "{found:?}");
        assert!(found.width <= 96 && found.height <= 80, "{found:?}");
        // Also when it stands in front of a sky that fades from one color to another.
        let mut sky = page(CREAM, &house(80, 64));
        for (i, pixel) in sky.pixels.iter_mut().enumerate() { if *pixel & 0xff_ffff == CREAM { *pixel = 0xff80_c0a0 + (i / 320 / 2) as u32 * 0x01_0001; } }
        assert_eq!(trace(&sky, 100, 80), Some(found));
        assert_eq!(trace(&p, 300, 200), None);
        assert_eq!(trace(&p, 999, 0), None);
    }

    #[test]
    fn it_is_found_again_wherever_it_went() {
        let (a, b) = (page(CREAM, &house(80, 64)), page(CREAM, &house(203, 131)));
        let m = seek(&a, Area { x: 80, y: 64, width: 64, height: 48 }, &b).unwrap();
        assert_eq!((m.x, m.y, m.found), (203, 131, true));
    }

    #[test]
    fn also_in_a_picture_that_lost_some_quality() {
        let a = page(CREAM, &house(80, 64));
        let mut b = page(CREAM, &house(37, 90));
        for (i, pixel) in b.pixels.iter_mut().enumerate() { let noise = (i as u32).wrapping_mul(2_654_435_761) >> 30; *pixel = (*pixel & 0xfffc_fcfc) + noise * 0x0001_0101; }
        let m = seek(&a, Area { x: 80, y: 64, width: 64, height: 48 }, &b).unwrap();
        assert!(m.found && m.x.abs_diff(37) <= 1 && m.y.abs_diff(90) <= 1, "{} {} {}", m.x, m.y, m.distance);
    }

    #[test]
    fn also_when_the_screen_ends_in_the_middle_of_it() {
        let (a, b) = (page(CREAM, &house(80, 64)), page(CREAM, &house(120, 210)));
        let m = seek(&a, Area { x: 80, y: 64, width: 64, height: 48 }, &b).unwrap();
        assert_eq!((m.x, m.y, m.found), (120, 210, true));
    }

    #[test]
    fn what_is_not_there_is_not_found() {
        let a = page(CREAM, &house(80, 64));
        assert!(!seek(&a, Area { x: 80, y: 64, width: 64, height: 48 }, &page(CREAM, &[(20, 20, 90, 12, 0x333333)])).unwrap().found);
        assert!(seek(&a, Area { x: 200, y: 200, width: 40, height: 30 }, &a).is_none());
    }

    #[test]
    fn another_color_is_another_look() {
        let (a, b) = (page(CREAM, &[(40, 40, 60, 20, 0x2b58e2)]), page(CREAM, &[(90, 70, 60, 20, 0x20a020)]));
        let (from, to) = (Area { x: 40, y: 40, width: 60, height: 20 }, Area { x: 90, y: 70, width: 60, height: 20 });
        assert_eq!(unlike(&a, from, &a, from), 0.0);
        assert!(unlike(&a, from, &b, to) > 20.0);
        assert_eq!(unlike(&a, from, &b, Area { width: 90, ..to }), 255.0);
    }
}
