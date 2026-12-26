//! A picture in memory: one number per pixel, read from the lines of a PNG file.

#[cfg_attr(test, derive(Clone))]
pub struct Picture {
    /// Red in the lowest byte, then green and blue. The highest byte is always 255.
    pub pixels: Vec<u32>,
    pub width: usize,
    pub height: usize,
}

impl Picture {
    /// Undoes the line filters of a PNG with 8-bit RGB or RGBA pixels. Pictures of a page have no
    /// see-through parts, so the alpha channel is left out.
    pub fn unpack(raw: &mut [u8], width: usize, height: usize) -> Option<Picture> {
        let channels = [3, 4].into_iter().find(|c| width > 0 && height > 0 && raw.len() == (width * c + 1) * height)?;
        let line = width * channels + 1;
        let mut pixels = Vec::with_capacity(width * height);
        let nothing = vec![0u8; line];
        for y in 0..height {
            let (done, rest) = raw.split_at_mut(y * line);
            let above = if y == 0 { &nothing[1..] } else { &done[(y - 1) * line + 1..] };
            let (filter, here) = rest[..line].split_first_mut()?;
            if channels == 3 { unfilter::<3>(*filter, here, above)?; } else { unfilter::<4>(*filter, here, above)?; }
            pixels.extend(here.chunks_exact(channels).map(|p| u32::from_le_bytes([p[0], p[1], p[2], 255])));
        }
        Some(Picture { pixels, width, height })
    }

    /// The lines of a PNG with 8-bit RGB pixels, ready to be packed: the way back from `unpack`.
    /// Every line gets the filter that leaves the smallest numbers.
    pub fn lines(&self) -> Vec<u8> {
        let line = self.width * 3;
        let mut out = Vec::with_capacity((line + 1) * self.height);
        let (mut above, mut here) = (vec![0u8; line], Vec::with_capacity(line));
        let mut tries: [Vec<u8>; 4] = std::array::from_fn(|_| Vec::with_capacity(line));
        for pixels in self.pixels.chunks_exact(self.width) {
            here.clear();
            here.extend(pixels.iter().flat_map(|p| p.to_le_bytes().into_iter().take(3)));
            for t in &mut tries { t.clear(); }
            for i in 0..line {
                let (left, corner) = if i < 3 { (0, 0) } else { (here[i - 3], above[i - 3]) };
                for (t, guess) in tries.iter_mut().zip([0, left, above[i], paeth(left, above[i], corner)]) { t.push(here[i].wrapping_sub(guess)); }
            }
            let size = |t: &[u8]| t.iter().map(|&b| u32::from((b as i8).unsigned_abs())).sum::<u32>();
            let best = (0..4).min_by_key(|&n| size(&tries[n])).unwrap_or(0);
            out.push([0, 1, 2, 4][best]);
            out.extend_from_slice(&tries[best]);
            std::mem::swap(&mut above, &mut here);
        }
        out
    }
}

/// Every filter stores how far a byte is from a guess made of its neighbors: the same color of the
/// pixel to the left, of the one above, and of the one above to the left.
fn unfilter<const N: usize>(filter: u8, here: &mut [u8], above: &[u8]) -> Option<()> {
    match filter {
        0 => {}
        1 => walk::<N>(here, above, |left, _, _| left),
        2 => for (h, a) in here.iter_mut().zip(above) { *h = h.wrapping_add(*a); },
        3 => walk::<N>(here, above, |left, above, _| ((left as u16 + above as u16) / 2) as u8),
        4 => walk::<N>(here, above, paeth),
        _ => return None,
    }
    Some(())
}

fn walk<const N: usize>(here: &mut [u8], above: &[u8], guess: impl Fn(u8, u8, u8) -> u8) {
    let (mut left, mut corner) = ([0u8; N], [0u8; N]);
    for (pixel, up) in here.as_chunks_mut::<N>().0.iter_mut().zip(above.as_chunks::<N>().0) {
        for c in 0..N { pixel[c] = pixel[c].wrapping_add(guess(left[c], up[c], corner[c])); }
        (left, corner) = (*pixel, *up);
    }
}

fn paeth(left: u8, above: u8, corner: u8) -> u8 {
    let guess = left as i16 + above as i16 - corner as i16;
    let (l, a, c) = ((guess - left as i16).abs(), (guess - above as i16).abs(), (guess - corner as i16).abs());
    if l <= a && l <= c { left } else if a <= c { above } else { corner }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// A flat page with rectangles on it: (x, y, width, height, color).
    pub fn page(back: u32, shapes: &[(usize, usize, usize, usize, u32)]) -> Picture {
        let (width, height) = (320, 240);
        let mut pixels = vec![back | 0xff00_0000; width * height];
        for &(x, y, w, h, color) in shapes {
            for row in y..(y + h).min(height) {
                for column in x..(x + w).min(width) { pixels[row * width + column] = color | 0xff00_0000; }
            }
        }
        Picture { pixels, width, height }
    }

    #[test]
    fn every_filter_is_undone() {
        // The same two pixels per line, written with each of the five filters.
        let mut raw = vec![
            0, 10, 20, 30, 40, 50, 60,
            1, 10, 20, 30, 30, 30, 30,
            2, 0, 0, 0, 0, 0, 0,
            3, 5, 10, 15, 15, 15, 15,
            4, 0, 0, 0, 0, 0, 0,
        ];
        let p = Picture::unpack(&mut raw, 2, 5).unwrap();
        for line in p.pixels.chunks(2) {
            assert_eq!(line, [u32::from_le_bytes([10, 20, 30, 255]), u32::from_le_bytes([40, 50, 60, 255])]);
        }
    }

    #[test]
    fn what_is_written_can_be_read_again() {
        let p = page(0xf4f1ea, &[(20, 30, 90, 40, 0x2020c0), (60, 50, 200, 9, 0x5b7d2f), (0, 239, 320, 1, 0x010203)]);
        let mut lines = p.lines();
        assert_eq!(lines.len(), (320 * 3 + 1) * 240);
        assert_eq!(Picture::unpack(&mut lines, 320, 240).unwrap().pixels, p.pixels);
    }

    #[test]
    fn anything_else_is_refused() {
        assert!(Picture::unpack(&mut [0; 7], 2, 2).is_none());
        assert!(Picture::unpack(&mut [9, 0, 0, 0], 1, 1).is_none());
        assert!(Picture::unpack(&mut [], 0, 0).is_none());
    }
}
