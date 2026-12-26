//! Compares two whole pages, which are rarely of the same height. A section that is added in the
//! middle pushes down everything below it, much farther than `motion` looks. So the lines of both
//! pages are lined up first, like the lines of two texts, and only what has no partner is compared.

use std::collections::HashMap;

use crate::picture::Picture;
use crate::regions::{Kind, Region};
use crate::{compare, motion, regions};

/// Lines `top..bottom` of the old page and of the new one. Between two bands, both pages are the same.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Band { pub old: (usize, usize), pub new: (usize, usize) }

impl Band {
    fn heights(&self) -> (usize, usize) { (self.old.1 - self.old.0, self.new.1 - self.new.0) }
}

/// Fewer equal lines than this between two bands are chance, such as the gap between two paragraphs.
const LEAST: usize = 16;
const MOST: usize = 24;
/// Neighbors that differ by more than this in one of their colors are the edge of something.
const OUTLINE: u32 = 48;
/// Backgrounds closer than this may be two places of the same one.
const NEAR: u32 = 12;
/// This many times the whole line changes by no more than this: the background runs.
const STEPS: usize = 8;
const STEP: u32 = 4;
/// When this many lines have another height than before, and nothing in them could be lined up, nobody
/// can tell what changed there. It is better to say nothing than to point at things that only moved.
const UNKNOWN: usize = 480;
const CROWDED: usize = 96;

/// One line of a page: a number for what is on it, whether that is nothing at all, and its first color.
#[derive(Clone, Copy)]
struct Line { print: u64, flat: bool, color: u32 }

/// The same things are on both, on a background that is at least almost the same.
fn alike(a: &Line, b: &Line) -> bool { a.print == b.print && apart(a.color, b.color) <= NEAR }

/// How far two pixels are from each other, in the color where they differ most.
fn apart(a: u32, b: u32) -> u32 { (0..3).map(|c| (a >> (c * 8) & 255).abs_diff(b >> (c * 8) & 255)).max().unwrap_or(0) }

/// Lines that are exactly the same get the same number.
fn lines(p: &Picture) -> Vec<Line> {
    p.pixels.chunks_exact(p.width).map(|line| {
        // Pixels are taken in pairs, and mixed the same way as in `motion`.
        let (pairs, rest) = line.as_chunks::<2>();
        let hash = pairs.iter().fold(rest.first().map_or(7, |&p| u64::from(p)), |hash, &[a, b]| {
            let x = (hash ^ (u64::from(a) | u64::from(b) << 32)).wrapping_mul(0x9e37_79b9_7f4a_7c15);
            x ^ x >> 32
        });
        Line { print: hash, flat: line.iter().all(|&p| p == line[0]), color: line[0] }
    }).collect()
}

/// Lines that exist once in both pages, as pairs that are in the same order in both. Those that went as
/// far as fewer than `votes` others are taken for chance.
fn anchors(a: &[Line], b: &[Line], votes: usize) -> Vec<(usize, usize)> {
    let mut seen: HashMap<u64, (u32, usize, u32, usize)> = HashMap::new();
    for (at, line) in a.iter().enumerate().filter(|l| !l.1.flat) { let s = seen.entry(line.print).or_default(); s.0 += 1; s.1 = at; }
    for (at, line) in b.iter().enumerate().filter(|l| !l.1.flat) { if let Some(s) = seen.get_mut(&line.print) { s.2 += 1; s.3 = at; } }
    let mut pairs: Vec<(usize, usize)> = seen.into_values().filter(|s| s.0 == 1 && s.2 == 1).map(|s| (s.1, s.3)).collect();
    if votes > 1 {
        let mut far: HashMap<i64, usize> = HashMap::new();
        for &(i, j) in &pairs { *far.entry(j as i64 - i as i64).or_default() += 1; }
        let least = votes.max(far.values().max().map_or(0, |most| most / 20));
        pairs.retain(|&(i, j)| far[&(j as i64 - i as i64)] >= least);
    }
    pairs.sort_unstable();

    // The longest run that also goes down in the new page.
    let (mut ends, mut before): (Vec<usize>, Vec<Option<usize>>) = (Vec::new(), vec![None; pairs.len()]);
    for (i, pair) in pairs.iter().enumerate() {
        let place = ends.partition_point(|&e| pairs[e].1 < pair.1);
        before[i] = place.checked_sub(1).map(|p| ends[p]);
        if place == ends.len() { ends.push(i); } else { ends[place] = i; }
    }
    let (mut out, mut at) = (Vec::with_capacity(ends.len()), ends.last().copied());
    while let Some(i) = at { out.push(pairs[i]); at = before[i]; }
    out.reverse();
    out
}

