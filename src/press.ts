// Finds buttons that do nothing. When an app is made quickly, a button is often drawn before anybody
// decides what it does, and then forgotten. Reading the page tells which ones nobody listens to, and
// pressing them shows whether that is true. A false alarm is worse than a button that was missed, so
// whenever somebody else might be listening, this says nothing.
import type { Page as BrowserPage } from 'playwright-core';
import type { Problem } from './checkup.ts';
import { comparePictures } from './pictures.ts';

/** More than this on one page, and the page is a drawing of an app. */
const MOST = 12;
/** The longest that a page may keep Lookback busy with this. */
const LONG = 20_000;
type Suspect = { item: number; kind: 'dead' | 'nowhere' | 'form' };
/** Where people rest the mouse when they mean nothing. */
const AWAY = [0, 0] as const;

/** Runs inside the page, after its list of things was made. Which buttons and links have nobody who listens
 * to them, or only somebody who does nothing. `sure` is off when the page may be waiting for something that
 * never comes, such as its data. Then only what the page itself says of a button counts. */
async function suspects([most, sure]: [number, boolean]): Promise<Suspect[]> {
  type Listener = unknown;
  type Heard = { press: WeakMap<object, Listener[]>; submit: WeakMap<object, Listener[]> };
  const own = window as unknown as Record<symbol, unknown>,
    seen = own[Symbol.for('lookback seen')] as [HTMLElement, string, string][],
    heard = own[Symbol.for('lookback heard')] as Heard | undefined;
  if (!heard) return [];
  const up = (el: Element | null) => {
    const all: Element[] = [];
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) all.push(e);
    return all;
  };
  /** Code that is only there to fill the place, as in "TODO". */
  const idle = (f: unknown): boolean => {
    if (Array.isArray(f)) return idle(f[0]);
    if (typeof f !== 'function') return f === null || f === undefined || f === false;
    // Vue keeps the real one inside of its own.
    if ('value' in f && f.value !== undefined) return Array.isArray(f.value) ? f.value.every(idle) : idle(f.value);
    const text = Function.prototype.toString.call(f),
      body = /^(?:async\s*)?(?:function\b[^(]*)?(?:\([^)]*\)|[\w$]+)\s*(?:=>)?\s*([\s\S]*)$/.exec(text)?.[1] ?? text;
    if (/\[native code\]/.test(text)) return false;
    return !body
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
      .replace(/\bconsole\.\w+\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, '')
      .replace(/\b[\w$]+(?:\?)?\.(?:preventDefault|stopPropagation)\(\)/g, '')
      .replace(/\breturn\b|\bvoid 0\b|\bundefined\b|\bnull\b|[\s{}();,]/g, '');
  };
  const PRESS =
      /^on(Click|DoubleClick|MouseDown|MouseUp|PointerDown|PointerUp|TouchStart|TouchEnd|DragStart|ContextMenu|KeyDown|KeyUp|MouseEnter|MouseOver|PointerEnter|Focus)(Capture)?$/,
    SENT = /^onSubmit(Capture)?$/,
    ATTRIBUTES = [
      'click',
      'dblclick',
      'mousedown',
      'mouseup',
      'pointerdown',
      'pointerup',
      'touchstart',
      'touchend',
      'dragstart',
      'contextmenu',
      'keydown',
      'mouseenter',
      'mouseover',
      'focus'
    ];
  /** The marks that a framework leaves on what it made. React writes down everything, so a button without a
   * word about pressing really has none. */
  const react = (e: Element) =>
    Object.getOwnPropertyNames(e)
      .filter(n => /^__react(Props|EventHandlers)\$/.test(n))
      .map(n => (e as unknown as Record<string, Record<string, unknown>>)[n] ?? {});
  /** Svelte and React listen in one place for the whole app. Svelte does it twice with the same code: where the app
   * begins, and in the document. */
  const everywhere = new Set<unknown>([document, window].flatMap(o => heard.press.get(o) ?? [])),
    begins = (e: Element) =>
      Object.getOwnPropertyNames(e).some(n => /^__reactContainer\$|^_reactRootContainer$|^__vue_app__$/.test(n));
  const svelte = new Set<unknown>();
  for (const e of document.body.querySelectorAll('*'))
    for (const f of heard.press.get(e) ?? []) if (everywhere.has(f)) svelte.add(f);
  for (const f of heard.press.get(document.body) ?? []) if (everywhere.has(f)) svelte.add(f);
  type Voice = { all: unknown[]; /** Whether a framework says itself what this does. */ told: boolean };
  const listeners = (el: Element, kind: 'press' | 'submit'): Voice => {
    const out: Voice = { all: [], told: false },
      props = kind === 'press' ? PRESS : SENT,
      own = Object.getOwnPropertyNames(el).find(n => /^__react(Fiber|InternalInstance)\$/.test(n));
    // Something may be elsewhere on the page than in the tree of React, and its parents there hear it too.
    type Fiber = { type?: unknown; memoizedProps?: Record<string, unknown> | null; return?: Fiber | null };
    for (let f = own ? (el as unknown as Record<string, Fiber | null>)[own] : null; f; f = f.return ?? null)
      if (typeof f.type === 'string')
        out.all.push(
          ...Object.entries(f.memoizedProps ?? {})
            .filter(([k]) => props.test(k))
            .map(([, v]) => v)
        );
    for (const e of up(el)) {
      if (begins(e)) {
        out.told ||= react(el).length > 0;
        continue;
      }
      const one = e as unknown as Record<string | symbol, unknown>;
      out.all.push(
        ...react(e).flatMap(p =>
          Object.entries(p)
            .filter(([k]) => props.test(k))
            .map(([, f]) => f)
        )
      );
      if (kind === 'press') {
        for (const n of Object.getOwnPropertyNames(e))
          if (/^(__click|\$\$click|__mousedown|\$\$mousedown|__pointerdown|\$\$pointerdown)$/.test(n))
            out.all.push(one[n]);
        for (const s of Object.getOwnPropertySymbols(e))
          if (s.description === 'events') out.all.push(...Object.values((one[s] ?? {}) as Record<string, unknown>));
      }
      // Preact gives one and the same function to all, and keeps the real ones here.
      const kept =
        one.l && typeof one.l === 'object'
          ? Object.entries(one.l as Record<string, unknown>)
              .filter(([k]) => /^(click|mousedown|pointerdown|touchstart|submit)/i.test(k))
              .map(([, f]) => f)
          : null;
      out.all.push(
        ...(kept ?? (heard[kind].get(e) ?? []).filter(f => !svelte.has(f))),
        ...(kind === 'press' ? ATTRIBUTES : ['submit'])
          .map(n => one[`on${n}`])
          .filter(f => f !== null && f !== undefined)
      );
    }
    return out;
  };
  /** Somebody who hears every click of the page may mean this one, and nobody can tell. What React made is known. */
  const others =
    [document.documentElement, document.body, document, window]
      .flatMap(o => [
        ...(heard.press.get(o) ?? []),
        ...['click', 'mousedown', 'pointerdown', 'touchstart'].map(
          n => (o as unknown as Record<string, unknown>)[`on${n}`]
        )
      ])
      .filter(f => typeof f === 'function' && !svelte.has(f) && !idle(f)).length > 0;
  const quiet = (el: Element, kind: 'press' | 'submit') => {
    const { all, told } = listeners(el, kind),
      known = told || react(el).length > 0;
    if (!all.every(idle)) return false;
    // An empty piece of code is a proof of its own.
    return all.some(f => typeof f === 'function' || Array.isArray(f)) || known || (sure && !others);
  };
  /** Nothing has to happen when people press what they have chosen already, or what is switched off. */
  const chosen = (el: Element) =>
    el.matches(
      '[aria-current]:not([aria-current=false]),[aria-selected=true],[aria-pressed=true],[aria-checked=true],[data-state=active],[data-state=on]'
    ) ||
    [el, el.parentElement].some(e =>
      /(^|[\s_-])(active|current|selected|chosen|disabled)([\s_-]|$)/i.test(
        (e?.getAttribute('class') ?? '').replace(/\b(text|fill|stroke|bg|border)-current\b|\S*:\S*/g, '')
      )
    ) ||
    getComputedStyle(el).pointerEvents === 'none';
  /** The way to the top of the page, and the name of the app, which leads to where people are. */
  const top = (el: Element, name: string) =>
    /^\W*(back to |to the )?(top|up|home|start|logo|menu)\b|^\W*$|\b(arriba|inicio|subir|haut|accueil|nach oben|startseite|topo|início)\b/i.test(
      name
    ) ||
    document.title.toLowerCase().includes(name.toLowerCase()) ||
    el === document.querySelector('a');
  /** Scripts of the page that read what a form puts into the address. */
  let reads: Promise<boolean> | null = null;
  const address = () =>
    (reads ??= Promise.all(
      [...document.scripts].map(async s => {
        if (!s.src) return s.textContent ?? '';
        if (!s.src.startsWith(`${location.origin}/`)) return '';
        const text = await fetch(s.src).then(
          r => r.text(),
          () => ''
        );
        return text.length < 200_000 ? text : '';
      })
    ).then(all => all.some(t => /location\.(search|href)|URLSearchParams|searchParams/.test(t))));
  const out: Suspect[] = [],
    told = new Set<string>();
  for (const [item, [el, kind, name]] of seen.entries()) {
    if (
      (kind !== 'button' && kind !== 'link') ||
      !name ||
      el.closest(
        ':disabled,[aria-disabled=true],[inert],[aria-hidden=true],label,summary,[contenteditable]:not([contenteditable=false])'
      ) ||
      chosen(el)
    )
      continue;
    if (
      el.matches(
        '[type=reset],[popovertarget],[commandfor],[formaction],[download],[data-tally-open],[data-cal-link],[data-bs-toggle],[data-toggle],[draggable=true]'
      ) ||
      el.querySelector('input,select,textarea') ||
      !quiet(el, 'press')
    )
      continue;
    const link = el.closest('a'),
      href = link?.getAttribute('href')?.trim() ?? null;
    if (link && href !== null) {
      if (
        !/^(#!?|javascript:.*)?$/i.test(href) ||
        /^javascript:(?!\s*(void\b|;|$|undefined|null|false|\/\/))/i.test(href) ||
        top(el, name)
      )
        continue;
      if (told.has(`${kind} ${name}`)) continue;
      told.add(`${kind} ${name}`);
      out.push({ item, kind: 'nowhere' });
      continue;
    }
    const form = (el as HTMLButtonElement).form ?? null;
    if (form && (el as HTMLButtonElement).type === 'submit') {
      const goes = form.getAttribute('action')?.trim() ?? '',
        post = form.method !== 'get',
        kept = [...form.attributes].some(a => /netlify|^data-(static-form|formspark|basin)/i.test(a.name));
      // Some services take what is written, and some pages read it from their own address.
      if (
        !/^[#?]?$/.test(goes) ||
        post ||
        kept ||
        form.closest('[role=search],search') ||
        !quiet(form, 'submit') ||
        !form.querySelector('input:not([type=hidden],[type=submit],[type=button],[type=search]),textarea,select') ||
        (await address())
      )
        continue;
      out.push({ item, kind: 'form' });
      continue;
    }
    out.push({ item, kind: 'dead' });
  }
  // A form takes people to another page, and then nothing else can be tried.
  return [...out.filter(s => s.kind !== 'form').slice(0, most), ...out.filter(s => s.kind === 'form').slice(0, 1)];
}

/** Runs inside the page. From here on it is noticed when the page does something that cannot be seen. */
function wake(): void {
  const state: { did: number; hit: EventTarget[] } = { did: 0, hit: [] },
    own = window as unknown as Record<symbol, unknown>;
  Object.defineProperty(window, Symbol.for('lookback woke'), { value: state, configurable: true });
  // Whether the click really arrived, and where.
  addEventListener(
    'click',
    e => {
      if (e.isTrusted) state.hit = e.composedPath();
    },
    true
  );
  const hook = (on: object | undefined, name: string) => {
    const was = on && (on as Record<string, unknown>)[name];
    if (typeof was !== 'function') return;
    try {
      Object.defineProperty(on, name, {
        value: function (this: unknown, ...all: unknown[]) {
          state.did++;
          return Reflect.apply(was, this, all) as unknown;
        },
        configurable: true,
        writable: true
      });
    } catch {
      /* Then only what can be seen counts. */
    }
  };
  for (const name of ['setItem', 'removeItem', 'clear']) hook(Storage.prototype, name);
  for (const name of ['writeText', 'write', 'readText']) hook(navigator.clipboard, name);
  for (const name of ['share', 'vibrate', 'sendBeacon', 'registerProtocolHandler']) hook(navigator, name);
  for (const name of ['getUserMedia', 'getDisplayMedia']) hook(navigator.mediaDevices, name);
  for (const name of ['getCurrentPosition', 'watchPosition']) hook(navigator.geolocation, name);
  for (const name of ['pushState', 'replaceState', 'back', 'forward', 'go']) hook(history, name);
  for (const name of [
    'open',
    'print',
    'scrollTo',
    'scrollBy',
    'scroll',
    'postMessage',
    'showOpenFilePicker',
    'showSaveFilePicker'
  ])
    hook(window, name);
  for (const name of ['scrollIntoView', 'scrollTo', 'scrollBy', 'requestFullscreen', 'requestPointerLock', 'animate'])
    hook(Element.prototype, name);
  hook(HTMLMediaElement.prototype, 'play');
  hook(HTMLMediaElement.prototype, 'pause');
  hook(HTMLElement.prototype, 'focus');
  hook(document, 'execCommand');
  hook(window.speechSynthesis, 'speak');
  hook(window.Notification, 'requestPermission');
  hook(window.WebSocket?.prototype, 'send');
  hook(window.Worker?.prototype, 'postMessage');
  hook(window.AudioScheduledSourceNode?.prototype, 'start');
  for (const name of ['put', 'add', 'clear', 'delete']) hook(window.IDBObjectStore?.prototype, name);
  own[Symbol.for('lookback eye')] = new MutationObserver(all => {
    state.did += all.length;
  });
  (own[Symbol.for('lookback eye')] as MutationObserver).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true
  });
}
type Spot = { x: number; y: number; /** The button itself, on the screen. */ box: [number, number, number, number] };
/** Runs inside the page. Where to press, when the thing can still be reached. */
function reach(item: number): Spot | null {
  const el = (window as unknown as Record<symbol, [HTMLElement][]>)[Symbol.for('lookback seen')]?.[item]?.[0];
  if (!el?.isConnected || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
  let r = el.getBoundingClientRect();
  if (r.top < 0 || r.bottom > innerHeight) {
    Element.prototype.scrollIntoView.call(el, { block: 'center', behavior: 'instant' });
    r = el.getBoundingClientRect();
  }
  const [x, y] = [r.left + r.width / 2, r.top + r.height / 2],
    on = document.elementFromPoint(x, y);
  return on && el.contains(on) ? { x, y, box: [r.left, r.top, r.width, r.height] } : null;
}
type Mood = { did: number; at: string; on: string; y: number; kept: string };
/** Runs inside the page. How much it did until now, and where people are. */
function mood(begin: boolean): Mood {
  const own = window as unknown as Record<symbol, unknown>,
    state = own[Symbol.for('lookback woke')] as { did: number; hit: unknown[] } | undefined,
    eye = own[Symbol.for('lookback eye')] as MutationObserver | undefined;
  if (state && eye) state.did += eye.takeRecords().length;
  const el = document.activeElement as HTMLElement | null,
    on =
      el && el !== document.body ? `${el.localName} ${[...document.querySelectorAll(el.localName)].indexOf(el)}` : '';
  // A ring around the last button would vanish with the next one, and look like an answer.
  if (begin) {
    el?.blur();
    if (state) state.hit = [];
  }
  const kept = (() => {
    try {
      return `${document.cookie} ${JSON.stringify(localStorage)} ${JSON.stringify(sessionStorage)}`;
    } catch {
      return '';
    }
  })();
  return { did: state?.did ?? -1, at: location.href.replace(/#!?$/, ''), on, y: Math.round(scrollY), kept };
}
/** Runs inside the page. Whether the last click arrived at this thing. */
const arrived = (item: number) => {
  const own = window as unknown as Record<symbol, unknown>;
  return ((own[Symbol.for('lookback woke')] as { hit: unknown[] } | undefined)?.hit ?? []).includes(
    (own[Symbol.for('lookback seen')] as [HTMLElement][])[item]?.[0]
  );
};
/** Whether two pictures are the same, except for the button itself: many get another color or a ring around them.
 * A menu that opens next to it is something else, also when only a style does it. */
function same(a: Buffer, b: Buffer, [left, top, wide, high]: Spot['box'], screen: number): boolean {
  if (a.equals(b)) return true;
  const { share, regions, width } = comparePictures(a, b),
    k = width / screen,
    edge = 14;
  // Browsers draw an edge again in a slightly other way when something next to it was touched.
  if (!regions.length) return share * width * width < 400 * k * k;
  return regions.every(
    ({ box: [x, y, w, h] }) =>
      x >= (left - edge) * k &&
      y >= (top - edge) * k &&
      x + w <= (left + wide + edge) * k &&
      y + h <= (top + high + edge) * k
  );
}
const words = () => (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim();

/** Presses everything that looks as if it did nothing, and says what really does nothing. The page is not
 * needed afterwards. `sure` is off when a part of the app is missing here. */
export async function press(page: BrowserPage, picture: () => Promise<Buffer>, sure = true): Promise<Problem[]> {
  const out: Problem[] = [];
  // A page may fall over when somebody presses everything. What was found until then is still true.
  await through(page, picture, sure, out).catch(() => {});
  return out;
}
async function through(
  page: BrowserPage,
  picture: () => Promise<Buffer>,
  sure: boolean,
  out: Problem[]
): Promise<void> {
  // Most pages have nothing to try, and waiting only makes the list shorter.
  if (!(await page.evaluate(suspects, [MOST, sure] as [number, boolean])).length) return;
  // Some apps only wake up when somebody moves the mouse, and load the rest then.
  await page.mouse.move(3, 3);
  await page.mouse.move(...AWAY);
  // A game would draw every one of these moments.
  await page.clock.runFor(
    (await page.evaluate(() => document.querySelector('canvas,video') !== null)) ? 1_000 : 12_000
  );
  const still = await page.waitForLoadState('networkidle', { timeout: 1_500 }).then(
    () => true,
    () => false
  );
  const all = await page.evaluate(suspects, [MOST, sure && still] as [number, boolean]),
    until = performance.now() + LONG,
    wide = page.viewportSize()!.width;
  if (!all.length) return;
  let stirred = 0;
  // Browsers ask for the icon again whenever the address changes, and that is no answer.
  const icons = new Set(
    await page.evaluate(() => [
      new URL('/favicon.ico', location.href).href,
      ...[...document.querySelectorAll<HTMLLinkElement>('link[rel*=icon]')].map(l => l.href)
    ])
  );
  const stir = (what: unknown) => {
    const r = what as { url?: () => string } | null;
    if (typeof r?.url !== 'function' || !icons.has(r.url())) stirred++;
  };
  for (const name of ['request', 'popup', 'dialog', 'download', 'filechooser'] as const)
    page.on(name as 'request', stir);
  await page.evaluate(wake);
  const wait = () => new Promise(done => setTimeout(done, 40));
  let alive = 0;
  for (const { item, kind } of all) {
    // Where most of them do something, every one changes the page for those that come after it.
    if (alive > 2 || performance.now() > until) break;
    await page.mouse.move(...AWAY);
    if (!(await page.evaluate(reach, item))) continue;
    await page.clock.runFor(400);
    if (kind === 'form') {
      if (await idleForm(page, item)) out.push({ kind, item });
      break;
    }
    await page.evaluate(mood, true);
    // Taking a picture changes the page for a moment, so what it did is counted after that.
    const calm = await picture(),
      rest = await page.evaluate(mood, false),
      noise = stirred,
      spot = await page.evaluate(reach, item);
    if (!spot) continue;
    // Some only show something while the mouse is on them. That is what those are for.
    await page.mouse.move(spot.x, spot.y);
    await page.clock.runFor(400);
    await wait();
    const over = await page.evaluate(mood, false),
      first = await picture();
    if (over.did !== rest.did || stirred !== noise || !same(calm, first, spot.box, wide)) {
      alive++;
      continue;
    }
    const before = await page.evaluate(mood, false),
      now = await page.evaluate(reach, item);
    if (!now || Math.abs(now.x - spot.x) > 2 || Math.abs(now.y - spot.y) > 2) continue;
    await page.mouse.click(spot.x, spot.y);
    await page.clock.runFor(1_500);
    await wait();
    const after = await page.evaluate(mood, false).catch(() => null);
    // A link to nowhere takes people to the top, which is no use to anybody.
    const moved =
      !after ||
      stirred !== noise ||
      after.did !== before.did ||
      after.at !== before.at ||
      after.kept !== before.kept ||
      (kind !== 'nowhere' && after.y !== before.y) ||
      (!!after.on && after.on !== before.on && !/^(button|a|input) /.test(after.on));
    if (moved) {
      alive++;
      if (!after) break;
      continue;
    }
    // Something else may have taken the click. Then nobody knows what the button does.
    if (!(await page.evaluate(arrived, item))) continue;
    if (kind === 'nowhere') await page.evaluate(reach, item);
    if (!same(first, await picture(), spot.box, wide)) {
      alive++;
      continue;
    }
    out.push({ kind, item });
  }
}
/** Writes something in a form and sends it. Whether that only loads the page again. */
async function idleForm(page: BrowserPage, item: number): Promise<boolean> {
  const spot = await page.evaluate(reach, item);
  if (!spot) return false;
  const before = await page.evaluate(words),
    bare = (url: string) => url.replace(/[?#].*$/, ''),
    from = bare(page.url());
  await page.evaluate(i => {
    const { form } = (window as unknown as Record<symbol, [HTMLButtonElement][]>)[Symbol.for('lookback seen')]![i]![0];
    if (!form) return;
    form.noValidate = true;
    for (const el of form.elements)
      if (el instanceof HTMLInputElement && /^(text|email|tel|url|number|password)$/.test(el.type) && !el.value)
        el.value = el.type === 'number' ? '7' : el.type === 'email' ? 'ana@example.com' : 'River';
      else if (el instanceof HTMLTextAreaElement && !el.value) el.value = 'River';
  }, item);
  const left = page.waitForEvent('framenavigated', { timeout: 3_000 }).then(
    () => true,
    () => false
  );
  await page.mouse.click(spot.x, spot.y);
  await page.clock.runFor(1_000).catch(() => {});
  if (!(await left)) return false;
  await page.waitForLoadState('load', { timeout: 8_000 }).catch(() => {});
  await page.clock.runFor(1_500).catch(() => {});
  return bare(page.url()) === from && (await page.evaluate(words)) === before;
}
