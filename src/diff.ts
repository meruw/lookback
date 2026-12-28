// Compares what a person could see on two versions of a page and says it in plain words.
// It never looks at code: only at the visible things each page was made of, and at the pictures for
// what has no words.
import type { Card } from './card.ts';
import type { Problem } from './checkup.ts';
import type { Band, Differences, Region } from './pictures.ts';
import type { Style } from './style.ts';
import type { Weight } from './weight.ts';

export type Kind = 'button' | 'field' | 'heading' | 'link' | 'picture' | 'text';
export type Box = [x: number, y: number, width: number, height: number];
export type Item = {
  kind: Kind;
  name: string;
  box: Box;
  size: number;
  color: string;
  back: string;
  key: string;
  covered: boolean;
  /** Where a picture comes from, on the same website. */
  src?: string;
  /** Whether sharper or smaller screens get another file. */ sets?: boolean;
  /** Which picture or film it is, wherever it comes from. */ file?: string;
  /** It did not arrive, so its place is empty. */ lacks?: boolean;
  /** The words that people see, where the name is another one that only those who listen to the page hear. */
  shown?: string;
};
export type Page = {
  items: Item[];
  back: string;
  font: string;
  width: number;
  height: number;
  errors: number;
  /** Height of the first screen: what people see before they scroll. */
  fold: number;
  /** How far down the pictures of it go, and what tells the part below the first screen from others. */
  tall: number;
  rest?: string;
  /** Requests for data that nobody answered, because the app's server is not here. */
  missing: number;
  /** The thing to click that was not there, so this is another screen than the one asked for. */
  blocked?: string;
  /** What is wrong here although the page opens. */
  problems: Problem[];
  /** The language it says it is in. */
  lang?: string;
  /** All words on it, also those that are part of nothing in the list. */
  text?: string;
  /** What had to be loaded for the first screen. */
  weight?: Weight;
  /** The colors, letters and buttons it is made of. */
  style?: Style;
  /** How it introduces itself in a tab, on Google and in a chat. */
  card?: Card;
  /** What it asked its own website for, and the pages it leads to. */
  reads?: string[];
};
/** What people read for each type of change. */
export const LABEL = { gone: 'Removed', new: 'Added', changed: 'Changed' };
export type Change = {
  type: 'gone' | 'new' | 'changed';
  text: string;
  loud: boolean;
  boxes: Box[];
  /** Where the places of something that is gone would be now, when the page around them moved. */
  now?: Box[];
  /** Where the places of anything else were before, when that is another place. For something new, it is where the page
   * opened to make room for it. */
  was?: Box[];
  /** What was lost, as "kind name", so that it can be recognized when it comes back. */
  who?: string[];
  /** What it is about: of one thing, or of the page as a whole when it has no place. */
  about?:
    | ('kind' | 'covered' | 'words' | 'loads' | 'size')
    | ('back' | 'colors' | 'font' | 'fold' | 'look' | 'moved' | 'error' | 'screen');
};
/** What the pictures below the first screen say. "bands" are the parts of both pages that are not the same. */
export type Below = { bands: Band[]; regions: Region[] };

export const WORD: Record<Kind, [one: string, many: string]> = {
  button: ['Button', 'buttons'],
  field: ['Field', 'fields'],
  heading: ['Title', 'titles'],
  link: ['Link', 'links'],
  picture: ['Image', 'images'],
  text: ['Text', 'paragraphs']
};
const KINDS = Object.keys(WORD) as Kind[];
export const clip = (s: string, n = 48) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

/** Where something is, as a person would point at it. Further down there is no top or bottom, so the
 * title above it helps. */
export function place(
  [x, y, w, h]: Box,
  { width, fold, items = [] }: Pick<Page, 'width' | 'fold'> & { items?: Item[] }
): string {
  const third = (at: number, all: number) => (at < all / 3 ? 0 : at < (all * 2) / 3 ? 1 : 2),
    column = third(x + w / 2, width),
    row = third(y + h / 2, fold);
  if (y >= fold) {
    const above = items
      .filter(i => i.kind === 'heading' && i.name && i.box[1] <= y && y - i.box[1] < fold * 1.5)
      .sort((a, b) => b.box[1] - a.box[1])[0];
    return above ? `under “${clip(above.name)}”` : 'further down';
  }
  if (row === 1) return ['on the left', 'in the middle', 'on the right'][column]!;
  return `at the ${row ? 'bottom' : 'top'}${[' left', '', ' right'][column]!}`;
}
const quote = (i: Item, on: Page) => (i.name ? `“${clip(i.name)}”` : place(i.box, on));

