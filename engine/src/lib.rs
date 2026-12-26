//! Finds where two pictures of the same page differ, and leaves out what only moved.
//!
//! The engine is built as WebAssembly, so one file runs on every system and nobody needs Rust to
//! use Lookback. It has three steps: count the pixels an eye could tell apart (`compare`), work out
//! what moved (`motion`), and gather the rest into regions (`regions`).

mod color;
mod compare;
mod film;
mod legible;
mod motion;
mod picture;
mod regions;
mod rows;
mod seek;

use film::Film;
use picture::Picture;
use seek::Area;

/// Numbers per region in the answer: kind, x, y, width, height, changed pixels.
const FIELDS: usize = 6;

// These names are seen by the whole program, so they must not be those of the C library.

/// Room for the unpacked lines of one PNG. `open_picture` takes them over.
#[unsafe(no_mangle)]
pub extern "C" fn reserve(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// Turns those lines into a picture, or into nothing when they do not have that size. A picture can
/// be used many times and stays until `close_picture`.
///
/// # Safety
/// `lines` and `len` must come from one call to `reserve`, and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn open_picture(lines: *mut u8, len: usize, width: usize, height: usize) -> *mut Picture {
    let mut lines = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(lines, len)) };
    Picture::unpack(&mut lines, width, height).map_or(std::ptr::null_mut(), |p| Box::into_raw(Box::new(p)))
}

/// # Safety
/// `picture` must come from `open_picture` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn close_picture(picture: *mut Picture) {
    drop(unsafe { Box::from_raw(picture) });
}

/// Compares two pictures of the same size.
///
/// The answer is a list of 32-bit numbers that starts with its own length: changed pixels, moved
/// pixels, the main move (x, y), the number of regions, and then the regions. Give it back with
/// `forget`.
///
/// # Safety
/// Both pictures must come from `open_picture`, with the same width and height.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn diff(before: *const Picture, after: *const Picture) -> *mut u32 {
    give(unsafe { describe(&*before, &*after) })
}

/// One picture under the other, as one. Nothing when they do not have the same width.
///
/// # Safety
/// Both pictures must come from `open_picture` or `open_pixels`. They stay as they are.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn stack(top: *const Picture, bottom: *const Picture) -> *mut Picture {
    let (top, bottom) = unsafe { (&*top, &*bottom) };
    if top.width != bottom.width { return std::ptr::null_mut(); }
    Box::into_raw(Box::new(Picture { pixels: [&top.pixels[..], &bottom.pixels].concat(), width: top.width, height: top.height + bottom.height }))
}

/// Some lines of a picture, as the lines of a PNG that `unpack` could read. The answer starts with its
/// length in bytes, and is given back with `forget_lines`.
///
/// # Safety
/// `picture` must come from `open_picture`, `open_pixels` or `stack`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn lines(picture: *const Picture, from: usize, to: usize) -> *mut u8 {
    let p = unsafe { &*picture };
    let (from, to) = (from.min(p.height), to.min(p.height));
    let part = Picture { pixels: p.pixels[from * p.width..to.max(from) * p.width].to_vec(), width: p.width, height: to.saturating_sub(from) };
    let lines = part.lines();
    Box::into_raw([&(lines.len() as u32).to_le_bytes()[..], &lines].concat().into_boxed_slice()).cast()
}

/// # Safety
/// `at` must come from `lines` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn forget_lines(at: *mut u8) {
    unsafe {
        let len = at.cast::<[u8; 4]>().read_unaligned();
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(at, u32::from_le_bytes(len) as usize + 4)));
    }
}

/// Compares two whole pages of the same width. They may have any height.
///
/// The answer starts with its own length: the number of bands, the bands (old top and bottom, new top
/// and bottom), and then the regions as in `diff`. Give it back with `forget`.
///
/// # Safety
/// Both pictures must come from `open_picture`, `open_pixels` or `stack`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn diff_pages(before: *const Picture, after: *const Picture) -> *mut u32 {
    let (bands, regions) = rows::compare(unsafe { &*before }, unsafe { &*after });
    let mut out = vec![bands.len() as u32];
    out.extend(bands.iter().flat_map(|b| [b.old.0, b.old.1, b.new.0, b.new.1]).map(|n| n as u32));
    out.extend(regions.iter().flat_map(numbers));
    give(out)
}

fn numbers(r: &regions::Region) -> [u32; FIELDS] {
    [r.kind as u32, r.left as u32, r.top as u32, (r.right - r.left) as u32, (r.bottom - r.top) as u32, r.pixels]
}

fn give(answer: Vec<u32>) -> *mut u32 {
    let mut out = Vec::with_capacity(answer.len() + 1);
    out.push(answer.len() as u32);
    out.extend(answer);
    Box::into_raw(out.into_boxed_slice()).cast()
}

