// Compares what a person could see on two versions of a page and says it in plain words.
// It never looks at code: only at the visible things each page was made of.

export type Kind = 'button' | 'field' | 'heading' | 'link' | 'picture' | 'text';
export type Box = [x: number, y: number, width: number, height: number];
export type Item = { kind: Kind; name: string; box: Box; size: number; color: string; back: string; key: string; covered: boolean };
export type Page = { items: Item[]; back: string; font: string; width: number; height: number; errors: number;
  /** Requests for data that nobody answered, because the app's server is not here. */
  missing: number };
/** Height of the first screen: what people see before they scroll. */
const FOLD = 800;
export type Change = { type: 'gone' | 'new' | 'changed'; text: string; loud: boolean; boxes: Box[] };

const WORD: Record<Kind, [one: string, many: string]> = {
  button: ['Button', 'buttons'], field: ['Field', 'fields'], heading: ['Title', 'titles'],
  link: ['Link', 'links'], picture: ['Picture', 'pictures'], text: ['Text', 'paragraphs']
};
const KINDS = Object.keys(WORD) as Kind[];
const clip = (s: string, n = 48) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
const quote = (i: Item) => i.name ? `“${clip(i.name)}”` : 'without a name';

/** Quotes a reworded text from just before the first word that differs, so the change is in view. */
function quoteChange(before: string, after: string): string {
  const a = before.split(' '), b = after.split(' ');
  let i = 0; while (i < b.length && a[i] === b[i]) i++;
  const from = after.length <= 48 ? 0 : Math.max(0, Math.min(i, b.length - 1) - 2);
  return `“${from ? '…' : ''}${clip(b.slice(from).join(' '))}”`;
}

/** Whether an eye could tell two colors apart. */
function sameColor(a: string, b: string): boolean {
  if (a === b) return true;
  const [x, y] = [a, b].map(c => c.match(/[\d.]+/g)?.map(Number) ?? []);
  return x!.length === y!.length && x!.length >= 3 && x!.every((n, i) => Math.abs(n - y![i]!) <= (i < 3 ? 6 : .05));
}

/** Share of letter pairs two strings have in common, from 0 to 1. */
export function likeness(a: string, b: string): number {
  if (a === b) return 1;
  const pairs = (s: string) => { const m = new Map<string, number>(); const t = s.toLowerCase(); for (let i = 0; i < t.length - 1; i++) { const p = t.slice(i, i + 2); m.set(p, (m.get(p) ?? 0) + 1); } return m; };
  const x = pairs(a), y = pairs(b); let same = 0;
  for (const [p, n] of x) same += Math.min(n, y.get(p) ?? 0);
  const total = Math.max(0, a.length - 1) + Math.max(0, b.length - 1);
  return total ? 2 * same / total : 0;
}

function overlap([ax, ay, aw, ah]: Box, [bx, by, bw, bh]: Box): number {
  const w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx), h = Math.min(ay + ah, by + bh) - Math.max(ay, by);
  return w > 0 && h > 0 ? w * h / (aw * ah + bw * bh - w * h) : 0;
}

/** Finds which thing on the new page is which thing on the old one, surest matches first. */
function pair(before: Item[], after: Item[]) {
  const old = new Set(before), now = new Set(after), pairs: [Item, Item][] = [];
  const take = (score: (a: Item, b: Item) => number, least: number) => {
    const found: [number, Item, Item][] = [];
    for (const a of old) for (const b of now) { const s = score(a, b); if (s >= least) found.push([s, a, b]); }
    for (const [, a, b] of found.sort((p, q) => q[0] - p[0])) if (old.has(a) && now.has(b)) { old.delete(a); now.delete(b); pairs.push([a, b]); }
  };
  take((a, b) => a.kind === b.kind && a.name === b.name ? 1 + overlap(a.box, b.box) : 0, 1);
  take((a, b) => a.name && a.name === b.name && a.kind !== 'text' && b.kind !== 'text' ? 1 : 0, 1);
  take((a, b) => a.kind === b.kind && a.key && a.key === b.key ? 1 : 0, 1);
  take((a, b) => a.kind === b.kind ? likeness(a.name, b.name) : 0, .6);
  take((a, b) => a.kind === b.kind && a.kind !== 'link' ? overlap(a.box, b.box) : 0, .5);
  return { pairs, gone: [...old], fresh: [...now] };
}

