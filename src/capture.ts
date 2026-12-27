// Takes the picture of one version, and the list of things a person could see on it.
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { chromium, type Browser, type LaunchOptions, type Page as BrowserPage, type Request } from 'playwright-core';
import type { Answers } from './answers.ts';
import { readCard } from './card.ts';
import { checkup, listen, ownErrors, readLetters, type Facts, type Letter } from './checkup.ts';
import type { Box, Item, Kind, Page } from './diff.ts';
import { join } from './pictures.ts';
import { press } from './press.ts';
import { readStyle } from './style.ts';
import { weigh } from './weight.ts';

/** The two screens people use. Phones have finer screens, so their pictures have more pixels. */
export const SCREENS = { computer: { width: 1280, height: 800, scale: 1 }, phone: { width: 390, height: 844, scale: 2 } };
export type Screen = keyof typeof SCREENS;
/** Who looks: somebody whose device is dark at night, or whose browser asks for another language. */
export type Guise = { dark?: boolean; language?: string };
const TURNS = 6;
/** Letters of a page that are kept for finding words. */
const WORDS = 40_000;
/** How far down pictures go, in screens. Browsers draw at most 16384 pixels, and nobody scrolls that far. */
export const DEEP = 10;
/** What people see when they open the page, and what comes below it when they scroll. */
export type Capture = { png: Buffer; rest: Buffer | null; page: Page; ways: Ways };
/** Where the page is after everything settled, what it is called, and where its links lead on the same website. */
export type Ways = { at: string; title: string; out: { url: string; name: string }[] };
/** The version works, but it does not have this page. */
export class NoPage extends Error {}

export const TRACKERS = /(^|\.)(google-analytics|googletagmanager|doubleclick|hotjar|segment|mixpanel|plausible|clarity|sentry|goatcounter|umami)\./;

/** Uses a browser that is already installed; nothing is downloaded. */
export async function launch(options: LaunchOptions): Promise<Browser> {
  let last: unknown;
  for (const channel of ['msedge', 'chrome']) {
    try { return await chromium.launch({ ...options, channel }); } catch (error) { last = error; }
  }
  throw new Error('Lookback needs Google Chrome or Microsoft Edge to take pictures.', { cause: last });
}

