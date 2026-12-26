// Turns a list of commits into the versions a person would recognise by eye.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { boxOf, isLoud, mark, tell, type ProblemKind } from './checkup.ts';
import { NoPage, SCREENS, type Camera, type Capture, type Screen } from './capture.ts';
import { comparePages, pair, type Box, type Change, type Item, type Kind, type Page } from './diff.ts';
import type { Commit, Project } from './github.ts';
import { comparePictures } from './pictures.ts';
import type { Source } from './source.ts';

/** Raise when a change in capture.ts makes old pictures outdated. */
const EDITION = 14;
/** Below this share of changed pixels, and with nothing new or gone, nobody would notice. */
const NOTICEABLE = .002;

/** What is followed: one page on one kind of screen, and what to click to get to it. */
export type View = { name: string; page: string; steps: string[]; screen: Screen; width: number; height: number };
/** How a view looks in a version, and what changed there since the version before. */
export type Look = { picture: boolean; changes: Change[]; differs: number; alone: boolean; open: string | null };
/** `looks` has one entry per view, or null when that view could not be seen. */
export type Version = { sha: string; date: string; title: string; author: string; unseen: string[]; looks: (Look | null)[] };
export type Timeline = { views: View[]; versions: Version[]; total: number; done: number; failed: { sha: string; title: string; why: string }[]; ready: boolean };

/** One thing through all versions: the name it had first, where it was in each, and its new name
 * where that changed. */
export type Thing = { kind: Kind; name: string; seen: [version: number, x: number, y: number, width: number, height: number, name?: string][] };

/** Something wrong on a page, from the commit where it began to the one where it ended. A commit may
 * break something nobody sees, so it is not always a version: `since` is the version that was on
 * screen by then. */
export type Trouble = { kind: ProblemKind; text: string; loud: boolean; since: number; until: number | null; began: Origin; ended: Origin | null;
  /** Where it was in each version, and the commit whose picture shows it. */
  boxes: [version: number, box: Box | null, sha: string][] };
type Origin = { sha: string; date: string; title: string };

