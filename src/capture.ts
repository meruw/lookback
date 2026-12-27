// Takes the picture of one version, and the list of things a person could see on it.
import { createHash } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import {
  chromium,
  type Browser,
  type BrowserContext,
  type LaunchOptions,
  type Page as BrowserPage,
  type Response
} from 'playwright-core';
import type { Answers } from './answers.ts';
import { readCard } from './card.ts';
import { checkup, listen, ownErrors, type Problem } from './checkup.ts';
import type { Box, Page } from './diff.ts';
import { Gate, isHere } from './gate.ts';
import { look, waysOut, type Ways } from './look.ts';
import { press } from './press.ts';
import { SCREENS, type Guise, type Screen } from './screens.ts';
import { calm, further, LITTLE, scrolls, Traffic, type Further } from './scroll.ts';
import { readStyle } from './style.ts';
import { walk } from './walk.ts';
import { follow } from './web.ts';
import { weigh } from './weight.ts';

const TURNS = 6;

/** Letters of a page that are kept for finding words. */
const WORDS = 40_000;

/** What people see when they open the page, and what comes below it when they scroll. */
export type Capture = { png: Buffer; rest: Buffer | null; page: Page; ways: Ways };

/** The version works, but it does not have this page. */
export class NoPage extends Error {}

/** Browsers can also send things past the pages that they show. These switches leave only the front door. */
const SEALED = [
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--disable-quic'
];

/** Uses a browser that is already installed; nothing is downloaded. */
export async function launch(options: LaunchOptions): Promise<Browser> {
  let last: unknown;
  // The browser keeps pages away from the computer. Some Linux machines do not let it, and there it goes without.
  for (const chromiumSandbox of process.platform === 'linux' ? [true, false] : [true])
    for (const channel of ['msedge', 'chrome']) {
      try {
        return await chromium.launch({ ...options, channel, chromiumSandbox });
      } catch (error) {
        last = error;
      }
    }
  throw new Error('Lookback needs Google Chrome or Microsoft Edge to take pictures.', { cause: last });
}

/** A door that leads nowhere. The browser has to go through it, so what this file does not fetch for a page never
 * leaves: not from a worker, not from a call or a game, and not from whatever browsers learn next. */
async function wall(): Promise<{ proxy: { server: string; bypass: string }; close: () => void }> {
  // It answers at once with nothing. An address where nobody listens would keep the browser waiting.
  const server = createServer(s => {
    s.on('error', () => {});
    s.destroy();
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', done);
  });
  server.unref();
  return {
    proxy: { server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, bypass: '<-loopback>' },
    close: () => {
      server.close();
    }
  };
}

/** How to look at a page, when it is not the usual way. */
export type Wish = {
  screen?: Screen;
  /** What to click on to get there. */
  steps?: string[];
  /** Whether to go on below the first screen. */
  deep?: boolean;
  /** It is a website as visitors have it, which may read from other places than its own. */
  live?: boolean;
  as?: Guise;
};

export class Camera {
  readonly #browser: Browser;
  readonly #language: string | undefined;
  readonly #wall: Awaited<ReturnType<typeof wall>>;
  /** What the server of the app would say, when the person showed it. */
  answers: Answers | null = null;
  private constructor(browser: Browser, closed: Awaited<ReturnType<typeof wall>>, language?: string) {
    this.#browser = browser;
    this.#wall = closed;
    this.#language = language;
  }

  /** Apps that speak several languages are asked for `language`, or for the one of this computer. */
  static async open(language?: string): Promise<Camera> {
    return new Camera(
      await launch({ args: ['--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio', ...SEALED] }),
      await wall(),
      language
    );
  }

  /** The language that apps are asked for. */
  get language(): string {
    return this.#language ?? Intl.DateTimeFormat().resolvedOptions().locale;
  }
  async close(): Promise<void> {
    this.#wall.close();
    await this.#browser.close();
  }

  /** An empty page of the same browser, to draw on. */
  stage(): Promise<BrowserPage> {
    return this.#browser.newPage({ viewport: { width: 1000, height: 660 }, deviceScaleFactor: 1 });
  }