export class Camera {
  readonly #browser: Browser; readonly #language: string | undefined;
  /** What the server of the app would say, when the person showed it. */
  answers: Answers | null = null;
  private constructor(browser: Browser, language?: string) { this.#browser = browser; this.#language = language; }

  /** Apps that speak several languages are asked for `language`, or for the one of this computer. */
  static async open(language?: string): Promise<Camera> {
    return new Camera(await launch({ args: ['--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio'] }), language);
  }

  /** The language that apps are asked for. */
  get language(): string { return this.#language ?? Intl.DateTimeFormat().resolvedOptions().locale; }
  close() { return this.#browser.close(); }

  /** An empty page of the same browser, to draw on. */
  stage(): Promise<BrowserPage> { return this.#browser.newPage({ viewport: { width: 1000, height: 660 }, deviceScaleFactor: 1 }); }

  /** One screen of a page with red rings around places. Without places, or when they are on the first
   * screen, it is that one. Otherwise it is the part of the page where the first place is. `width` is how
   * wide the page is, in its own points. `aim` is the place to look at, when it is not the first ring. */
  async circle({ png, rest }: Pick<Capture, 'png' | 'rest'>, rings: Box[], width: number, type: 'image/png' | 'image/webp', aim: Box | null = rings[0] ?? null): Promise<Buffer> {
    const page = await this.#browser.newPage();
    try {
      const pictures = [png, ...(rest && aim ? [rest] : [])].map(p => p.toString('base64'));
      return Buffer.from(await page.evaluate(async ({ pictures, rings, aim, width, type }) => {
        const [first, below] = await Promise.all(pictures.map(async data => createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()))), k = first!.width / width, high = first!.height / k;
        const top = aim && below && aim[1] + aim[3] > high ? Math.round(Math.max(0, Math.min(aim[1] + aim[3] / 2 - high / 2, below.height / k))) : 0, canvas = new OffscreenCanvas(first!.width, first!.height), pen = canvas.getContext('2d')!;
        pen.drawImage(first!, 0, -top * k);
        if (below) pen.drawImage(below, 0, (high - top) * k);
        for (const box of rings) {
          const [x, y, w, h] = [box[0], box[1] - top, box[2], box[3]].map(n => n * k) as [number, number, number, number], p = 9 * k;
          if (y + h < 0 || y > canvas.height) continue;
          pen.beginPath(); pen.roundRect(Math.max(3 * k, x - p), Math.max(3 * k, y - p), Math.min(w + 2 * p, canvas.width - 6 * k), Math.min(h + 2 * p, canvas.height - 6 * k), Math.min(h / 2 + p, 26 * k));
          for (const [color, line] of [['#fff', 9], ['#e0301a', 5]] as const) { pen.strokeStyle = color; pen.lineWidth = line * k; pen.stroke(); }
        }
        const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality: .9 })).arrayBuffer());
        let text = '';
        for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return btoa(text);
      }, { pictures, rings, aim, width, type }), 'base64');
    } finally { await page.close(); }
  }

  /** The same picture as WebP, several times smaller. The browser already knows how. */
  shrink(png: Buffer): Promise<Buffer> { return this.circle({ png, rest: null }, [], 1, 'image/webp'); }

  /** With `deep`, also what comes below the first screen. `live` is a website as visitors have it, which
   * may read from other places than its own. */
  async shoot(url: string, date: string, screen: Screen = 'computer', steps: string[] = [], deep = true, live = false, as: Guise = {}): Promise<Capture> {
    const { host: home, origin } = new URL(url), answers = this.answers, { width, height, scale } = SCREENS[screen], phone = screen === 'phone', language = as.language ?? this.#language;
    const context = await this.#browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', colorScheme: as.dark ? 'dark' : 'light', serviceWorkers: 'block', acceptDownloads: false, ...(language && { locale: language }) });
    const facts: Facts = { missing: new Map(), sizes: new Map(), errors: [], phone, blocked: false };
    let missing = 0, pressing = false, partial = false;
    /** What was written in fields, as it could look in an address. */
    const typed: string[] = [], carries = (url: string) => { const text = (() => { try { return decodeURIComponent(url.replace(/\+/g, ' ')); } catch { return url; } })(); return typed.some(t => text.includes(t) || url.includes(t)); };
    try {
      // A socket could send anything, and nobody would see it. This one opens and never says a word.
      if (!live) await context.routeWebSocket(/.*/, socket => { if (!TRACKERS.test(new URL(socket.url()).host)) missing++; });
      // Old versions may load fonts and libraries, but never send anything anywhere, home included.
      await context.route('**/*', route => {
        const request = route.request(), host = new URL(request.url()).host, type = request.resourceType(), data = type === 'fetch' || type === 'xhr';
        // Newsletters and the like send what people write as the address of a script or a picture.
        if (typed.length && host !== home && (carries(request.url()) || type === 'script' && request.url().includes('?'))) return route.abort('failed');
        // Whoever presses buttons may press “Like”. Nobody outside of this computer hears about it.
        if (pressing && host !== home) return route.abort('failed');
        const said = data && !TRACKERS.test(host) ? answers?.find(request.method(), request.url(), request.postData() ?? '', origin) : null;
        if (said) return route.fulfill({ status: said.status, contentType: said.type, body: Buffer.from(said.base64, 'base64'), headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' } });
        // Clicking through an app must never change anything, neither on a server nor in a database.
        const reads = /^(GET|HEAD)$/.test(request.method()), fine = reads && (host === home || live && data && !TRACKERS.test(host)) || (request.method() === 'GET' && ['stylesheet', 'font', 'script', 'image', 'media'].includes(type) && !TRACKERS.test(host));
        if (!fine && data && !TRACKERS.test(host)) missing++;
        if (!fine && type === 'script') facts.blocked = true;
        // Some of those bring buttons to life that others drew.
        if (!fine && type === 'script' && /googletagmanager|segment/.test(host)) partial = true;
        // "aborted" keeps the page where it is. Any other reason would show an error page instead.
        return fine ? route.continue() : route.abort(type === 'document' ? 'aborted' : 'failed');
      });
      // The page believes it is the day of its commit, and chance always rolls the same dice,
      // so two pictures of the same version come out the same.
      // Always at noon: some apps look different at night, and that is not a change someone made.
      // With recorded data it is the moment of the recording, so that the data is not from the future.
      const time = new Date(answers?.date ?? date);
      if (!answers) time.setHours(12, 0, 0, 0);
      await answers?.prepare(context, origin);
      // The real clock of the screen, kept before the page gets its own.
      await context.addInitScript(() => { const next = requestAnimationFrame.bind(window); Object.defineProperty(window, Symbol.for('lookback'), { value: () => new Promise(done => next(() => next(done))) }); });
      // Stopped from the very first moment, so a busy computer cannot change what the page does.
      // Without clock.install, which would let a few real milliseconds in before the pause.
      await context.clock.pauseAt(time);
      await context.addInitScript(() => {
        let seed = 0x2f6e2b1;
        Math.random = () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      });
      await context.addInitScript(listen);
      const page = await context.newPage(), traffic = new Traffic(page);
      page.on('pageerror', e => { facts.errors.push(e.message || String(e)); });
      page.on('response', r => { const type = r.request().resourceType(); if (/^(image|stylesheet|script|font)$/.test(type) && (r.status() === 404 || r.status() === 410)) facts.missing.set(r.url(), type); });
      page.on('requestfinished', r => { if (r.resourceType() === 'image' && /^http/.test(r.url())) r.sizes().then(s => { facts.sizes.set(r.url(), s.responseBodySize); }, () => {}); });
      const loads: Promise<{ url: string; type: string; bytes: number }>[] = [];
      page.on('requestfinished', r => { if (/^http/.test(r.url())) loads.push(bytesOf(r).then(bytes => ({ url: r.url(), type: r.resourceType(), bytes }))); });
      page.on('response', r => { if (r.status() >= 400 && /^(fetch|xhr)$/.test(r.request().resourceType()) && !answers?.find(r.request().method(), r.url(), r.request().postData() ?? '', origin)) missing++; });
      page.on('requestfailed', r => { if (/^(script|stylesheet)$/.test(r.resourceType()) && !TRACKERS.test(new URL(r.url()).host)) partial = true; });
      page.on('dialog', dialog => { dialog.dismiss().catch(() => {}); });
      const answer = await page.goto(url, { waitUntil: 'load', timeout: 20_000 }).catch((e: unknown) => { throw /Timeout .* exceeded/.test(String(e)) ? new Error('It took too long to open.', { cause: e }) : e; });
      if (answer?.status() === 404) throw new NoPage('This page is not in this version.');
      if (!answer?.ok()) throw new Error(`This version has no page here (${answer?.status() ?? 'no answer'}).`);
      const sent = steps.length || live || as.dark || as.language ? null : await answer.text().catch(() => '');
      await page.evaluate(() => document.fonts.ready.then(() => true));
      // Let the page start, then finish what it asked for, then show it.
      await page.clock.runFor(1_500);
      await page.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => {});
      const blocked = steps.length ? await walk(page, steps, value => { if (value.trim().length > 1) typed.push(value.trim(), Buffer.from(value.trim()).toString('base64').replace(/=+$/, '')); }) : null;
      // Entrances end at their own pace: wait until the picture stays the same. Pages that never
      // stop moving always get the same number of turns, so their picture is still repeatable.
      const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
      const picture = async () => {
        await calm(page, () => page.evaluate(() => (window as unknown as Record<symbol, () => Promise<unknown>>)[Symbol.for('lookback')]!().then(() => true)));
        return page.screenshot({ animations: 'disabled', caret: 'hide', timeout: 20_000 });
      };
      /** Looks twice before believing that a page is still. It costs little, and a busy computer has
       * more ways to go wrong than anyone can list. */
      const settled = async (first: Buffer) => {
        for (let look = 0, png = first; look < 8; look++) { await wait(120); const again = await picture(); if (again.equals(png)) return png; png = again; }
        return picture();
      };
      let png: Buffer = Buffer.alloc(0);
      for (let turn = 1; turn <= TURNS; turn++) {
        await page.clock.runFor(1_500);
        let next = await picture();
        if (next.equals(png) || turn === TURNS) next = await settled(next);
        const still = next.equals(png);
        png = next;
        if (still) break;
        await wait(250);
      }
      // From here on, pictures arrive that only those get who scroll down.
      const weight = weigh(await Promise.all(loads), origin);
      const seen = await calm(page, () => page.evaluate(look, null)), shrunk = width / seen.width, letters: Letter[] = [];
      // A page that was not made for phones is drawn smaller there. Then its first screen says enough.
      let rest: Buffer | null = null, tall = height;
      if (deep && shrunk === 1 && await page.evaluate(scrolls, LITTLE)) {
        // A page that leaves for another one on the way starts again, and then its first screen is enough.
        const more = await further(page, traffic, screen, picture).catch(() => 'gone' as const);
        if (more === 'gone') { await context.close(); return await this.shoot(url, date, screen, steps, false, live, as); }
        if (more) {
          rest = more.rest; tall = more.tall; seen.height = Math.max(seen.height, more.tall);
          seen.items = [...more.first.map(i => seen.items[i]!), ...more.items]; letters.push(...more.letters);
        }
      }
      const errors = ownErrors(facts, origin).length, unanswered = missing;
      // Without its data, an app may complain about things that are fine.
      if (unanswered) facts.errors = [];
      const ways = await calm(page, () => page.evaluate(waysOut)), text = await calm(page, () => page.evaluate(most => (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, most), WORDS));
      const problems = await calm(page, () => checkup(page, png, facts, seen.width, rest && { png: rest, letters, from: height }));
      const style = await calm(page, () => page.evaluate(readStyle)), card = sent === null ? null : await page.evaluate(readCard, sent).catch(() => null);
      // Last of all, because it may change the page. Those who see it in another way press the same buttons,
      // and on a website that people use nothing is ever pressed.
      // A copy that is published somewhere is a website too.
      if (!live && !as.dark && !as.language && !blocked && /^(127\.0\.0\.1|localhost|.*\.localhost)(:|$)/.test(home) && !problems.some(p => p.kind === 'desk')) { pressing = true; problems.push(...await press(page, picture, !partial && !unanswered && !errors && !problems.some(p => p.kind === 'file' || p.kind === 'error'))); }
      // Phones draw a page that was not made for them on a wider sheet, and shrink it to fit.
      if (shrunk !== 1) {
        for (const i of [...seen.items, ...problems]) if (i.box) i.box = i.box.map(n => Math.round(n * shrunk)) as typeof i.box;
        seen.width = width; seen.height = Math.round(seen.height * shrunk);
      }
      return { png, rest, page: { ...seen, fold: height, tall, ...(rest && { rest: createHash('sha256').update(rest).digest('hex').slice(0, 16) }), errors, missing: unanswered, problems, weight, text, style, ...(card && { card }), ...(blocked && { blocked }) }, ways };
    } finally { await context.close(); }
  }
}

