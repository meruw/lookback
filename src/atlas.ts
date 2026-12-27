// All screens of the app as it is now: starts at the home page, follows every link as a visitor would,
// and says where each one leads, what is wrong there, and which pages nobody can get to.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NoPage, type Camera } from './capture.ts';
import type { Screen } from './screens.ts';
import type { Ways } from './look.ts';
import { isLoud, tell } from './checkup.ts';
import type { Page } from './diff.ts';
import type { Project } from './github.ts';
import type { Repo } from './repo.ts';
import type { Place, Source } from './source.ts';
import type { Turn } from './turn.ts';
import { HANDS_OFF } from './web.ts';

/** Raise when a change in capture.ts makes old pictures outdated. */
const EDITION = 4;
/** Many apps have more pages than anybody could look at. Of those that are alike, a few are enough: this
 * many from the same page, and this many in the whole app. */
const FOLDER = 90,
  MOST = 40,
  ALIKE = 3,
  KIN = 8,
  ORPHANS = 6,
  AT_ONCE = 3;

export type Spot = {
  /** Written as `--page` wants it. */
  page: string;
  name: string;
  path: string;
  /** The first screen that leads here, by its number, and the words of that link. Nothing for the home
   * page, and for a page without any link to it. */
  from: number | null;
  by: string;
  state: 'waiting' | 'ready' | 'missing' | 'failed';
  why: string | null;
  /** Whether it only sends people on to another screen. */
  leads: boolean;
  /** Name of its picture, and how far down it goes. */
  picture: string | null;
  tall: number | null;
  /** Screens it leads to, by their numbers. */
  to: number[];
  problems: { text: string; loud: boolean; phone: boolean }[];
  /** Pages like this one that are not shown. */
  more: number;
  /** Whether it asked for data that nobody gave it. */
  alone: boolean;
};
type Known = { page: Page; ways: Ways };
type Found = Known & { picture: string };