  /** One screen of a page with red rings around places. Without places, or when they are on the first
   * screen, it is that one. Otherwise it is the part of the page where the first place is. `width` is how
   * wide the page is, in its own points. `aim` is the place to look at, when it is not the first ring. */
  async circle(
    { png, rest }: Pick<Capture, 'png' | 'rest'>,
    rings: Box[],
    width: number,
    type: 'image/png' | 'image/webp',
    aim: Box | null = rings[0] ?? null
  ): Promise<Buffer> {
    const page = await this.#browser.newPage();
    try {
      const pictures = [png, ...(rest && aim ? [rest] : [])].map(p => p.toString('base64'));
      return Buffer.from(
        await page.evaluate(
          async ({ pictures, rings, aim, width, type }) => {
            const [first, below] = await Promise.all(
                pictures.map(async data =>
                  createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
                )
              ),
              k = first!.width / width,
              high = first!.height / k;
            const top =
                aim && below && aim[1] + aim[3] > high
                  ? Math.round(Math.max(0, Math.min(aim[1] + aim[3] / 2 - high / 2, below.height / k)))
                  : 0,
              canvas = new OffscreenCanvas(first!.width, first!.height),
              pen = canvas.getContext('2d')!;
            pen.drawImage(first!, 0, -top * k);
            if (below) pen.drawImage(below, 0, (high - top) * k);
            for (const box of rings) {
              const [x, y, w, h] = [box[0], box[1] - top, box[2], box[3]].map(n => n * k) as [
                  number,
                  number,
                  number,
                  number
                ],
                p = 9 * k;
              if (y + h < 0 || y > canvas.height) continue;
              pen.beginPath();
              pen.roundRect(
                Math.max(3 * k, x - p),
                Math.max(3 * k, y - p),
                Math.min(w + 2 * p, canvas.width - 6 * k),
                Math.min(h + 2 * p, canvas.height - 6 * k),
                Math.min(h / 2 + p, 26 * k)
              );
              for (const [color, line] of [
                ['#fff', 9],
                ['#e0301a', 5]
              ] as const) {
                pen.strokeStyle = color;
                pen.lineWidth = line * k;
                pen.stroke();
              }
            }
            const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.9 })).arrayBuffer());
            let text = '';
            for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
            return btoa(text);
          },
          { pictures, rings, aim, width, type }
        ),
        'base64'
      );
    } finally {
      await page.close();
    }
  }

  /** The same picture as WebP, several times smaller. The browser already knows how. */
  shrink(png: Buffer): Promise<Buffer> {
    return this.circle({ png, rest: null }, [], 1, 'image/webp');
  }

  /** The picture of a page as it was on a day, and what people can see on it. */
  async shoot(url: string, date: string, wish: Wish = {}): Promise<Capture> {
    const { screen = 'computer', steps = [], deep = true, live = false, as = {} } = wish;
    // An address may only lead to another one, and what is relative to it means something else there.
    const address =
      live || isHere(new URL(url).host)
        ? url
        : await follow(url).then(
            g => g.url,
            () => url
          );
    const gate = new Gate(address, { answers: this.answers, live, phone: screen === 'phone' });
    const context = await this.#open(screen, live, as);
    try {
      await gate.guard(context);
      await this.#still(context, date, new URL(address).origin);
      const page = await context.newPage();
      const traffic = new Traffic(page);
      gate.watch(page);
      const answer = await visit(page, address);
      const sent = steps.length || live || as.dark || as.language ? null : await answer.text().catch(() => '');
      const blocked = steps.length ? await walk(page, steps, value => gate.hide(value)) : null;
      const png = await settled(page);
      // From here on, pictures arrive that only those get who scroll down.
      const weight = weigh(await gate.loads(), new URL(address).origin);
      const seen = await calm(page, () => page.evaluate(look, null));
      const shrunk = SCREENS[screen].width / seen.width;
      // A page that was not made for phones is drawn smaller there. Then its first screen says enough.
      const below = deep && shrunk === 1 && (await page.evaluate(scrolls, LITTLE));
      // A page that leaves for another one on the way starts again, and then its first screen is enough.
      const more = below
        ? await further(page, traffic, screen, () => picture(page)).catch(() => 'gone' as const)
        : null;
      if (more === 'gone') return await this.shoot(url, date, { ...wish, deep: false });
      if (more) {
        seen.height = Math.max(seen.height, more.tall);
        seen.items = [...more.first.map(i => seen.items[i]!), ...more.items];
      }
      const found = await examine(page, gate, { png, more, width: seen.width, from: SCREENS[screen].height, sent });
      // Last of all, because it may change the page. Those who see it in another way press the same buttons, and on a
      // website that people use nothing is ever pressed.
      if (!live && !as.dark && !as.language && !blocked && gate.here && !found.problems.some(p => p.kind === 'desk')) {
        gate.pressing = true;
        const whole = !gate.partial && !found.missing && !found.errors;
        const sound = whole && !found.problems.some(p => p.kind === 'file' || p.kind === 'error');
        found.problems.push(...(await press(page, () => picture(page), sound)));
      }
      if (shrunk !== 1) fit(seen, found.problems, shrunk, SCREENS[screen].width);
      const { ways, ...rest } = found;
      return {
        png,
        rest: more?.rest ?? null,
        page: {
          ...seen,
          fold: SCREENS[screen].height,
          tall: more?.tall ?? SCREENS[screen].height,
          ...(more && { rest: createHash('sha256').update(more.rest).digest('hex').slice(0, 16) }),
          ...rest,
          weight,
          ...(blocked && { blocked })
        },
        ways
      };
    } finally {
      await context.close();
    }
  }

  /** A visitor who was never there before. */
  #open(screen: Screen, live: boolean, { dark, language = this.#language }: Guise): Promise<BrowserContext> {
    const { width, height, scale } = SCREENS[screen];
    return this.#browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      isMobile: screen === 'phone',
      hasTouch: screen === 'phone',
      reducedMotion: 'reduce',
      colorScheme: dark ? 'dark' : 'light',
      serviceWorkers: 'block',
      acceptDownloads: false,
      ...(!live && { proxy: this.#wall.proxy }),
      ...(language && { locale: language })
    });
  }

  /** The page believes it is the day of its commit, and chance always rolls the same dice, so two pictures of the
   * same version come out the same. */
  async #still(context: BrowserContext, date: string, origin: string): Promise<void> {
    // Always at noon: some apps look different at night, and that is not a change someone made.
    // With recorded data it is the moment of the recording, so that the data is not from the future.
    const time = new Date(this.answers?.date ?? date);
    if (!this.answers) time.setHours(12, 0, 0, 0);
    await this.answers?.prepare(context, origin);
    // The real clock of the screen, kept before the page gets its own.
    await context.addInitScript(() => {
      const next = requestAnimationFrame.bind(window);
      Object.defineProperty(window, Symbol.for('lookback'), {
        value: () => new Promise(done => next(() => next(done)))
      });
    });
    // Stopped from the very first moment, so a busy computer cannot change what the page does.
    // Without clock.install, which would let a few real milliseconds in before the pause.
    await context.clock.pauseAt(time);
    await context.addInitScript(() => {
      let seed = 0x2f6e2b1;
      Math.random = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    });
    await context.addInitScript(listen);
  }
}

