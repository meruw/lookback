// Follows a person through their app, to learn the way to a screen that has no address. They click in a window as they
// always do, and what comes out is the same text that others write by hand: "/ > Start > Your name: Ana".
import type { Answers } from './answers.ts';
import { launch, type Camera } from './capture.ts';
import { likeness } from './diff.ts';
import { Gate } from './gate.ts';
import type { Project } from './github.ts';
import type { Source } from './source.ts';
import type { Album } from './timeline.ts';
import { Refusal } from './turn.ts';
import { fieldOf, thingOf, told } from './walk.ts';

/** Where somebody went: the page that they came to last and what they did there, and everything from the beginning. */
export type Trail = { last: Way; whole: Way; text: string; nameless: boolean; secret: boolean };
type Way = { page: string; steps: string[] };
type Options = {
  answers?: Answers | null;
  language?: string;
  /** Plays the person in a test, in a window that nobody sees. */
  visit?: (page: import('playwright-core').Page) => Promise<void>;
};
type Said = { step?: string; done?: boolean; nameless?: true; secret?: true };

/** Opens a window with the app and writes down what people do there, until they say that they are where they want to be.
 * Nothing when they close it before. */
export async function trace(address: string, { answers = null, language, visit }: Options = {}): Promise<Trail | null> {
  const browser = await launch({ headless: !!visit, args: ['--window-size=1296,900'] }).catch((e: unknown) => {
    throw new Refusal('A browser window couldn’t be opened on this computer.', { cause: e });
  });
  try {
    const { origin } = new URL(address),
      context = await browser.newContext({
        viewport: visit ? { width: 1280, height: 800 } : null,
        serviceWorkers: 'block',
        acceptDownloads: false,
        ...(language && { locale: language })
      }),
      gate = new Gate(address, { answers, live: false, phone: false }),
      pageOf = (url: string) => {
        const u = new URL(url);
        return u.pathname + u.search + (/^#!?\//.test(u.hash) ? u.hash : '');
      },
      whole: Way = { page: pageOf(address), steps: [] };
    let last: Way = { page: whole.page, steps: [] },
      nameless = false,
      secret = false,
      end = (_: string | null) => {};
    const ended = new Promise<string | null>(done => {
      end = done;
    });
    // The same rules as when pictures are taken: nothing that is done here reaches anybody.
    await gate.guard(context);
    await answers?.prepare(context, origin);
    await context.exposeBinding('lookbackSays', async ({ page }, said: Said) => {
      if (said.step) for (const way of [whole, last]) add(way.steps, said.step);
      nameless ||= !!said.nameless;
      secret ||= !!said.secret;
      if (said.done === true)
        end(await page.evaluate(() => (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim()).catch(() => ''));
      if (said.done === false) end(null);
      return whole.steps.length;
    });
    await context.addInitScript({ content: `(${watch.toString()})(${thingOf.toString()}, ${fieldOf.toString()})` });
    const page = await context.newPage();
    gate.watch(page);
    page.on('framenavigated', frame => {
      if (frame !== page.mainFrame() || !frame.url().startsWith(origin)) return;
      const now = pageOf(frame.url());
      if (now !== last.page) last = { page: now, steps: [] };
    });
    // Another window would have nobody to watch it.
    context.on('page', other => {
      if (other !== page)
        void other
          .waitForLoadState('domcontentloaded')
          .catch(() => {})
          .then(() => {
            const url = other.url();
            void other.close().catch(() => {});
            if (url.startsWith(origin)) void page.goto(url).catch(() => {});
          });
    });
    page.on('close', () => {
      end(null);
    });
    browser.on('disconnected', () => {
      end(null);
    });
    await page.goto(address, { timeout: 60_000 });
    await visit?.(page);
    const text = await ended;
    // Whatever is still on its way is of no use any more.
    await context.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    return text === null ? null : { last, whole, text, nameless, secret };
  } finally {
    // The window goes at once. The browser behind it may take a while to end, and nobody has to wait for that.
    await Promise.all(browser.contexts().map(c => c.close().catch(() => {})));
    void browser.close().catch(() => {});
  }
}
/** What is written in a field again counts once, and so does what is written there while Enter is pressed. */
function add(steps: string[], step: string): void {
  const field = (s = '') => /^(.+?):\s/.exec(s)?.[1],
    before = steps.at(-1);
  if (step === steps.at(-2) && before === 'Enter' && field(step)) return;
  if (field(step) && field(step) === field(before)) steps.pop();
  steps.push(step);
}

/** Runs inside of the page, before anything else there. */
function watch(thingOf: typeof import('./walk.ts').thingOf, fieldOf: typeof import('./walk.ts').fieldOf): void {
  if (window !== top) return;
  const say = (said: Said) =>
      (window as unknown as { lookbackSays: (said: Said) => Promise<number> }).lookbackSays(said).then(
        n => {
          tell(n);
        },
        () => {}
      ),
    host = document.createElement('div'),
    clean = (s: unknown) =>
      String(s ?? '')
        .replace(/\s+/g, ' ')
        .replace(/ >(?= )/g, '')
        .trim(),
    SECRET =
      'input[type=password],input[autocomplete*=password],input[autocomplete=one-time-code],input[autocomplete^=cc-],input[name*=passw i],input[id*=passw i]',
    FIELD = 'input:not([type=button]):not([type=submit]):not([type=reset]):not([type=image]),textarea,select';
  let tell = (_: number) => {},
    entered = -1e9;

  /* A name is only good when it leads back to the same thing. */
  const nameOf = (el: HTMLElement): string | null => {
    const names = [
      el.getAttribute('aria-label'),
      el.innerText,
      el.matches('input') ? (el as HTMLInputElement).value : '',
      el.getAttribute('title'),
      el.getAttribute('alt'),
      el.querySelector('img[alt]')?.getAttribute('alt')
    ]
      .map(clean)
      .filter(n => n && n.length <= 80);
    const leads = (to: Element | null) => !!to && (to === el || to.contains(el) || el.contains(to));
    for (const name of names) if (leads(thingOf([name, true]))) return name;
    for (const name of names)
      for (let n = 1; n <= 30; n++) {
        const to = thingOf([name, true, n]);
        if (!to) break;
        if (leads(to)) return `${name} #${n}`;
      }
    return null;
  };
  const ours = (e: Event) => e.composedPath().includes(host);

  document.addEventListener(
    'click',
    e => {
      // Enter in a field also presses the button of its form, and nobody clicked on that.
      if (ours(e) || !e.isTrusted || (!e.detail && performance.now() - entered < 200)) return;
      const at = e.target as HTMLElement | null;
      let el = at?.closest<HTMLElement>(
        'button,a,summary,input,select,textarea,[role=button],[role=tab],[role=menuitem],[role=link],[onclick]'
      );
      // What is written or chosen in a field is told when that is done.
      if (el?.matches(FIELD) || (!el && at?.closest('label')?.control)) return;
      for (let up = at; !el && up && up !== document.body; up = up.parentElement)
        if (getComputedStyle(up).cursor === 'pointer') el = up;
      if (!el) return;
      const name = nameOf(el);
      void say(name ? { step: name } : { nameless: true });
    },
    true
  );
  /* A label may hold its field, and the words in there are not its name. */
  const wordsOf = (label: HTMLElement) => {
    const copy = label.cloneNode(true) as HTMLElement;
    for (const inner of copy.querySelectorAll(FIELD)) inner.remove();
    return copy.textContent;
  };
  const write = (el: Element | null) => {
    if (!el?.matches(FIELD)) return;
    if (el.matches(SECRET)) return void say({ secret: true });
    const field = el as HTMLInputElement,
      tick = /^(checkbox|radio)$/.test(field.type) && el.localName === 'input',
      value =
        el.localName === 'select'
          ? clean((el as unknown as HTMLSelectElement).selectedOptions[0]?.label)
          : tick
            ? field.checked
              ? 'yes'
              : 'no'
            : clean(field.value),
      by = (el.getAttribute('aria-labelledby') ?? '')
        .split(/\s+/)
        .map(id => (id ? document.getElementById(id)?.innerText : ''))
        .join(' '),
      name = [
        el.getAttribute('aria-label'),
        by,
        ...[...(field.labels ?? [])].map(wordsOf),
        el.getAttribute('placeholder'),
        el.getAttribute('title'),
        el.getAttribute('name'),
        el.id
      ]
        .map(clean)
        .map(n => n.replace(/\s*[:*]+$/, ''))
        .find(n => n && !n.includes(': ') && fieldOf(n) === el);
    void say(name ? { step: `${name}: ${value}` } : { nameless: true });
  };
  document.addEventListener(
    'change',
    e => {
      if (e.isTrusted && !ours(e)) write(e.target as Element);
    },
    true
  );
  document.addEventListener(
    'keydown',
    e => {
      const el = e.target as Element | null;
      if (e.key !== 'Enter' || e.isComposing || !e.isTrusted || !el?.matches('input') || !el.matches(FIELD)) return;
      entered = performance.now();
      if ((el as HTMLInputElement).value) write(el);
      void say({ step: 'Enter' });
    },
    true
  );

  /* The bar at the bottom. Its styles are set one by one, because some pages forbid style sheets of others. */
  const bar = () => {
    const root = host.attachShadow({ mode: 'closed' }),
      make = (tag: string, text: string, style: Partial<CSSStyleDeclaration>) => {
        const el = document.createElement(tag);
        el.textContent = text;
        Object.assign(el.style, { font: '500 14px/1.2 system-ui,sans-serif', ...style });
        return el;
      },
      button = (text: string, main: boolean) =>
        make('button', text, {
          minHeight: '32px',
          padding: '0 14px',
          borderRadius: '6px',
          border: main ? '0' : '1px solid #777',
          background: main ? '#fff' : 'transparent',
          color: main ? '#1a1a1c' : '#fff',
          cursor: 'pointer',
          whiteSpace: 'nowrap'
        }),
      line = make('span', '', { color: '#fff', padding: '0 6px' }),
      done = button('Follow this screen', true),
      stop = button('Cancel', false),
      turn = button('↑', false);
    Object.assign(host.style, {
      position: 'fixed',
      zIndex: '2147483647',
      left: '50%',
      bottom: '16px',
      transform: 'translateX(-50%)',
      display: 'flex'
    });
    const box = make('div', '', {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      padding: '10px',
      borderRadius: '10px',
      background: '#1a1a1c',
      boxShadow: '0 8px 24px #00000059,0 0 0 1px #ffffff2e'
    });
    turn.setAttribute('aria-label', 'Move this bar');
    turn.onclick = () => {
      const up = host.style.bottom !== 'auto';
      Object.assign(host.style, up ? { bottom: 'auto', top: '16px' } : { bottom: '16px', top: 'auto' });
      turn.textContent = up ? '↓' : '↑';
    };
    done.onclick = () => void say({ done: true });
    stop.onclick = () => void say({ done: false });
    tell = n => {
      line.textContent = n ? `${n} ${n === 1 ? 'step' : 'steps'}` : 'Go to the screen you want to follow';
    };
    tell(0);
    box.append(line, done, stop, turn);
    root.append(box);
    // An app may throw away everything that it did not put there itself.
    const put = () => {
      if (!host.isConnected) document.documentElement.append(host);
    };
    put();
    new MutationObserver(put).observe(document.documentElement, { childList: true });
    void say({});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bar);
  else bar();
}

/** The way that was found, and how it looks when Lookback goes there. */
export type Found = {
  page: string;
  told: string[];
  picture: string;
  /** Whether it is the same screen that the person saw. */
  same: boolean;
  notes: string[];
};
export type Parts = {
  project: Project;
  source: Source;
  album: Album;
  studio: () => Promise<Camera>;
  answers?: Answers | null;
  language?: string;
};
/** Asks a person for a way through the newest version, and goes it once more to see whether it works. */
export class Tracer {
  readonly #parts: Parts;
  readonly #visit: Options['visit'];
  #busy = false;
  constructor(parts: Parts, visit?: Options['visit']) {
    this.#parts = parts;
    this.#visit = visit;
  }

  async take(): Promise<Found | null> {
    if (this.#busy) throw new Refusal('The window is already open.');
    this.#busy = true;
    const { project, source, album, studio, answers = null, language } = this.#parts;
    const { sha } = project.commits.at(-1)!;
    try {
      const place = await source.place(sha, 0).catch((e: Error) => {
        throw new Refusal(`The latest version can’t be opened. ${e.message.split('\n')[0]}`);
      });
      try {
        const trail = await trace(place.at(''), { answers, language, visit: this.#visit });
        if (!trail) return null;
        const camera = await studio();
        try {
          const go = async ({ page, steps }: Way) => {
              const short = page.startsWith(project.base) ? page.slice(project.base.length) : page.slice(1),
                shot = await camera.shoot(place.at(short), album.day, { steps, deep: false }).catch(() => null);
              return {
                way: [short || '/', ...steps].join(' > '),
                shot,
                blocked: shot?.page.blocked,
                like: shot && !shot.page.blocked ? likeness(shot.page.text ?? '', trail.text.slice(0, 40_000)) : 0
              };
            },
            only = trail.last.page === trail.whole.page && trail.last.steps.length === trail.whole.steps.length;
          // An address is the shorter way. But some screens only open for those who come from the one before.
          let best = await go(trail.last);
          if (best.like < ALIKE && !only) {
            const other = await go(trail.whole);
            if (other.like > best.like || !best.shot) best = other;
          }
          if (!best.shot) throw new Refusal('This screen couldn’t be opened again.');
          return {
            page: best.way,
            told: sayWay(best.way),
            picture: `data:image/png;base64,${best.shot.png.toString('base64')}`,
            same: best.like >= ALIKE,
            notes: [
              ...(best.blocked ? [`“${best.blocked}” wasn’t found when Lookback repeated your steps.`] : []),
              ...(trail.nameless
                ? ['One of your clicks was on something without a name, so it can’t be repeated.']
                : []),
              ...(trail.secret ? ['Your password wasn’t recorded.'] : [])
            ]
          };
        } finally {
          await camera.close();
        }
      } finally {
        await place.stop?.();
      }
    } finally {
      this.#busy = false;
    }
  }
}
/** Two pictures of one screen say almost the same. A clock or a greeting may differ. */
const ALIKE = 0.85;
/** One line for each step, as one would explain it to somebody. */
function sayWay(way: string): string[] {
  const [page = '/', ...steps] = way.split(' > ');
  return [page === '/' ? 'Open the home page' : `Open /${page.replace(/^\//, '')}`, ...steps.map(s => told([s]))].map(
    s => s[0]!.toUpperCase() + s.slice(1)
  );
}