/** The place of a screen in apps that keep it behind a hash is a place like any other. */
const open = (path: string) => path.replace(/^#!?\/?/, '');
/** Following these would do something, or lead to data. */
/** What tells one page from another. The same one may be written in several ways. */
const mark = (path: string) =>
  open(path)
    .replace(/(^|\/)index\.html?$/, '$1')
    .replace(/\.html?$/, '')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
/** "/posts/one" and "/posts/two" are alike. Pages right below the home page are not. */
const family = (path: string) => {
  const [place = '', search] = open(path).split('?'),
    parts = place.replace(/^\/+|\/+$/g, '').split('/');
  return search !== undefined ? `${place}?` : parts.length > 1 ? parts.slice(0, -1).join('/') : null;
};

export class Atlas {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #source: Source;
  readonly #studio: () => Promise<Camera>;
  readonly #turn: Turn;
  readonly #dir: string;
  readonly #screens: Screen[];
  readonly #tag: string;
  readonly #tidy: () => Promise<void>;
  #job: Promise<void> | null = null;
  #stopped = false;
  readonly #pictures = new Set<string>();
  spots: Spot[] = [];
  /** Pages that were found after there were enough. */
  left = 0;
  /** The version all of this is about. */
  head = '';
  read = false;
  problem: string | null = null;

  /** `dir` is where its pictures are kept, and `tag` says what else decides how they look. */
  constructor(parts: {
    project: Project;
    repo: Repo;
    source: Source;
    studio: () => Promise<Camera>;
    turn: Turn;
    dir: string;
    phone?: boolean;
    tag?: string;
    tidy?: () => Promise<void>;
  }) {
    this.#project = parts.project;
    this.#repo = parts.repo;
    this.#source = parts.source;
    this.#studio = parts.studio;
    this.#turn = parts.turn;
    this.#dir = parts.dir;
    this.#screens = parts.phone ? ['computer', 'phone'] : ['computer'];
    this.#tag = parts.tag ?? '';
    this.#tidy = parts.tidy ?? (async () => {});
  }

  get busy() {
    return this.#job !== null;
  }
  async stop(): Promise<void> {
    this.#stopped = true;
    await this.#job;
  }
  async picture(name: string): Promise<Buffer | null> {
    return this.#pictures.has(name.replace(/\.rest$/, ''))
      ? readFile(join(this.#dir, `${name}.png`)).catch(() => null)
      : null;
  }

  /** Walks through the app. Asking while that happens changes nothing. */
  look(): Promise<void> {
    if (this.#job) return this.#job;
    const head = this.#project.commits.at(-1)!;
    return (this.#job = this.#look(head.sha, head.date)
      .catch((e: unknown) => {
        this.problem = `The app could not be opened. ${e instanceof Error ? e.message.split('\n')[0] : ''}`.trim();
      })
      .finally(() => {
        this.head = head.sha;
        this.read = true;
        this.#job = null;
      }));
  }

  async #look(sha: string, date: string): Promise<void> {
    await mkdir(this.#dir, { recursive: true });
    this.spots = [];
    this.left = 0;
    this.problem = null;
    // The same files look the same, whatever their commit is called.
    const print = createHash('sha256')
      .update(`${EDITION} ${this.#tag} ${await this.#source.print(sha)}`)
      .digest('hex')
      .slice(0, 16);
    // An app that needs its own server keeps running for the whole walk, so it has a folder of its own.
    await this.#walk(sha, date, print, await this.#mine(() => this.#source.place(sha, FOLDER)));
  }

  async #walk(sha: string, date: string, print: string, place: Place): Promise<void> {
    const start = new URL(place.at('')),
      base = start.pathname.replace(/[^/]*$/, ''),
      known = new Map<string, number>(),
      alike = new Map<string, number[]>(),
      over = new Set<string>();
    let camera: Camera | null = null;
    const pathOf = (url: string) => {
      const at = new URL(url);
      return at.origin === start.origin && at.pathname.startsWith(base)
        ? at.pathname.slice(base.length) + at.search + at.hash
        : null;
    };
    const add = (path: string, from: number | null, by: string) => {
      const spot: Spot = {
        page: path || '/',
        path: `/${path}`,
        name: path ? (by && by.length <= 40 ? by : '') : 'Home',
        from,
        by,
        state: 'waiting',
        why: null,
        leads: false,
        picture: null,
        tall: null,
        to: [],
        problems: [],
        more: 0,
        alone: false
      };
      known.set(mark(path), this.spots.length);
      this.spots.push(spot);
      return this.spots.length - 1;
    };
    /** Looks at some pages at the same time, but always writes them down in the same order. */
    const visit = async (numbers: number[]) => {
      for (let i = 0; i < numbers.length && !this.#stopped; i += AT_ONCE) {
        const now = numbers.slice(i, i + AT_ONCE);
        const found = await this.#mine(() =>
          Promise.all(
            now.map(n =>
              this.#shoot(
                this.spots[n]!,
                place.at,
                `${print}-${createHash('sha256').update(this.spots[n]!.path).digest('hex').slice(0, 12)}`,
                date,
                async () => (camera ??= await this.#studio())
              )
            )
          )
        );
        for (const [k, got] of found.entries()) if (got) this.#write(now[k]!, got, pathOf, add, known, alike, over);
      }
    };
    try {
      add('', null, '');
      for (let at = 0; at < this.spots.length && !this.#stopped;) {
        const next = this.spots.length;
        await visit(this.spots.map((_, n) => n).slice(at, next));
        at = next;
      }
      const before = this.spots.length;
      if (!this.left) for (const path of await this.#orphans(sha, known)) add(path, null, '');
      await visit(this.spots.map((_, n) => n).slice(before));
      // A page that its website makes on its own is not in the files, so its place stays unknown.
      for (const s of this.spots)
        if (s.state === 'missing' && (await this.#source.elsewhere(sha, `${base}${s.page === '/' ? '' : s.page}`))) {
          s.state = 'failed';
          s.why = 'The website makes this page on its own, so it cannot be shown here.';
        }
    } finally {
      await (camera as Camera | null)?.close();
      await place.stop?.();
      if (camera) await this.#mine(() => this.#tidy()).catch(() => {});
    }
  }

  /** One page on every screen, from an earlier walk when nothing changed since. */
  async #shoot(
    spot: Spot,
    at: (page: string) => string,
    name: string,
    date: string,
    camera: () => Promise<Camera>
  ): Promise<Found[] | null> {
    const all: Found[] = [];
    for (const screen of this.#screens) {
      const picture = `${name}-${screen}`,
        file = join(this.#dir, picture),
        page = spot.page === '/' ? '/' : spot.page;
      try {
        let known = await readFile(`${file}.json`, 'utf8').then(
          t => JSON.parse(t) as Known | { none: true },
          () => null
        );
        if (!known) {
          try {
            const { png, rest, page: seen, ways } = await (await camera()).shoot(at(page), date, { screen });
            // What was taken while everything was closing may not be complete.
            if (this.#stopped) throw new Error('Lookback was closed.');
            await writeFile(`${file}.png`, png);
            if (rest) await writeFile(`${file}.rest.png`, rest);
            // Where a version is served from is another place every time.
            const home = new URL(at('')).origin,
              short = (url: string) => url.replace(home, '');
            known = {
              page: seen,
              ways: { ...ways, at: short(ways.at), out: ways.out.map(o => ({ ...o, url: short(o.url) })) }
            };
          } catch (e) {
            if (!(e instanceof NoPage)) throw e;
            if (this.#stopped) throw e;
            known = { none: true };
          }
          await writeFile(`${file}.json`, JSON.stringify(known));
        }
        if ('none' in known) {
          spot.state = 'missing';
          return null;
        }
        const home = new URL(at('')).origin;
        this.#pictures.add(picture);
        all.push({
          ...known,
          picture,
          ways: {
            ...known.ways,
            at: new URL(known.ways.at, home).href,
            out: known.ways.out.map(o => ({ ...o, url: new URL(o.url, home).href }))
          }
        });
      } catch (e) {
        if (screen !== this.#screens[0]) break;
        spot.state = 'failed';
        spot.why = (e instanceof Error ? e.message : String(e)).split('\n')[0]!;
        return null;
      }
    }
    return all;
  }

  #write(
    number: number,
    found: Found[],
    pathOf: (url: string) => string | null,
    add: (path: string, from: number, by: string) => number,
    known: Map<string, number>,
    alike: Map<string, number[]>,
    over: Set<string>
  ) {
    const spot = this.spots[number]!,
      [first] = found as [Found, ...Found[]],
      here = pathOf(first.ways.at);
    // An app may send people on to another page. Then this one is only a way to get there.
    const real = here === null ? undefined : known.get(mark(here));
    if (real !== undefined && real !== number && number > 0) {
      spot.state = 'failed';
      spot.leads = true;
      spot.why = `It leads to “${this.spots[real]!.name || this.spots[real]!.path}”.`;
      for (const s of this.spots) s.to = s.to.map(n => (n === number ? real : n));
      return;
    }
    const title = first.page.items.find(i => i.kind === 'heading' && i.name)?.name ?? first.ways.title;
    spot.state = 'ready';
    spot.picture = first.picture;
    spot.tall = first.page.rest ? first.page.tall : null;
    spot.name ||= title.slice(0, 80) || spot.path;
    spot.alone = first.page.missing > 0;
    for (const [i, f] of found.entries())
      for (const p of f.page.problems) {
        const text = tell(p, f.page);
        if (!spot.problems.some(o => o.text === text)) spot.problems.push({ text, loud: isLoud(p.kind), phone: i > 0 });
      }
    for (const { url, name } of first.ways.out) {
      const path = pathOf(url);
      // Files such as pictures and documents are no pages.
      if (path === null || HANDS_OFF.test(path) || /\.(?!html?$)[a-z0-9]{2,5}$/i.test(path.split(/[?#]/)[0]!)) continue;
      let to = known.get(mark(path));
      if (to === undefined) {
        const group = family(path),
          all = group === null ? [] : (alike.get(group) ?? []),
          near = all.filter(n => this.spots[n]!.from === number),
          same = near.length >= ALIKE ? near : all.length >= KIN ? all : [];
        if (same.length) {
          this.spots[same.at(-1)!]!.more++;
          known.set(mark(path), same.at(-1)!);
          continue;
        }
        if (this.spots.length >= MOST) {
          over.add(mark(path));
          this.left = over.size;
          continue;
        }
        to = add(path, number, name);
        if (group !== null) alike.set(group, [...all, to]);
      }
      if (to !== number && !spot.to.includes(to)) spot.to.push(to);
    }
  }

  /** Finished pages in the repository that no link leads to. Only for apps that are not built, because
   * only there every page is a file. */
  async #orphans(sha: string, known: Map<string, number>): Promise<string[]> {
    if (!(await this.#source.print(sha)).startsWith('ready')) return [];
    const { folder } = this.#project,
      root = folder ? `${folder}/` : '',
      out: string[] = [];
    for (const path of (await this.#repo.files(sha)).keys()) {
      if (out.length >= ORPHANS) break;
      const own = path.startsWith(root) ? path.slice(root.length) : '';
      if (
        !/\.html?$/.test(own) ||
        known.has(mark(own)) ||
        /(^|\/)(404|_[^/]*|google[0-9a-f]{8,})\.html?$|(^|\/)(node_modules|tests?|coverage|vendor|docs?\/api|\..*)\//i.test(
          own
        )
      )
        continue;
      const text = await this.#repo.text(sha, path).catch(() => '');
      // A piece of a page, or one that only sends people on, is no screen.
      if (/<title|<body/i.test(text) && !/http-equiv=["']?refresh/i.test(text)) out.push(own);
    }
    return out;
  }

  /** Somebody may be changing the project, or a new version may be arriving. That goes first. */
  async #mine<T>(job: () => Promise<T>): Promise<T> {
    for (let turn = 0; !this.#turn.free && turn < 1200; turn++) {
      if (this.#stopped) throw new Error('Lookback was closed.');
      await new Promise(done => setTimeout(done, 250));
    }
    return this.#turn.take('looking at all screens', job, true);
  }
}