/** Opens the page and lets it start. */
async function visit(page: BrowserPage, url: string): Promise<Response> {
  const answer = await page.goto(url, { waitUntil: 'load', timeout: 20_000 }).catch((e: unknown) => {
    if (/Timeout .* exceeded/.test(String(e))) throw new Error('It took too long to open.', { cause: e });
    throw e;
  });
  if (answer?.status() === 404) throw new NoPage('This page is not in this version.');
  if (!answer?.ok()) throw new Error(`This version has no page here (${answer?.status() ?? 'no answer'}).`);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  // Let the page start, then finish what it asked for, then show it.
  await page.clock.runFor(1_500);
  await page.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => {});
  return answer;
}

async function picture(page: BrowserPage): Promise<Buffer> {
  await calm(page, () =>
    page.evaluate(() =>
      (window as unknown as Record<symbol, () => Promise<unknown>>)[Symbol.for('lookback')]!().then(() => true)
    )
  );
  return page.screenshot({ animations: 'disabled', caret: 'hide', timeout: 20_000 });
}

/** Entrances end at their own pace: wait until the picture stays the same. Pages that never stop moving always get
 * the same number of turns, so their picture is still repeatable. */
async function settled(page: BrowserPage): Promise<Buffer> {
  let png: Buffer = Buffer.alloc(0);
  for (let turn = 1; turn <= TURNS; turn++) {
    await page.clock.runFor(1_500);
    let next = await picture(page);
    if (next.equals(png) || turn === TURNS) next = await sure(page, next);
    const still = next.equals(png);
    png = next;
    if (still) break;
    await wait(250);
  }
  return png;
}
/** Looks twice before believing that a page is still. It costs little, and a busy computer has more ways to go wrong
 * than anyone can list. */
async function sure(page: BrowserPage, png: Buffer): Promise<Buffer> {
  for (let look = 0; look < 8; look++) {
    await wait(120);
    const again = await picture(page);
    if (again.equals(png)) return png;
    png = again;
  }
  return picture(page);
}
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

/** What is wrong on the page, what it says, what it is dressed in and where it leads. */
async function examine(
  page: BrowserPage,
  gate: Gate,
  {
    png,
    more,
    width,
    from,
    sent
  }: { png: Buffer; more: Further | null; width: number; from: number; sent: string | null }
) {
  const { facts, missing } = gate;
  // Without its data, an app may complain about things that are fine.
  if (missing) facts.errors = [];
  const errors = ownErrors(facts, gate.origin).length;
  const ways = await calm(page, () => page.evaluate(waysOut));
  const text = await calm(page, () =>
    page.evaluate(most => (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, most), WORDS)
  );
  const below = more && { png: more.rest, letters: more.letters, from };
  const problems = await calm(page, () => checkup(page, png, facts, width, below));
  const style = await calm(page, () => page.evaluate(readStyle));
  const card = sent === null ? null : await page.evaluate(readCard, sent).catch(() => null);
  const reads = gate.reads(ways);
  return { errors, missing, problems, text, style, ways, ...(card && { card }), ...(reads && { reads }) };
}

/** Phones draw a page that was not made for them on a wider sheet, and shrink it to fit. */
function fit(seen: Pick<Page, 'items' | 'width' | 'height'>, problems: Problem[], by: number, width: number): void {
  for (const i of [...seen.items, ...problems]) if (i.box) i.box = i.box.map(n => Math.round(n * by)) as Box;
  seen.width = width;
  seen.height = Math.round(seen.height * by);
}
