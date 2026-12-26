// Turns a list of commits into the versions a person would recognise by eye.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BuildError } from './build.ts';
import { NoPage, SCREENS, type Camera, type Capture, type Screen } from './capture.ts';
import { comparePages, type Change, type Page } from './diff.ts';
import type { Commit, Project } from './github.ts';
import { comparePictures } from './pictures.ts';
import type { Source } from './source.ts';

/** Raise when a change in capture.ts makes old pictures outdated. */
const EDITION = 8;
/** Below this share of changed pixels, and with nothing new or gone, nobody would notice. */
const NOTICEABLE = .002;

/** What is followed: one page on one kind of screen. */
export type View = { name: string; page: string; screen: Screen; width: number; height: number };
/** How a view looks in a version, and what changed there since the version before. */
export type Look = { picture: boolean; changes: Change[]; differs: number; alone: boolean; open: string | null };
/** `looks` has one entry per view, or null when that view could not be seen. */
export type Version = { sha: string; date: string; title: string; author: string; unseen: string[]; looks: (Look | null)[] };
export type Timeline = { views: View[]; versions: Version[]; total: number; done: number; failed: { sha: string; title: string; why: string }[]; ready: boolean };

export function viewsOf(pages: string[] = ['/'], phone = false): View[] {
  const screens: Screen[] = phone ? ['computer', 'phone'] : ['computer'], named = [...new Set(pages.map(p => p === '/' ? p : p.replace(/^\/+/, '')))];
  return named.flatMap(page => screens.map(screen => ({ name: page === '/' ? 'Home' : `/${page.replace(/\/$/, '')}`, page, screen, width: SCREENS[screen].width, height: SCREENS[screen].height })));
}

const title = (c: Commit) => c.message.split('\n')[0]!.trim();
const whole = (type: 'gone' | 'new'): Change => ({ type, text: 'This whole page', loud: type === 'gone', boxes: [] });

function between(before: Capture, after: Capture): { changes: Change[]; differs: number } {
  const look = comparePictures(before.png, after.png), scale = look.width / after.page.width;
  // Pictures of a phone have more pixels than the page has points.
  if (scale !== 1) for (const r of look.regions) r.box = r.box.map(n => Math.round(n / scale)) as typeof r.box;
  return { changes: comparePages(before.page, after.page, look.share < NOTICEABLE ? null : look), differs: look.share };
}

/** A picture, or nothing when the version does not have that page, or what went wrong. */
type Shot = Capture | null | Error;
const taken = (s: Shot | undefined): s is Capture => !!s && !(s instanceof Error);

