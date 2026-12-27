// Looks for what is wrong on a page although it opens: pictures that do not load, links that lead
// nowhere, words nobody can read. It would rather miss something than cry wolf, because a person
// who does not read code cannot tell a false alarm from a real one.
import type { Page as BrowserPage } from 'playwright-core';
import { clip, place, WORD, type Box, type Item, type Page } from './diff.ts';
import { legible, type Letters } from './pictures.ts';
import { get, HANDS_OFF, VISIT } from './web.ts';

export type ProblemKind =
  | 'picture'
  | 'link'
  | 'anchor'
  | 'file'
  | 'error'
  | 'wide'
  | 'desk'
  | 'cut'
  | 'hard'
  | 'tiny'
  | 'mute'
  | 'heavy'
  | 'same'
  | 'mono'
  | 'dead'
  | 'nowhere'
  | 'form';
/** `item` is the thing with the problem, by its number on the page. Some problems are of no single thing. */
export type Problem = { kind: ProblemKind; item?: number; note?: string; box?: Box };

/** Below this contrast small letters are hard to read for almost anybody. The recommendation of
 * WCAG is higher, 4.5, but many people would not see a problem there. */
const SMALL = 2.5,
  LARGE = 1.8;
/** Bytes of a picture that keeps people on a phone waiting. */
const HEAVY = 1_500_000;

/** What the browser noticed while the page was loading. */
export type Facts = {
  missing: Map<string, string>;
  sizes: Map<string, number>;
  errors: string[];
  phone: boolean;
  /** Whether Lookback itself kept a script away, as it does with those that follow people. */
  blocked: boolean;
};

/** Errors of the page itself. Those that Lookback caused by keeping something away do not count, and
 * the address a version has here is of no use to anybody. */
export const ownErrors = ({ errors, blocked }: Facts, origin: string) =>
  errors
    .filter(e => !blocked || !/is not defined|undefined|is not a function/.test(e))
    .map(e => e.replaceAll(origin, ''));
/** Files that only the place where an app is published can give. */
const HOSTED = /^\/(_vercel|cdn-cgi|\.netlify|__\/|_\/)/;

type Raw = {
  pictures: { item?: number; src: string; alt: string; box: Box; broken: boolean }[];
  links: { item: number; url: string }[];
  /** Pictures that did not arrive and are behind something, as a background. */
  behind: string[];
  problems: Problem[];
  width: number;
  adapted: boolean;
};

/** Has to run before the page does. Remembers who listens to what, because a link to nowhere may be
 * a button in disguise. */
export function listen(): void {
  // Without service workers, asking for one has to end like it does elsewhere: with something to hold.
  const worker = Object.assign(new EventTarget(), {
    scope: '/',
    active: null,
    installing: null,
    waiting: null,
    onupdatefound: null,
    update: async () => worker,
    unregister: async () => true
  });
  try {
    if (navigator.serviceWorker)
      Object.defineProperty(navigator.serviceWorker, 'register', { value: async () => worker, configurable: true });
  } catch {
    /* This page may not have them at all. */
  }
  const heard = {
      hash: false,
      click: new WeakMap<object, unknown[]>(),
      press: new WeakMap<object, unknown[]>(),
      submit: new WeakMap<object, unknown[]>()
    },
    add = EventTarget.prototype.addEventListener;
  const note = (all: WeakMap<object, unknown[]>, on: object, who: unknown) => {
    const known = all.get(on);
    if (known) known.push(who);
    else all.set(on, [who]);
  };
  Object.defineProperty(window, Symbol.for('lookback heard'), { value: heard });
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, ...rest: [never, never]) {
    const who = (rest[0] as { handleEvent?: unknown } | null)?.handleEvent ?? rest[0];
    if (/^(hashchange|popstate|navigate)$/.test(type)) heard.hash = true;
    if (/^(click|mousedown|pointerdown|mouseup|pointerup)$/.test(type)) note(heard.click, this ?? window, who);
    // Everything that people can do to a button, also with a finger or by resting the mouse on it.
    if (
      /^(click|dblclick|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend|dragstart|contextmenu|keydown|mouseenter|mouseover|pointerenter|focus)$/.test(
        type
      )
    )
      note(heard.press, this ?? window, who);
    if (type === 'submit') note(heard.submit, this ?? window, who);
    return add.call(this ?? window, type, ...rest);
  };
}

/** Letters on the screen: their thing, by its number, and where they are on the page. */
export type Letter = { item: number; box: Box; ink: Letters['ink']; large: boolean };

