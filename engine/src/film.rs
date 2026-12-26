//! Writes animated GIFs. The format only knows 256 colors at a time, so every frame brings its own,
//! chosen for the pixels that change in it. Pixels that stay are left alone, which keeps files small
//! and still parts of the picture perfectly still.

use std::collections::HashMap;

use crate::picture::Picture;

/// The last color of every frame means "as it was".
const KEEP: u8 = 255;
const COLORS: usize = 255;
/// Colors used by this share of the changed pixels are kept exactly as they are: one in so many.
const COMMON: usize = 250;
const MOST_COMMON: usize = 96;

pub struct Film {
    width: usize,
    height: usize,
    bytes: Vec<u8>,
    /// What the viewer sees now, before colors were reduced.
    shown: Vec<u32>,
    ended: bool,
    /// Where the time of the last frame is written, to make it longer when nothing moves.
    time: usize,
}

impl Film {
    pub fn new(width: usize, height: usize) -> Film {
        let mut bytes = b"GIF89a".to_vec();
        bytes.extend((width as u16).to_le_bytes());
        bytes.extend((height as u16).to_le_bytes());
        bytes.extend([0x70, 0, 0]);
        // Play it again and again.
        bytes.extend(b"\x21\xff\x0bNETSCAPE2.0\x03\x01\x00\x00\x00");
        Film { width, height, bytes, shown: Vec::new(), ended: false, time: 0 }
    }

    /// Adds a frame that stays for some hundredths of a second. False when it has another size.
    pub fn frame(&mut self, p: &Picture, time: u16) -> bool {
        if self.ended || (p.width, p.height) != (self.width, self.height) { return false; }
        let first = self.shown.is_empty();
        let changed = |i: usize| first || self.shown[i] != p.pixels[i];
        let (mut left, mut top, mut right, mut bottom) = (usize::MAX, usize::MAX, 0, 0);
        for y in 0..self.height {
            for x in 0..self.width {
                if changed(y * self.width + x) { (left, top, right, bottom) = (left.min(x), top.min(y), right.max(x + 1), bottom.max(y + 1)); }
            }
        }
        if right == 0 {
            let longer = u16::from_le_bytes([self.bytes[self.time], self.bytes[self.time + 1]]).saturating_add(time);
            self.bytes[self.time..self.time + 2].copy_from_slice(&longer.to_le_bytes());
            return true;
        }
        let line = self.width;
        let places = || (top..bottom).flat_map(|y| (left..right).map(move |x| y * line + x));
        let mut palette = Palette::new(places().filter(|&i| changed(i)).map(|i| p.pixels[i] & 0xff_ffff));
        let pixels: Vec<u8> = places().map(|i| if changed(i) { palette.nearest(p.pixels[i] & 0xff_ffff) } else { KEEP }).collect();

        // Keep the picture that is there, and skip pixels of the last color.
        self.bytes.extend([0x21, 0xf9, 4, 0b0000_0101]);
        self.time = self.bytes.len();
        self.bytes.extend(time.to_le_bytes());
        self.bytes.extend([KEEP, 0, 0x2c]);
        for n in [left, top, right - left, bottom - top] { self.bytes.extend((n as u16).to_le_bytes()); }
        self.bytes.push(0b1000_0111);
        for i in 0..256 { let c = palette.colors.get(i).copied().unwrap_or(0); self.bytes.extend([c as u8, (c >> 8) as u8, (c >> 16) as u8]); }
        squeeze(&pixels, &mut self.bytes);
        self.shown = p.pixels.clone();
        true
    }

    pub fn end(&mut self) -> &[u8] {
        if !self.ended { self.bytes.push(0x3b); self.ended = true; }
        &self.bytes
    }
}

struct Palette { colors: Vec<u32>, known: HashMap<u32, u8> }

fn parts(color: u32) -> [i32; 3] { [(color & 255) as i32, (color >> 8 & 255) as i32, (color >> 16 & 255) as i32] }
/// Eyes see differences in green best, and in blue worst.
fn distance(a: [i32; 3], b: [i32; 3]) -> i32 { let d: [i32; 3] = std::array::from_fn(|i| a[i] - b[i]); 3 * d[0] * d[0] + 6 * d[1] * d[1] + d[2] * d[2] }

