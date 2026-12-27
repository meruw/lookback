// Goes down a page as people do, one screen after the other, and takes a picture at every stop.
import type { Page as BrowserPage } from 'playwright-core';
import { readLetters, type Letter } from './checkup.ts';
import type { Item } from './diff.ts';
import { look } from './look.ts';
import { join } from './pictures.ts';
import { SCREENS, type Screen } from './screens.ts';

/** How far down pictures go, in screens. Browsers draw at most 16384 pixels, and nobody scrolls that far. */
export const DEEP = 10;

/** A page that is only this much taller than the screen has nothing more to show. */
export const LITTLE = 24;

/** Knows whether a page is still waiting for something. */
export class Traffic {
  readonly #open = new Set<unknown>();
  #last = 0;
  constructor(page: BrowserPage) {
    page.on('request', r => {
      if (r.resourceType() !== 'websocket' && r.resourceType() !== 'eventsource') this.#open.add(r);
      this.#last = performance.now();
    });
    const done = (r: unknown) => {
      this.#open.delete(r);
      this.#last = performance.now();
    };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
  }
  /** Ends when nothing came or went for a moment, or when `most` milliseconds are over. */
  async quiet(most: number): Promise<void> {
    for (const start = performance.now(); performance.now() - start < most;) {
      if (!this.#open.size && performance.now() - this.#last > 80) return;
      await new Promise(done => setTimeout(done, 20));
    }
  }
}

/** `first` says which things of the list are on the first screen, by their number. */
export type Further = { rest: Buffer; tall: number; first: number[]; items: Item[]; letters: Letter[] };

/** Scrolls down as people do, one screen after the other, and takes a picture at every stop. Pages show
 * many things only when somebody gets there, so one tall picture taken from above would miss them.
 * Apps with a side bar often scroll inside of a box. Then what is around the box is only in the first
 * picture, and `top` and `high` say which part of the screen the box takes. */
export async function further(
  page: BrowserPage,
  traffic: Traffic,
  screen: Screen,
  picture: () => Promise<Buffer>
): Promise<Further | null> {
  const { width, height, scale } = SCREENS[screen],
    most = Math.min(DEEP * height, Math.floor(16_000 / scale)),
    frame = () =>
      page.evaluate(() =>
        (window as unknown as Record<symbol, () => Promise<unknown>>)[Symbol.for('lookback')]!().then(() => true)
      );
  try {
    // Once quickly, because what loads on the way may still push other things down.
    const { first, high } = await page.evaluate(settle, [width, height] as [number, number]);
    for (let y = 0, end = Infinity; y < Math.min(end, most); y += high) {
      end = await page.evaluate(jump, y).then(j => j.height - 1);
      await frame();
      await page.clock.runFor(200);
    }
    await traffic.quiet(4_000);
    const parts: { png: Buffer; from: number; to: number }[] = [],
      items: Item[] = [],
      letters: Letter[] = [];
    let y = height,
      grown = 0;
    for (; y < most;) {
      const { at, height: end, top } = await page.evaluate(jump, y);
      // The end of the page, or one that does not let itself be moved.
      if (end - y < LITTLE || at > y || at + high <= y) break;
      await frame();
      await page.evaluate(unpin);
      await page.clock.runFor(1_500);
      await traffic.quiet(2_500);
      await page.evaluate(ready);
      await page.clock.runFor(500);
      await page.evaluate(unpin);
      // As with the first screen: only a picture that stays the same can be repeated.
      let png = await picture();
      for (let turn = 0; turn < 5; turn++) {
        const again = await picture();
        const still = again.equals(png);
        png = again;
        if (still) break;
        await page.clock.runFor(500);
      }
      const now = await page.evaluate(jump, y),
        to = Math.min(y + high, now.height, most);
      // It grew at its end while people were looking at it, so this stop is another place now.
      if ((now.at !== at || to > at + high) && grown++ < 6) continue;
      if (to - y < LITTLE || now.at !== at || to > at + high) break;
      parts.push({ png, from: Math.round((y - at + top) * scale), to: Math.round((to - at + top) * scale) });
      const more = await page.evaluate(look, [y, to] as [number, number]);
      letters.push(...(await page.evaluate(readLetters)).filter(l => l.box[1] >= y && l.box[1] + l.box[3] <= to));
      items.push(...more.items);
      y = to;
    }
    if (!parts.length) {
      await page.evaluate(regain);
      return null;
    }
    // What is farther down than the pictures go is known at least by name.
    const { items: last } = await page.evaluate(look, [y, 1e9] as [number, number]);
    return { rest: await join(parts), tall: y, first, items: [...items, ...last], letters };
  } finally {
    await page.evaluate(unsettle).catch(() => {});
  }
}

/** Runs inside the page. Keeps the page where it is told to be. Answers with what is on the first screen,
 * and how high the part is that scrolls. */
function settle([width, height]: [number, number]): { first: number[]; high: number } {
  const style = document.createElement('style');
  style.textContent =
    'html,body{scroll-behavior:auto!important;scroll-snap-type:none!important;overflow-anchor:none!important}';
  // A phone lets people drag a page that is too wide, and then its end cannot be reached from here. What
  // sticks out is not in the pictures anyway.
  if (innerWidth > width) style.textContent += 'html,body{overflow-x:clip!important}';
  document.documentElement.append(style);
  const own = window as unknown as Record<symbol, [HTMLElement][] & number[]>;
  Object.defineProperty(window, Symbol.for('lookback pins'), {
    value: { style, moved: [], all: [...own[Symbol.for('lookback seen')]!] },
    configurable: true
  });
  // From here on, the list has only what is on the first screen. The rest is added at every stop.
  const seen = (window as unknown as Record<symbol, [HTMLElement][]>)[Symbol.for('lookback seen')]!,
    tops = (window as unknown as Record<symbol, number[]>)[Symbol.for('lookback tops')]!;
  const box = (window as unknown as Record<symbol, Box | undefined>)[Symbol.for('lookback box')],
    end = box ? box.top + box.high : height;
  type Box = { el: HTMLElement; top: number; high: number };
  // A side bar with a scroll of its own stays on the list with everything in it.
  const first = [...seen.keys()].filter(i => (box && !box.el.contains(seen[i]![0])) || tops[i]! < end),
    { moved } = (window as unknown as Record<symbol, { moved: [HTMLElement, string | null][] }>)[
      Symbol.for('lookback pins')
    ]!;
  seen.splice(0, seen.length, ...first.map(i => seen[i]!));
  if (box) {
    // What is around the box was in the first picture. It would be in every other one too.
    const hide = (el: HTMLElement, rule: string, value: string) => {
      moved.push([el, el.getAttribute('style')]);
      el.style.setProperty(rule, value, 'important');
    };
    hide(box.el, 'scroll-behavior', 'auto');
    box.el.style.setProperty('scroll-snap-type', 'none', 'important');
    box.el.style.setProperty('overflow-anchor', 'none', 'important');
    for (let el: HTMLElement = box.el; el !== document.body && el.parentElement; el = el.parentElement)
      for (const next of el.parentElement.children)
        if (next !== el && 'style' in next) hide(next as HTMLElement, 'visibility', 'hidden');
  }
  return { first, high: box?.high ?? height };
}

/** Runs inside the page. The list is again the one from before, because nothing was added to it. */
function regain(): void {
  const own = window as unknown as Record<symbol, unknown>,
    seen = own[Symbol.for('lookback seen')] as unknown[];
  seen.splice(0, seen.length, ...(own[Symbol.for('lookback pins')] as { all: unknown[] }).all);
}

/** Runs inside the page. Whether people can scroll down, in the page or in a box that takes most of the
 * screen, or it was made to end there. */
export function scrolls(little: number): boolean {
  const root = getComputedStyle(document.documentElement),
    body = getComputedStyle(document.body),
    rule = root.overflowY === 'visible' && root.overflowX === 'visible' ? body : root,
    own = window as unknown as Record<symbol, unknown>;
  const down = (value: () => number) => {
    Object.defineProperty(window, Symbol.for('lookback down'), { value, configurable: true });
  };
  Object.defineProperty(window, Symbol.for('lookback box'), { value: undefined, configurable: true, writable: true });
  down(() => scrollY);
  if (!/hidden|clip/.test(rule.overflowY) && document.documentElement.scrollHeight > innerHeight + little) return true;
  let best: HTMLElement | null = null,
    most = 0;
  for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
    // One that opens further down, as a chat does, shows its end first. What is above belongs to the past.
    if (
      el.scrollTop > little ||
      el.scrollHeight <= el.clientHeight + little ||
      el.clientWidth < innerWidth / 2 ||
      el.clientHeight < innerHeight / 2 ||
      !/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)
    )
      continue;
    const r = el.getBoundingClientRect(),
      on = document.elementFromPoint(
        r.left + r.width / 2,
        Math.min(innerHeight, r.bottom) - Math.min(innerHeight, r.height) / 2
      );
    // Something else is in front of it, such as a welcome.
    if (r.top < 0 || r.bottom > innerHeight + 1 || !on || !el.contains(on) || el.clientWidth * el.clientHeight <= most)
      continue;
    best = el;
    most = el.clientWidth * el.clientHeight;
  }
  if (!best) return false;
  const el = best,
    r = el.getBoundingClientRect(),
    top = Math.round(r.top + el.clientTop),
    high = el.clientHeight;
  own[Symbol.for('lookback box')] = { el, top, high };
  // A bar below the box covers nothing: what is further down follows after the end of the screen.
  down(() => (el.scrollTop > 0 ? el.scrollTop + innerHeight - top - high : 0));
  return true;
}