/** Pages are written as people say them: "about/", or "/ > Start > Settings" for a screen behind clicks. */
export function viewsOf(pages: string[] = ['/'], phone = false): View[] {
  const screens: Screen[] = phone ? ['computer', 'phone'] : ['computer'], seen = new Set<string>();
  return pages.flatMap(text => {
    const [first = '', ...steps] = text.split(/\s+>\s+/).map(s => s.trim()), page = first.replace(/^\/+/, '') || '/', name = [page === '/' ? 'Home' : `/${page.replace(/\/$/, '')}`, ...steps].join(' > ');
    if (seen.has(name)) return [];
    seen.add(name);
    return screens.map(screen => ({ name, page, steps: steps.filter(Boolean), screen, width: SCREENS[screen].width, height: SCREENS[screen].height }));
  });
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
/** Nothing at all when nobody knows what the page was like. */
const pageOf = (s: Shot): Page | null | undefined => s instanceof Error ? undefined : s?.page ?? null;

/** What one commit left behind on a page, and the version that was on screen by then. */
export type Step = { version: number; from: Origin; page: Page | null };
/** Follows every problem from the commit where it began to the one that ended it. */
export function troubles(trail: Step[]): Trouble[] {
  const all: Trouble[] = [];
  let before: Page | null = null, open = new Map<string, Trouble>();
  for (const { version, from, page } of trail) {
    // Behind a blocked way there is another screen, which says nothing about this one.
    if (page?.blocked) continue;
    const was = new Map(before && page ? pair(before.items, page.items).pairs.map(([a, b]) => [page.items.indexOf(b), before!.items.indexOf(a)]) : []), next = new Map<string, Trouble>();
    for (const p of page?.problems ?? []) {
      // What sticks out the most may change, but the page is too wide all the same.
      const item = p.kind === 'wide' ? undefined : p.item, key = (item: number | undefined) => `${mark(p)} ${item ?? ''}`, old = open.get(key(item === undefined ? undefined : was.get(item) ?? -1));
      if (next.has(key(item))) continue;
      const trouble = old ?? { kind: p.kind, text: '', loud: isLoud(p.kind), since: version, until: null, began: from, ended: null, boxes: [] };
      if (!old) all.push(trouble);
      trouble.text = tell(p, page!);
      const box = boxOf(p, page!.items), last = trouble.boxes.at(-1);
      if (last?.[0] === version) trouble.boxes.pop();
      trouble.boxes.push([version, box, from.sha]);
      next.set(key(item), trouble);
    }
    for (const t of open.values()) if (![...next.values()].includes(t)) { t.until = version; t.ended = from; }
    open = next; before = page;
  }
  return all;
}

export class Album {
  readonly timeline: Timeline;
  readonly #dir: string; readonly #tag: string;
  readonly #pages = new Map<string, Page>();
  /** For every view, the version with its newest picture. Later ones may have failed. */
  readonly #latest: (string | null)[];
  /** For every view, what each commit left behind, also the ones that changed nothing visible. */
  readonly #trail: Step[][];
  constructor(dir: string, views: View[] = viewsOf(), tag = '') { this.#dir = dir; this.#tag = tag; this.#latest = views.map(() => null); this.#trail = views.map(() => []); this.timeline = { views, versions: [], total: 0, done: 0, failed: [], ready: false }; }

  #note(commit: Commit, version: number, pages: (Page | null | undefined)[]) {
    for (const [view, page] of pages.entries()) if (page !== undefined) this.#trail[view]!.push({ version, from: { sha: commit.sha, date: commit.date, title: title(commit) }, page });
  }

  #file(sha: string, view: number, ending: string) {
    const { page, steps, screen } = this.timeline.views[view]!;
    return join(this.#dir, `${sha}-${createHash('sha256').update(`${EDITION} ${[page, ...steps].join(' > ')} ${this.#tag}${screen === 'phone' ? ' as a phone' : ''}`).digest('hex').slice(0, 8)}.${ending}`);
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
      const look = from.looks[i], known = this.#latest[i], before = known && this.#pages.get(`${known} ${i}`), after = this.#pages.get(`${origin} ${i}`);
      if (!look) return null;
      if (after) this.#pages.set(`${commit.sha} ${i}`, after);
      this.#latest[i] = after ? commit.sha : null;
      if (!after) return { ...look, changes: before ? [whole('gone')] : [] };
      if (!before) return { ...look, changes: [whole('new')], differs: 1 };
      const [a, b] = await Promise.all([this.picture(known, i), this.picture(origin, i)]);
      return { ...look, ...between({ png: a, page: before }, { png: b, page: after }) };
    }));
    this.#note(commit, versions.length, views.map((_, i) => looks[i] ? this.#pages.get(`${commit.sha} ${i}`) ?? null : undefined));
    versions.push({ sha: commit.sha, date: commit.date, title: title(commit), author: commit.author, unseen: [], looks });
  }

  /** Takes the pictures of a commit that is not on the timeline yet, and says what would change. */
  readonly #drafts = new Map<string, { shots: Shot[]; looks: (Look | null)[] }>();
  async sketch(commit: Commit, camera: Camera, source: Source): Promise<(Look | null)[]> {
    const { versions, views } = this.timeline, last = versions.at(-1), shots = await this.#capture(commit, camera, source, 0, []);
    if (!shots.some(taken)) throw shots.find(s => s instanceof Error) ?? new Error('There would be no web page.');
    const looks = await Promise.all(shots.map(async (shot, i): Promise<Look | null> => {
      const known = this.#latest[i], before = known && this.#pages.get(`${known} ${i}`);
      if (shot instanceof Error || !shot && !before) return null;
      if (!shot) return { picture: false, changes: [whole('gone')], differs: 1, alone: false, open: null };
      const found = before ? between({ png: await this.picture(known, i), page: before }, shot) : { changes: last ? [whole('new')] : [], differs: 1 };
      return { picture: true, ...found, alone: shot.page.missing > 0, open: await source.open(commit.sha, views[i]!.page).catch(() => null) };
    }));
    this.#drafts.set(commit.sha, { shots, looks });
    return looks;
  }

  /** The same files got another name. What was seen of them stays. */
  rename(from: string, { sha }: Commit): void {
    const draft = this.#drafts.get(from);
    if (draft) this.#drafts.set(sha, draft);
    this.#same.set(sha, this.#same.get(from) ?? from);
  }

  /** A commit that changes nothing anybody can see joins the last version. */
  fold(commit: Commit): void { this.timeline.versions.at(-1)?.unseen.push(title(commit)); }

  /** Puts a sketched commit at the end of the timeline. With nothing to see it joins the last version. */
  accept(commit: Commit, always = false): Version | null {
    const { versions } = this.timeline, last = versions.at(-1), draft = this.#drafts.get(commit.sha);
    if (!draft) throw new Error('That version was not sketched.');
    this.#drafts.delete(commit.sha);
    const seen = always || !last || draft.looks.some(l => l && (l.changes.length || l.differs >= NOTICEABLE));
    this.#note(commit, seen ? versions.length : versions.length - 1, draft.shots.map(pageOf));
    if (!seen) { last.unseen.push(title(commit)); return null; }
    for (const [i, shot] of draft.shots.entries()) {
      if (shot instanceof Error) continue;
      this.#latest[i] = shot && commit.sha;
      if (shot) this.#pages.set(`${commit.sha} ${i}`, shot.page);
    }
    const version = { sha: commit.sha, date: commit.date, title: title(commit), author: commit.author, unseen: [], looks: draft.looks };
    versions.push(version);
    return version;
  }

  async compare(a: string, b: string, view = 0): Promise<Change[] | null> {
    const seen = (sha: string) => this.timeline.versions.find(v => v.sha === sha)?.looks[view], x = this.#pages.get(`${a} ${view}`), y = this.#pages.get(`${b} ${view}`);
    if (!seen(a) || !seen(b)) return null;
    if (!x || !y) return x ? [whole('gone')] : y ? [whole('new')] : null;
    const [before, after] = await Promise.all([this.picture(a, view), this.picture(b, view)]);
    return between({ png: before, page: x }, { png: after, page: y }).changes;
  }

  /** The thing at exactly this place of a version. */
  itemAt(sha: string, view: number, box: Box): Item | null { return this.#pages.get(`${sha} ${view}`)?.items.find(i => i.box.every((n, k) => n === box[k])) ?? null; }

  /** What is on a page in its newest picture, as "kind name". */
  present(view: number): Set<string> {
    const known = this.#latest[view], page = known && this.#pages.get(`${known} ${view}`);
    return new Set(page && !page.blocked ? page.items.map(i => `${i.kind} ${i.name}`) : []);
  }

  /** Everything that ever was on a page, followed from version to version. */
  things(view = 0): Thing[] {
    const all: Thing[] = [], lost = new Map<string, Thing>(), called = new Map<Thing, string>();
    let now = new Map<Item, Thing>();
    for (const [version, v] of this.timeline.versions.entries()) {
      const page = this.#pages.get(`${v.sha} ${view}`), look = v.looks[view], items = look?.picture && page && !page.blocked ? page.items : [];
      const same = new Map(pair([...now.keys()], items).pairs.map(([before, after]) => [after, now.get(before)!])), still = new Set(same.values()), next = new Map<Item, Thing>();
      for (const [item, thing] of now) if (!still.has(thing)) lost.set(`${item.kind} ${item.name}`, thing);
      for (const item of items) {
        const key = `${item.kind} ${item.name}`;
        let thing = same.get(item) ?? lost.get(key);
        if (!thing) { all.push(thing = { kind: item.kind, name: item.name, seen: [] }); called.set(thing, item.name); }
        lost.delete(key);
        thing.seen.push([version, ...item.box, ...(item.name === called.get(thing) ? [] : [item.name]) as [string?]]);
        called.set(thing, item.name);
        next.set(item, thing);
      }
      now = next;
    }
    return all;
  }

  /** Everything that is or was wrong on a page, and since when. */
  checkup(view = 0): Trouble[] { return troubles(this.#trail[view] ?? []); }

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
    const place = await source.place(commit.sha, worker, twins);
    try {
      for (const [i, v] of views.entries()) {
        if (shots[i] !== undefined) continue;
        try {
          const shot = shots[i] = await camera.shoot(place.at(v.page), commit.date, v.screen, v.steps);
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

  #stopped = false;
  /** Leaves out the pictures that are still missing, because nobody waits for them any more. */
  stop(): void { this.#stopped = true; }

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
        open.get(c.sha)!(this.#stopped ? new Error('Lookback was closed.') : await this.#capture(c, camera, source, worker, twins.get(c.sha)!).catch((e: unknown) => e instanceof Error ? e : new Error(String(e))));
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
      const same = last && !looks.some(l => l && (l.changes.length || l.differs >= NOTICEABLE));
      this.#note(c, same ? t.versions.length - 1 : t.versions.length, got.map(pageOf));
      if (same) { last.unseen.push(title(c)); continue; }
      for (const [view, shot] of got.entries()) {
        if (shot instanceof Error) continue;
        shown[view] = shot;
        this.#latest[view] = shot && c.sha;
        if (shot) this.#pages.set(`${c.sha} ${view}`, shot.page);
      }
      t.versions.push({ sha: c.sha, date: c.date, title: title(c), author: c.author, unseen: [], looks });
    }
    await Promise.all(workers);
    t.ready = true;
    return t;
  }
}