function group(type: 'gone' | 'new', items: Item[]): Change[] {
  return KINDS.flatMap(kind => {
    const some = items.filter(i => i.kind === kind), [one, many] = WORD[kind], loud = type === 'gone' && (kind === 'button' || kind === 'field');
    if (!some.length) return [];
    if (some.length <= (kind === 'text' ? 1 : 3)) return some.map(i => ({ type, text: `${one} ${quote(i)}`, loud, boxes: [i.box] }));
    const named = some.filter(i => i.name).slice(0, 2).map(quote), rest = some.length - named.length;
    return [{ type, loud, boxes: some.map(i => i.box), text: kind === 'text' || !named.length ? `${some.length} ${many}` : `${some.length} ${many}: ${named.join(', ')}${rest ? ` and ${rest} more` : ''}` }];
  });
}

export function comparePages(before: Page, after: Page): Change[] {
  const { pairs, gone, fresh } = pair(before.items, after.items), out: Change[] = [];
  const changed = (text: string, boxes: Box[] = [], loud = false) => out.push({ type: 'changed', text, loud, boxes });

  let recolored = 0; const bigger: Item[] = [], smaller: Item[] = [], reworded: [Item, Item][] = [];
  for (const [a, b] of pairs) {
    if (a.kind !== b.kind) changed(`${WORD[a.kind][0]} ${quote(b)} is now a ${WORD[b.kind][0].toLowerCase()}`, [b.box]);
    if (b.covered && !a.covered) changed(`${WORD[b.kind][0]} ${quote(b)} is covered by something else`, [b.box], true);
    // The name of a picture is a description for screen readers: nobody sees it change.
    if (a.name !== b.name && b.kind !== 'picture') {
      if (b.kind === 'text') reworded.push([a, b]);
      else changed(`${WORD[b.kind][0]} ${quote(a)} now says ${quoteChange(a.name, b.name)}`, [b.box]);
    }
    if (!sameColor(a.color, b.color) || !sameColor(a.back, b.back)) recolored++;
    const ratio = b.kind === 'picture' ? Math.sqrt((b.box[2] * b.box[3]) / Math.max(1, a.box[2] * a.box[3])) : b.size / Math.max(1, a.size);
    if (b.kind !== 'text' && ratio >= 1.2) bigger.push(b);
    if (b.kind !== 'text' && ratio <= 1 / 1.2) smaller.push(b);
  }
  const sized = (items: Item[], word: string) => {
    if (items.length > 3) changed(`${items.length} things are ${word}`, items.map(i => i.box));
    else for (const i of items) changed(`${WORD[i.kind][0]} ${quote(i)} is ${word}`, [i.box]);
  };
  sized(bigger, 'bigger'); sized(smaller, 'smaller');
  if (reworded.length) changed(reworded.length === 1 ? `Text now reads ${quoteChange(reworded[0]![0].name, reworded[0]![1].name)}` : `${reworded.length} paragraphs reworded`, reworded.map(([, b]) => b.box));
  if (!sameColor(before.back, after.back)) changed('New background');
  else if (pairs.length && recolored / pairs.length > .4) changed('New colors');
  if (before.font !== after.font) changed('New lettering');
  // Small moves are normal. Losing the first screen is not, even when nothing is missing.
  const top = (i: Item) => i.box[1] + i.box[3] / 2 < FOLD && i.box[1] + i.box[3] > 0;
  const was = pairs.filter(([a]) => top(a)), is = pairs.filter(([, b]) => top(b));
  if (was.length >= 3 && was.filter(([, b]) => !top(b)).length > was.length / 2) changed('Most of the first screen moved out of view', [], true);
  else if (is.length >= 3 && is.filter(([a]) => !top(a)).length > is.length / 2) changed('Most of the first screen came into view');
  if (after.errors && !before.errors) changed('The page reports an error', [], true);

  return [...group('gone', gone), ...group('new', fresh), ...out].sort((a, b) => Number(b.loud) - Number(a.loud));
}