/** Quotes a reworded text from just before the first word that differs, so the change is in view. */
function quoteChange(before: string, after: string): string {
  const a = before.split(' '),
    b = after.split(' ');
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  const from = after.length <= 48 ? 0 : Math.max(0, Math.min(i, b.length - 1) - 2);
  return `“${from ? '…' : ''}${clip(b.slice(from).join(' '))}”`;
}

/** Whether an eye could tell two colors apart. */
export function sameColor(a: string, b: string): boolean {
  if (a === b) return true;
  const [x, y] = [a, b].map(c => c.match(/[\d.]+/g)?.map(Number) ?? []);
  return x!.length === y!.length && x!.length >= 3 && x!.every((n, i) => Math.abs(n - y![i]!) <= (i < 3 ? 6 : 0.05));
}

/** The pairs of letters in a text. The same texts are compared with each other many times. */
const known = new Map<string, Map<string, number>>();
function pairsOf(s: string): Map<string, number> {
  let pairs = known.get(s);
  if (!pairs) {
    if (known.size > 20_000) known.clear();
    pairs = new Map<string, number>();
    known.set(s, pairs);
    const t = s.toLowerCase();
    for (let i = 0; i < t.length - 1; i++) {
      const p = t.slice(i, i + 2);
      pairs.set(p, (pairs.get(p) ?? 0) + 1);
    }
  }
  return pairs;
}
/** Share of the words two names have in common, from 0 to 1. "Blog" and "Tech blog" are one thing with a new name. */
function sameWords(a: string, b: string): number {
  // "To" and "it" are in every name, but "AI" is not.
  const wordsOf = (s: string): string[] =>
    (s.match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter(w => /\p{L}/u.test(w))
      .map(w => (/^\p{Lu}{2}$/u.test(w) && s !== s.toUpperCase() ? `${w}!` : w).toLowerCase());
  const x = wordsOf(a);
  const y = wordsOf(b);
  const other = [...y];
  let same = 0;
  for (const word of x) {
    const at = other.indexOf(word);
    if (at < 0) continue;
    other.splice(at, 1);
    if (/\p{L}{3}|!/u.test(word)) same++;
  }
  return x.length + y.length ? (2 * same) / (x.length + y.length) : 0;
}
/** Share of letter pairs two strings have in common, from 0 to 1. */
export function likeness(a: string, b: string): number {
  if (a === b) return 1;
  const x = pairsOf(a),
    y = pairsOf(b);
  let same = 0;
  for (const [p, n] of x) same += Math.min(n, y.get(p) ?? 0);
  const total = Math.max(0, a.length - 1) + Math.max(0, b.length - 1);
  return total ? (2 * same) / total : 0;
}

function overlap([ax, ay, aw, ah]: Box, [bx, by, bw, bh]: Box): number {
  const w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx),
    h = Math.min(ay + ah, by + bh) - Math.max(ay, by);
  return w > 0 && h > 0 ? (w * h) / (aw * ah + bw * bh - w * h) : 0;
}

const words = (i: Item) => i.shown ?? i.name;

/** Finds which thing on the new page is which thing on the old one, surest matches first. */
export function pair(before: Item[], after: Item[]) {
  const old = new Set(before),
    now = new Set(after),
    pairs: [Item, Item][] = [];
  const take = (score: (a: Item, b: Item) => number, least: number) => {
    const found: [number, Item, Item][] = [];
    for (const a of old)
      for (const b of now) {
        const s = score(a, b);
        if (s >= least) found.push([s, a, b]);
      }
    for (const [, a, b] of found.sort((p, q) => q[0] - p[0]))
      if (old.has(a) && now.has(b)) {
        old.delete(a);
        now.delete(b);
        pairs.push([a, b]);
      }
  };
  // Many pictures have no name, but every one is a file.
  take((a, b) => (a.kind === 'picture' && a.file && a.file === b.file ? 1 + overlap(a.box, b.box) : 0), 1);
  take((a, b) => (a.kind === b.kind && a.name === b.name ? 1 + overlap(a.box, b.box) : 0), 1);
  // The words that people see are the same, and only the name for those who listen to the page is another one.
  take((a, b) => (a.kind === b.kind && words(a) && words(a) === words(b) ? 1 + overlap(a.box, b.box) : 0), 1);
  take((a, b) => (a.name && a.name === b.name && a.kind !== 'text' && b.kind !== 'text' ? 1 : 0), 1);
  take((a, b) => (a.kind === b.kind && a.key && a.key === b.key ? 1 : 0), 1);
  take((a, b) => (a.kind === b.kind ? Math.max(likeness(a.name, b.name), sameWords(a.name, b.name)) : 0), 0.6);
  take((a, b) => (a.kind === b.kind && a.kind !== 'link' ? overlap(a.box, b.box) : 0), 0.5);
  // A button grows with its words. In the same place, the longer one is still the same button.
  take(
    (a, b) =>
      a.kind === b.kind && (a.kind === 'button' || a.kind === 'field')
        ? shared(a.box, b.box) / Math.max(1, Math.min(area(a.box), area(b.box)))
        : 0,
    0.9
  );
  return { pairs, gone: [...old], fresh: [...now] };
}

