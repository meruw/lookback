// Takes the picture of one version, and the list of things a person could see on it.
import { chromium, type Browser, type LaunchOptions, type Page as BrowserPage } from 'playwright-core';
import type { Answers } from './answers.ts';
import { checkup, listen, ownErrors, type Facts } from './checkup.ts';
import type { Box, Item, Kind, Page } from './diff.ts';

/** The two screens people use. Phones have finer screens, so their pictures have more pixels. */
export const SCREENS = { computer: { width: 1280, height: 800, scale: 1 }, phone: { width: 390, height: 844, scale: 2 } };
export type Screen = keyof typeof SCREENS;
const TURNS = 6;
export type Capture = { png: Buffer; page: Page };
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

  /** The picture with a red ring around a place. `width` is how wide the page is, in its own points. */
  async circle(png: Buffer, box: Box | null, width: number, type: 'image/png' | 'image/webp'): Promise<Buffer> {
    const page = await this.#browser.newPage();
    try {
      return Buffer.from(await page.evaluate(async ({ data, box, width, type }) => {
        const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), canvas = new OffscreenCanvas(picture.width, picture.height), pen = canvas.getContext('2d')!, k = picture.width / width;
        pen.drawImage(picture, 0, 0);
        if (box) {
          const [x, y, w, h] = box.map(n => n * k) as [number, number, number, number], p = 9 * k;
          pen.beginPath(); pen.roundRect(Math.max(3 * k, x - p), Math.max(3 * k, y - p), Math.min(w + 2 * p, picture.width - 6 * k), Math.min(h + 2 * p, picture.height - 6 * k), Math.min(h / 2 + p, 26 * k));
          for (const [color, line] of [['#fff', 9], ['#e0301a', 5]] as const) { pen.strokeStyle = color; pen.lineWidth = line * k; pen.stroke(); }
        }
        const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality: .9 })).arrayBuffer());
        let text = '';
        for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return btoa(text);
      }, { data: png.toString('base64'), box, width, type }), 'base64');
    } finally { await page.close(); }
  }

  /** The same picture as WebP, several times smaller. The browser already knows how. */
  shrink(png: Buffer): Promise<Buffer> { return this.circle(png, null, 1, 'image/webp'); }

  async shoot(url: string, date: string, screen: Screen = 'computer', steps: string[] = []): Promise<Capture> {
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
        const reads = /^(GET|HEAD)$/.test(request.method()), fine = reads && host === home || (request.method() === 'GET' && ['stylesheet', 'font', 'script', 'image', 'media'].includes(type) && !TRACKERS.test(host));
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
      const page = await context.newPage();
      page.on('pageerror', e => { facts.errors.push(e.message || String(e)); });
      page.on('response', r => { const type = r.request().resourceType(); if (/^(image|stylesheet|script|font)$/.test(type) && (r.status() === 404 || r.status() === 410)) facts.missing.set(r.url(), type); });
      page.on('requestfinished', r => { if (r.resourceType() === 'image' && /^http/.test(r.url())) r.sizes().then(s => { facts.sizes.set(r.url(), s.responseBodySize); }, () => {}); });
      page.on('response', r => { if (r.status() >= 400 && /^(fetch|xhr)$/.test(r.request().resourceType()) && !answers?.find(r.request().method(), r.url(), r.request().postData() ?? '', origin)) missing++; });
      page.on('dialog', dialog => { dialog.dismiss().catch(() => {}); });
      const answer = await page.goto(url, { waitUntil: 'load', timeout: 20_000 });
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
      const seen = await calm(page, () => page.evaluate(look)), shrunk = width / seen.width, errors = ownErrors(facts, origin).length, unanswered = missing;
      // Without its data, an app may complain about things that are fine.
      if (unanswered) facts.errors = [];
      const problems = await calm(page, () => checkup(page, png, facts, seen.width));
      // Phones draw a page that was not made for them on a wider sheet, and shrink it to fit.
      if (shrunk !== 1) {
        for (const i of [...seen.items, ...problems]) if (i.box) i.box = i.box.map(n => Math.round(n * shrunk)) as typeof i.box;
        seen.width = width; seen.height = Math.round(seen.height * shrunk);
      }
      return { png, page: { ...seen, fold: height, errors, missing: unanswered, problems, ...(blocked && { blocked }) } };
    } finally { await context.close(); }
  }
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
function look(): Omit<Page, 'fold' | 'errors' | 'missing' | 'blocked' | 'problems'> {
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  /** Kept for what else has to be asked about the same things. */
  const kept: [HTMLElement, Kind, string][] = [];
  Object.defineProperty(window, Symbol.for('lookback seen'), { value: kept, configurable: true });
  const items: Item[] = [], solid = (c: string) => c !== 'transparent' && !/, 0\)$/.test(c);
  const all = 'button,[role=button],input,select,textarea,h1,h2,h3,[role=heading],a[href],img,svg[role=img],canvas,video,p,li,blockquote,figcaption';
  for (const el of document.querySelectorAll<HTMLElement>(all)) {
    const r = el.getBoundingClientRect(), css = getComputedStyle(el);
    if (r.width < 4 || r.height < 4 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (r.right <= 0 || r.bottom + scrollY <= 0 || r.left >= innerWidth) continue;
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
    kept.push([el, kind, name]);
    items.push({ kind, name: name.slice(0, 300), box: [Math.round(area.left), Math.round(area.top + scrollY), Math.round(area.width), Math.round(area.height)],
      size: parseFloat(css.fontSize), color: css.color, back: solid(css.backgroundColor) ? css.backgroundColor : '', key: el.id || href, covered });
    if (items.length >= 600) break;
  }
  const body = getComputedStyle(document.body), root = getComputedStyle(document.documentElement);
  return { items, back: solid(body.backgroundColor) ? body.backgroundColor : solid(root.backgroundColor) ? root.backgroundColor : 'rgb(255, 255, 255)',
    font: body.fontFamily.split(',')[0]!.replace(/["']/g, '').toLowerCase(),
    // What the picture shows. A page that sticks out is wider than that, and one for computers is shrunk.
    width: Math.round(visualViewport?.width ?? innerWidth), height: document.documentElement.scrollHeight };
}
