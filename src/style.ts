// What an app is dressed in: its colors, its letters and its buttons. Apps that are made one request at a
// time collect a third red and a fifth size of letters without anybody deciding so. This finds what is
// almost the same as something else, and the commit it came with.
import type { Box, Page } from './diff.ts';

/** Up to this many places are kept of everything, to show where it is. */
type Places = { n: number; boxes: Box[]; name: string };
export type Paint = Places & {
  hex: string;
  /** Points it covers, letters written in it, and lines drawn with it. */ back: number;
  text: number;
  line: number;
  /** Whether somebody wrote down this color. Others come about where one shines through another. */ own: boolean;
};
export type Letter = Places & { font: string; size: number; bold: number };
export type Cut = Places & {
  back: string | null;
  text: string;
  line: string | null;
  round: number;
  size: number;
  bold: number;
};
export type Style = { colors: Paint[]; letters: Letter[]; buttons: Cut[] };

/** Runs inside the page, after its list of things was made. */
export function readStyle(): Style {
  const own = window as unknown as Record<symbol, unknown>,
    seen = (own[Symbol.for('lookback seen')] ?? []) as [HTMLElement, string, string][],
    box = own[Symbol.for('lookback box')] as { el: HTMLElement; top: number; high: number } | undefined,
    left = own[Symbol.for('lookback left')] as ((el: Element, r: DOMRect, self: boolean) => DOMRect | null) | undefined;
  const PLACES = 12,
    clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
    pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
  type Ink = [number, number, number, number];
  const known = new Map<string, Ink>(),
    inkOf = (css: string): Ink => {
      let ink = known.get(css);
      if (!ink) {
        pen.clearRect(0, 0, 1, 1);
        pen.fillStyle = css;
        pen.fillRect(0, 0, 1, 1);
        known.set(css, (ink = [...pen.getImageData(0, 0, 1, 1).data] as unknown as Ink));
      }
      return ink;
    };
  const over = (top: Ink, below: Ink): Ink => {
    const a = top[3] / 255;
    return [0, 1, 2].map(i => Math.round(top[i]! * a + below[i]! * (1 - a))).concat(255) as Ink;
  };
  const hex = (c: Ink) =>
    `#${c
      .slice(0, 3)
      .map(n => n.toString(16).padStart(2, '0'))
      .join('')}`;
  /** What is behind a thing. Pictures and gradients have no single color. */
  const grounds = new Map<Element, Ink | null>(),
    ground = (el: Element | null): Ink | null => {
      if (!el)
        return inkOf(
          matchMedia('(prefers-color-scheme:dark)').matches &&
            /dark/.test(getComputedStyle(document.documentElement).colorScheme)
            ? '#121212'
            : '#fff'
        );
      const old = grounds.get(el);
      if (old !== undefined) return old;
      const css = getComputedStyle(el),
        ink = inkOf(css.backgroundColor),
        below = ink[3] === 255 ? null : ground(el.parentElement);
      const now =
        css.backgroundImage !== 'none' && css.backgroundClip !== 'text'
          ? null
          : ink[3] === 255
            ? ink
            : below && over(ink, below);
      grounds.set(el, now);
      return now;
    };
  const round = (r: DOMRect, el: Element): Box => [
    Math.round(r.left),
    Math.round(
      r.top + scrollY + (box?.el.contains(el) && r.top >= box.top + box.high ? innerHeight - box.top - box.high : 0)
    ),
    Math.round(r.width),
    Math.round(r.height)
  ];
  const note = <T extends { n: number; boxes: Box[]; name: string }>(
    all: Map<string, T>,
    key: string,
    fresh: () => Omit<T, 'n' | 'boxes' | 'name'>,
    at: Box,
    name: string
  ): T => {
    let one = all.get(key);
    if (!one) all.set(key, (one = { ...fresh(), n: 0, boxes: [], name } as unknown as T));
    one.n++;
    one.name ||= name;
    if (one.boxes.length < PLACES && !one.boxes.some(b => b.every((n, i) => Math.abs(n - at[i]!) < 4)))
      one.boxes.push(at);
    return one;
  };
  const colors = new Map<string, Paint>(),
    letters = new Map<string, Letter>(),
    buttons = new Map<string, Cut>();
  const paint = (color: string, at: Box, name: string, own: boolean) => {
    const p = note(colors, color, () => ({ hex: color, back: 0, text: 0, line: 0, own }), at, name);
    p.own ||= own;
    return p;
  };
  const family = (css: string) => {
    const first = css.split(',')[0]!.replace(/["']/g, '').trim();
    return /^(-apple-system|blinkmacsystemfont|system-ui|ui-sans-serif|segoe ui|sans-serif)$/i.test(first)
      ? 'The one of the device'
      : first;
  };
  const shown = (el: Element, r: DOMRect) =>
    r.width >= 2 &&
    r.height >= 2 &&
    r.right > 0 &&
    r.left < innerWidth &&
    r.bottom + scrollY > 0 &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    (!left || left(el, r, false) !== null);
  /** Browsers paint buttons and fields gray when nobody chose a color for them. */
  const unpainted = (el: Element, css: CSSStyleDeclaration) =>
    el.matches('button,input,select,textarea') && /^rgb\((239, 239, 239|240, 240, 240)\)$/.test(css.backgroundColor);
  const base = ground(document.body);
  // A page that says nothing about its background is white.
  if (base && !inkOf(getComputedStyle(document.body).backgroundColor)[3])
    paint(hex(base), [0, 0, innerWidth, innerHeight], 'The page', true).back += innerWidth * innerHeight;
  for (const el of [document.body, ...document.body.querySelectorAll<HTMLElement>('*')].slice(0, 6000)) {
    if (!(el instanceof HTMLElement) || /^(script|style|noscript|template|br|option)$/.test(el.localName)) continue;
    const r = el.getBoundingClientRect();
    if (!shown(el, r)) continue;
    const css = getComputedStyle(el),
      at = round(r, el),
      name = clean(el.getAttribute('aria-label') ?? el.innerText);
    const ink = inkOf(css.backgroundColor),
      back = ink[3] > 12 && css.backgroundClip !== 'text' && css.backgroundImage === 'none' ? ground(el) : null;
    if (back && !unpainted(el, css)) {
      const p = paint(hex(back), at, name, ink[3] === 255);
      p.back += Math.round(Math.min(r.width, innerWidth) * r.height);
    }
    const side = (['Top', 'Right', 'Bottom', 'Left'] as const).find(
        s => parseFloat(css[`border${s}Width`]) > 0 && !/none|hidden/.test(css[`border${s}Style`])
      ),
      below = side && ground(el.parentElement);
    if (side && below) {
      const line = inkOf(css[`border${side}Color`]);
      if (line[3] > 12) paint(hex(over(line, below)), at, name, line[3] === 255).line++;
    }
    const said = [...el.childNodes]
        .filter(n => n.nodeType === 3)
        .map(n => n.nodeValue!.trim())
        .join(' ')
        .trim(),
      long = said.length;
    if (!long || !/[\p{L}\p{N}]/u.test(said) || css.backgroundClip === 'text') continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const words = range.getBoundingClientRect(),
      where = words.width > 0 ? round(words, el) : at,
      on = ground(el),
      text = inkOf(css.webkitTextFillColor || css.color);
    // Letters on a photograph have a color too, when it is a full one.
    if (text[3] > 12 && (on || text[3] === 255))
      paint(hex(on ? over(text, on) : text), where, clean(said), text[3] === 255).text += long;
    const size = Math.round(parseFloat(css.fontSize) * 2) / 2,
      bold = parseInt(css.fontWeight) || 400,
      font = family(css.fontFamily);
    note(letters, `${font} ${size} ${bold}`, () => ({ font, size, bold }), where, clean(said)).n += long - 1;
  }
  for (const [el, kind, name] of seen) {
    if (kind !== 'button') continue;
    const r = el.getBoundingClientRect();
    if (!shown(el, r)) continue;
    const css = getComputedStyle(el),
      ink = inkOf(css.backgroundColor),
      below = ground(el.parentElement),
      at = ground(el),
      line = inkOf(css.borderTopColor),
      corner = css.borderTopLeftRadius;
    const back = ink[3] > 12 && at ? hex(at) : null,
      edge =
        parseFloat(css.borderTopWidth) > 0 && line[3] > 12 && !/none|hidden/.test(css.borderTopStyle)
          ? hex(below ? over(line, below) : line)
          : null,
      on = at ?? below;
    // A part of a drawing that people can press has nothing to look at of its own.
    if (!back && !edge && !clean(el.innerText)) continue;
    // Half as round as it is high is all there is.
    const rounded = Math.min(
        corner.includes('%') ? (parseFloat(corner) / 100) * r.height : parseFloat(corner) || 0,
        r.height / 2
      ),
      full = rounded >= r.height / 2 - 1;
    const cut = {
      back,
      text: hex(on ? over(inkOf(css.color), on) : inkOf(css.color)),
      line: edge === back ? null : edge,
      round: !back && !edge ? 0 : full ? 999 : Math.round(rounded),
      size: Math.round(parseFloat(css.fontSize) * 2) / 2,
      bold: parseInt(css.fontWeight) || 400
    };
    note(buttons, JSON.stringify(cut), () => cut, round(r, el), clean(name));
  }
  const most = <T extends { n: number }>(all: Map<string, T>) =>
    [...all.values()].sort((a, b) => b.n - a.n).slice(0, 80);
  return { colors: most(colors), letters: most(letters), buttons: most(buttons) };
}

/** A color as eyes see it: how light, and how far to red and to yellow. Of the same distance, two pairs look
 * equally different. See https://bottosson.github.io/posts/oklab. */
export function eye(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}
export const apart = (a: string, b: string) => {
  const x = eye(a),
    y = eye(b);
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
/** Whether two colors are so close that nobody chose both. Eyes begin to tell colors apart at a distance of
 * about two. Steps of gray are often meant, so those have to be much closer. */
const twins = (a: string, b: string) => {
  const gray = [a, b].every(c => {
    const [, x, y] = eye(c);
    return Math.hypot(x, y) < 0.02;
  });
  return a !== b && apart(a, b) < (gray ? 1.1 : 2.2);
};

export type Origin = { sha: string; date: string; title: string };
type Step = { version: number; from: Origin; page: Page | null; dark?: boolean };
/** Where something is used today, and the commit it came with. `version` was on screen by then. */
type Told = {
  n: number;
  name: string;
  view: number;
  boxes: Box[];
  since: Origin;
  version: number;
  /** There from the first version on. */ always: boolean;
};
export type Shade = Told & Pick<Paint, 'hex' | 'back' | 'text' | 'line' | 'own'>;
export type Size = Told & Pick<Letter, 'font' | 'size' | 'bold'>;
export type Shape = Told & Pick<Cut, 'back' | 'text' | 'line' | 'round' | 'size' | 'bold'>;
/** Two things that are almost the same. The second one is the rarer. */
export type Odd = { kind: 'color' | 'size' | 'button'; text: string; wish: string; pair: [number, number] };
export type Taste = {
  /** How many of the pages are there today. */ pages: number;
  colors: Shade[];
  letters: Size[];
  buttons: Shape[];
  odd: Odd[];
  /** How many there were in every version. */
  counts: ({ colors: number; sizes: number; buttons: number } | null)[];
};

const keyOf = {
  colors: (c: Paint) => c.hex,
  letters: (l: Letter) => `${l.font} ${l.size} ${l.bold}`,
  buttons: (b: Cut) => JSON.stringify([b.back, b.text, b.line, b.round, b.size, b.bold])
};
type Shelf = keyof typeof keyOf;

/** Whether a page is still part of the app at the end of this. */
const here = (known: Step[]) => !!known.at(-1)?.page;

/** The same thing on several pages is one thing. It is shown where it is used the most. */
function gather<T extends Told>(
  trails: { view: number; trail: Step[] }[],
  shelf: Shelf,
  add: (all: T, more: T) => void
): T[] {
  const all = new Map<string, T>();
  for (const { view, trail } of trails) {
    const known = trail.filter(s => !s.dark),
      steps = known.filter(s => s.page && !s.page.blocked && s.page.style),
      now = here(known) ? steps.at(-1)?.page?.style : undefined;
    if (!now) continue;
    const keys = steps.map(s => new Set((s.page!.style![shelf] as never[]).map(keyOf[shelf] as (x: never) => string)));
    for (const one of now[shelf]) {
      const key = (keyOf[shelf] as (x: unknown) => string)(one);
      let first = steps.length - 1;
      while (first > 0 && keys[first - 1]!.has(key)) first--;
      const told = {
          ...one,
          view,
          since: steps[first]!.from,
          version: steps[first]!.version,
          always: first === 0 && steps[0] === known[0]
        } as unknown as T,
        old = all.get(key);
      if (!old) {
        all.set(key, told);
        continue;
      }
      const big = told.n > old.n ? told : old,
        early = told.version < old.version ? told : old,
        n = told.n + old.n;
      add(big, big === told ? old : told);
      Object.assign(big, { n, since: early.since, version: early.version, always: early.always });
      all.set(key, big);
    }
  }
  return [...all.values()].sort((a, b) => b.n - a.n);
}

const corner = (n: number) => (n === 999 ? 'fully round ends' : n ? `corners of ${n} px` : 'square corners'),
  weight = (n: number) =>
    n >= 700 ? 'bold' : n >= 600 ? 'half bold' : n >= 500 ? 'medium' : n < 400 ? 'thin' : 'normal';
const called = (t: { name: string }) =>
  t.name ? `“${t.name.length > 40 ? `${t.name.slice(0, 39)}…` : t.name}”` : 'one without a name';

/** What is almost the same as something that is used more. */
function odds({ colors, letters, buttons }: Pick<Taste, 'colors' | 'letters' | 'buttons'>): Odd[] {
  const out: Odd[] = [];
  for (const [i, c] of colors.entries()) {
    if (!c.own) continue;
    const near = colors
      .slice(0, i)
      .map((o, at) => ({ o, at, far: apart(o.hex, c.hex) }))
      .filter(({ o }) => o.own && twins(o.hex, c.hex))
      .sort((a, b) => a.far - b.far)[0];
    if (near)
      out.push({
        kind: 'color',
        pair: [near.at, i],
        text: `${near.o.hex} and ${c.hex} look almost the same`,
        wish: `Use one color instead of two that look almost the same: ${near.o.hex} everywhere, also where it is ${c.hex} now, as in ${called(c)}.`
      });
  }
  for (const [i, l] of letters.entries()) {
    // One point more or less is no decision, unless both are used a lot.
    const near = letters.findIndex(
      (o, at) =>
        at < i &&
        o.font === l.font &&
        o.bold === l.bold &&
        o.size !== l.size &&
        Math.abs(o.size - l.size) <= 1 &&
        l.n < o.n / 3
    );
    if (near >= 0)
      out.push({
        kind: 'size',
        pair: [near, i],
        text: `Letters of ${l.size} px next to letters of ${letters[near]!.size} px`,
        wish: `Write ${called(l)} in letters of ${letters[near]!.size} px, like the rest. Now they are ${l.size} px.`
      });
  }
  for (const [i, b] of buttons.entries()) {
    for (const [at, o] of buttons.slice(0, i).entries()) {
      const same = (x: string | null, y: string | null) => x === y || (!!x && !!y && twins(x, y)),
        differ = [
          o.round !== b.round && [corner(o.round), corner(b.round)],
          o.size !== b.size && [`letters of ${o.size} px`, `letters of ${b.size} px`],
          weight(o.bold) !== weight(b.bold) && [`${weight(o.bold)} letters`, `${weight(b.bold)} letters`]
        ].filter(d => d !== false);
      if (
        !same(o.back, b.back) ||
        !same(o.text, b.text) ||
        !same(o.line, b.line) ||
        differ.length !== 1 ||
        b.size < o.size * 0.8 ||
        b.size > o.size * 1.25
      )
        continue;
      const [was, is] = differ[0]!;
      out.push({
        kind: 'button',
        pair: [at, i],
        text: `Two buttons that are almost the same: ${called(o)} has ${was}, ${called(b)} has ${is}`,
        wish: `Make all buttons of this kind the same. ${called(b)} has ${is}, and ${o.n > 1 ? `most others, such as ${called(o)}, have` : `${called(o)} has`} ${was}.`
      });
      break;
    }
  }
  return out;
}

/** What the app is dressed in today, over all of these pages, and since when. */
export function taste(trails: { view: number; trail: Step[] }[], versions: number): Taste {
  const colors = gather<Shade>(trails, 'colors', (a, b) => {
      a.back += b.back;
      a.text += b.text;
      a.line += b.line;
      a.own ||= b.own;
    }),
    letters = gather<Size>(trails, 'letters', () => {}),
    buttons = gather<Shape>(trails, 'buttons', () => {});
  const counts: Taste['counts'] = Array.from({ length: versions }, () => null);
  for (let v = 0; v < versions; v++) {
    const pages = trails
        .map(({ trail }) => {
          const known = trail.filter(s => s.version <= v && !s.dark);
          return here(known) ? known.findLast(s => s.page?.style && !s.page.blocked)?.page?.style : undefined;
        })
        .filter(s => s !== undefined),
      many = (shelf: Shelf, key: (x: never) => string) =>
        new Set(pages.flatMap(p => (p[shelf] as never[]).map(key))).size;
    if (pages.length)
      counts[v] = {
        colors: many('colors', keyOf.colors),
        sizes: many('letters', (l: Letter) => `${l.size}`),
        buttons: many('buttons', keyOf.buttons)
      };
  }
  return {
    pages: trails.filter(({ trail }) => here(trail.filter(s => !s.dark))).length,
    colors,
    letters,
    buttons,
    odd: odds({ colors, letters, buttons }),
    counts
  };
}