function group(type: 'gone' | 'new', items: Item[], on: Page): Change[] {
  return KINDS.flatMap(kind => {
    const some = items.filter(i => i.kind === kind),
      [one, many] = WORD[kind],
      loud = type === 'gone' && (kind === 'button' || kind === 'field');
    if (!some.length) return [];
    const who = (lost: Item[]) => (loud ? { who: lost.map(i => `${i.kind} ${i.name}`) } : {});
    if (some.length <= (kind === 'text' ? 1 : 3))
      return some.map(i => ({ type, text: `${one} ${quote(i, on)}`, loud, boxes: [i.box], ...who([i]) }));
    const named = some
        .filter(i => i.name)
        .slice(0, 2)
        .map(i => quote(i, on)),
      rest = some.length - named.length;
    return [
      {
        type,
        loud,
        boxes: some.map(i => i.box),
        ...who(some),
        text:
          kind === 'text' || !named.length
            ? `${some.length} ${many}`
            : `${some.length} ${many}: ${named.join(', ')}${rest ? ` and ${rest} more` : ''}`
      }
    ];
  });
}

/** Whether a picture belongs on a page and did not arrive there. */
const broken = ({ kind, src }: Item, { problems }: Page): boolean =>
  kind === 'picture' && !!src && problems.some(p => p.kind === 'picture' && !!p.note?.includes(src.split('/').at(-1)!));

const area = (b: Box) => b[2] * b[3];
function shared([ax, ay, aw, ah]: Box, [bx, by, bw, bh]: Box): number {
  return (
    Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx)) *
    Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by))
  );
}
/** Part of a box that the others cover, from 0 to 1. */
const covered = (box: Box, by: Box[]) => by.reduce((sum, b) => sum + shared(box, b), 0) / Math.max(1, area(box));

/** What only the pictures can tell: places that look different although no word says why. */
function onlySeen(
  look: Differences | null,
  below: Below | null,
  before: Page,
  after: Page,
  told: Box[],
  traveled: Box[],
  strayed: Box[],
  few: boolean
): Change[] {
  const whole = after.width * after.fold,
    first = look?.regions ?? [];
  if (first.some(r => area(r.box) > whole * 0.6))
    return few
      ? [{ type: 'changed', text: 'Most of the page looks different', loud: false, boxes: [], about: 'look' }]
      : [];
  // A new part of the page is told by the words in it. Its background says nothing more.
  const deep = (below?.regions ?? []).filter(r => !told.some(b => shared(r.box, b) >= area(b) * 0.8));
  // Below the first screen, what moved together with the page around it is in its place.
  const left = [...first, ...deep].filter(
    r => covered(r.box, told) < 0.1 && covered(r.box, deep.includes(r) ? strayed : traveled) < 0.4
  );
  if (left.length > 3)
    return [
      {
        type: 'changed',
        text: `${left.length > 9 ? 'Many' : left.length} places look different`,
        loud: false,
        boxes: left.map(r => r.box)
      }
    ];
  const name = (r: Region): Change => {
    const inside = (r.kind === 'gone' ? before : after).items
      .filter(i => shared(r.box, i.box) >= area(r.box) * 0.8)
      .sort((a, b) => area(a.box) - area(b.box))[0];
    if (inside)
      return {
        type: 'changed',
        text: `${WORD[inside.kind][0]} ${quote(inside, r.kind === 'gone' ? before : after)} looks different`,
        loud: false,
        boxes: [r.box]
      };
    const where = `Something ${place(r.box, r.kind === 'gone' ? before : after)}`;
    return {
      type: r.kind,
      text: r.kind === 'changed' ? `${where} looks different` : where,
      loud: false,
      boxes: [r.box]
    };
  };
  // Several places inside one thing, or side by side, are told once.
  const out: Change[] = [];
  for (const c of left.map(name)) {
    const same = out.find(o => o.type === c.type && o.text === c.text);
    if (same) same.boxes.push(...c.boxes);
    else out.push(c);
  }
  return out;
}

