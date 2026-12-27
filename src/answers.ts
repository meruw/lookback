// Old versions of an app ask for data that lives on a server. Instead of running that server, the
// person shows the app once: what its server answers is written down, and every version gets the
// same answers. What could open somebody's account is taken out before anything is saved.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { BrowserContext, Page } from 'playwright-core';
import { launch } from './capture.ts';
import { TRACKERS } from './gate.ts';

type Answer = { method: string; url: string; body: string; status: number; type: string; base64: string };
type Kept = {
  /** Raised when more is taken out before anything is saved. */ clean?: number;
  /** Websites that the app asked for something. */ hosts?: string[];
  address: string;
  date: string;
  last: string;
  steps?: string[];
  answers: Answer[];
  local: Record<string, string>;
  session: Record<string, string>;
  cookies: Record<string, string>;
};

const LARGEST = 8 * 1024 * 1024;
const REMOVED = 'removed-by-lookback';
/** Raise when this file learns to take out more. Older recordings are cleaned again when they are read. */
const CLEAN = 2;
/** What people make up themselves, and what they get for one time. Whatever is in there goes, however short. */
const OWN =
  /passw|passphrase|passcode|\bpwd\b|^pwd|pwd$|^pass$|^pin$|[-_]pin$|otp$|one[-_]?time|secret|cvv|cvc|card[-_]?number/i;
/** What a machine made up to know somebody again. */
const SECRET =
  /token|jwt|authori[sz]ation|bearer|credential|refresh|api[-_]?key|access[-_]?key|private[-_]?key|session|csrf|xsrf|cookie|signature|^(key|auth|sid|ssid|code|nonce)$|[-_]sid$/i;
/** A key is long and has no spaces. The word "Password" on a button is none. */
const OPAQUE = /^(?:(?:bearer|basic|token)\s+)?(?=\S*\d)\S{12,}$|^(?:(?:bearer|basic|token)\s+)?[\w+/=.-]{24,}$/i;

/** Signed tokens keep what they say, which apps read, but lose the signature that makes them work. */
const unsigned = (text: string) => text.replace(/\b(eyJ[\w-]{5,}\.[\w-]{5,})\.[\w-]{5,}/g, `$1.${REMOVED}`);
/** `said` is on for what the app sends or keeps. There a password is one, whatever it looks like. In what a server
 * answers, "password" is often the word on a field, in the language of the person. */
