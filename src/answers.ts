// Old versions of an app ask for data that lives on a server. Instead of running that server, the
// person shows the app once: what its server answers is written down, and every version gets the
// same answers. What could open somebody's account is taken out before anything is saved.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { BrowserContext, Page } from 'playwright-core';
import { launch, TRACKERS } from './capture.ts';

type Answer = { method: string; url: string; body: string; status: number; type: string; base64: string };
type Kept = { address: string; date: string; last: string; steps?: string[]; answers: Answer[]; local: Record<string, string>; session: Record<string, string>; cookies: Record<string, string> };

const LARGEST = 8 * 1024 * 1024;
const REMOVED = 'removed-by-lookback';
const SECRET = /refresh|secret|passw|api[-_]?key|access[-_]?token|id[-_]?token|auth[-_]?token|session[-_]?(id|token)|csrf|xsrf|bearer/i;

/** Signed tokens keep what they say, which apps read, but lose the signature that makes them work. */
const unsigned = (text: string) => text.replace(/\b(eyJ[\w-]{5,}\.[\w-]{5,})\.[\w-]{5,}/g, `$1.${REMOVED}`);
function scrub(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    // Many apps keep JSON inside of a text.
    if (/^\s*[[{]/.test(value)) { try { return JSON.stringify(scrub(JSON.parse(value), key)); } catch { /* Just text. */ } }
    const open = unsigned(value);
    // A key is long, has numbers and no spaces. The word "Password" on a button is none.
    return open === value && SECRET.test(key) && /^(?=.*\d)\S{12,}$/.test(value) ? REMOVED : open;
  }
  if (Array.isArray(value)) return value.map(v => scrub(v, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k)]));
  return value;
}
export const safe = (text: string, key = ''): string => scrub(text, key) as string;
const safeAll = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, safe(v, k)]));

const parts = (url: string) => { const u = new URL(url); return { origin: u.origin, path: u.pathname.replace(/\/+$/, '') || '/', search: u.search }; };
/** GraphQL asks everything at one address, so the name of the question tells them apart. */
const question = (body: string) => { try { return String((JSON.parse(body) as { operationName?: unknown }).operationName ?? ''); } catch { return ''; } };