/** Where a place of the old page would be on the new one. */
function carried([x, y, w, h]: Box, bands: Band[]): Box {
  let by = 0;
  for (const [oldTop, oldBottom, newTop, newBottom] of bands) {
    if (y < oldTop) break;
    // Inside of a part that changed, it stays as far from its beginning as it was.
    if (y < oldBottom) return [x, Math.round(newTop + Math.min(y - oldTop, Math.max(0, newBottom - newTop - 1))), w, h];
    by = newBottom - oldBottom;
  }
  return [x, Math.round(y + by), w, h];
}

/** `look` and `below` are what the pictures say, when they differ enough to matter. */
export function comparePages(
  before: Page,
  after: Page,
  look: Differences | null = null,
  below: Below | null = null
): Change[] {
  // Two different screens have nothing to compare. That one of them cannot be reached is the news.
  if (after.blocked !== before.blocked)
    return [
      after.blocked
        ? {
            type: 'changed',
            text: `This screen can’t be reached: “${clip(after.blocked)}” is missing`,
            loud: true,
            boxes: [],
            about: 'screen'
          }
        : {
            type: 'changed',
            text: `This screen can be reached again: “${clip(before.blocked!)}” is back`,
            loud: false,
            boxes: [],
            about: 'screen'
          }
    ];
  const { pairs, gone: away, fresh: came } = pair(before.items, after.items),
    gone = away.filter(i => !broken(i, after)),
    fresh = came.filter(i => !broken(i, before)),
    out: Change[] = [];
  const changed = (about: NonNullable<Change['about']>, text: string, boxes: Box[] = [], loud = false, was?: Box[]) =>
    out.push({ type: 'changed', text, loud, boxes, about, ...(was && { was }) });

  // Its place may have closed when it did not arrive. Then it is not on the page, but nobody took it out either.
  for (const i of away)
    if (!gone.includes(i)) changed('loads', `Image ${quote(i, before)} doesn’t load anymore`, [i.box], true, [i.box]);
  for (const i of came) if (!fresh.includes(i)) changed('loads', `Image ${quote(i, after)} loads again`, [i.box]);
  let recolored = 0;
  /** Places of what comes from somewhere else, and was there only once. */
  const unsure: Box[] = [];
  const bigger: [Item, Item][] = [],
    smaller: [Item, Item][] = [],
    reworded: [Item, Item][] = [];
  for (const [a, b] of pairs) {
    if (a.kind !== b.kind)
      changed(
        'kind',
        `${WORD[a.kind][0]} ${quote(b, after)} is now a ${WORD[b.kind][0].toLowerCase()}`,
        [b.box],
        false,
        [a.box]
      );
    if (b.covered && !a.covered)
      changed('covered', `${WORD[b.kind][0]} ${quote(b, after)} is covered by something else`, [b.box], true, [a.box]);
    // The name of a picture is a description for screen readers: nobody sees it change.
    // Nobody sees another name for those who listen to the page either.
    if (a.name !== b.name && b.kind !== 'picture' && words(a) !== words(b)) {
      if (b.kind === 'text') reworded.push([a, b]);
      else
        changed(
          'words',
          `${WORD[b.kind][0]} ${quote(a, before)} now says ${quoteChange(a.name, b.name)}`,
          [b.box],
          false,
          [a.box]
        );
    }
    // The words on it changed, and its name for those who listen to the page did not.
    else if (b.kind !== 'picture' && words(a) !== words(b) && b.shown)
      changed(
        'words',
        `${WORD[b.kind][0]} ${quote(b, after)} now shows ${quoteChange(words(a), b.shown)}`,
        [b.box],
        false,
        [a.box]
      );
    // A picture that did not arrive is smaller, but that is not what happened to it. When it comes from somewhere
    // else, it is not the project that changed.
    if (!!a.lacks !== !!b.lacks) {
      if (b.src ?? a.src)
        changed(
          'loads',
          `Image ${quote(b, after)} ${b.lacks ? 'doesn’t load anymore' : 'loads again'}`,
          [b.box],
          !!b.lacks,
          [a.box]
        );
      else unsure.push(a.box, b.box);
      continue;
    }
    if (!sameColor(a.color, b.color) || !sameColor(a.back, b.back)) recolored++;
    const ratio =
      b.kind === 'picture'
        ? Math.sqrt((b.box[2] * b.box[3]) / Math.max(1, a.box[2] * a.box[3]))
        : b.size / Math.max(1, a.size);
    // Of the texts, only those as large as a title.
    if (b.kind === 'text' && Math.max(a.size, b.size) < 24) continue;
    if (ratio >= 1.2) bigger.push([a, b]);
    if (ratio <= 1 / 1.2) smaller.push([a, b]);
  }
  const sized = (items: [Item, Item][], word: string) => {
    if (items.length > 3)
      changed(
        'size',
        `${items.length} elements are ${word}`,
        items.map(([, b]) => b.box),
        false,
        items.map(([a]) => a.box)
      );
    else
      for (const [a, b] of items)
        changed('size', `${WORD[b.kind][0]} ${quote(b, after)} is ${word}`, [b.box], false, [a.box]);
  };
  sized(bigger, 'bigger');
  sized(smaller, 'smaller');
  if (reworded.length)
    changed(
      'words',
      reworded.length === 1
        ? `Text now reads ${quoteChange(reworded[0]![0].name, reworded[0]![1].name)}`
        : `${reworded.length} paragraphs changed`,
      reworded.map(([, b]) => b.box),
      false,
      reworded.map(([a]) => a.box)
    );
  const small = out.length;
  if (!sameColor(before.back, after.back)) changed('back', 'New background color');
  else if (pairs.length && recolored / pairs.length > 0.4) changed('colors', 'New colors');
  if (before.font !== after.font) changed('font', 'New font');
  // Small moves are normal. Losing the first screen is not, even when nothing is missing.
  const top = (i: Item) => i.box[1] + i.box[3] / 2 < after.fold && i.box[1] + i.box[3] > 0;
  const was = pairs.filter(([a]) => top(a)),
    is = pairs.filter(([, b]) => top(b));
  if (was.length >= 3 && was.filter(([, b]) => !top(b)).length > was.length / 2)
    changed('fold', 'Most of the first screen moved out of view', [], true);
  else if (is.length >= 3 && is.filter(([a]) => !top(a)).length > is.length / 2)
    changed('fold', 'Most of the first screen came into view');
  const everywhere = out.length > small;
  // Without its data, nobody knows whether the page before was fine.
  if (after.errors && !before.errors && !before.missing) changed('error', 'New JavaScript error', [], true);

  const all = [...group('gone', gone, before), ...group('new', fresh, after), ...out];
  // When the whole page looks new, pointing at every place says nothing.
  if ((look || below) && !everywhere) {
    const traveled = pairs
      .filter(([a, b]) => Math.abs(a.box[0] - b.box[0]) > 1 || Math.abs(a.box[1] - b.box[1]) > 1)
      .flatMap(([a, b]) => [a.box, b.box]);
    const strayed = pairs
      .filter(([a, b]) => {
        const [x, y] = carried(a.box, below?.bands ?? []);
        return Math.abs(x - b.box[0]) > 1 || Math.abs(y - b.box[1]) > 1;
      })
      .flatMap(([a, b]) => [a.box, b.box]);
    all.push(
      ...onlySeen(
        look,
        below,
        before,
        after,
        [...all.flatMap(c => c.boxes), ...unsure],
        traveled,
        strayed,
        all.length < 3
      )
    );
    const { x, y } = look?.moved ?? { x: 0, y: 0 },
      far = Math.abs(x || y);
    if (!all.length && !look?.regions.length && far)
      all.push({
        type: 'changed',
        text: `Part of the page moved ${y ? (y > 0 ? 'down' : 'up') : x > 0 ? 'right' : 'left'}${far < 24 ? ' a little' : ''}`,
        loud: false,
        boxes: [],
        about: 'moved'
      });
  }
  if (below?.bands.length) {
    const back = below.bands.map(([a, b, c, d]): Band => [c, d, a, b]);
    for (const c of all.filter(c => c.boxes.length))
      if (c.type === 'gone') c.now = c.boxes.map(b => carried(b, below.bands));
      else c.was ??= c.boxes.map(b => carried(b, back));
  }
  // What stayed where it was needs to be told only once.
  for (const c of all) if (c.was && String(c.was) === String(c.boxes)) delete c.was;
  const order = ['gone', 'new', 'changed'];
  return all.sort((a, b) => Number(b.loud) - Number(a.loud) || order.indexOf(a.type) - order.indexOf(b.type));
}