/** Runs inside the page. Brings the height `y` of the page to the upper end of what scrolls. Answers with
 * the height that is there now, where the page ends, and where on the screen that is. */
function jump(y: number): { at: number; height: number; top: number } {
  const box = (window as unknown as Record<symbol, { el: HTMLElement; top: number; high: number } | undefined>)[
    Symbol.for('lookback box')
  ];
  if (!box) {
    scrollTo({ top: y, left: 0, behavior: 'instant' });
    return { at: Math.round(scrollY), height: document.documentElement.scrollHeight, top: 0 };
  }
  const before = innerHeight - box.high;
  box.el.scrollTo({ top: Math.max(0, y - before), left: 0, behavior: 'instant' });
  return { at: Math.round(box.el.scrollTop) + before, height: before + box.el.scrollHeight, top: box.top };
}

/** Runs inside the page. A header that stays on the screen would be in every picture. It was in the first
 * one, where people know it from. A backdrop behind everything stays, because it belongs to every screen. */
function unpin(): void {
  const { moved } = (window as unknown as Record<symbol, { moved: [HTMLElement, string | null][] }>)[
    Symbol.for('lookback pins')
  ]!;
  for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
    const { position, visibility } = getComputedStyle(el);
    if ((position !== 'fixed' && position !== 'sticky') || visibility === 'hidden') continue;
    const r = el.getBoundingClientRect(),
      shown =
        Math.max(0, Math.min(innerWidth, r.right) - Math.max(0, r.left)) *
        Math.max(0, Math.min(innerHeight, r.bottom) - Math.max(0, r.top));
    if (shown > innerWidth * innerHeight * 0.5) continue;
    if (!moved.some(([m]) => m === el)) moved.push([el, el.getAttribute('style')]);
    el.style.setProperty('transition', 'none', 'important');
    if (position === 'fixed') el.style.setProperty('visibility', 'hidden', 'important');
    else {
      el.style.setProperty('position', 'relative', 'important');
      el.style.setProperty('inset', 'auto', 'important');
    }
  }
}

