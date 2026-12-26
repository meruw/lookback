// Takes the picture of one version, and the list of things a person could see on it.
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { chromium, type Browser, type LaunchOptions, type Page as BrowserPage, type Request } from 'playwright-core';
import type { Answers } from './answers.ts';
import { checkup, listen, ownErrors, readLetters, type Facts, type Letter } from './checkup.ts';
import type { Box, Item, Kind, Page } from './diff.ts';
import { join } from './pictures.ts';
import { weigh } from './weight.ts';

/** The two screens people use. Phones have finer screens, so their pictures have more pixels. */
export const SCREENS = { computer: { width: 1280, height: 800, scale: 1 }, phone: { width: 390, height: 844, scale: 2 } };
export type Screen = keyof typeof SCREENS;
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
  async shoot(url: string, date: string, screen: Screen = 'computer', steps: string[] = [], deep = true, live = false): Promise<Capture> {
    const { host: home, origin } = new URL(url), answers = this.answers, { width, height, scale } = SCREENS[screen], phone = screen === 'phone';
    const context = await this.#browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', colorScheme: 'light', serviceWorkers: 'block', acceptDownloads: false, ...(this.#language && { locale: this.#language }) });
    const facts: Facts = { missing: new Map(), sizes: new Map(), errors: [], phone, blocked: false };
    let missing = 0;
    try {
      // Old versions may load fonts and libraries, but never send anything anywhere, home included.
      await context.route('**/*', route => {
        const request = route.request(), host = new URL(request.url()).host, type = request.resourceType(), data = type === 'fetch' || type === 'xhr';
        const said = data && !TRACKERS.test(host) ? answers?.find(request.method(), request.url(), request.postData() ?? '', origin) : null;
        if (said) return route.fulfill({ status: said.status, contentType: said.type, body: Buffer.from(said.base64, 'base64'), headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' } });
        // Clicking through an app must never change anything, neither on a server nor in a database.
        const reads = /^(GET|HEAD)$/.test(request.method()), fine = reads && (host === home || live && data && !TRACKERS.test(host)) || (request.method() === 'GET' && ['stylesheet', 'font', 'script', 'image', 'media'].includes(type) && !TRACKERS.test(host));
        if (!fine && data && !TRACKERS.test(host)) missing++;
        if (!fine && type === 'script') facts.blocked = true;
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
      page.on('dialog', dialog => { dialog.dismiss().catch(() => {}); });
      const answer = await page.goto(url, { waitUntil: 'load', timeout: 20_000 }).catch((e: unknown) => { throw /Timeout .* exceeded/.test(String(e)) ? new Error('It took too long to open.', { cause: e }) : e; });
      if (answer?.status() === 404) throw new NoPage('This page is not in this version.');
      if (!answer?.ok()) throw new Error(`This version has no page here (${answer?.status() ?? 'no answer'}).`);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      // Let the page start, then finish what it asked for, then show it.
      await page.clock.runFor(1_500);
      await page.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => {});
      const blocked = steps.length ? await walk(page, steps) : null;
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
      if (deep && shrunk === 1 && seen.height > height + LITTLE && await page.evaluate(scrolls)) {
        // A page that leaves for another one on the way starts again, and then its first screen is enough.
        const more = await further(page, traffic, screen, picture).catch(() => 'gone' as const);
        if (more === 'gone') { await context.close(); return await this.shoot(url, date, screen, steps, false, live); }
        if (more) {
          rest = more.rest; tall = more.tall; seen.height = Math.max(seen.height, more.tall);
          seen.items = [...seen.items.filter(i => i.box[1] < height), ...more.items]; letters.push(...more.letters);
        }
      }
      const errors = ownErrors(facts, origin).length, unanswered = missing;
      // Without its data, an app may complain about things that are fine.
      if (unanswered) facts.errors = [];
      const ways = await calm(page, () => page.evaluate(waysOut)), text = await calm(page, () => page.evaluate(most => (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, most), WORDS));
      const problems = await calm(page, () => checkup(page, png, facts, seen.width, rest && { png: rest, letters, from: height }));
      // Phones draw a page that was not made for them on a wider sheet, and shrink it to fit.
      if (shrunk !== 1) {
        for (const i of [...seen.items, ...problems]) if (i.box) i.box = i.box.map(n => Math.round(n * shrunk)) as typeof i.box;
        seen.width = width; seen.height = Math.round(seen.height * shrunk);
      }
      return { png, rest, page: { ...seen, fold: height, tall, ...(rest && { rest: createHash('sha256').update(rest).digest('hex').slice(0, 16) }), errors, missing: unanswered, problems, weight, text, ...(blocked && { blocked }) }, ways };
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

type Further = { rest: Buffer; tall: number; items: Item[]; letters: Letter[] };
/** Scrolls down as people do, one screen after the other, and takes a picture at every stop. Pages show
 * many things only when somebody gets there, so one tall picture taken from above would miss them. */
async function further(page: BrowserPage, traffic: Traffic, screen: Screen, picture: () => Promise<Buffer>): Promise<Further | null> {
  const { width, height, scale } = SCREENS[screen], most = Math.min(DEEP * height, Math.floor(16_000 / scale)), frame = () => page.evaluate(() => (window as unknown as Record<symbol, () => Promise<unknown>>)[Symbol.for('lookback')]!().then(() => true));
  try {
    // Once quickly, because what loads on the way may still push other things down.
    await page.evaluate(settle, [width, height] as [number, number]);
    for (let y = 0, end = Infinity; y < Math.min(end, most); y += height) { end = await page.evaluate(jump, y).then(j => j.height - 1); await frame(); await page.clock.runFor(200); }
    await traffic.quiet(4_000);
    const parts: { png: Buffer; from: number; to: number }[] = [], items: Item[] = [], letters: Letter[] = [];
    let y = height, grown = 0;
    for (; y < most;) {
      const { at, height: end } = await page.evaluate(jump, y);
      // The end of the page, or one that does not let itself be moved.
      if (end - y < LITTLE || at > y || at + height <= y) break;
      await frame(); await page.evaluate(unpin); await page.clock.runFor(1_500); await traffic.quiet(2_500); await page.evaluate(ready); await page.clock.runFor(500); await page.evaluate(unpin);
      // As with the first screen: only a picture that stays the same can be repeated.
      let png = await picture();
      for (let turn = 0; turn < 5; turn++) { const again = await picture(); const still = again.equals(png); png = again; if (still) break; await page.clock.runFor(500); }
      const now = await page.evaluate(jump, y), to = Math.min(y + height, now.height, most);
      // It grew at its end while people were looking at it, so this stop is another place now.
      if ((now.at !== at || to > at + height) && grown++ < 6) continue;
      if (to - y < LITTLE || now.at !== at || to > at + height) break;
      parts.push({ png, from: (y - at) * scale, to: (to - at) * scale });
      const more = await page.evaluate(look, [y, to] as [number, number]);
      letters.push(...(await page.evaluate(readLetters)).filter(l => l.box[1] >= y && l.box[1] + l.box[3] <= to)); items.push(...more.items);
      y = to;
    }
    if (!parts.length) { await page.evaluate(regain); return null; }
    // What is farther down than the pictures go is known at least by name.
    const { items: last } = await page.evaluate(look, [y, 1e9] as [number, number]);
    return { rest: await join(parts), tall: y, items: [...items, ...last], letters };
  } finally { await page.evaluate(unsettle).catch(() => {}); }
}

/** Runs inside the page. Keeps the page where it is told to be. */
function settle([width, height]: [number, number]): void {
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
  const first = seen.filter((_, i) => tops[i]! < height);
  seen.splice(0, seen.length, ...first);
}
/** Runs inside the page. The list is again the one from before, because nothing was added to it. */
function regain(): void {
  const own = window as unknown as Record<symbol, unknown>, seen = own[Symbol.for('lookback seen')] as unknown[];
  seen.splice(0, seen.length, ...(own[Symbol.for('lookback pins')] as { all: unknown[] }).all);
}
/** Runs inside the page. Whether people can scroll it, or it was made to end with the screen. */
function scrolls(): boolean {
  const root = getComputedStyle(document.documentElement), body = getComputedStyle(document.body), rule = root.overflowY === 'visible' && root.overflowX === 'visible' ? body : root;
  return !/hidden|clip/.test(rule.overflowY);
}
/** Runs inside the page. */
function jump(y: number): { at: number; height: number } { scrollTo({ top: y, left: 0, behavior: 'instant' }); return { at: Math.round(scrollY), height: document.documentElement.scrollHeight }; }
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
 * other. Answers with the name of what could not be found, or with nothing. */
async function walk(page: BrowserPage, steps: string[]): Promise<string | null> {
  for (let i = 0; i < steps.length;) {
    // Something that was closed once, such as a welcome, may be missing. What comes after it counts.
    let spot: { x: number; y: number } | null = null, next = i;
    for (; next < steps.length && !spot; next++) spot = await calm(page, () => page.evaluate(spotOf, steps[next]!));
    if (!spot) return steps[i]!;
    await page.mouse.click(spot.x, spot.y);
    await calm(page, () => page.clock.runFor(1_500));
    await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => {});
    i = next;
  }
  // Boxes are counted from the top of the page, so pictures start there too.
  await calm(page, () => page.evaluate(() => { scrollTo({ top: 0, left: 0, behavior: 'instant' }); }));
  return null;
}

/** Runs inside the page. Where to click for something with this name, or one that is almost the same. */
function spotOf(name: string): { x: number; y: number } | null {
  // Some buttons are only a sign, such as × or ☰.
  const plain = (s: unknown) => { const text = String(s ?? '').toLowerCase().trim(); return text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || text; }, wanted = plain(name);
  // "Start demo" is "Start the demo". But "Delete it" is not "Create it", so what to do comes first.
  const like = (a: string, b: string) => { const x = a.split(' '), y = b.split(' '); return x[0] === y[0] ? 2 * x.filter(w => y.includes(w)).length / (x.length + y.length) : 0; };
  let best: Element | null = null, score = .6;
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
function look(between: [from: number, to: number] | null): Omit<Page, 'fold' | 'tall' | 'errors' | 'missing' | 'blocked' | 'problems' | 'weight' | 'text'> {
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  /** Kept for what else has to be asked about the same things. */
  const own = window as unknown as Record<symbol, unknown>, kept = (between ? own[Symbol.for('lookback seen')] : []) as [HTMLElement, Kind, string][], tops = (between ? own[Symbol.for('lookback tops')] : []) as number[], before = new Set(kept.map(k => k[0]));
  if (!between) for (const [name, value] of [['lookback seen', kept], ['lookback tops', tops]] as const) Object.defineProperty(window, Symbol.for(name), { value, configurable: true });
  const items: Item[] = [], solid = (c: string) => c !== 'transparent' && !/, 0\)$/.test(c);
  const all = 'button,[role=button],input,select,textarea,h1,h2,h3,[role=heading],a[href],img,svg[role=img],canvas,video,p,li,blockquote,figcaption';
  for (const el of document.querySelectorAll<HTMLElement>(all)) {
    const r = el.getBoundingClientRect(), css = getComputedStyle(el);
    if (between && (r.bottom + scrollY < between[0] || r.top + scrollY >= between[1])) continue;
    if (r.width < 4 || r.height < 4 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (r.right <= 0 || r.bottom + scrollY <= 0 || r.left >= innerWidth || before.has(el)) continue;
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
    const href = tag === 'a' ? (el as HTMLAnchorElement).getAttribute('href') ?? '' : '';
    const top = Math.round(area.top + scrollY);
    if (between && (top < between[0] || top >= between[1])) continue;
    kept.push([el, kind, name]); tops.push(top);
    items.push({ kind, name: name.slice(0, 300), box: [Math.round(area.left), top, Math.round(area.width), Math.round(area.height)],
      size: parseFloat(css.fontSize), color: css.color, back: solid(css.backgroundColor) ? css.backgroundColor : '', key: el.id || href, covered });
    if (kept.length >= 600) break;
  }
  const body = getComputedStyle(document.body), root = getComputedStyle(document.documentElement);
  return { items, back: solid(body.backgroundColor) ? body.backgroundColor : solid(root.backgroundColor) ? root.backgroundColor : 'rgb(255, 255, 255)',
    font: body.fontFamily.split(',')[0]!.replace(/["']/g, '').toLowerCase(),
    // What the picture shows. A page that sticks out is wider than that, and one for computers is shrunk.
    width: Math.round(visualViewport?.width ?? innerWidth), height: document.documentElement.scrollHeight };
}
