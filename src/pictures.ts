// Compares two pictures of a page: how much of it looks different, and where. The work is done by
// the engine in ../engine, written in Rust and kept here as WebAssembly.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import type { Box } from './diff.ts';

type Engine = {
  memory: WebAssembly.Memory;
  reserve(length: number): number;
  open_picture(lines: number, length: number, width: number, height: number): number; close_picture(picture: number): void;
  diff(before: number, after: number): number; forget(answer: number): void;
  legible(picture: number, x: number, y: number, width: number, height: number, ink: number): number;
  film_new(width: number, height: number): number; film_frame(film: number, picture: number, time: number): number;
  film_end(film: number): number; film_bytes(film: number): number; film_close(film: number): void;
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

const engine = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('../src/engine.wasm', import.meta.url)))).exports as unknown as Engine;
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
  const lines = inflateSync(Buffer.concat(parts)), width = png.readUInt32BE(16), height = png.readUInt32BE(20), room = engine.reserve(lines.length);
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
  try { return all.map(({ box, ink: [r, g, b, a] }) => { const [x, y, w, h] = box.map(n => Math.max(0, Math.round(n * scale))) as Box; return engine.legible(at, x, y, w, h, (r | g << 8 | b << 16 | a << 24) >>> 0) / 100; }); }
  finally { engine.close_picture(at); }
}

/** Writes pictures of the same size one after the other into an animated GIF. */
export class FilmWriter {
  readonly #film: number;
  /** Films count in hundredths of a second. What is lost by rounding goes to the next frame. */
  #rest = 0;
  constructor(width: number, height: number) { this.#film = engine.film_new(width, height); }
  add(png: Buffer, milliseconds: number): void {
    const { at } = open(png), exact = milliseconds / 10 + this.#rest, time = Math.max(2, Math.round(exact));
    this.#rest = exact - time;
    const fits = engine.film_frame(this.#film, at, time);
    engine.close_picture(at);
    if (!fits) throw new Error('This picture does not have the size of the film.');
  }
  end(): Buffer { const length = engine.film_end(this.#film); return Buffer.from(new Uint8Array(engine.memory.buffer, engine.film_bytes(this.#film), length)); }
  close(): void { engine.film_close(this.#film); }
}

/** The newer picture of the last comparison. On a timeline it is the older one of the next. */
let last: Picture | null = null;

export function comparePictures(before: Buffer, after: Buffer): Differences {
  const still = { share: 0, x: 0, y: 0 };
  if (before.equals(after)) return { width: after.readUInt32BE(16), share: 0, regions: [], moved: still };
  const a = last?.png === before ? last : open(before);
  if (last && last !== a) engine.close_picture(last.at);
  last = null;
  let b: Picture;
  try { b = open(after); } catch (e) { engine.close_picture(a.at); throw e; }
  last = b;
  if (a.width !== b.width || a.height !== b.height) { engine.close_picture(a.at); return { width: b.width, share: 1, regions: [], moved: still }; }
  const answer = engine.diff(a.at, b.at), said = [...new Int32Array(engine.memory.buffer, answer + 4, new Uint32Array(engine.memory.buffer, answer, 1)[0]!)];
  engine.forget(answer); engine.close_picture(a.at);
  const [changed, moved, x, y] = said as [number, number, number, number], all = b.width * b.height, regions: Region[] = [];
  for (let i = 5; i < said.length; i += 6) regions.push({ kind: KINDS[said[i]!]!, box: said.slice(i + 1, i + 5) as Box, pixels: said[i + 5]! });
  return { width: b.width, share: changed / all, regions, moved: { share: moved / all, x, y } };
}