/** Runs inside the page, after its list of things was made. Finds the letters that are on the screen
 * now and that nothing covers. */
export function readLetters(): Letter[] {
  const seen = (window as unknown as Record<symbol, [HTMLElement, string, string][]>)[Symbol.for('lookback seen')]!,
    letters: Letter[] = [],
    eye = visualViewport,
    wide = eye?.width ?? innerWidth,
    down =
      (window as unknown as Record<symbol, (() => number) | undefined>)[Symbol.for('lookback down')]?.() ?? scrollY;
  const up = (el: Element | null) => {
    const all: Element[] = [];
    for (let e = el; e; e = e.parentElement) all.push(e);
    return all;
  };
  const dot = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
  /** Colors have many ways to be written. The browser knows them all. */
  const color = (text: string): Letters['ink'] => {
    dot.clearRect(0, 0, 1, 1);
    dot.fillStyle = text;
    dot.fillRect(0, 0, 1, 1);
    return [...dot.getImageData(0, 0, 1, 1).data] as unknown as Letters['ink'];
  };
  /** A whole part of the page that is dimmed waits for its turn, as the page behind a welcome does. */
  const faded = (el: Element | null) => up(el).some(e => parseFloat(getComputedStyle(e).opacity || '1') < 0.9);
  /** The part of a box that nothing around it cuts away. */
  const visible = (el: Element, box: DOMRect) => {
    const x = eye?.offsetLeft ?? 0,
      y = eye?.offsetTop ?? 0;
    let [left, top, right, bottom] = [
      Math.max(x, box.left),
      Math.max(y, box.top),
      Math.min(x + wide, box.right),
      Math.min(y + (eye?.height ?? innerHeight), box.bottom)
    ];
    for (const e of up(el)) {
      const css = getComputedStyle(e);
      if (
        e === document.body ||
        e === document.documentElement ||
        css.display === 'inline' ||
        (css.overflowX === 'visible' && css.overflowY === 'visible')
      )
        continue;
      const r = e.getBoundingClientRect();
      left = Math.max(left, r.left);
      top = Math.max(top, r.top);
      right = Math.min(right, r.right);
      bottom = Math.min(bottom, r.bottom);
    }
    return { left, top, right, bottom };
  };
  for (const [item, [el, kind]] of seen.entries()) {
    const r = el.getBoundingClientRect();
    if (kind === 'field' || kind === 'picture' || r.bottom < 0 || r.top > innerHeight) continue;
    // The longest piece of text decides: its own color, its own size, its own place.
    let best: Text | null = null;
    for (
      let walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n = walker.nextNode() as Text | null;
      n;
      n = walker.nextNode() as Text | null
    )
      if (
        n.data.trim().length > (best?.data.trim().length ?? 0) &&
        n.parentElement?.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        best = n;
    if (
      best &&
      /[\p{L}\p{N}]/u.test(best.data) &&
      !el.closest(':disabled,[aria-disabled=true],[inert],[aria-hidden=true]') &&
      !faded(el.parentElement)
    ) {
      const range = document.createRange();
      range.selectNodeContents(best);
      const b = range.getBoundingClientRect(),
        css = getComputedStyle(best.parentElement!),
        family = up(best.parentElement).map(e => getComputedStyle(e));
      const odd =
        family.some(
          s => s.filter !== 'none' || s.mixBlendMode !== 'normal' || (s.maskImage !== 'none' && s.maskImage !== '')
        ) || css.backgroundClip === 'text';
      const { left, top, right, bottom } = visible(best.parentElement!, b);
      const free =
        css.pointerEvents === 'none' ||
        [0.2, 0.5, 0.8].every(k => {
          const on = document.elementFromPoint(left + (right - left) * k, (top + bottom) / 2);
          return !on || el.contains(on) || on.contains(el);
        });
      if (
        !odd &&
        free &&
        right - left >= 4 &&
        bottom - top >= 6 &&
        bottom - top >= b.height * 0.6 &&
        right - left >= Math.min(b.width, wide) * 0.4
      ) {
        const ink = color(css.webkitTextFillColor || css.color),
          size = parseFloat(css.fontSize);
        ink[3] = Math.round(ink[3] * family.reduce((all, s) => all * parseFloat(s.opacity || '1'), 1));
        if (ink[3] > 25)
          letters.push({
            item,
            box: [left, top + down, right - left, bottom - top],
            ink,
            large: size >= 24 || (size >= 18.6 && parseInt(css.fontWeight) >= 700)
          });
      }
    }
  }
  return letters;
}

/** Runs inside the page, right after its list of things was made. */
function inspect([missing, handsOff]: [string[], string]): Raw {
  const leave = new RegExp(handsOff, 'i');
  const hidden = window as unknown as Record<symbol, unknown>,
    seen = hidden[Symbol.for('lookback seen')] as [HTMLElement, string, string][],
    heard = hidden[Symbol.for('lookback heard')] as { hash: boolean; click: WeakMap<object, unknown[]> } | undefined;
  const round = (r: DOMRect): Box => [
    Math.round(r.left),
    Math.round(r.top + scrollY),
    Math.round(r.width),
    Math.round(r.height)
  ];
  const up = (el: Element | null) => {
    const all: Element[] = [];
    for (let e = el; e; e = e.parentElement) all.push(e);
    return all;
  };
  /** A row that slides, or a design that hides its edges, is cut on purpose. */
  const slides = (el: Element) =>
    up(el.parentElement).some(
      e => e !== document.body && e !== document.documentElement && getComputedStyle(e).overflowX !== 'visible'
    );
  /** Fewer points than this and nobody notices that the page moves. */
  const SLACK = 20;
  /** Whether the page itself decides what happens when people go somewhere. */
  const steers = !heard || heard.hash || window.onhashchange !== null || window.onpopstate !== null,
    heeds = (el: Element) =>
      !heard || [...up(el), document, window].some(e => heard.click.has(e) || (e as HTMLElement).onclick);
  const root = document.documentElement,
    width = root.clientWidth,
    wide = visualViewport?.width ?? innerWidth,
    problems: Problem[] = [],
    links: Raw['links'] = [];

  for (const [item, [el, kind, name]] of seen.entries()) {
    const r = el.getBoundingClientRect();
    // Browsers give a name to the button that sends a form.
    if (
      kind === 'button' &&
      !name &&
      !el.matches('input:not([type=button])') &&
      !el.hasAttribute('aria-labelledby') &&
      !el.querySelector('img[alt]:not([alt=""]),svg title,[aria-label]')
    )
      problems.push({ kind: 'mute', item });
    if (kind === 'button' || kind === 'field') {
      // What waits outside of the page until people scroll down to it is not cut.
      if (
        !slides(el) &&
        (r.right > width + 6 || r.left < -6) &&
        el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        problems.push({ kind: 'cut', item });
      // A word in the middle of a sentence has the size of its letters.
      if (kind === 'button' && r.width < 24 && r.height < 24 && !el.closest('p,li,pre,code,blockquote,figcaption'))
        problems.push({ kind: 'tiny', item });
    }
    const href = el instanceof HTMLAnchorElement ? (el.getAttribute('href') ?? '') : '';
    if (/^#[^/!:]/.test(href) && href !== '#top') {
      const id = (() => {
        try {
          return decodeURIComponent(href.slice(1));
        } catch {
          return href.slice(1);
        }
      })();
      if (!steers && !heeds(el) && !document.getElementById(id) && !document.getElementsByName(id).length)
        problems.push({ kind: 'anchor', item, note: href });
    } else if (
      el instanceof HTMLAnchorElement &&
      !(steers && heeds(el)) &&
      !href.startsWith('#') &&
      el.origin === location.origin &&
      /^https?:$/.test(el.protocol) &&
      !el.hasAttribute('download') &&
      el.pathname !== location.pathname &&
      !leave.test(el.href.replace(new URL('.', location.href).href, ''))
    )
      links.push({ item, url: el.href.replace(/#.*$/, '') });
  }

  const pictures = [...document.images]
    .filter(i => i.complete && i.currentSrc && i.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
    .map(i => {
      const item = seen.findIndex(([el]) => el === i),
        r = i.getBoundingClientRect();
      return {
        ...(item >= 0 && { item }),
        src: i.currentSrc,
        alt: i.alt.trim(),
        box: round(r),
        broken: !i.naturalWidth
      };
    });
  const behind = missing.length
    ? [...document.querySelectorAll('*')]
        .slice(0, 4000)
        .flatMap(e =>
          [getComputedStyle(e), getComputedStyle(e, '::before'), getComputedStyle(e, '::after')].map(
            s => s.backgroundImage
          )
        )
        .filter(b => b !== 'none')
    : [];
  const fixed = [root, document.body].some(e => /hidden|clip/.test(getComputedStyle(e).overflowX));
  if (!fixed && root.scrollWidth > width + SLACK) {
    // Whether it really can be dragged. Some things stick out where nobody can get to.
    scrollTo({ left: 9999, behavior: 'instant' });
    // Phones either shrink such a page until it fits, or move their window over it.
    const far = scrollX + Math.max(innerWidth, wide) - Math.min(width, wide);
    scrollTo({ left: 0, behavior: 'instant' });
    if (far <= SLACK) return { pictures, links, behind, problems, width, adapted: width <= 600 };
    const most = seen
      .map(([el], item) => ({ item, right: slides(el) ? 0 : el.getBoundingClientRect().right }))
      .filter(i => i.right > width + SLACK)
      .sort((a, b) => b.right - a.right)[0];
    problems.push({ kind: 'wide', ...(most && { item: most.item }) });
  }
  return { pictures, links, behind, problems, width, adapted: width <= 600 };
}

/** Which of these addresses do not exist. One that does not answer in time is given the benefit of the doubt. The
 * page itself has no part in this, because it could ask for something else instead. */
async function absent(urls: string[]): Promise<Set<string>> {
  const signal = AbortSignal.timeout(8_000),
    gone = await Promise.all(
      urls.map(url =>
        get(url, { headers: VISIT, most: 5_000_000, signal }).then(
          r => r.status === 404 || r.status === 410,
          () => false
        )
      )
    );
  return new Set(urls.filter((_, i) => gone[i]));
}

const file = (url: string) => {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').at(-1) || new URL(url).pathname);
  } catch {
    return url;
  }
};

/** The part of a page below its first screen, which begins at `from`, and the letters on it. */
export type Below = { png: Buffer; letters: Letter[]; from: number };
/** Everything that is wrong on the page as it is now. `png` is its picture, which shows `width` points. */
export async function checkup(
  page: BrowserPage,
  png: Buffer,
  facts: Facts,
  width: number,
  below: Below | null = null
): Promise<Problem[]> {
  const home = new URL(page.url()).origin,
    lost = [...facts.missing.keys()].filter(url => !(url.startsWith(home) && HOSTED.test(new URL(url).pathname)));
  const raw = await page.evaluate(inspect, [lost, HANDS_OFF.source] as [string[], string]),
    out: Problem[] = [],
    told = new Set<string>(),
    addresses = [...new Set(raw.links.map(l => l.url))].slice(0, 24);
  // Another project may give what this one does not have, when both share an address.
  const gone = await absent([...addresses, ...lost.filter(url => url.startsWith(home))]),
    missing = new Map(
      [...facts.missing].filter(([url]) => lost.includes(url) && (!url.startsWith(home) || gone.has(url)))
    );
  for (const p of raw.pictures) {
    if (p.broken && missing.has(p.src)) {
      told.add(p.src);
      out.push({
        kind: 'picture',
        note: p.alt ? `“${clip(p.alt)}” (${file(p.src)})` : file(p.src),
        ...(p.item === undefined ? p.box[2] >= 4 && { box: p.box } : { item: p.item })
      });
    }
    const size = facts.sizes.get(p.src) ?? 0;
    if (size > HEAVY && !told.has(p.src)) {
      told.add(p.src);
      out.push({ kind: 'heavy', note: `${(size / 1e6).toFixed(1)} MB`, ...(p.item !== undefined && { item: p.item }) });
    }
  }
  // A picture that is neither in the page nor behind something was replaced by the page itself.
  for (const [url, type] of missing)
    if (!told.has(url) && (type !== 'image' || raw.behind.some(b => b.includes(url))))
      out.push({ kind: type === 'image' ? 'picture' : 'file', note: file(url) });
  for (const [url, size] of facts.sizes)
    if (size > HEAVY && !told.has(url))
      out.push({ kind: 'heavy', note: `${(size / 1e6).toFixed(1)} MB (${file(url)})` });

  for (const l of raw.links)
    if (gone.has(l.url)) out.push({ kind: 'link', item: l.item, note: new URL(l.url).pathname });

  const scale = png.readUInt32BE(16) / width;
  for (const { png: picture, letters, from } of [
    { png, letters: await page.evaluate(readLetters), from: 0 },
    ...(below ? [below] : [])
  ]) {
    const found = legible(
      picture,
      letters.map(({ box: [x, y, w, h], ink }) => ({ box: [x, y - from, w, h] as Box, ink })),
      scale
    );
    for (const [i, l] of letters.entries()) {
      const c = found[i];
      if (c && c < (l.large ? LARGE : SMALL) && !out.some(p => p.kind === 'hard' && p.item === l.item))
        out.push({ kind: 'hard', item: l.item, note: c.toFixed(1) });
    }
  }
  for (const text of new Set(ownErrors(facts, home)))
    out.push({ kind: 'error', note: clip(text.replace(/\s+/g, ' '), 120) });

  // Dragging the page brings back what sticks out, so on phones that is told once.
  const drag = facts.phone && raw.problems.some(p => p.kind === 'wide');
  // A page that was not made for phones has one problem, not one in every corner.
  if (facts.phone && !raw.adapted) return [...out.filter(p => p.kind !== 'hard'), { kind: 'desk' }];
  return [
    ...out,
    ...raw.problems.filter(p => (facts.phone ? !drag || p.kind !== 'cut' : p.kind !== 'tiny' && p.kind !== 'wide'))
  ];
}

/** Whether a text would be another one in another language. Names, numbers and addresses stay. One word alone
 * is often a name, or the same in both. */
const speaks = ({ kind, name }: Item) =>
  kind !== 'picture' &&
  !/@|https?:|www\./.test(name) &&
  (name.match(/\p{L}{2,}/gu) ?? []).length >= 2 &&
  (name.match(/(?<![\p{L}\p{N}])\p{Ll}{2,}/gu) ?? []).length >= 1;
/** "es" of "es-MX". */
export const root = (code = '') => code.toLowerCase().split(/[-_]/)[0]!;
/** What says the same in two languages. `usual` is the page as most people get it, in the language `asked`. */
export function untranslated(
  usual: Page,
  other: Page,
  language: { code: string; name: string },
  asked = ''
): Problem[] {
  // An app that is in this language already has nothing to translate.
  if (usual.blocked || other.blocked || [root(asked), root(usual.lang)].includes(root(language.code))) return [];
  const said = new Set(usual.items.map(i => i.name)),
    all = [...other.items.entries()].filter(([, i]) => speaks(i)),
    same = all.filter(([, i]) => said.has(i.name));
  if (other.items.some(i => !said.has(i.name)))
    return same.map(([item]) => ({ kind: 'same', item, note: language.name }));
  return all.length > 2 ? [{ kind: 'mono', note: language.name }] : [];
}

const LOUD = new Set<ProblemKind>([
  'picture',
  'link',
  'anchor',
  'file',
  'error',
  'cut',
  'desk',
  'wide',
  'dead',
  'form'
]);
export const isLoud = (kind: ProblemKind) => LOUD.has(kind);

/** The problem in plain words. */
export function tell({ kind, item, note = '' }: Problem, page: Page): string {
  const thing = item === undefined ? undefined : page.items[item],
    what = thing ? `${WORD[thing.kind][0]} ${thing.name ? `“${clip(thing.name)}”` : place(thing.box, page)}` : '';
  switch (kind) {
    case 'picture':
      return `A picture does not load: ${note}`;
    case 'link':
      return `${what} leads to a page that does not exist: ${note}`;
    case 'anchor':
      return `${what} leads to a part of the page that does not exist: ${note}`;
    case 'file':
      return `A file of the app is missing: ${note}`;
    case 'error':
      return `The page reports an error: ${note}`;
    case 'wide':
      return `The page is wider than the screen, so it does not fit${what && `. ${what} sticks out the most`}`;
    case 'desk':
      return 'This page was not made for phones, so everything is tiny there';
    case 'cut':
      return `${what} is cut off at the edge of the screen`;
    case 'hard':
      return `${what} is hard to read: its color is too close to the background`;
    case 'tiny':
      return `${what} is too small for a finger`;
    case 'mute':
      return `A button ${place(thing!.box, page)} has no name, so people who listen to the page cannot know what it does`;
    case 'same':
      return `${what} is not translated to ${note}`;
    case 'mono':
      return `This page says the same when a browser asks for ${note}, so it does not speak that`;
    case 'dead':
      return `${what} does nothing when people press it`;
    case 'nowhere':
      return `${what} leads nowhere`;
    case 'form':
      return `What people write goes nowhere. ${what} only loads the page again`;
    case 'heavy':
      return thing?.name
        ? `${what} weighs ${note}, which takes long on a phone`
        : `A picture weighs ${note}, which takes long on a phone`;
  }
}

/** What makes a problem the same one in another version. */
export const mark = ({ kind, note = '' }: Problem) =>
  `${kind} ${kind === 'heavy' || kind === 'hard' || kind === 'wide' ? '' : note.replace(HASH, '')}`;
/** Builds put a print of the content in the name of a file, so it changes with every version. */
const HASH = /[-.](?=[\w-]*[\dA-Z])[\w-]{8,}(?=\.\w+)/g;
export const boxOf = (p: Problem, items: Item[]): Box | null =>
  p.item === undefined ? (p.box ?? null) : (items[p.item]?.box ?? null);