const pack = promisify(gzip);
/** How much of a file goes over the line. Websites send text packed, and this computer does not, so it is
 * packed here to know. */
async function bytesOf(request: Request): Promise<number> {
  try {
    const answer = await request.response(), size = (await request.sizes()).responseBodySize, head = answer ? await answer.allHeaders() : {};
    if (!answer || head['content-encoding'] || !/text|javascript|json|xml|svg|wasm/.test(head['content-type'] ?? '')) return Math.max(0, size);
    return (await pack(await answer.body())).length;
  } catch { return 0; }
}

/** A page that is only this much taller than the screen has nothing more to show. */
const LITTLE = 24;

/** Knows whether a page is still waiting for something. */
class Traffic {
  readonly #open = new Set<unknown>(); #last = 0;
  constructor(page: BrowserPage) {
    page.on('request', r => { if (r.resourceType() !== 'websocket' && r.resourceType() !== 'eventsource') this.#open.add(r); this.#last = performance.now(); });
    const done = (r: unknown) => { this.#open.delete(r); this.#last = performance.now(); };
    page.on('requestfinished', done); page.on('requestfailed', done);
  }
  /** Ends when nothing came or went for a moment, or when `most` milliseconds are over. */
  async quiet(most: number): Promise<void> {
    for (const start = performance.now(); performance.now() - start < most;) { if (!this.#open.size && performance.now() - this.#last > 80) return; await new Promise(done => setTimeout(done, 20)); }
  }
}

/** `first` says which things of the list are on the first screen, by their number. */
type Further = { rest: Buffer; tall: number; first: number[]; items: Item[]; letters: Letter[] };
/** Scrolls down as people do, one screen after the other, and takes a picture at every stop. Pages show
 * many things only when somebody gets there, so one tall picture taken from above would miss them.
 * Apps with a side bar often scroll inside of a box. Then what is around the box is only in the first
 * picture, and `top` and `high` say which part of the screen the box takes. */
async function further(page: BrowserPage, traffic: Traffic, screen: Screen, picture: () => Promise<Buffer>): Promise<Further | null> {
  const { width, height, scale } = SCREENS[screen], most = Math.min(DEEP * height, Math.floor(16_000 / scale)), frame = () => page.evaluate(() => (window as unknown as Record<symbol, () => Promise<unknown>>)[Symbol.for('lookback')]!().then(() => true));
  try {
    // Once quickly, because what loads on the way may still push other things down.
    const { first, high } = await page.evaluate(settle, [width, height] as [number, number]);
    for (let y = 0, end = Infinity; y < Math.min(end, most); y += high) { end = await page.evaluate(jump, y).then(j => j.height - 1); await frame(); await page.clock.runFor(200); }
    await traffic.quiet(4_000);
    const parts: { png: Buffer; from: number; to: number }[] = [], items: Item[] = [], letters: Letter[] = [];
    let y = height, grown = 0;
    for (; y < most;) {
      const { at, height: end, top } = await page.evaluate(jump, y);
      // The end of the page, or one that does not let itself be moved.
      if (end - y < LITTLE || at > y || at + high <= y) break;
      await frame(); await page.evaluate(unpin); await page.clock.runFor(1_500); await traffic.quiet(2_500); await page.evaluate(ready); await page.clock.runFor(500); await page.evaluate(unpin);
      // As with the first screen: only a picture that stays the same can be repeated.
      let png = await picture();
      for (let turn = 0; turn < 5; turn++) { const again = await picture(); const still = again.equals(png); png = again; if (still) break; await page.clock.runFor(500); }
      const now = await page.evaluate(jump, y), to = Math.min(y + high, now.height, most);
      // It grew at its end while people were looking at it, so this stop is another place now.
      if ((now.at !== at || to > at + high) && grown++ < 6) continue;
      if (to - y < LITTLE || now.at !== at || to > at + high) break;
      parts.push({ png, from: Math.round((y - at + top) * scale), to: Math.round((to - at + top) * scale) });
      const more = await page.evaluate(look, [y, to] as [number, number]);
      letters.push(...(await page.evaluate(readLetters)).filter(l => l.box[1] >= y && l.box[1] + l.box[3] <= to)); items.push(...more.items);
      y = to;
    }
    if (!parts.length) { await page.evaluate(regain); return null; }
    // What is farther down than the pictures go is known at least by name.
    const { items: last } = await page.evaluate(look, [y, 1e9] as [number, number]);
    return { rest: await join(parts), tall: y, first, items: [...items, ...last], letters };
  } finally { await page.evaluate(unsettle).catch(() => {}); }
}

/** Runs inside the page. Keeps the page where it is told to be. Answers with what is on the first screen,
 * and how high the part is that scrolls. */
function settle([width, height]: [number, number]): { first: number[]; high: number } {
  const style = document.createElement('style');
  style.textContent = 'html,body{scroll-behavior:auto!important;scroll-snap-type:none!important;overflow-anchor:none!important}';
  // A phone lets people drag a page that is too wide, and then its end cannot be reached from here. What
  // sticks out is not in the pictures anyway.
  if (innerWidth > width) style.textContent += 'html,body{overflow-x:clip!important}';
  document.documentElement.append(style);
  const own = window as unknown as Record<symbol, [HTMLElement][] & number[]>;
  Object.defineProperty(window, Symbol.for('lookback pins'), { value: { style, moved: [], all: [...own[Symbol.for('lookback seen')]!] }, configurable: true });
  // From here on, the list has only what is on the first screen. The rest is added at every stop.
  const seen = (window as unknown as Record<symbol, [HTMLElement][]>)[Symbol.for('lookback seen')]!, tops = (window as unknown as Record<symbol, number[]>)[Symbol.for('lookback tops')]!;
  const box = (window as unknown as Record<symbol, Box | undefined>)[Symbol.for('lookback box')], end = box ? box.top + box.high : height;
  type Box = { el: HTMLElement; top: number; high: number };
  // A side bar with a scroll of its own stays on the list with everything in it.
  const first = [...seen.keys()].filter(i => box && !box.el.contains(seen[i]![0]) || tops[i]! < end), { moved } = (window as unknown as Record<symbol, { moved: [HTMLElement, string | null][] }>)[Symbol.for('lookback pins')]!;
  seen.splice(0, seen.length, ...first.map(i => seen[i]!));
  if (box) {
    // What is around the box was in the first picture. It would be in every other one too.
    const hide = (el: HTMLElement, rule: string, value: string) => { moved.push([el, el.getAttribute('style')]); el.style.setProperty(rule, value, 'important'); };
    hide(box.el, 'scroll-behavior', 'auto'); box.el.style.setProperty('scroll-snap-type', 'none', 'important'); box.el.style.setProperty('overflow-anchor', 'none', 'important');
    for (let el: HTMLElement = box.el; el !== document.body && el.parentElement; el = el.parentElement) for (const next of el.parentElement.children) if (next !== el && 'style' in next) hide(next as HTMLElement, 'visibility', 'hidden');
  }
  return { first, high: box?.high ?? height };
}
/** Runs inside the page. The list is again the one from before, because nothing was added to it. */
function regain(): void {
  const own = window as unknown as Record<symbol, unknown>, seen = own[Symbol.for('lookback seen')] as unknown[];
  seen.splice(0, seen.length, ...(own[Symbol.for('lookback pins')] as { all: unknown[] }).all);
}
/** Runs inside the page. Whether people can scroll down, in the page or in a box that takes most of the
 * screen, or it was made to end there. */
function scrolls(little: number): boolean {
  const root = getComputedStyle(document.documentElement), body = getComputedStyle(document.body), rule = root.overflowY === 'visible' && root.overflowX === 'visible' ? body : root, own = window as unknown as Record<symbol, unknown>;
  const down = (value: () => number) => { Object.defineProperty(window, Symbol.for('lookback down'), { value, configurable: true }); };
  Object.defineProperty(window, Symbol.for('lookback box'), { value: undefined, configurable: true, writable: true });
  down(() => scrollY);
  if (!/hidden|clip/.test(rule.overflowY) && document.documentElement.scrollHeight > innerHeight + little) return true;
  let best: HTMLElement | null = null, most = 0;
  for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
    // One that opens further down, as a chat does, shows its end first. What is above belongs to the past.
    if (el.scrollTop > little || el.scrollHeight <= el.clientHeight + little || el.clientWidth < innerWidth / 2 || el.clientHeight < innerHeight / 2 || !/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) continue;
    const r = el.getBoundingClientRect(), on = document.elementFromPoint(r.left + r.width / 2, Math.min(innerHeight, r.bottom) - Math.min(innerHeight, r.height) / 2);
    // Something else is in front of it, such as a welcome.
    if (r.top < 0 || r.bottom > innerHeight + 1 || !on || !el.contains(on) || el.clientWidth * el.clientHeight <= most) continue;
    best = el; most = el.clientWidth * el.clientHeight;
  }
  if (!best) return false;
  const el = best, r = el.getBoundingClientRect(), top = Math.round(r.top + el.clientTop), high = el.clientHeight;
  own[Symbol.for('lookback box')] = { el, top, high };
  // A bar below the box covers nothing: what is further down follows after the end of the screen.
  down(() => el.scrollTop > 0 ? el.scrollTop + innerHeight - top - high : 0);
  return true;
}
/** Runs inside the page. Brings the height `y` of the page to the upper end of what scrolls. Answers with
 * the height that is there now, where the page ends, and where on the screen that is. */
function jump(y: number): { at: number; height: number; top: number } {
  const box = (window as unknown as Record<symbol, { el: HTMLElement; top: number; high: number } | undefined>)[Symbol.for('lookback box')];
  if (!box) { scrollTo({ top: y, left: 0, behavior: 'instant' }); return { at: Math.round(scrollY), height: document.documentElement.scrollHeight, top: 0 }; }
  const before = innerHeight - box.high;
  box.el.scrollTo({ top: Math.max(0, y - before), left: 0, behavior: 'instant' });
  return { at: Math.round(box.el.scrollTop) + before, height: before + box.el.scrollHeight, top: box.top };
}
/** Runs inside the page. A header that stays on the screen would be in every picture. It was in the first
 * one, where people know it from. A backdrop behind everything stays, because it belongs to every screen. */
function unpin(): void {
  const { moved } = (window as unknown as Record<symbol, { moved: [HTMLElement, string | null][] }>)[Symbol.for('lookback pins')]!;
  for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
    const { position, visibility } = getComputedStyle(el);
    if (position !== 'fixed' && position !== 'sticky' || visibility === 'hidden') continue;
    const r = el.getBoundingClientRect(), shown = Math.max(0, Math.min(innerWidth, r.right) - Math.max(0, r.left)) * Math.max(0, Math.min(innerHeight, r.bottom) - Math.max(0, r.top));
    if (shown > innerWidth * innerHeight * .5) continue;
    if (!moved.some(([m]) => m === el)) moved.push([el, el.getAttribute('style')]);
    el.style.setProperty('transition', 'none', 'important');
    if (position === 'fixed') el.style.setProperty('visibility', 'hidden', 'important');
    else { el.style.setProperty('position', 'relative', 'important'); el.style.setProperty('inset', 'auto', 'important'); }
  }
}
/** Runs inside the page. */
function ready(): Promise<boolean> {
  const near = [...document.images].filter(i => { const r = i.getBoundingClientRect(); return i.currentSrc && r.bottom > 0 && r.top < innerHeight; });
  return Promise.race([Promise.all(near.map(i => i.decode().catch(() => {}))), new Promise(done => { const wait = (window as unknown as Record<symbol, () => Promise<unknown>>)[Symbol.for('lookback')]!; void (async () => { for (let i = 0; i < 60; i++) await wait(); done(null); })(); })]).then(() => true);
}
/** Runs inside the page. Puts everything back. */
function unsettle(): void {
  const pins = (window as unknown as Record<symbol, { style: Element; moved: [HTMLElement, string | null][] } | undefined>)[Symbol.for('lookback pins')];
  for (const [el, style] of pins?.moved ?? []) if (style === null) el.removeAttribute('style'); else el.setAttribute('style', style);
  scrollTo({ top: 0, left: 0, behavior: 'instant' });
  (window as unknown as Record<symbol, { el: HTMLElement } | undefined>)[Symbol.for('lookback box')]?.el.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  pins?.style.remove();
}

/** Asks a page again when it was just leaving for another one. */
async function calm<T>(page: BrowserPage, ask: () => Promise<T>): Promise<T> {
  for (let turn = 0; ; turn++) {
    try { return await ask(); }
    catch (e) {
      if (turn === 4 || !/context was destroyed|because of a navigation|frame was detached/i.test(String(e))) throw e;
      await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    }
  }
}

/** Does what a person would do to reach a screen that has no address: click on one thing after the
 * other, and write in fields, as in "Your name: Ana". Answers with the name of what could not be found,
 * or with nothing. */
async function walk(page: BrowserPage, steps: string[], typing: (value: string) => void): Promise<string | null> {
  for (let i = 0; i < steps.length;) {
    // Something that was closed once, such as a welcome, may be missing. What comes after it counts.
    let spot: { x: number; y: number } | null = null, next = i, wrote = false;
    for (; next < steps.length && !spot && !wrote; next++) {
      const step = steps[next]!, { field, value } = entry(step), find = (exact: boolean) => calm(page, () => page.evaluate(spotOf, [step, exact] as [string, boolean]));
      // A button may have a colon in its name, or be called "Enter". Then it is that button.
      if (field !== null || PRESS.test(step)) spot = await find(true);
      if (field !== null && !spot) { typing(value); wrote = await write(page, field, value); if (!wrote) spot = await find(false); if (!wrote && !spot) return step; }
      else if (!spot && PRESS.test(step)) { await page.keyboard.press('Enter'); wrote = true; }
      else spot ??= await find(false);
    }
    if (!spot && !wrote) return steps[i]!;
    if (spot) await page.mouse.click(spot.x, spot.y);
    await calm(page, () => page.clock.runFor(1_500));
    await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => {});
    i = next;
  }
  // Boxes are counted from the top of the page, so pictures start there too.
  await calm(page, () => page.evaluate(() => {
    scrollTo({ top: 0, left: 0, behavior: 'instant' });
    for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0 && el.clientHeight > innerHeight / 2) el.scrollTo({ top: 0, behavior: 'instant' });
  }));
  return null;
}

const PRESS = /^enter$/i;
/** "Your name: Ana" is something to write. Everything else is something to click on. */
export const entry = (step: string): { field: string; value: string } | { field: null; value: null } => { const [, field, value] = /^(.+?)\s*:\s+(.*)$/s.exec(step) ?? []; return field === undefined ? { field: null, value: null } : { field, value: value! }; };
/** The way to a screen, as somebody else would have to go. */
export const told = (steps: string[], say = (s: string) => s) => steps.map(s => { const { field, value } = entry(s); return field !== null ? `write “${say(value)}” in “${say(field)}”` : PRESS.test(s) ? 'press Enter' : `click “${say(s)}”`; }).join(', then ');

/** Writes in the field with this name, or chooses there. Answers whether there is one. */
async function write(page: BrowserPage, name: string, value: string): Promise<boolean> {
  const found = (await calm(page, () => page.evaluateHandle(fieldOf, name))).asElement();
  if (!found) return false;
  try {
    const kind = await found.evaluate(el => el.localName === 'select' ? 'list' : el.localName === 'input' && /^(checkbox|radio)$/.test((el as HTMLInputElement).type) ? 'tick' : 'text');
    if (kind === 'list') await found.selectOption({ label: value }, { timeout: 3_000 }).catch(() => found.selectOption(value, { timeout: 3_000 }));
    else if (kind === 'tick') await found.setChecked(!/^(no|off|false|0)$/i.test(value), { timeout: 3_000 });
    else await found.fill(value, { timeout: 3_000 });
    return true;
  } catch { return false; } finally { await found.dispose().catch(() => {}); }
}

/** Runs inside the page. The field that people would call like this. */
function fieldOf(name: string): HTMLElement | null {
  const plain = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), wanted = plain(name);
  let best: HTMLElement | null = null, score = 0;
  for (const el of document.querySelectorAll<HTMLElement>('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]),textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=searchbox]')) {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.matches(':disabled,[readonly]')) continue;
    const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.innerText).join(' ');
    const names = [el.getAttribute('aria-label'), by, ...[...(el as HTMLInputElement).labels ?? []].map(l => l.innerText), el.getAttribute('placeholder'), el.getAttribute('title'), el.getAttribute('name'), el.id].map(plain).filter(Boolean);
    // "Name" may be written "Name *", or "Your name".
    for (const n of names) { const s = n === wanted ? 2 : ` ${n} `.includes(` ${wanted} `) ? 1 + wanted.length / n.length / 2 : 0; if (s > score) { score = s; best = el; } }
  }
  return best;
}