/// Pieces that are the same in both pages, from top to bottom: first old line, first new line, how many.
fn align(x: &[Line], y: &[Line], votes: usize) -> Vec<(usize, usize, usize)> {
    let mut same: Vec<(usize, usize, usize)> = Vec::new();
    let start = x.iter().zip(y).take_while(|(p, q)| alike(p, q)).count();
    if start > 0 { same.push((0, 0, start)); }
    for (i, j) in anchors(&x[start..], &y[start..], votes).into_iter().map(|(i, j)| (i + start, j + start)) {
        let (oldest, newest) = same.last().map_or((0, 0), |s| (s.0 + s.2, s.1 + s.2));
        if i < oldest || j < newest { continue; }
        let up = (1..=(i - oldest).min(j - newest)).take_while(|k| alike(&x[i - k], &y[j - k])).count();
        let down = x[i..].iter().zip(&y[j..]).take_while(|(p, q)| alike(p, q)).count();
        match same.last_mut() {
            Some(s) if s.0 + s.2 == i - up && s.1 + s.2 == j - up => s.2 += up + down,
            _ => same.push((i - up, j - up, up + down)),
        }
    }
    // The end of both pages, usually a flat piece of background that no anchor could hold.
    let (oldest, newest) = same.last().map_or((0, 0), |s| (s.0 + s.2, s.1 + s.2));
    let end = (1..=(x.len() - oldest).min(y.len() - newest)).take_while(|k| alike(&x[x.len() - k], &y[y.len() - k])).count();
    if end > 0 { same.push((x.len() - end, y.len() - end, end)); }

    // A page may begin or end with only a few lines that are the same.
    let last = same.len();
    let mut n = 0;
    same.retain(|&(i, j, many)| {
        n += 1;
        many >= LEAST || (i, j) == (0, 0) || (n == last && i + many == x.len() && j + many == y.len())
    });
    same
}

/// What is between those pieces.
fn gaps(same: &[(usize, usize, usize)], old: usize, new: usize) -> Vec<Band> {
    let (mut out, mut at) = (Vec::new(), (0, 0));
    for &(i, j, many) in same.iter().chain([&(old, new, 0)]) {
        if (i, j) != at { out.push(Band { old: (at.0, i), new: (at.1, j) }); }
        at = (i + many, j + many);
    }
    out
}

/// The places where the two pages are not the same.
#[cfg(test)]
pub fn bands(a: &Picture, b: &Picture) -> Vec<Band> { gaps(&align(&lines(a), &lines(b), 1), a.height, b.height) }

/// Whether the background is another one on every line, or on every few of them.
fn runs(p: &Picture) -> bool {
    let step = |y: usize| {
        let (here, below) = (&p.pixels[y * p.width..(y + 1) * p.width], &p.pixels[(y + 1) * p.width..(y + 2) * p.width]);
        here != below && here.iter().zip(below).all(|(&a, &b)| apart(a, b) <= STEP)
    };
    (0..p.height - 1).filter(|&y| step(y)).take(STEPS).count() == STEPS
}

/// The same as `lines`, for pages with a background that is another one on every line, such as colors
/// that run from the top to the bottom. When such a page grows, no line is exactly the same any more,
/// but the outlines of what is on it still are.
fn outlines(p: &Picture, (top, bottom): (usize, usize)) -> Vec<Line> {
    p.pixels[top * p.width..bottom * p.width].chunks_exact(p.width).map(|line| {
        let (mut hash, mut flat) = (7u64, true);
        for (x, pair) in line.windows(2).enumerate() {
            if apart(pair[0], pair[1]) <= OUTLINE { continue; }
            flat = false;
            let mixed = (hash ^ x as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15);
            hash = mixed ^ mixed >> 32;
        }
        Line { print: hash, flat, color: line[0] }
    }).collect()
}

/// Lines of a page as a picture of their own, made longer with their background where needed.
fn piece(p: &Picture, (top, bottom): (usize, usize), height: usize) -> Picture {
    let mut pixels = p.pixels[top * p.width..bottom * p.width].to_vec();
    if bottom - top < height { pixels.resize(height * p.width, background(p, (top, bottom))); }
    Picture { pixels, width: p.width, height }
}

