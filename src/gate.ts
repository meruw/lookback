// What a page may ask for while its picture is taken, and what it asked for. The browser itself has no way to the web:
// every request ends here, and only what a page needs to look right is fetched. Nothing is ever sent anywhere.
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { BrowserContext, Page as BrowserPage, Request, Route } from 'playwright-core';
import type { Answers } from './answers.ts';
import type { Facts } from './checkup.ts';
import type { Ways } from './look.ts';
import { follow, get, onward, Shelf, type Got } from './web.ts';

export const TRACKERS =
  /(^|\.)(google-analytics|googletagmanager|doubleclick|googlesyndication|googleadservices|adtrafficquality|amazon-adsystem|facebook|hotjar|segment|mixpanel|plausible|clarity|sentry|goatcounter|umami|statcounter|cloudflareinsights)\./;
/** Some websites ask for their icons and letters as if they were data. */
const ICONS = /(^|\.)(fontawesome\.com|typekit\.net|fonts\.(googleapis|gstatic)\.com)$/;
/** Servers of this computer, such as the one that shows old versions. */
const HERE = /^(127\.0\.0\.1|localhost|[^/]*\.localhost)(:\d+)?$/;
export const isHere = (host: string): boolean => HERE.test(host);
/** A page that asks for more files than this is not remembered file by file. */
const MOST = 400;

/** What several versions ask other websites for. */
const shelf = new Shelf();
const hostOf = (url: string) => new URL(url).host;
const isData = (request: Request) => /^(fetch|xhr)$/.test(request.resourceType());

const pack = promisify(gzip);
/** How much of a file goes over the line. Websites send text packed, and this computer does not, so it is
 * packed here to know. */
const bytesOf = async ({ headers, body }: Got): Promise<number> =>
  /text|javascript|json|xml|svg|wasm/.test(headers['content-type'] ?? '') ? (await pack(body)).length : body.length;

type Load = { url: string; type: string; bytes: number };

export class Gate {
  readonly #home: string;
  readonly origin: string;
  readonly #answers: Answers | null;
  /** Whether it is a website as visitors have it, which may read from other places than its own. */
  readonly #live: boolean;
  readonly facts: Facts;
  /** Requests for data that nobody answered. */
  missing = 0;
  /** Buttons are being pressed, so nobody else may hear anything. */
  pressing = false;
  /** Some of the code did not arrive, so nobody knows what the buttons would do. */
  partial = false;
  readonly #loads: Promise<Load>[] = [];
  /** What the page asked its own website for. While none of it changes, the page cannot change either. */
  readonly #reads = new Set<string>();
  /** What was written in fields, as it could look in an address. */
  readonly #typed: string[] = [];

  constructor(url: string, { answers, live, phone }: { answers: Answers | null; live: boolean; phone: boolean }) {
    const { host, origin } = new URL(url);
    this.#home = host;
    this.origin = origin;
    this.#answers = answers;
    this.#live = live;
    this.facts = { missing: new Map(), sizes: new Map(), errors: [], phone, blocked: false };
  }