/// The same as `open_picture`, for pixels as a web page has them: red, green, blue and alpha.
///
/// # Safety
/// `pixels` and `len` must come from one call to `reserve`, and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn open_pixels(pixels: *mut u8, len: usize, width: usize, height: usize) -> *mut Picture {
    let bytes = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(pixels, len)) };
    if width == 0 || height == 0 || len != width * height * 4 { return std::ptr::null_mut(); }
    let pixels = bytes.as_chunks::<4>().0.iter().map(|p| u32::from_le_bytes([p[0], p[1], p[2], 255])).collect();
    Box::into_raw(Box::new(Picture { pixels, width, height }))
}

/// The box of the thing at a point: x, y, width, height. Empty when there is only background.
///
/// # Safety
/// `picture` must come from `open_picture` or `open_pixels`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn trace(picture: *const Picture, x: usize, y: usize) -> *mut u32 {
    give(seek::trace(unsafe { &*picture }, x, y).map_or(Vec::new(), |a| [a.x, a.y, a.width, a.height].map(|n| n as u32).to_vec()))
}

/// Where a part of one picture is in another: x, y, distance in hundredths, and 1 when it is really
/// there. Empty when there is nothing to recognize.
///
/// # Safety
/// Both pictures must come from `open_picture` or `open_pixels`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn seek(from: *const Picture, x: usize, y: usize, width: usize, height: usize, to: *const Picture) -> *mut u32 {
    let found = seek::seek(unsafe { &*from }, Area { x, y, width, height }, unsafe { &*to });
    give(found.map_or(Vec::new(), |m| vec![m.x as u32, m.y as u32, (m.distance * 100.0) as u32, u32::from(m.found)]))
}

/// How different two parts look, in hundredths, from 0 to 25500.
///
/// # Safety
/// Both pictures must come from `open_picture` or `open_pixels`.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn unlike(a: *const Picture, ax: usize, ay: usize, aw: usize, ah: usize, b: *const Picture, bx: usize, by: usize, bw: usize, bh: usize) -> u32 {
    let (from, to) = (Area { x: ax, y: ay, width: aw, height: ah }, Area { x: bx, y: by, width: bw, height: bh });
    (unsafe { seek::unlike(&*a, from, &*b, to) } * 100.0) as u32
}

/// How well letters of a color stand out there, in hundredths, from 100 to 2100. 0 when they cannot
/// be judged. `ink` is red, green, blue and how solid the letters are, from the lowest byte up.
///
/// # Safety
/// `picture` must come from `open_picture` or `open_pixels`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn legible(picture: *const Picture, x: usize, y: usize, width: usize, height: usize, ink: u32) -> u32 {
    let found = legible::contrast(unsafe { &*picture }, Area { x, y, width, height }, ink, f64::from(ink >> 24) / 255.0);
    found.map_or(0, |c| (c * 100.0) as u32)
}

/// A new film. It stays until `film_close`.
#[unsafe(no_mangle)]
pub extern "C" fn film_new(width: usize, height: usize) -> *mut Film { Box::into_raw(Box::new(Film::new(width, height))) }

/// Adds a picture for some hundredths of a second. 0 when it does not have the size of the film.
///
/// # Safety
/// `film` must come from `film_new`, and `picture` from `open_picture` or `open_pixels`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn film_frame(film: *mut Film, picture: *const Picture, time: u32) -> u32 {
    u32::from(unsafe { (*film).frame(&*picture, time.min(u16::MAX as u32) as u16) })
}

/// Ends the film and tells how long the file is. `film_bytes` tells where it is.
///
/// # Safety
/// `film` must come from `film_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn film_end(film: *mut Film) -> usize { unsafe { (*film).end().len() } }

/// # Safety
/// `film` must come from `film_new`, after `film_end`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn film_bytes(film: *mut Film) -> *const u8 { unsafe { (*film).end().as_ptr() } }

/// # Safety
/// `film` must come from `film_new` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn film_close(film: *mut Film) { drop(unsafe { Box::from_raw(film) }); }

/// Gives back an answer.
///
/// # Safety
/// `at` must come from `diff`, `diff_pages`, `trace` or `seek` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn forget(at: *mut u32) {
    unsafe {
        let len = *at as usize + 1;
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(at, len)));
    }
}

fn describe(a: &Picture, b: &Picture) -> Vec<u32> {
    let changed = compare::changed(a, b);
    if changed.count == 0 {
        return vec![0; 5];
    }
    let shifts = motion::shifts(a, b, &changed);
    let found = regions::find(a, b, &changed, &shifts);
    let mut out = Vec::with_capacity(5 + found.regions.len() * FIELDS);
    out.extend([changed.count, found.moved, found.shift.dx as u32, found.shift.dy as u32, found.regions.len() as u32]);
    out.extend(found.regions.iter().flat_map(numbers));
    out
}