/// The most common color at the left and right edge of some lines. Where there are none, the one of
/// the lines around that place.
fn background(p: &Picture, (top, bottom): (usize, usize)) -> u32 {
    let (top, bottom) = if top < bottom { (top, bottom) } else { (top.saturating_sub(LEAST), (bottom + LEAST).min(p.height)) };
    let mut seen: HashMap<u32, usize> = HashMap::new();
    for y in top..bottom { for x in [0, p.width - 1] { *seen.entry(p.pixels[y * p.width + x]).or_default() += 1; } }
    seen.into_iter().max_by_key(|&(color, times)| (times, color)).map_or(u32::MAX, |s| s.0)
}

/// Where something really changed. What went away is told where it was in the old page, everything
/// else where it is in the new one.
pub fn compare(a: &Picture, b: &Picture) -> (Vec<Band>, Vec<Region>) {
    if a.width != b.width { return (vec![Band { old: (0, a.height), new: (0, b.height) }], Vec::new()); }
    let (mut bands, mut found) = (Vec::new(), Vec::new());
    // Where the background runs, lines that are exactly the same only have the same place in it.
    let running = runs(a) || runs(b);
    let first = if running { vec![Band { old: (0, a.height), new: (0, b.height) }] } else { gaps(&align(&lines(a), &lines(b), 1), a.height, b.height) };
    for band in first {
        let (old, new) = band.heights();
        if !running && (old == new || old.min(new) < LEAST) {
            bands.push(band);
            judge(a, b, band, &mut found);
            continue;
        }
        let (x, y) = (outlines(a, band.old), outlines(b, band.new));
        let same = align(&x, &y, LEAST);
        // These have the same outlines, but their colors may still be others.
        for &(i, j, many) in &same {
            let (i, j) = (band.old.0 + i, band.new.0 + j);
            judge(a, b, Band { old: (i, i + many), new: (j, j + many) }, &mut found);
        }
        for gap in gaps(&same, old, new) {
            let gap = Band { old: (band.old.0 + gap.old.0, band.old.0 + gap.old.1), new: (band.new.0 + gap.new.0, band.new.0 + gap.new.1) };
            bands.push(gap);
            // Where one side is almost empty, little can be taken for something else.
            let things = |lines: &[Line]| lines.iter().filter(|l| !l.flat).count();
            let crowded = things(&x[gap.old.0 - band.old.0..gap.old.1 - band.old.0]).min(things(&y[gap.new.0 - band.new.0..gap.new.1 - band.new.0]));
            let (old, new) = gap.heights();
            if old == new || old.min(new) < UNKNOWN || crowded < CROWDED { judge(a, b, gap, &mut found); }
        }
    }
    found.sort_by_key(|r| (std::cmp::Reverse(r.pixels), r.top, r.left));
    found.truncate(MOST);
    (bands, found)
}