export class Answers {
  readonly #kept: Kept;
  /** The same for the same answers, so pictures taken with others are not mixed up. */
  readonly print: string;
  private constructor(kept: Kept) { this.#kept = kept; this.print = createHash('sha256').update(JSON.stringify(kept)).digest('hex').slice(0, 8); }

  static async read(file: string): Promise<Answers | null> {
    const text = await readFile(file, 'utf8').catch(() => null);
    return text === null ? null : new Answers(JSON.parse(text) as Kept);
  }

  get count() { return this.#kept.answers.length; }
  /** The screen at the end, which is the one worth following: its page, and what was clicked there. */
  get last() { return [this.#kept.last, ...this.#kept.steps ?? []].join(' > '); }
  /** Every version believes it is this moment: then the data is as fresh as it was. */
  get date() { return this.#kept.date; }

  /** What the server said to this, or to the closest thing it was asked. */
  find(method: string, url: string, body: string, home: string): Answer | null {
    const asked = parts(url), origin = asked.origin === home ? parts(this.#kept.address).origin : asked.origin, same = this.#kept.answers.filter(a => a.method === method);
    const here = same.filter(a => { const p = parts(a.url); return p.origin === origin && p.path === asked.path; }), exact = here.filter(a => parts(a.url).search === asked.search), name = question(body);
    const near = same.filter(a => { const p = parts(a.url).path; return p.length > 1 && asked.path.length > 1 && (p.endsWith(asked.path) || asked.path.endsWith(p)); });
    const fits = (a: Answer) => !name || question(a.body) === name;
    return exact.findLast(a => a.body === body) ?? exact.findLast(fits) ?? here.findLast(fits) ?? near.findLast(fits) ?? null;
  }

  /** Puts the app in the state it was in: signed in, with its settings. */
  async prepare(context: BrowserContext, home: string): Promise<void> {
    const { local, session, cookies } = this.#kept, jar = Object.entries(cookies);
    if (jar.length) await context.addCookies(jar.map(([name, value]) => ({ name, value, url: home })));
    await context.addInitScript(({ local, session, home }) => {
      if (location.origin !== home) return;
      for (const [store, all] of [[localStorage, local], [sessionStorage, session]] as const) for (const [k, v] of Object.entries(all)) if (store.getItem(k) === null) store.setItem(k, v);
    }, { local, session, home });
  }
}

/** Opens a window for the person to show the app, and writes down what they see until they close it. */
export async function record(address: string, file: string, options: { language?: string; headless?: boolean; visit?: (page: Page) => Promise<void> } = {}): Promise<Answers> {
  const browser = await launch({ headless: options.headless ?? false }), answers = new Map<string, Answer>(), reading = new Set<Promise<void>>(), { origin } = new URL(address);
  const kept: Kept = { address, date: '', last: '/', answers: [], local: {}, session: {}, cookies: {} };
  try {
    const context = await browser.newContext({ viewport: options.headless ? { width: 1280, height: 800 } : null, ...(options.language && { locale: options.language }) });
    context.on('response', response => {
      const request = response.request(), url = request.url(), key = `${request.method()} ${url} ${request.postData() ?? ''}`;
      if (!/^(fetch|xhr)$/.test(request.resourceType()) || !/^https?:/.test(url) || TRACKERS.test(new URL(url).host) || response.status() >= 300 && response.status() < 400) return;
      const job = response.body().then(body => {
        if (body.length > LARGEST) return;
        const type = response.headers()['content-type'] ?? '', words = /json|text|xml|javascript/.test(type);
        const text = words ? Buffer.from(safe(body.toString('utf8'))) : body;
        // The newest answer wins: before signing in, most of them are refusals.
        answers.delete(key); answers.set(key, { method: request.method(), url, body: safe(request.postData() ?? ''), status: response.status(), type, base64: text.toString('base64') });
      }, () => { /* The page went away before the answer arrived. */ }).finally(() => { reading.delete(job); });
      reading.add(job);
    });
    // An address leads to its page by itself. Only what was clicked after arriving there has to be
    // done again, and signing in has not: every version starts signed in.
    let steps: string[] = [];
    await context.exposeBinding('lookbackClick', (_, name: string) => { steps.push(safe(name)); });
    await context.addInitScript(() => {
      document.addEventListener('click', e => {
        const el = (e.target as Element | null)?.closest<HTMLElement>('button,a,summary,label,input,select,[role=button],[role=tab],[role=menuitem],[onclick]') ?? e.target as HTMLElement | null;
        const button = !!el?.matches('input[type=button],input[type=submit],input[type=reset]');
        // What people type or choose is theirs. Only what they press is part of the way.
        if (!el || document.querySelector('input[type=password]') || !button && el.matches('input:not([type=checkbox]):not([type=radio]),select,textarea,option,[contenteditable]')) return;
        const name = [el.getAttribute('aria-label'), el.innerText, button ? (el as HTMLInputElement).value : '', el.getAttribute('title')].map(s => String(s ?? '').replace(/\s+/g, ' ').trim()).find(Boolean);
        if (name) void (window as unknown as { lookbackClick: (name: string) => void }).lookbackClick(name.slice(0, 80));
      }, true);
    });
    const follow = (p: Page) => {
      let was = '';
      p.on('framenavigated', frame => {
        if (frame !== p.mainFrame()) return;
        // Jumping within a page, as links to "#" do, leads nowhere new.
        const now = frame.url(), bare = (u: string) => u.replace(/#(?!\/).*$/, '');
        if (now === was || bare(now) !== bare(was)) steps = [];
        was = now;
      });
    };
    context.on('page', follow);
    const look = async () => {
      for (const page of context.pages()) {
        if (page.isClosed() || !page.url().startsWith(origin)) continue;
        const seen = await page.evaluate(() => ({ local: { ...localStorage } as Record<string, string>, session: { ...sessionStorage } as Record<string, string> })).catch(() => null);
        if (!seen) continue;
        kept.local = safeAll(seen.local); kept.session = safeAll(seen.session); kept.last = (({ pathname, hash }) => pathname + (hash.startsWith('#/') ? hash : ''))(new URL(page.url())); kept.steps = [...steps]; kept.date = new Date().toISOString();
        // Cookies that scripts cannot read never leave the browser.
        for (const c of await context.cookies(address).catch(() => [])) if (!c.httpOnly) kept.cookies[c.name] = c.value.length > 24 ? REMOVED : safe(c.value, c.name);
      }
    };
    const page = await context.newPage(), closed = new Promise<void>(done => {
      const check = () => { if (!context.pages().some(p => !p.isClosed())) done(); };
      const watch = (p: Page) => { p.on('close', check); };
      watch(page); context.on('page', watch); browser.on('disconnected', () => { done(); });
    });
    await page.goto(address, { timeout: 60_000 });
    let busy = false;
    const often = setInterval(() => { if (!busy) { busy = true; void look().finally(() => { busy = false; }); } }, 400);
    if (options.visit) { await options.visit(page); await look(); await page.close(); }
    await closed;
    clearInterval(often);
    await Promise.all(reading);
  } finally { await browser.close().catch(() => {}); }
  if (!kept.date) throw new Error('The window was closed before the app appeared.');
  kept.answers = [...answers.values()];
  await writeFile(file, JSON.stringify(kept), { mode: 0o600 });
  return (await Answers.read(file))!;
}
