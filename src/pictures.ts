// Compares two pictures of a page: how much of it looks different, and where. The work is done by
// the engine in ../engine, written in Rust and kept here as WebAssembly.
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { crc32, deflate, inflateSync } from 'node:zlib';
import type { Box } from './diff.ts';

type Engine = {
  memory: WebAssembly.Memory;
  reserve(length: number): number;
  open_picture(lines: number, length: number, width: number, height: number): number;
  close_picture(picture: number): void;
  diff(before: number, after: number): number;
  forget(answer: number): void;
  stack(top: number, bottom: number): number;
  diff_pages(before: number, after: number): number;
  lines(picture: number, from: number, to: number): number;
  forget_lines(answer: number): void;
  legible(picture: number, x: number, y: number, width: number, height: number, ink: number): number;
  film_new(width: number, height: number): number;
  film_frame(film: number, picture: number, time: number): number;
  film_end(film: number): number;
  film_bytes(film: number): number;
  film_close(film: number): void;
};
export type Region = { kind: 'changed' | 'new' | 'gone'; box: Box; pixels: number };
export type Differences = {
  /** Width of the pictures, in their own pixels. */
  width: number;
  /** Changed part of the picture, from 0 to 1. */
  share: number;
  /** Places where something really changed, the largest first. */
  regions: Region[];
  /** Part of the picture that changed only because something moved, and how far most of it went. */
  moved: { share: number; x: number; y: number };
};

const engine = new WebAssembly.Instance(
  new WebAssembly.Module(readFileSync(new URL('../src/engine.wasm', import.meta.url)))
).exports as unknown as Engine;
const KINDS = ['changed', 'new', 'gone'] as const;

type Picture = { png: Buffer; at: number; width: number; height: number };