function scrub(value: unknown, key = '', said = false): unknown {
  if (typeof value === 'string') {
    // Many apps keep JSON inside of a text.
    if (/^\s*[[{]/.test(value)) {
      try {
        return JSON.stringify(scrub(JSON.parse(value), key, said));
      } catch {
        /* Just text. */
      }
    }
    if (value === '' || value === REMOVED) return value;
    if (OWN.test(key) && (said || /[^\p{L}\s.,:?!…'’-]/u.test(value))) return REMOVED;
    const open = unsigned(value);
    return open === value && SECRET.test(key) && OPAQUE.test(value) ? REMOVED : open;
  }
  if (typeof value === 'number' && said && OWN.test(key)) return 0;
  if (Array.isArray(value)) return value.map(v => scrub(v, key, said));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k, said)]));
  return value;
}
export const safe = (text: string, key = '', said = false): string => scrub(text, key, said) as string;
const safeAll = (all: Record<string, string>) =>
  Object.fromEntries(Object.entries(all).map(([k, v]) => [k, safe(v, k, true)]));
/** What an app sends: JSON, the fields of a form, or a form with files. */
export function safeBody(body: string): string {
  if (!body) return body;
  if (/^\s*[[{]/.test(body)) return safe(body, '', true);
  if (/^[^\s=&]+=[^\s]*(&[^\s=&]+=[^\s]*)*$/.test(body)) return safeQuery(body);
  if (/content-disposition:\s*form-data/i.test(body))
    return unsigned(
      body.replace(
        /(name="([^"]*)"(?:(?!\r?\n\r?\n)[\s\S])*\r?\n\r?\n)([\s\S]*?)(?=\r?\n--)/gi,
        (_, head: string, name: string, value: string) => head + safe(value, name, true)
      )
    );
  return unsigned(body);
}
/** The part of an address after the question mark, with every value looked at by its name. */
const safeQuery = (query: string) =>
  query
    .split('&')
    .map(p => {
      const at = p.indexOf('=');
      if (at < 0) return p;
      const read = (s: string) => {
          try {
            return decodeURIComponent(s.replace(/\+/g, ' '));
          } catch {
            return s;
          }
        },
        value = read(p.slice(at + 1)),
        clean = safe(value, read(p.slice(0, at)), true);
      return clean === value ? p : `${p.slice(0, at)}=${encodeURIComponent(clean)}`;
    })
    .join('&');
export const safeUrl = (url: string): string => {
  const at = url.indexOf('?'),
    end = url.indexOf('#', at + 1);
  return at < 0
    ? unsigned(url)
    : unsigned(url.slice(0, at + 1)) +
        safeQuery(url.slice(at + 1, end < 0 ? undefined : end)) +
        (end < 0 ? '' : url.slice(end));
};

/** Takes out what somebody typed where a password belongs, in every way it could be written. */
export function without(secrets: Iterable<string>, text: string): string {
  const ways = [...secrets]
    .filter(s => s.length >= 4)
    .flatMap(s => [
      s,
      JSON.stringify(s).slice(1, -1),
      encodeURIComponent(s),
      encodeURIComponent(s).replace(/%20/g, '+'),
      Buffer.from(s).toString('base64').replace(/=+$/, '')
    ]);
  return [...new Set(ways)].sort((a, b) => b.length - a.length).reduce((t, w) => t.split(w).join(REMOVED), text);
}
const isText = (type: string) => /json|text|xml|javascript|urlencoded/.test(type);
/** A whole recording without what could open an account. */
function tidy(kept: Kept, secrets: Iterable<string> = []): Kept {
  const own = (s: string) => without(secrets, s),
    all = (r: Record<string, string>) => Object.fromEntries(Object.entries(safeAll(r)).map(([k, v]) => [k, own(v)]));
  return {
    ...kept,
    clean: CLEAN,
    steps: kept.steps?.map(own),
    local: all(kept.local),
    session: all(kept.session),
    cookies: all(kept.cookies),
    answers: kept.answers.map(a => ({
      ...a,
      url: own(safeUrl(a.url)),
      body: own(safeBody(a.body)),
      base64: isText(a.type)
        ? Buffer.from(own(safe(Buffer.from(a.base64, 'base64').toString('utf8')))).toString('base64')
        : a.base64
    }))
  };
}

const parts = (url: string) => {
  const u = new URL(url);
  return { origin: u.origin, path: u.pathname.replace(/\/+$/, '') || '/', search: u.search };
};
/** GraphQL asks everything at one address, so the name of the question tells them apart. */
const question = (body: string) => {
  try {
    return String((JSON.parse(body) as { operationName?: unknown }).operationName ?? '');
  } catch {
    return '';
  }
};

export class Answers {
  readonly #kept: Kept;
  /** The same for the same answers, so pictures taken with others are not mixed up. */
  readonly print: string;
  private constructor(kept: Kept) {
    this.#kept = kept;
    this.print = createHash('sha256').update(JSON.stringify(kept)).digest('hex').slice(0, 8);
  }

  static async read(file: string): Promise<Answers | null> {
    const text = await readFile(file, 'utf8').catch(() => null);
    if (text === null) return null;
    let kept = JSON.parse(text) as Kept;
    // What an older version of Lookback wrote down may still have a key in it.
    if ((kept.clean ?? 0) < CLEAN) {
      kept = tidy(kept);
      await writeFile(file, JSON.stringify(kept), { mode: 0o600 }).catch(() => {
        /* Then it is only clean here. */
      });
    }
    return new Answers(kept);
  }

  /** Whether the app asked this website for something when it was shown. What was recorded is private, and no other
   * one may hear of it. */
  knows(url: string): boolean {
    const { host, search } = new URL(url);
    return this.#kept.hosts ? this.#kept.hosts.includes(host) : !search;
  }

  get count() {
    return this.#kept.answers.length;
  }
  /** The screen at the end, which is the one worth following: its page, and what was clicked there. */
  get last() {
    return [this.#kept.last, ...(this.#kept.steps ?? [])].join(' > ');
  }
  /** Every version believes it is this moment: then the data is as fresh as it was. */
  get date() {
    return this.#kept.date;
  }

  /** What the server said to this, or to the closest thing it was asked. */
  find(method: string, url: string, body: string, home: string): Answer | null {
    // What was written down has no keys in it, so what is asked for now is read the same way.
    url = safeUrl(url);
    body = safeBody(body);
    const asked = parts(url),
      origin = asked.origin === home ? parts(this.#kept.address).origin : asked.origin,
      same = this.#kept.answers.filter(a => a.method === method);
    const here = same.filter(a => {
        const p = parts(a.url);
        return p.origin === origin && p.path === asked.path;
      }),
      exact = here.filter(a => parts(a.url).search === asked.search),
      name = question(body);
    const near = same.filter(a => {
      const p = parts(a.url).path;
      return p.length > 1 && asked.path.length > 1 && (p.endsWith(asked.path) || asked.path.endsWith(p));
    });
    const fits = (a: Answer) => !name || question(a.body) === name;
    return (
      exact.findLast(a => a.body === body) ?? exact.findLast(fits) ?? here.findLast(fits) ?? near.findLast(fits) ?? null
    );
  }

  /** Puts the app in the state it was in: signed in, with its settings. */
  async prepare(context: BrowserContext, home: string): Promise<void> {
    const { local, session, cookies } = this.#kept,
      jar = Object.entries(cookies);
    if (jar.length) await context.addCookies(jar.map(([name, value]) => ({ name, value, url: home })));
    await context.addInitScript(
      ({ local, session, home }) => {
        if (location.origin !== home) return;
        for (const [store, all] of [
          [localStorage, local],
          [sessionStorage, session]
        ] as const)
          for (const [k, v] of Object.entries(all)) if (store.getItem(k) === null) store.setItem(k, v);
      },
      { local, session, home }
    );
  }
}

/** Opens a window for the person to show the app, and writes down what they see until they close it. */
export async function record(
  address: string,
  file: string,
  options: { language?: string; headless?: boolean; visit?: (page: Page) => Promise<void> } = {}
): Promise<Answers> {
  const browser = await launch({ headless: options.headless ?? false }),
    answers = new Map<string, Answer>(),
    reading = new Set<Promise<void>>(),
    hosts = new Set<string>(),
    secrets = new Set<string>(),
    { origin } = new URL(address);
  const kept: Kept = { address, date: '', last: '/', answers: [], local: {}, session: {}, cookies: {} };
  try {
    const context = await browser.newContext({
      viewport: options.headless ? { width: 1280, height: 800 } : null,
      ...(options.language && { locale: options.language })
    });
    context.on('request', r => {
      if (/^https?:/.test(r.url()) && !TRACKERS.test(new URL(r.url()).host)) hosts.add(new URL(r.url()).host);
    });
    context.on('response', response => {
      const request = response.request(),
        url = request.url(),
        key = `${request.method()} ${url} ${request.postData() ?? ''}`;
      if (
        !/^(fetch|xhr)$/.test(request.resourceType()) ||
        !/^https?:/.test(url) ||
        TRACKERS.test(new URL(url).host) ||
        (response.status() >= 300 && response.status() < 400)
      )
        return;
      const job = response
        .body()
        .then(
          body => {
            if (body.length > LARGEST) return;
            const type = response.headers()['content-type'] ?? '';
            // The newest answer wins: before signing in, most of them are refusals.
            answers.delete(key);
            answers.set(key, {
              method: request.method(),
              url,
              body: request.postData() ?? '',
              status: response.status(),
              type,
              base64: body.toString('base64')
            });
          },
          () => {
            /* The page went away before the answer arrived. */
          }
        )
        .finally(() => {
          reading.delete(job);
        });
      reading.add(job);
    });
    // An address leads to its page by itself. Only what was clicked after arriving there has to be
    // done again, and signing in has not: every version starts signed in.
    let steps: string[] = [];
    await context.exposeBinding('lookbackClick', (_, name: string) => {
      steps.push(safe(name));
    });
    await context.exposeBinding('lookbackSecret', (_, value: string) => {
      secrets.add(value);
    });
    await context.addInitScript(() => {
      // What is typed where a password belongs is remembered until the end, only to take it out everywhere.
      const typed = () => {
        for (const el of document.querySelectorAll<HTMLInputElement>(
          'input[type=password],input[autocomplete*=password],input[autocomplete=one-time-code],input[name*=passw i],input[id*=passw i]'
        ))
          if (el.value)
            void (window as unknown as { lookbackSecret: (value: string) => void }).lookbackSecret(el.value);
      };
      for (const kind of ['change', 'submit', 'pointerdown', 'focusout']) document.addEventListener(kind, typed, true);
      document.addEventListener(
        'keydown',
        e => {
          if (e.key === 'Enter' || e.key === 'Tab') typed();
        },
        true
      );
    });
    await context.addInitScript(() => {
      document.addEventListener(
        'click',
        e => {
          const el =
            (e.target as Element | null)?.closest<HTMLElement>(
              'button,a,summary,label,input,select,[role=button],[role=tab],[role=menuitem],[onclick]'
            ) ?? (e.target as HTMLElement | null);
          const button = !!el?.matches('input[type=button],input[type=submit],input[type=reset]');
          // What people type or choose is theirs. Only what they press is part of the way.
          if (
            !el ||
            document.querySelector('input[type=password]') ||
            (!button &&
              el.matches('input:not([type=checkbox]):not([type=radio]),select,textarea,option,[contenteditable]'))
          )
            return;
          const name = [
            el.getAttribute('aria-label'),
            el.innerText,
            button ? (el as HTMLInputElement).value : '',
            el.getAttribute('title')
          ]
            .map(s =>
              String(s ?? '')
                .replace(/\s+/g, ' ')
                .trim()
            )
            .find(Boolean);
          if (name)
            void (window as unknown as { lookbackClick: (name: string) => void }).lookbackClick(name.slice(0, 80));
        },
        true
      );
    });
    const follow = (p: Page) => {
      let was = '';
      p.on('framenavigated', frame => {
        if (frame !== p.mainFrame()) return;
        // Jumping within a page, as links to "#" do, leads nowhere new.
        const now = frame.url(),
          bare = (u: string) => u.replace(/#(?!\/).*$/, '');
        if (now === was || bare(now) !== bare(was)) steps = [];
        was = now;
      });
    };
    context.on('page', follow);
    const look = async () => {
      for (const page of context.pages()) {
        if (page.isClosed() || !page.url().startsWith(origin)) continue;
        const seen = await page
          .evaluate(() => ({
            local: { ...localStorage },
            session: { ...sessionStorage }
          }))
          .catch(() => null);
        if (!seen) continue;
        kept.local = seen.local;
        kept.session = seen.session;
        kept.last = (({ pathname, hash }) => pathname + (hash.startsWith('#/') ? hash : ''))(new URL(page.url()));
        kept.steps = [...steps];
        kept.date = new Date().toISOString();
        // Cookies that scripts cannot read never leave the browser.
        for (const c of await context.cookies(address).catch(() => []))
          if (!c.httpOnly) kept.cookies[c.name] = c.value.length > 24 ? REMOVED : c.value;
      }
    };
    const page = await context.newPage(),
      closed = new Promise<void>(done => {
        const check = () => {
          if (!context.pages().some(p => !p.isClosed())) done();
        };
        const watch = (p: Page) => {
          p.on('close', check);
        };
        watch(page);
        context.on('page', watch);
        browser.on('disconnected', () => {
          done();
        });
      });
    await page.goto(address, { timeout: 60_000 });
    let busy = false;
    const often = setInterval(() => {
      if (!busy) {
        busy = true;
        void look().finally(() => {
          busy = false;
        });
      }
    }, 400);
    if (options.visit) {
      await options.visit(page);
      await look();
      await page.close();
    }
    await closed;
    clearInterval(often);
    await Promise.all(reading);
  } finally {
    await browser.close().catch(() => {});
  }
  if (!kept.date) throw new Error('The window was closed before the app appeared.');
  // Nothing is written before all of it was looked at.
  await writeFile(file, JSON.stringify(tidy({ ...kept, hosts: [...hosts], answers: [...answers.values()] }, secrets)), {
    mode: 0o600
  });
  return (await Answers.read(file))!;
}