export class Album {
  readonly timeline: Timeline;
  readonly #dir: string; readonly #tag: string;
  readonly #pages = new Map<string, Page>();
  constructor(dir: string, views: View[] = viewsOf(), tag = '') { this.#dir = dir; this.#tag = tag; this.timeline = { views, versions: [], total: 0, done: 0, failed: [], ready: false }; }

  #file(sha: string, view: number, ending: string) {
    const { page, screen } = this.timeline.views[view]!;
    return join(this.#dir, `${sha}-${createHash('sha256').update(`${EDITION} ${page} ${this.#tag}${screen === 'phone' ? ' on a phone' : ''}`).digest('hex').slice(0, 8)}.${ending}`);
  }
  /** Versions that came back look like the version they came from. */
  readonly #same = new Map<string, string>();
  async picture(sha: string, view = 0): Promise<Buffer> {
    if (!this.timeline.views[view]) throw new Error('There is no such view.');
    return readFile(this.#file(this.#same.get(sha) ?? sha, view, 'png'));
  }

  /** Adds a version that someone just went back to. Its pictures are already in the album. */
  async add(commit: Commit, sameAs: string): Promise<void> {
    const { versions, views } = this.timeline, last = versions.at(-1), from = versions.find(v => v.sha === sameAs), origin = this.#same.get(sameAs) ?? sameAs;
    if (!last || !from) throw new Error('That version has no picture.');
    this.#same.set(commit.sha, origin);
    const looks = await Promise.all(views.map(async (_, i): Promise<Look | null> => {
      const look = from.looks[i], before = this.#pages.get(`${last.sha} ${i}`), after = this.#pages.get(`${origin} ${i}`);
      if (after) this.#pages.set(`${commit.sha} ${i}`, after);
      if (!look) return null;
      if (!after) return { ...look, changes: before ? [whole('gone')] : [] };
      if (!before) return { ...look, changes: [whole('new')], differs: 1 };
      const [a, b] = await Promise.all([this.picture(last.sha, i), this.picture(origin, i)]);
      return { ...look, ...between({ png: a, page: before }, { png: b, page: after }) };
    }));
    versions.push({ sha: commit.sha, date: commit.date, title: title(commit), author: commit.author, unseen: [], looks });
  }

  async compare(a: string, b: string, view = 0): Promise<Change[] | null> {
    const seen = (sha: string) => this.timeline.versions.find(v => v.sha === sha)?.looks[view], x = this.#pages.get(`${a} ${view}`), y = this.#pages.get(`${b} ${view}`);
    if (!seen(a) || !seen(b)) return null;
    if (!x || !y) return x ? [whole('gone')] : y ? [whole('new')] : null;
    const [before, after] = await Promise.all([this.picture(a, view), this.picture(b, view)]);
    return between({ png: before, page: x }, { png: after, page: y }).changes;
  }

  /** The pictures of one commit, from the album when they are there. */
  async #capture(commit: Commit, camera: Camera, source: Source, worker: number, twins: string[]): Promise<Shot[]> {
    const { views } = this.timeline, read = (view: number, ending: string) => readFile(this.#file(commit.sha, view, ending), 'utf8').catch(() => null);
    const shots = await Promise.all(views.map(async (v, i): Promise<Shot | undefined> => {
      try {
        const [png, page] = await Promise.all([this.picture(commit.sha, i), readFile(this.#file(commit.sha, i, 'json'), 'utf8')]);
        return { png, page: { ...JSON.parse(page) as Page, fold: v.height } };
      } catch { return await read(i, 'none') === null ? undefined : null; }
    }));
    if (!shots.includes(undefined)) return shots as Shot[];
    const known = await read(0, 'txt');
    if (known) throw new BuildError(known);
    const place = await source.place(commit.sha, worker, twins).catch(async (e: unknown) => {
      if (e instanceof BuildError) await writeFile(this.#file(commit.sha, 0, 'txt'), e.message);
      throw e;
    });
    try {
      for (const [i, v] of views.entries()) {
        if (shots[i] !== undefined) continue;
        try {
          const shot = shots[i] = await camera.shoot(place.at(v.page), commit.date, v.screen);
          await writeFile(this.#file(commit.sha, i, 'png'), shot.png);
          await writeFile(this.#file(commit.sha, i, 'json'), JSON.stringify(shot.page));
        } catch (e) {
          shots[i] = e instanceof NoPage ? null : e instanceof Error ? e : new Error(String(e));
          if (e instanceof NoPage) await writeFile(this.#file(commit.sha, i, 'none'), '');
        }
      }
    } finally { await place.stop?.(); }
    return shots as Shot[];
  }

  async fill(project: Project, source: Source, camera: Camera, atOnce = 4): Promise<Timeline> {
    await mkdir(this.#dir, { recursive: true });
    const t = this.timeline, prints = await Promise.all(project.commits.map(c => source.print(c.sha)));
    // Commits that left the website's files alone need no picture.
    const touched = project.commits.map((c, i) => i === 0 ? prints[0] !== '' : prints[i] !== prints[i - 1]);
    const queue = project.commits.filter((_, i) => touched[i]);
    t.total = queue.length;
    const twins = new Map<string, string[]>();
    for (let i = 0, own: string[] = []; i < touched.length; i++) { if (touched[i]) twins.set(project.commits[i]!.sha, own = []); else own.push(project.commits[i]!.sha); }

    const shots = new Map<string, Promise<Shot[] | Error>>(), open = new Map<string, (r: Shot[] | Error) => void>();
    for (const c of queue) shots.set(c.sha, new Promise(done => open.set(c.sha, done)));
    let next = 0;
    const workers = Array.from({ length: Math.min(atOnce, queue.length) }, async (_, worker) => {
      for (let c = queue[next++]; c; c = queue[next++]) {
        open.get(c.sha)!(await this.#capture(c, camera, source, worker, twins.get(c.sha)!).catch((e: unknown) => e instanceof Error ? e : new Error(String(e))));
        t.done++;
      }
    });

    const shown: (Capture | null)[] = t.views.map(() => null);
    for (const [i, c] of project.commits.entries()) {
      const last = t.versions.at(-1), got = touched[i] ? await shots.get(c.sha)! : null;
      const fail = (why: string) => { t.failed.push({ sha: c.sha, title: title(c), why: why.split('\n')[0]! }); };
      if (got instanceof Error) { fail(got.message); continue; }
      if (!got) { last?.unseen.push(title(c)); continue; }
      if (!got.some(taken)) { fail(got.find(s => s instanceof Error)?.message ?? 'There is no web page in this version.'); continue; }
      const looks = await Promise.all(got.map(async (shot, view): Promise<Look | null> => {
        const was = shown[view] ?? null, page = t.views[view]!.page;
        if (shot instanceof Error || !shot && !was) return null;
        if (!shot) return { picture: false, changes: [whole('gone')], differs: 1, alone: false, open: null };
        const found = was ? between(was, shot) : { changes: last ? [whole('new')] : [], differs: 1 };
        return { picture: true, ...found, alone: shot.page.missing > 0, open: await source.open(c.sha, page, twins.get(c.sha)).catch(() => null) };
      }));
      if (last && !looks.some(l => l && (l.changes.length || l.differs >= NOTICEABLE))) { last.unseen.push(title(c)); continue; }
      for (const [view, shot] of got.entries()) {
        if (shot instanceof Error) continue;
        shown[view] = shot;
        if (shot) this.#pages.set(`${c.sha} ${view}`, shot.page);
      }
      t.versions.push({ sha: c.sha, date: c.date, title: title(c), author: c.author, unseen: [], looks });
    }
    await Promise.all(workers);
    t.ready = true;
    return t;
  }
}