impl Palette {
    fn new(pixels: impl Iterator<Item = u32>) -> Palette {
        let (mut uses, mut total): (HashMap<u32, usize>, usize) = (HashMap::new(), 0);
        for pixel in pixels { *uses.entry(pixel).or_default() += 1; total += 1; }
        let mut ranked: Vec<(u32, usize)> = uses.into_iter().collect();
        ranked.sort_unstable_by_key(|&(color, times)| (std::cmp::Reverse(times), color));
        if ranked.len() <= COLORS {
            let colors: Vec<u32> = ranked.iter().map(|c| c.0).collect();
            let known = colors.iter().enumerate().map(|(i, &c)| (c, i as u8)).collect();
            return Palette { colors, known };
        }
        let common = ranked.iter().take(MOST_COMMON).take_while(|c| c.1 * COMMON >= total).count();
        let mut colors: Vec<u32> = ranked[..common].iter().map(|c| c.0).collect();

        // The rest shares what is left: the box with most to lose is cut in two, again and again.
        let mut boxes = vec![Group::new(ranked[common..].iter().map(|&(c, n)| (parts(c), n as i64)).collect())];
        while boxes.len() < COLORS - common {
            let Some(worst) = (0..boxes.len()).filter(|&i| boxes[i].members.len() > 1).max_by_key(|&i| boxes[i].spread) else { break };
            let (a, b) = boxes.swap_remove(worst).split();
            boxes.push(a);
            boxes.push(b);
        }
        colors.extend(boxes.iter().map(|b| b.middle[0] as u32 | (b.middle[1] as u32) << 8 | (b.middle[2] as u32) << 16));
        Palette { colors, known: HashMap::new() }
    }

    fn nearest(&mut self, color: u32) -> u8 {
        if let Some(&i) = self.known.get(&color) { return i; }
        let wanted = parts(color);
        let best = (0..self.colors.len()).min_by_key(|&i| distance(parts(self.colors[i]), wanted)).unwrap_or(0) as u8;
        self.known.insert(color, best);
        best
    }
}

struct Group { members: Vec<([i32; 3], i64)>, middle: [i32; 3], spread: i64, axis: usize }

impl Group {
    fn new(members: Vec<([i32; 3], i64)>) -> Group {
        let count: i64 = members.iter().map(|m| m.1).sum::<i64>().max(1);
        let mean: [i64; 3] = std::array::from_fn(|i| members.iter().map(|m| m.0[i] as i64 * m.1).sum::<i64>() / count);
        let wide: [i64; 3] = std::array::from_fn(|i| members.iter().map(|m| (m.0[i] as i64 - mean[i]).pow(2) * m.1).sum::<i64>() * [3, 6, 1][i]);
        let axis = (0..3).max_by_key(|&i| wide[i]).unwrap_or(0);
        Group { middle: mean.map(|v| v as i32), spread: wide[axis], axis, members }
    }

    fn split(mut self) -> (Group, Group) {
        let (axis, middle) = (self.axis, self.middle[self.axis]);
        self.members.sort_unstable_by_key(|m| m.0[axis]);
        let at = self.members.partition_point(|m| m.0[axis] <= middle).clamp(1, self.members.len() - 1);
        let rest = self.members.split_off(at);
        (Group::new(self.members), Group::new(rest))
    }
}