/// Compares two pieces, line by line from the top.
fn judge(a: &Picture, b: &Picture, band: Band, found: &mut Vec<Region>) {
    let (old, new) = band.heights();
    let height = old.max(new);
    let (before, after) = (piece(a, band.old, height), piece(b, band.new, height));
    let changed = compare::changed(&before, &after);
    if changed.count == 0 { return; }
    let shifts = motion::shifts(&before, &after, &changed);
    for mut r in regions::find(&before, &after, &changed, &shifts).regions {
        // Nothing was there before, or nothing is there now, whatever it looks like around it.
        if old == 0 { r.kind = Kind::New; } else if new == 0 { r.kind = Kind::Gone; }
        let (top, least) = if r.kind == Kind::Gone { (band.old.0, old) } else { (band.new.0, new) };
        // Only the background that was added on one side is there.
        if r.top >= least { continue; }
        r.bottom = r.bottom.min(least);
        (r.top, r.bottom) = (r.top + top, r.bottom + top);
        found.push(r);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A page made of blocks from top to bottom: height, color, and a number that draws a text of its own.
    fn page(blocks: &[(usize, u32, u32)]) -> Picture {
        let width = 200;
        let mut pixels = Vec::new();
        for &(height, back, seed) in blocks {
            for y in 0..height {
                for x in 0..width {
                    let mixed = ((u64::from(seed) << 40) | ((y as u64) << 8) | (x as u64 / 9)).wrapping_mul(0x9e37_79b9_7f4a_7c15);
                    let word = (mixed ^ mixed >> 29).wrapping_mul(0xbf58_476d_1ce4_e5b9) >> 61;
                    let ink = seed > 0 && y > 8 && y + 8 < height && x > 20 && x < 140 && word < 3;
                    pixels.push(if ink { 0x333333 } else { back } | 0xff00_0000);
                }
            }
        }
        Picture { height: pixels.len() / width, pixels, width }
    }
    fn boxes(found: &[Region]) -> Vec<(Kind, usize, usize)> { found.iter().map(|r| (r.kind, r.top, r.bottom)).collect() }

    #[test]
    fn the_same_page_has_no_bands() {
        let a = page(&[(100, 0xffffff, 1), (900, 0xffffff, 2)]);
        assert_eq!(bands(&a, &a), []);
    }

    #[test]
    fn a_new_section_does_not_change_what_it_pushes_down() {
        let (top, end) = ((300, 0xffffff, 1), (800, 0xf0f0f0, 3));
        let (a, b) = (page(&[top, end]), page(&[top, (600, 0xffeeaa, 2), end]));
        assert_eq!(bands(&a, &b), [Band { old: (300, 300), new: (300, 900) }]);
        let (_, found) = compare(&a, &b);
        assert!(!found.is_empty() && found.iter().all(|r| r.kind == Kind::New && r.top >= 300 && r.bottom <= 900), "{found:?}");
        let (_, back) = compare(&b, &a);
        assert!(!back.is_empty() && back.iter().all(|r| r.kind == Kind::Gone && r.top >= 300 && r.bottom <= 900), "{back:?}");
    }

    #[test]
    fn two_changes_far_apart_are_told_where_they_are() {
        let (one, two, three) = ((300, 0xffffff, 1), (500, 0xffffff, 2), (700, 0xffffff, 3));
        let (a, mut b) = (page(&[one, two, three]), page(&[(60, 0x20a0f0, 0), one, two, three]));
        for y in 1200..1240 { for x in 160..190 { b.pixels[y * 200 + x] = 0xff20_20c0; } }
        assert_eq!(boxes(&compare(&a, &b).1), [(Kind::New, 0, 60), (Kind::New, 1200, 1240)]);
    }

    /// Colors that run from the top to the bottom, behind everything.
    fn runs(mut p: Picture) -> Picture {
        let (width, height) = (p.width, p.height);
        for (at, pixel) in p.pixels.iter_mut().enumerate() {
            if *pixel == 0xffff_ffff { let k = (at / width * 40 / height) as u32; *pixel = 0xff00_0000 | (240 - k) | 242 << 8 | (215 + k) << 16; }
        }
        p
    }

    #[test]
    fn a_background_that_runs_down_the_page_does_not_hide_what_is_the_same() {
        let (one, two, three) = ((300, 0xffffff, 1), (500, 0xffffff, 2), (900, 0xffffff, 3));
        let (a, b) = (page(&[one, two, three]), page(&[one, (400, 0xffeeaa, 0), two, three]));
        assert_eq!(boxes(&compare(&runs(a.clone()), &runs(b.clone())).1), [(Kind::New, 300, 700)]);
        // One more line of text is one change, and a thing that got another color still is one.
        let mut c = page(&[one, two, (30, 0xffffff, 0), three]);
        for y in 1000..1060 { for x in 150..190 { c.pixels[y * 200 + x] = 0xff20_20c0; } }
        let mut d = page(&[one, two, three]);
        for y in 970..1030 { for x in 150..190 { d.pixels[y * 200 + x] = 0xff20_c020; } }
        assert_eq!(boxes(&compare(&runs(d), &runs(c)).1), [(Kind::Changed, 1000, 1060)]);
    }

    #[test]
    fn pages_with_nothing_in_common_are_one_band() {
        let (a, b) = (page(&[(300, 0xffffff, 1)]), page(&[(500, 0x101010, 2)]));
        assert_eq!(bands(&a, &b), [Band { old: (0, 300), new: (0, 500) }]);
    }

    #[test]
    fn a_page_of_another_width_is_another_page() {
        let (a, mut b) = (page(&[(300, 0xffffff, 1)]), page(&[(300, 0xffffff, 1)]));
        b.width = 100; b.height = 600;
        assert!(compare(&a, &b).1.is_empty());
    }
}