/** Runs inside the page. Where to click for something with this name, or one that is almost the same. */
function spotOf([name, exact]: [string, boolean]): { x: number; y: number } | null {
  // Some buttons are only a sign, such as × or ☰.
  const plain = (s: unknown) => { const text = String(s ?? '').toLowerCase().trim(); return text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || text; }, wanted = plain(name);
  // "Start demo" is "Start the demo". But "Delete it" is not "Create it", so what to do comes first.
  const like = (a: string, b: string) => { const x = a.split(' '), y = b.split(' '); return x[0] === y[0] ? 2 * x.filter(w => y.includes(w)).length / (x.length + y.length) : 0; };
  let best: Element | null = null, score = exact ? 2 : .6;
  for (const el of document.querySelectorAll<HTMLElement>('button,a,summary,label,input,select,[role],[onclick],[tabindex],li,div,span,img')) {
    const handy = el.matches('button,a,summary,label,input,select,[role=button],[role=tab],[role=menuitem],[role=link],[onclick]');
    if (!handy && getComputedStyle(el).cursor !== 'pointer') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const names = [el.getAttribute('aria-label'), el.innerText, el.matches('input[type=button],input[type=submit],input[type=reset]') ? (el as HTMLInputElement).value : '', el.getAttribute('title'), el.getAttribute('alt')].map(plain).filter(Boolean);
    // Between equals the innermost one wins, because it comes last.
    for (const n of names) { const s = n === wanted ? 2 : like(n, wanted); if (s >= score) { score = s; best = el; } }
  }
  if (!best) return null;
  best.scrollIntoView({ block: 'center', behavior: 'instant' });
  const r = best.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Runs inside the page. */
function waysOut(): Ways {
  const out = new Map<string, string>(), clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    // Links in a menu that is still closed count too: people open it.
    if (a.origin !== location.origin || !/^https?:$/.test(a.protocol) || a.hasAttribute('download')) continue;
    // Some apps keep the address of a screen behind a hash. Any other hash is a place on the same page.
    const url = /^#!?\//.test(a.hash) ? a.href : a.href.replace(/#.*$/, ''), name = clean(a.getAttribute('aria-label')) || clean(a.innerText) || clean(a.textContent) || clean(a.querySelector('img')?.alt) || clean(a.title);
    if (!out.get(url)) out.set(url, name.slice(0, 120));
  }
  return { at: location.href, title: clean(document.title).slice(0, 200), out: [...out].slice(0, 200).map(([url, name]) => ({ url, name })) };
}