/** Runs inside the page. */
function ready(): Promise<boolean> {
  const near = [...document.images].filter(i => {
    const r = i.getBoundingClientRect();
    return i.currentSrc && r.bottom > 0 && r.top < innerHeight;
  });
  return Promise.race([
    Promise.all(near.map(i => i.decode().catch(() => {}))),
    new Promise(done => {
      const wait = (window as unknown as Record<symbol, () => Promise<unknown>>)[Symbol.for('lookback')]!;
      void (async () => {
        for (let i = 0; i < 60; i++) await wait();
        done(null);
      })();
    })
  ]).then(() => true);
}

/** Runs inside the page. Puts everything back. */
function unsettle(): void {
  const pins = (
    window as unknown as Record<symbol, { style: Element; moved: [HTMLElement, string | null][] } | undefined>
  )[Symbol.for('lookback pins')];
  for (const [el, style] of pins?.moved ?? [])
    if (style === null) el.removeAttribute('style');
    else el.setAttribute('style', style);
  scrollTo({ top: 0, left: 0, behavior: 'instant' });
  (window as unknown as Record<symbol, { el: HTMLElement } | undefined>)[Symbol.for('lookback box')]?.el.scrollTo({
    top: 0,
    left: 0,
    behavior: 'instant'
  });
  pins?.style.remove();
}

/** Asks a page again when it was just leaving for another one. */
export async function calm<T>(page: BrowserPage, ask: () => Promise<T>): Promise<T> {
  for (let turn = 0; ; turn++) {
    try {
      return await ask();
    } catch (e) {
      if (turn === 4 || !/context was destroyed|because of a navigation|frame was detached/i.test(String(e))) throw e;
      await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    }
  }
}