  /** Whether the page comes from this computer. A copy that is published somewhere is a website like any other. */
  get here(): boolean {
    return isHere(this.#home);
  }
  /** What was loaded so far, and how much of it. */
  loads(): Promise<Load[]> {
    return Promise.all(this.#loads);
  }
  /** Everything on its own website that decides how the page is: what it asked for, and the pages it leads to. */
  reads({ at, out }: Ways): string[] | undefined {
    if (!this.here || this.#reads.size >= MOST) return undefined;
    const { origin } = new URL(at);
    return [...this.#reads, ...out.map(o => new URL(o.url)).flatMap(u => (u.origin === origin ? [u.pathname] : []))];
  }

  /** Nothing that was written in a field may leave with an address. */
  hide(value: string): void {
    const text = value.trim();
    if (text.length > 1) this.#typed.push(text, Buffer.from(text).toString('base64').replace(/=+$/, ''));
  }
  #carries(url: string): boolean {
    let text = url;
    try {
      text = decodeURIComponent(url.replace(/\+/g, ' '));
    } catch {
      /* It is looked at as it is. */
    }
    return this.#typed.some(t => text.includes(t) || url.includes(t));
  }

  /** Has to be called before the page opens. */
  async guard(context: BrowserContext): Promise<void> {
    // A socket could send anything, and nobody would see it. This one opens and never says a word.
    if (!this.#live)
      await context.routeWebSocket(/.*/, socket => {
        if (!TRACKERS.test(hostOf(socket.url()))) this.missing++;
      });
    await context.route('**/*', route => this.#answer(route));
  }

  async #answer(route: Route): Promise<void> {
    const request = route.request();
    const url = request.url();
    const own = hostOf(url) === this.#home;
    const type = request.resourceType();
    // Newsletters and the like send what people write as the address of a script or a picture.
    const leaks = () => this.#carries(url) || (type === 'script' && url.includes('?'));
    if (this.#typed.length && !(own && this.here) && leaks()) return route.abort('failed');
    if (own) this.#reads.add(new URL(url).pathname);
    // Whoever presses buttons may press “Like”. Nobody outside of this computer hears about it.
    if (this.pressing && !own) return route.abort('failed');
    const said = this.#recorded(request);
    if (said)
      return route.fulfill({
        status: said.status,
        contentType: said.type,
        body: Buffer.from(said.base64, 'base64'),
        headers: { 'access-control-allow-origin': this.origin, 'access-control-allow-credentials': 'true' }
      });
    // With recorded data, only those who were there when it was recorded may be asked for anything.
    if (this.#answers && !this.#live && !own && !this.#answers.knows(url)) return route.abort('failed');
    if (!this.#fine(request)) {
      this.#note(request);
      // "No content" keeps the page where it is. An error would show a page of its own instead.
      return type === 'document' ? route.fulfill({ status: 204 }) : route.abort('failed');
    }
    if (this.#live) return route.continue();
    let got: Got;
    try {
      got = await this.#fetch(request);
    } catch {
      return route.abort(type === 'document' ? 'connectionfailed' : 'failed').catch(() => {});
    }
    if (type === 'image') this.facts.sizes.set(url, got.body.length);
    this.#loads.push(bytesOf(got).then(bytes => ({ url, type, bytes })));
    const { status, headers, body } = got;
    // The page may be gone by the time its file is here.
    return route
      .fulfill({ status, headers, body: request.method() === 'HEAD' ? Buffer.alloc(0) : body })
      .catch(() => {});
  }

  /** What the server of the app said when somebody recorded it. */
  #recorded(request: Request) {
    return isData(request) && !TRACKERS.test(hostOf(request.url()))
      ? this.#answers?.find(request.method(), request.url(), request.postData() ?? '', this.origin)
      : null;
  }
  /** Old versions may load fonts and libraries, but never send anything anywhere, home included: clicking through an
   * app must never change anything, neither on a server nor in a database. */
  #fine(request: Request): boolean {
    const host = hostOf(request.url());
    const method = request.method();
    if (/^(GET|HEAD)$/.test(method)) {
      if (host === this.#home) return true;
      if (isData(request) && (this.#live ? !TRACKERS.test(host) : ICONS.test(host))) return true;
    }
    const looks = /^(stylesheet|font|script|image|media)$/.test(request.resourceType());
    return method === 'GET' && looks && !TRACKERS.test(host);
  }
  /** Remembers what a page did not get, because then some things about it are not certain. */
  #note(request: Request): void {
    const host = hostOf(request.url());
    if (isData(request) && !TRACKERS.test(host)) this.missing++;
    if (request.resourceType() !== 'script') return;
    this.facts.blocked = true;
    // Some of those bring buttons to life that others drew.
    if (/googletagmanager|segment/.test(host)) this.partial = true;
  }

  #fetch(request: Request): Promise<Got> {
    const url = request.url();
    const headers = request.headers();
    const load = async (): Promise<Got> => {
      const got = await get(url, { headers });
      const next = onward(got);
      if (!next) return got;
      // The page itself has to go there. Everything else only needs the file.
      if (request.resourceType() !== 'document')
        return follow(
          next,
          { headers },
          u => u.host === this.#home || (!TRACKERS.test(u.host) && !this.#carries(u.href))
        );
      const there = JSON.stringify(next).replace(/</g, '\\u003c');
      return {
        ...got,
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: Buffer.from(`<script>location.replace(${there})</script>`)
      };
    };
    const shared = hostOf(url) !== this.#home && request.method() === 'GET' && !this.#typed.length && !headers.cookie;
    return shared ? shelf.take([url, headers['user-agent'], headers.accept, headers.range].join('\n'), load) : load();
  }

  /** Listens to what becomes of the page. */
  watch(page: BrowserPage): void {
    const { facts } = this;
    page.on('pageerror', e => {
      facts.errors.push(e.message || String(e));
    });
    page.on('response', r => {
      const request = r.request();
      const type = request.resourceType();
      if (/^(image|stylesheet|script|font)$/.test(type) && (r.status() === 404 || r.status() === 410))
        facts.missing.set(r.url(), type);
      if (r.status() >= 400 && isData(request) && !this.#recorded(request)) this.missing++;
    });
    page.on('requestfailed', r => {
      if (/^(script|stylesheet)$/.test(r.resourceType()) && !TRACKERS.test(hostOf(r.url()))) this.partial = true;
    });
    if (this.#live)
      page.on('requestfinished', r => {
        if (/^http/.test(r.url())) this.#loads.push(this.#size(r));
      });
    // A page that asks for a name asks again until it gets one.
    page.on('dialog', dialog => {
      (dialog.type() === 'prompt' ? dialog.accept(dialog.defaultValue() || 'Ana') : dialog.dismiss()).catch(() => {});
    });
  }
  async #size(request: Request): Promise<Load> {
    const load = { url: request.url(), type: request.resourceType() };
    const size = (await request.sizes().catch(() => null))?.responseBodySize ?? 0;
    if (load.type === 'image' && size > 0) this.facts.sizes.set(load.url, size);
    return { ...load, bytes: Math.max(0, size) };
  }
}
