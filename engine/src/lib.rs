//! Finds where two pictures of the same page differ, and leaves out what only moved.
//!
//! The engine is built as WebAssembly, so one file runs on every system and nobody needs Rust to
//! use Lookback. It has three steps: count the pixels an eye could tell apart (`compare`), work out
//! what moved (`motion`), and gather the rest into regions (`regions`).

mod color;
mod compare;
mod motion;
mod picture;
mod regions;

use picture::Picture;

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
    let answer = unsafe { describe(&*before, &*after) };
    let mut out = Vec::with_capacity(answer.len() + 1);
    out.push(answer.len() as u32);
    out.extend(answer);
    Box::into_raw(out.into_boxed_slice()).cast()
}

/// Gives back the answer of `diff`.
///
/// # Safety
/// `at` must come from `diff` and must not be used again.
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
    for r in &found.regions {
        out.extend([r.kind as u32, r.left as u32, r.top as u32, (r.right - r.left) as u32, (r.bottom - r.top) as u32, r.pixels]);
    }
    out
}