/// LZW, as GIF wants it: codes grow from 9 to 12 bits, in blocks of up to 255 bytes.
fn squeeze(pixels: &[u8], out: &mut Vec<u8>) {
    const CLEAR: u32 = 256;
    const SLOTS: usize = 1 << 14;
    out.push(8);
    let (mut block, mut bits, mut held) = (Vec::with_capacity(255), 0u32, 0u32);
    let mut put = |code: u32, size: u32, out: &mut Vec<u8>| {
        bits |= code << held;
        held += size;
        while held >= 8 {
            block.push(bits as u8);
            bits >>= 8;
            held -= 8;
            if block.len() == 255 { out.push(255); out.append(&mut block); }
        }
    };
    // Every slot holds a pair (what was there, next pixel) and the code for both together.
    let mut slots = vec![(u32::MAX, 0u32); SLOTS];
    let (mut next, mut size) = (CLEAR + 2, 9);
    put(CLEAR, size, out);
    let mut now = pixels[0] as u32;
    for &pixel in &pixels[1..] {
        let pair = now << 8 | pixel as u32;
        let mut slot = (pair.wrapping_mul(0x9e37_79b1) >> 18) as usize;
        while slots[slot].0 != u32::MAX && slots[slot].0 != pair { slot = (slot + 1) % SLOTS; }
        if slots[slot].0 == pair { now = slots[slot].1; continue; }
        put(now, size, out);
        now = pixel as u32;
        if next < 4096 {
            slots[slot] = (pair, next);
            if next == 1 << size { size += 1; }
            next += 1;
        } else {
            put(CLEAR, size, out);
            slots.fill((u32::MAX, 0));
            (next, size) = (CLEAR + 2, 9);
        }
    }
    put(now, size, out);
    put(CLEAR + 1, size, out);
    put(0, 7, out);
    if !block.is_empty() { out.push(block.len() as u8); out.append(&mut block); }
    out.push(0);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::picture::tests::page;

    /// A small reader, to see what a viewer would see: every frame, and how long it stays.
    fn play(gif: &[u8]) -> Vec<(Vec<u32>, u16)> {
        let word = |i: usize| u16::from_le_bytes([gif[i], gif[i + 1]]) as usize;
        assert_eq!(&gif[..6], b"GIF89a");
        let (width, height) = (word(6), word(8));
        let (mut at, mut screen, mut time, mut out) = (13, vec![0u32; width * height], 0, Vec::new());
        loop {
            match gif[at] {
                0x3b => return out,
                0x21 => {
                    if gif[at + 1] == 0xf9 { time = word(at + 4) as u16; }
                    at += 2;
                    while gif[at] != 0 { at += gif[at] as usize + 1; }
                    at += 1;
                }
                0x2c => {
                    let (x, y, w, h) = (word(at + 1), word(at + 3), word(at + 5), word(at + 7));
                    let table = at + 10;
                    at = table + 768 + 1;
                    let mut data = Vec::new();
                    while gif[at] != 0 { data.extend(&gif[at + 1..=at + gif[at] as usize]); at += gif[at] as usize + 1; }
                    at += 1;
                    for (i, pixel) in unsqueeze(&data).into_iter().enumerate() {
                        assert!(i < w * h);
                        if pixel != KEEP { let c = table + pixel as usize * 3; screen[(y + i / w) * width + x + i % w] = u32::from_le_bytes([gif[c], gif[c + 1], gif[c + 2], 255]); }
                    }
                    out.push((screen.clone(), time));
                }
                other => panic!("{other:#x} at {at}"),
            }
        }
    }

    fn unsqueeze(data: &[u8]) -> Vec<u8> {
        let (mut words, mut size, mut at, mut before): (Vec<Vec<u8>>, _, _, Option<usize>) = (Vec::new(), 9, 0, None);
        let start = |words: &mut Vec<Vec<u8>>| { words.clear(); words.extend((0..=255u8).map(|i| vec![i])); words.extend([vec![], vec![]]); };
        start(&mut words);
        let mut out = Vec::new();
        loop {
            let code = (0..size).fold(0, |c, i| c | (data[(at + i) / 8] as usize >> ((at + i) % 8) & 1) << i);
            at += size;
            match code {
                256 => { start(&mut words); size = 9; before = None; continue; }
                257 => return out,
                _ => {}
            }
            if let Some(b) = before {
                let head = if code < words.len() { words[code][0] } else { words[b][0] };
                if words.len() < 4096 { let mut w = words[b].clone(); w.push(head); words.push(w); }
            }
            out.extend(&words[code]);
            if words.len() == 1 << size && size < 12 { size += 1; }
            before = Some(code);
        }
    }

    #[test]
    fn pages_come_back_as_they_were() {
        let pages = [page(0xffffff, &[]), page(0xffffff, &[(30, 40, 90, 20, 0x2b58e2)]), page(0xffffff, &[(30, 40, 90, 20, 0x2b58e2), (200, 100, 50, 60, 0x2f7d5b)])];
        let mut film = Film::new(320, 240);
        for (p, time) in pages.iter().zip([10, 20, 30]) { assert!(film.frame(p, time)); }
        // Nothing moves, so the last frame just stays longer.
        assert!(film.frame(&pages[2], 5));
        assert!(!film.frame(&Picture { pixels: vec![0; 4], width: 2, height: 2 }, 5));
        let seen = play(film.end());
        assert_eq!(seen.iter().map(|f| f.1).collect::<Vec<_>>(), [10, 20, 35]);
        for (s, p) in seen.iter().zip(&pages) { assert!(s.0 == p.pixels); }
    }

    #[test]
    fn photos_stay_close_to_what_they_were() {
        // More colors than fit, and patterns that fill the dictionary several times.
        let mut p = page(0, &[]);
        for (i, pixel) in p.pixels.iter_mut().enumerate() { let (x, y) = ((i % 320) as u32, (i / 320) as u32); *pixel = 0xff00_0000 | (x * 255 / 319) | (y * 255 / 239) << 8 | ((x * 7 + y * 13) % 64 + 90) << 16; }
        let mut film = Film::new(320, 240);
        film.frame(&p, 4);
        let seen = play(film.end());
        let off: i64 = seen[0].0.iter().zip(&p.pixels).map(|(&a, &b)| parts(a & 0xff_ffff).iter().zip(parts(b & 0xff_ffff)).map(|(x, y)| (x - y).abs() as i64).sum::<i64>()).sum();
        assert!(off as f64 / (p.pixels.len() * 3) as f64 <= 9.0, "{}", off as f64 / (p.pixels.len() * 3) as f64);
    }
}