/** Runs inside the page. Lists what people can see on it, or only what begins between two heights and was
 * not in the list yet. */
function look(between: [from: number, to: number] | null): Omit<Page, 'fold' | 'tall' | 'errors' | 'missing' | 'blocked' | 'problems' | 'weight' | 'text' | 'style' | 'card'> {
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  /** Kept for what else has to be asked about the same things. */
  const own = window as unknown as Record<symbol, unknown>, kept = (between ? own[Symbol.for('lookback seen')] : []) as [HTMLElement, Kind, string][], tops = (between ? own[Symbol.for('lookback tops')] : []) as number[], before = new Set(kept.map(k => k[0]));
  if (!between) for (const [name, value] of [['lookback seen', kept], ['lookback tops', tops]] as const) Object.defineProperty(window, Symbol.for(name), { value, configurable: true });
  const items: Item[] = [], down = between ? (own[Symbol.for('lookback down')] as () => number)() : scrollY, solid = (c: string) => c !== 'transparent' && !/, 0\)$/.test(c);
  const all = 'button,[role=button],input,select,textarea,h1,h2,h3,[role=heading],a[href],img,svg[role=img],canvas,video,p,li,blockquote,figcaption';
  for (const el of document.querySelectorAll<HTMLElement>(all)) {
    const r = el.getBoundingClientRect(), css = getComputedStyle(el);
    if (between && (r.bottom + down < between[0] || r.top + down >= between[1])) continue;
    if (r.width < 4 || r.height < 4 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (r.right <= 0 || r.bottom + down <= 0 || r.left >= innerWidth || before.has(el)) continue;
    const tag = el.tagName.toLowerCase(), type = (el as HTMLInputElement).type;
    if (type === 'hidden') continue;
    const press = tag === 'button' || el.getAttribute('role') === 'button' || (tag === 'input' && /^(submit|button|reset|image)$/.test(type));
    const framed = solid(css.backgroundColor) || parseFloat(css.borderTopWidth) > 0;
    let kind: Kind;
    if (press || (tag === 'a' && framed && parseFloat(css.paddingLeft) >= 6 && r.height < 90)) kind = 'button';
    else if (/^(input|select|textarea)$/.test(tag)) kind = 'field';
    else if (/^h[1-3]$/.test(tag) || el.getAttribute('role') === 'heading') kind = 'heading';
    else if (tag === 'a') kind = 'link';
    else if (/^(img|svg|canvas|video)$/.test(tag)) { if (r.width < 24 || r.height < 24) continue; kind = 'picture'; }
    else { if (el.closest('button,a,label') || el.querySelector('p,li,h1,h2,h3,button')) continue;
      // A line that is nothing but a link is already listed as that link.
      if ([...el.querySelectorAll('a')].some(a => clean(a.innerText) === clean(el.innerText))) continue;
      kind = 'text'; }
    if (kind === 'link' && el.querySelector('h1,h2,h3')) continue;
    // A label may hold its own field, and what is chosen there is not part of the name.
    const tagged = 'labels' in el ? (el as HTMLInputElement).labels?.[0] : null;
    const label = clean(tagged?.contains(el) ? [...tagged.childNodes].filter(n => !n.contains(el)).map(n => n.textContent).join(' ') : tagged?.innerText);
    const name = clean(el.getAttribute('aria-label')) || label || (press && tag === 'input' ? clean((el as HTMLInputElement).value) : '')
      || clean(el.getAttribute('alt')) || clean(el.innerText) || clean(el.getAttribute('placeholder')) || clean(el.getAttribute('title'));
    if (!name && kind !== 'picture' && kind !== 'button' && kind !== 'field') continue;
    let covered = false;
    if ((kind === 'button' || kind === 'field') && r.top >= 0 && r.bottom <= innerHeight) {
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      covered = !!top && !el.contains(top) && !top.contains(el) && !(top.closest('label')?.contains(el));
    }
    // Paragraphs and titles are as wide as their column: measure the words instead.
    let area = r;
    if (kind === 'text' || kind === 'heading') { const words = document.createRange(); words.selectNodeContents(el); const w = words.getBoundingClientRect(); if (w.width > 0 && w.height > 0) area = w; }
    // A name for those who listen to the page may be another one than the words on it.
    const seen = kind === 'picture' ? name : press && tag === 'input' ? clean((el as HTMLInputElement).value) : kind === 'field' ? label || clean(el.getAttribute('placeholder')) : clean(el.innerText);
    const href = tag === 'a' ? (el as HTMLAnchorElement).getAttribute('href') ?? '' : '';
    const top = Math.round(area.top + down);
    if (between && (top < between[0] || top >= between[1])) continue;
    kept.push([el, kind, name]); tops.push(top);
    items.push({ kind, name: name.slice(0, 300), box: [Math.round(area.left), top, Math.round(area.width), Math.round(area.height)],
      size: parseFloat(css.fontSize), color: css.color, back: solid(css.backgroundColor) ? css.backgroundColor : '', key: el.id || href, covered, ...(tag === 'img' && (el as HTMLImageElement).currentSrc.startsWith(`${location.origin}/`) && { src: new URL((el as HTMLImageElement).currentSrc).pathname, ...(((el as HTMLImageElement).srcset || el.parentElement?.localName === 'picture') && { sets: true }) }), ...(seen !== name && { shown: seen.slice(0, 300) }) });
    if (kept.length >= 600) break;
  }
  const body = getComputedStyle(document.body), root = getComputedStyle(document.documentElement);
  return { items, lang: document.documentElement.lang, back: solid(body.backgroundColor) ? body.backgroundColor : solid(root.backgroundColor) ? root.backgroundColor : 'rgb(255, 255, 255)',
    font: body.fontFamily.split(',')[0]!.replace(/["']/g, '').toLowerCase(),
    // What the picture shows. A page that sticks out is wider than that, and one for computers is shrunk.
    width: Math.round(visualViewport?.width ?? innerWidth), height: document.documentElement.scrollHeight };
}