/** Unpacks a PNG as browsers write them: 8 bits per color, no interlacing. */
function open(png: Buffer): Picture {
  const wrong = new Error('This is not a picture that Lookback took.');
  if (png.length < 33 || png.readUInt32BE(0) !== 0x89504e47 || png[24] !== 8 || png[28] !== 0) throw wrong;
  const parts: Buffer[] = [];
  for (let at = 8; at + 12 <= png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const lines = inflateSync(Buffer.concat(parts)),
    width = png.readUInt32BE(16),
    height = png.readUInt32BE(20),
    room = engine.reserve(lines.length);
  new Uint8Array(engine.memory.buffer, room, lines.length).set(lines);
  const at = engine.open_picture(room, lines.length, width, height);
  if (!at) throw wrong;
  return { png, at, width, height };
}

/** Where words are on a page, and their color: red, green, blue and how solid they are, up to 255. */
export type Letters = { box: Box; ink: [red: number, green: number, blue: number, alpha: number] };

/** The contrast of words with what is really behind them, from 1 to 21, or 0 when it cannot be told.
 * `scale` is how many pixels a point of the page has. */
export function legible(png: Buffer, all: Letters[], scale = 1): number[] {
  if (!all.length) return [];
  const { at } = open(png);
  try {
    return all.map(({ box, ink: [r, g, b, a] }) => {
      const [x, y, w, h] = box.map(n => Math.max(0, Math.round(n * scale))) as Box;
      return engine.legible(at, x, y, w, h, (r | (g << 8) | (b << 16) | (a << 24)) >>> 0) / 100;
    });
  } finally {
    engine.close_picture(at);
  }
}

/** Writes pictures of the same size one after the other into an animated GIF. */
export class FilmWriter {
  readonly #film: number;
  /** Films count in hundredths of a second. What is lost by rounding goes to the next frame. */
  #rest = 0;
  constructor(width: number, height: number) {
    this.#film = engine.film_new(width, height);
  }
  add(png: Buffer, milliseconds: number): void {
    const { at } = open(png),
      exact = milliseconds / 10 + this.#rest,
      time = Math.max(2, Math.round(exact));
    this.#rest = exact - time;
    const fits = engine.film_frame(this.#film, at, time);
    engine.close_picture(at);
    if (!fits) throw new Error('This picture does not have the size of the film.');
  }
  end(): Buffer {
    const length = engine.film_end(this.#film);
    return Buffer.from(new Uint8Array(engine.memory.buffer, engine.film_bytes(this.#film), length));
  }
  close(): void {
    engine.film_close(this.#film);
  }
}

/** Pictures that were just compared. On a timeline the newer one is the older one of the next pair, and
 * a shared history compares every version with all the others. */
const kept: { parts: (Buffer | null)[]; picture: Picture }[] = [];
const ROOM = 40_000_000;
const same = (a: Buffer | null | undefined, b: Buffer | null | undefined) =>
  a === b || (!!a && !!b && a.length === b.length && a.equals(b));

/** The picture of a screen, or of a whole page when `rest` is what comes below that screen. */
function look(png: Buffer, rest: Buffer | null = null): Picture {
  const at = kept.findIndex(k => same(k.parts[0], png) && same(k.parts[1], rest));
  if (at >= 0) {
    const [found] = kept.splice(at, 1);
    kept.unshift(found!);
    return found!.picture;
  }
  let picture = open(png);
  if (rest) {
    const top = picture,
      below = open(rest),
      whole = engine.stack(top.at, below.at);
    engine.close_picture(top.at);
    engine.close_picture(below.at);
    if (!whole) throw new Error('The parts of this page do not fit together.');
    picture = { png, at: whole, width: top.width, height: top.height + below.height };
  }
  kept.unshift({ parts: [png, rest], picture });
  for (let room = 0, i = 0; i < kept.length; i++) {
    const { at, width, height } = kept[i]!.picture;
    room += width * height;
    if (i > 1 && room > ROOM) {
      engine.close_picture(at);
      kept.splice(i--, 1);
    }
  }
  return picture;
}
const answer = (at: number) => {
  const said = [...new Int32Array(engine.memory.buffer, at + 4, new Uint32Array(engine.memory.buffer, at, 1)[0])];
  engine.forget(at);
  return said;
};
const regions = (said: number[]) => {
  const all: Region[] = [];
  for (let i = 0; i < said.length; i += 6)
    all.push({ kind: KINDS[said[i]!]!, box: said.slice(i + 1, i + 5) as Box, pixels: said[i + 5]! });
  return all;
};

export function comparePictures(before: Buffer, after: Buffer): Differences {
  const still = { share: 0, x: 0, y: 0 };
  if (before.equals(after)) return { width: after.readUInt32BE(16), share: 0, regions: [], moved: still };
  const a = look(before),
    b = look(after);
  if (a.width !== b.width || a.height !== b.height) return { width: b.width, share: 1, regions: [], moved: still };
  const said = answer(engine.diff(a.at, b.at)),
    [changed, moved, x, y] = said as [number, number, number, number],
    all = b.width * b.height;
  return { width: b.width, share: changed / all, regions: regions(said.slice(5)), moved: { share: moved / all, x, y } };
}

/** A whole page: its first screen, and what comes when people scroll. */
export type Whole = { png: Buffer; rest: Buffer | null };
/** Lines from top to bottom that differ: of the page before, and of the page after. */
export type Band = [oldTop: number, oldBottom: number, newTop: number, newBottom: number];
/** Compares pages of any height. Where a part was added, what comes below it is still the same. */
export function compareWholes(before: Whole, after: Whole): { bands: Band[]; regions: Region[] } {
  if (before.png.equals(after.png) && same(before.rest, after.rest)) return { bands: [], regions: [] };
  const a = look(before.png, before.rest),
    b = look(after.png, after.rest),
    [count = 0, ...said] = answer(engine.diff_pages(a.at, b.at));
  return {
    bands: Array.from({ length: count }, (_, i) => said.slice(i * 4, i * 4 + 4) as Band),
    regions: regions(said.slice(count * 4))
  };
}

const packed = promisify(deflate) as (data: Uint8Array, options: { level: number }) => Promise<Buffer>;
/** Joins pictures of the same width into one. Of each, only the lines from `from` to `to` are used. */
export async function join(parts: { png: Buffer; from: number; to: number }[]): Promise<Buffer> {
  let width = 0,
    height = 0;
  const all = parts.map(({ png, from, to }) => {
    const p = open(png);
    try {
      if (width && p.width !== width) throw new Error('These pictures do not have the same width.');
      width = p.width;
      height += Math.min(to, p.height) - from;
      const at = engine.lines(p.at, from, to),
        length = new DataView(engine.memory.buffer).getUint32(at, true),
        lines = new Uint8Array(engine.memory.buffer, at + 4, length).slice();
      engine.forget_lines(at);
      return lines;
    } finally {
      engine.close_picture(p.at);
    }
  });
  const chunk = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data]),
      out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', await packed(Buffer.concat(all), { level: 5 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}
