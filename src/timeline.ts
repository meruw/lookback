// Turns a list of commits into the versions a person would recognise by eye.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { introduce, type Shown } from './card.ts';
import { boxOf, isLoud, mark, tell, untranslated, type ProblemKind } from './checkup.ts';
import { NoPage, type Camera, type Capture } from './capture.ts';
import { SCREENS, type Guise, type Screen } from './screens.ts';
import { comparePages, pair, type Box, type Change, type Item, type Kind, type Page } from './diff.ts';
import type { Commit, Project } from './github.ts';
import type { Hint } from './hint.ts';
import { comparePictures, compareWholes } from './pictures.ts';
import type { Source } from './source.ts';
import { taste, type Taste } from './style.ts';
import { scales, type Scales } from './weight.ts';

/** Raise when a change in capture.ts makes old pictures outdated. */
const EDITION = 24;
/** Below this share of changed pixels, and with nothing new or gone, nobody would notice. */
export const NOTICEABLE = 0.002;
/** Below the first screen, where nobody looks first, places with fewer changed points than this are edges
 * of things that moved. */
const DUST = 200;

/** What is followed: one page on one kind of screen, and what to click to get to it. */
export type View = {
  name: string;
  page: string;
  steps: string[];
  screen: Screen;
  width: number;
  height: number;
  /** Who looks at it, when that is not the usual visitor, and the number of the view that the usual one gets. */
  as?: Guise;
  of?: number;
  /** What to click on was in no version, so all pictures of this view show another screen. */
  lost?: string;
};
/** How a view looks in a version, and what changed there since the version before. */
export type Look = {
  picture: boolean;
  changes: Change[];
  differs: number;
  alone: boolean;
  open: string | null;
  /** How far down its pictures go, when there is more than the first screen. */
  tall?: number;
};
/** `looks` has one entry per view, or null when that view could not be seen. */
export type Version = {
  sha: string;
  date: string;
  title: string;
  author: string;
  unseen: string[];
  /** How many commits right before it could not be shown. What changed here may have come with one of them. */
  after?: number;
  looks: (Look | null)[];
};
export type Timeline = {
  views: View[];
  versions: Version[];
  total: number;
  done: number;
  failed: { sha: string; title: string; why: string }[];
  /** Why there is nothing to see, once that is known. */
  hint?: Hint | null;
  ready: boolean;
};

/** One thing through all versions: the name it had first, where it was in each, and its new name
 * where that changed. */
export type Thing = {
  kind: Kind;
  name: string;
  seen: [version: number, x: number, y: number, width: number, height: number, name?: string][];
};

/** Something wrong on a page, from the commit where it began to the one where it ended. A commit may
 * break something nobody sees, so it is not always a version: `since` is the version that was on
 * screen by then. */
export type Trouble = {
  kind: ProblemKind;
  text: string;
  /** What it is about, in no language: an address, a file. */ note: string;
  loud: boolean;
  since: number;
  until: number | null;
  began: Origin;
  ended: Origin | null;
  /** Where it was in each version, and the commit whose picture shows it. */
  boxes: [version: number, box: Box | null, sha: string][];
};
export type Origin = { sha: string; date: string; title: string };

/** Something that a change breaks, or puts right. */
export type Verdict = {
  view: number;
  kind: ProblemKind;
  note: string;
  text: string;
  loud: boolean;
  fixed: boolean;
  box: Box | null;
};

/** A page that could not be shown, although it can be seen today. */
export type Lost = { view: number; why: string };

/** What people call a language, such as "Spanish" for "es". */
export const tongue = (code: string): string => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
};
/** Pages are written as people say them: "about/", or "/ > Start > Settings" for a screen behind clicks.
 * Everybody who sees them in another way gets views of their own, which come last. */
export function viewsOf(
  pages: string[] = ['/'],
  phone = false,
  { dark = false, languages = [] }: { dark?: boolean; languages?: string[] } = {}
): View[] {
  const usual = usually(pages, phone),
    others: { as: Guise; name: string }[] = [
      ...(dark ? [{ as: { dark }, name: 'dark' }] : []),
      ...[...new Set(languages)].map(language => ({ as: { language }, name: tongue(language) }))
    ];
  // The words to click on are other ones in another language, so nobody would get there.
  return [
    ...usual,
    ...others.flatMap(({ as, name }) =>
      usual
        .map((v, of): View => ({ ...v, name: `${v.name} (${name})`, as, of }))
        .filter(v => !as.language || !v.steps.length)
    )
  ];
}
/** Whether a view says nothing that the usual one does not say too. An app in the dark mostly changes as it
 * does by day, and in another language it says the same with other words. */
export function repeats(views: View[], looks: (Look | null)[], view: number): boolean {
  const { of, as } = views[view]!,
    a = of === undefined ? null : looks[of],
    b = looks[view],
    seen = (l: Look) => l.changes.length > 0 || l.differs >= NOTICEABLE;
  return (
    !!a &&
    !!b &&
    seen(a) === seen(b) &&
    a.changes.length === b.changes.length &&
    a.changes.every(
      (c, i) =>
        c.type === b.changes[i]!.type &&
        c.loud === b.changes[i]!.loud &&
        (!!as?.language || c.text === b.changes[i]!.text)
    )
  );
}
function usually(pages: string[], phone: boolean): View[] {
  const screens: Screen[] = phone ? ['computer', 'phone'] : ['computer'],
    seen = new Set<string>();
  return pages.flatMap(text => {
    const parts = text.split(/\s*(?:^|\s)>\s+/).map(s => s.trim()),
      // "Start > Settings" begins on the home page. What has a slash or a dot is an address.
      [first = '', ...steps] = parts.length > 1 && parts[0] && !/[/.]/.test(parts[0]) ? ['/', ...parts] : parts,
      page = first.replace(/^\/+/, '') || '/',
      name = [page === '/' ? 'Home' : `/${page.replace(/\/$/, '')}`, ...steps].join(' > ');
    if (seen.has(name)) return [];
    seen.add(name);
    return screens.map(screen => ({
      name,
      page,
      steps: steps.filter(Boolean),
      screen,
      width: SCREENS[screen].width,
      height: SCREENS[screen].height
    }));
  });
}

/** Tells which version people see once a commit is there: the newest one that is not newer than it. */
export function versionBy(
  commits: { sha: string }[],
  versions: { sha: string }[]
): (sha: string | null | undefined) => number | null {
  const order = new Map(commits.map((c, i) => [c.sha, i]));
  return sha => {
    const at = order.get(sha ?? '');
    const version = at === undefined ? -1 : versions.findLastIndex(v => (order.get(v.sha) ?? Infinity) <= at);
    return version < 0 ? null : version;
  };
}

const title = (c: Commit) => c.message.split('\n')[0]!.trim();
const whole = (type: 'gone' | 'new'): Change => ({ type, text: 'Entire page', loud: type === 'gone', boxes: [] });

/** Pictures of a page and what is on it. The part below the first screen can be large, so it stays in its
 * file until somebody needs it. */
type Seen = { png: Buffer; page: Page; rest: string | null };

/** Without `deep` only the words tell what changed below the first screen, which is much faster. */
async function between(before: Seen, after: Seen, deep = true): Promise<{ changes: Change[]; differs: number }> {
  const look = comparePictures(before.png, after.png),
    scale = look.width / after.page.width,
    points = <T extends { box: Box }>(all: T[]) => {
      if (scale !== 1) for (const r of all) r.box = r.box.map(n => Math.round(n / scale)) as Box;
      return all;
    };
  // Pictures of a phone have more pixels than the page has points.
  points(look.regions);
  let below = null,
    share = 0;
  // A page may be tall and still have no picture of the rest, for example because it moved on by itself.
  // Then nobody knows what was there, and that is no change.
  const known = (s: Seen) => s.rest !== null || s.page.height <= s.page.fold + 24,
    noticed = look.share >= NOTICEABLE;
  if (
    deep &&
    (before.rest || after.rest) &&
    known(before) &&
    known(after) &&
    !(before.png.equals(after.png) && before.page.rest === after.page.rest)
  ) {
    const [a, b] = await Promise.all([before.rest && readFile(before.rest), after.rest && readFile(after.rest)]),
      found = compareWholes({ png: before.png, rest: a || null }, { png: after.png, rest: b || null });
    // What is on the first screen was already told by its own pictures. When it goes on below, the place
    // is as large as it really is.
    const { fold } = after.page,
      regions = points(found.regions).filter(r => {
        const [x, y, w, h] = r.box,
          same =
            noticed &&
            look.regions.find(
              o => o.box[1] + o.box[3] > y && o.box[1] < y + h && o.box[0] < x + w && x < o.box[0] + o.box[2]
            );
        if (same && y + h > fold && same.box[1] + same.box[3] >= fold - 2) {
          const [a, b, c] = same.box,
            left = Math.min(a, x),
            top = Math.min(b, y);
          same.box = [left, top, Math.max(a + c, x + w) - left, y + h - top];
        }
        return !same && r.pixels / scale ** 2 >= DUST && y + h / 2 >= fold;
      });
    share = regions.reduce((n, r) => n + r.pixels, 0) / scale ** 2 / (after.page.width * after.page.fold);
    below = {
      bands: found.bands.map(band => band.map(n => Math.round(n / scale)) as typeof band),
      regions: share < NOTICEABLE ? [] : regions
    };
  }
  return {
    changes: comparePages(before.page, after.page, noticed ? look : null, below),
    differs: Math.max(look.share, Math.min(1, share))
  };
}

/** A picture, or nothing when the version does not have that page, or what went wrong. */
type Shot = Seen | null | Error;
const taken = (s: Shot | undefined): s is Seen => !!s && !(s instanceof Error);
/** Nothing at all when nobody knows what the page was like. */
const tallOf = (page: Page) => (page.rest ? { tall: page.tall } : {});
const pageOf = (s: Shot | undefined): Page | null | undefined =>
  s === undefined || s instanceof Error ? undefined : (s?.page ?? null);

/** What one commit left behind on a page, and the version that was on screen by then. */
export type Step = {
  version: number;
  from: Origin;
  page: Page | null;
  /** Nobody could see this commit, so nobody knows what it did. */
  dark?: boolean;
};
/** Follows every problem from the commit where it began to the one that ended it. */
export function troubles(trail: Step[]): Trouble[] {
  const all: Trouble[] = [];
  let before: Page | null = null,
    open = new Map<string, Trouble>();
  for (const { version, from, page, dark } of trail) {
    if (dark) continue;
    // Behind a blocked way there is another screen, which says nothing about this one.
    if (page?.blocked) continue;
    const was = new Map(
        before && page
          ? pair(before.items, page.items).pairs.map(([a, b]) => [page.items.indexOf(b), before!.items.indexOf(a)])
          : []
      ),
      next = new Map<string, Trouble>();
    for (const p of page?.problems ?? []) {
      // What sticks out the most may change, but the page is too wide all the same.
      const item = p.kind === 'wide' ? undefined : p.item,
        key = (item: number | undefined) => `${mark(p)} ${item ?? ''}`,
        old = open.get(key(item === undefined ? undefined : (was.get(item) ?? -1)));
      if (next.has(key(item))) continue;
      const trouble = old ?? {
        kind: p.kind,
        text: '',
        note: /^(link|anchor|picture|file|error|heavy)$/.test(p.kind) ? (p.note ?? '') : '',
        loud: isLoud(p.kind),
        since: version,
        until: null,
        began: from,
        ended: null,
        boxes: []
      };
      if (!old) all.push(trouble);
      trouble.text = tell(p, page!);
      const box = boxOf(p, page!.items),
        last = trouble.boxes.at(-1);
      if (last?.[0] === version) trouble.boxes.pop();
      trouble.boxes.push([version, box, from.sha]);
      next.set(key(item), trouble);
    }
    for (const t of open.values())
      if (![...next.values()].includes(t)) {
        t.until = version;
        t.ended = from;
      }
    open = next;
    before = page;
  }
  return all;
}

/** Says on pages in another language what is not translated. That takes both, so no picture knows it alone. */
function translated<T extends Shot | undefined>(views: View[], shots: T[], asked: string): T[] {
  for (const [i, { as, of }] of views.entries()) {
    const shot = shots[i],
      usual = of === undefined ? undefined : shots[of];
    if (as?.language && taken(shot) && taken(usual))
      shot.page.problems = [
        ...shot.page.problems.filter(p => p.kind !== 'same' && p.kind !== 'mono'),
        ...untranslated(usual.page, shot.page, { code: as.language, name: tongue(as.language) }, asked)
      ];
  }
  return shots;
}

export class Album {
  readonly timeline: Timeline;
  readonly #dir: string;
  readonly #tag: string;
  readonly #pages = new Map<string, Page>();
  /** For every view, the version with its newest picture. Later ones may have failed. */
  readonly #latest: (string | null)[];
  /** For every view, what each commit left behind, also the ones that changed nothing visible. */
  readonly #trail: Step[][];
  constructor(dir: string, views: View[] = viewsOf(), tag = '') {
    this.#dir = dir;
    this.#tag = tag;
    this.#latest = views.map(() => null);
    this.#trail = views.map(() => []);
    this.timeline = { views, versions: [], total: 0, done: 0, failed: [], ready: false };
  }

  #note(commit: Commit, version: number, pages: (Page | null | undefined)[]) {
    for (const [view, page] of pages.entries())
      this.#trail[view]!.push({
        version,
        from: { sha: commit.sha, date: commit.date, title: title(commit) },
        page: page ?? null,
        ...(page === undefined && { dark: true })
      });
  }

  /** Remembers that nobody could see what this commit did. */
  miss(commit: Commit): void {
    this.#note(
      commit,
      Math.max(0, this.timeline.versions.length - 1),
      this.timeline.views.map(() => undefined)
    );
  }

  #file(sha: string, view: number, ending: string) {
    const { page, steps, screen, as } = this.timeline.views[view]!;
    return join(
      this.#dir,
      `${sha}-${createHash('sha256')
        .update(
          `${EDITION} ${[page, ...steps].join(' > ')} ${this.#tag}${screen === 'phone' ? ' as a phone' : ''}${as?.dark ? ' in the dark' : ''}${as?.language ? ` speaking ${as.language}` : ''}`
        )
        .digest('hex')
        .slice(0, 8)}.${ending}`
    );
  }
  /** What a page was like before this commit, when the commit left alone everything that the page is made of. Then
   * nothing on it can have changed, whatever the pictures say: a film from the web may have come late, or a server
   * may have been slow. */
  async #untouched(view: number, sha: string, source: Source): Promise<Page | null> {
    const step = this.#trail[view]!.findLast(s => !s.dark);
    return step?.page?.reads && (await source.same(step.from.sha, sha, step.page.reads)) ? step.page : null;
  }

  /** Versions that came back look like the version they came from. */
  readonly #same = new Map<string, string>();
  /** The day a picture was taken on, when that is not the one of its commit. */
  readonly #days = new Map<string, string>();
  /** The day of the newest picture. Whatever is compared with it has to be taken on the same one, because
   * pages may show a date. */
  get day(): string {
    const last = this.timeline.versions.at(-1);
    return last ? (this.#days.get(last.sha) ?? last.date) : new Date().toISOString();
  }
  async picture(sha: string, view = 0): Promise<Buffer> {
    if (!this.timeline.views[view]) throw new Error('There is no such view.');
    return readFile(this.#file(this.#same.get(sha) ?? sha, view, 'png'));
  }

  /** What comes below the first screen, or nothing when the page ends there. */
  async rest(sha: string, view = 0): Promise<Buffer | null> {
    if (!this.timeline.views[view]) throw new Error('There is no such view.');
    return readFile(this.#file(this.#same.get(sha) ?? sha, view, 'rest.png')).catch(() => null);
  }
  /** Both at once. */
  async whole(sha: string, view = 0): Promise<{ png: Buffer; rest: Buffer | null }> {
    const [png, rest] = await Promise.all([this.picture(sha, view), this.rest(sha, view)]);
    return { png, rest };
  }
  /** What was on a page of a version. */
  page(sha: string, view = 0): Page | null {
    return this.#pages.get(`${sha} ${view}`) ?? null;
  }
  async #seen(sha: string, view: number, page: Page): Promise<Seen> {
    return {
      png: await this.picture(sha, view),
      page,
      rest: page.rest ? this.#file(this.#same.get(sha) ?? sha, view, 'rest.png') : null
    };
  }

  /** Adds a version that someone just went back to. Its pictures are already in the album. */
  async add(commit: Commit, sameAs: string): Promise<void> {
    const { versions, views } = this.timeline,
      last = versions.at(-1),
      from = versions.find(v => v.sha === sameAs),
      origin = this.#same.get(sameAs) ?? sameAs;
    if (!last || !from) throw new Error('This version has no screenshot.');
    this.#same.set(commit.sha, origin);
    this.#days.set(commit.sha, this.#days.get(sameAs) ?? from.date);
    const looks = await Promise.all(
      views.map(async (_, i): Promise<Look | null> => {
        const look = from.looks[i],
          known = this.#latest[i],
          before = known && this.#pages.get(`${known} ${i}`),
          after = this.#pages.get(`${origin} ${i}`);
        if (!look) return null;
        if (after) this.#pages.set(`${commit.sha} ${i}`, after);
        this.#latest[i] = after ? commit.sha : null;
        if (!after) return { ...look, changes: before ? [whole('gone')] : [] };
        if (!before) return { ...look, changes: [whole('new')], differs: 1 };
        return { ...look, ...(await between(await this.#seen(known, i, before), await this.#seen(origin, i, after))) };
      })
    );
    this.#note(
      commit,
      versions.length,
      views.map((_, i) => (looks[i] ? (this.#pages.get(`${commit.sha} ${i}`) ?? null) : undefined))
    );
    versions.push({
      sha: commit.sha,
      date: commit.date,
      title: title(commit),
      author: commit.author,
      unseen: [],
      looks
    });
  }

  /** Takes the pictures of a commit that is not on the timeline yet, and says what would change. With `only`, the other
   * views are left out, which is enough for a first look. */
  readonly #drafts = new Map<string, { shots: (Shot | undefined)[]; looks: (Look | null)[]; day: string }>();
  async sketch(commit: Commit, camera: Camera, source: Source, only?: number[]): Promise<(Look | null)[]> {
    const { versions, views } = this.timeline,
      last = versions.at(-1),
      shots = await this.#capture(commit, camera, source, 0, [], only);
    if (!shots.some(taken)) throw shots.find(s => s instanceof Error) ?? new Error('The result has no web page.');
    const looks = await Promise.all(
      shots.map(async (shot, i): Promise<Look | null> => {
        const known = this.#latest[i],
          before = known && this.#pages.get(`${known} ${i}`);
        if (shot === undefined || shot instanceof Error || (!shot && !before)) return null;
        if (!shot) return { picture: false, changes: [whole('gone')], differs: 1, alone: false, open: null };
        const found = !before
          ? { changes: last ? [whole('new')] : [], differs: 1 }
          : (await this.#untouched(i, commit.sha, source))
            ? { changes: [], differs: 0 }
            : await between(await this.#seen(known, i, before), shot);
        return {
          picture: true,
          ...found,
          ...tallOf(shot.page),
          alone: shot.page.missing > 0,
          open: await source.open(commit.sha, views[i]!.page).catch(() => null)
        };
      })
    );
    this.#drafts.set(commit.sha, { shots, looks, day: commit.date });
    return looks;
  }

  /** What was found to change in a sketched commit. */
  sketched(sha: string): (Look | null)[] {
    return this.#drafts.get(sha)?.looks ?? [];
  }
  /** What is different on a page from one sketched commit to another. */
  async apart(a: string, b: string, view: number): Promise<Change[]> {
    const [x, y] = [a, b].map(sha => this.#drafts.get(sha)?.shots[view]);
    return taken(x) && taken(y) ? (await between(x, y)).changes : taken(x) === taken(y) ? [] : [whole('gone')];
  }
  /** What is on a page in its newest picture. */
  newestPage(view: number): Page | null {
    const known = this.#latest[view];
    return known ? (this.#pages.get(`${known} ${view}`) ?? null) : null;
  }

  /** How a picture taken somewhere else differs from the newest version. Nothing without a picture of that. */
  async against({ png, rest, page }: Capture, view: number): Promise<{ changes: Change[]; differs: number } | null> {
    const known = this.#latest[view],
      newest = known && this.#pages.get(`${known} ${view}`);
    if (!newest) return null;
    const file = join(this.#dir, `online-${view}.rest.png`);
    if (rest) await writeFile(file, rest);
    return between(await this.#seen(known, view, newest), { png, page, rest: rest && file });
  }

  /** A sketch that nobody wants. Its pictures go too. */
  async drop(sha: string): Promise<void> {
    if (!this.#drafts.delete(sha)) return;
    await Promise.all(
      this.timeline.views.flatMap((_, view) =>
        ['png', 'rest.png', 'json', 'none'].map(ending =>
          rm(this.#file(sha, view, ending), { force: true }).catch(() => {})
        )
      )
    );
  }

  /** What is on a page of a sketched commit. Null when it has no such page, nothing when nobody knows. */
  drafted(sha: string, view: number): Page | null | undefined {
    const shot = this.#drafts.get(sha)?.shots[view];
    return shot === undefined ? undefined : pageOf(shot);
  }

  /** Pages that can be seen today and could not be shown in a sketched commit, with the reason. */
  lost(sha: string): Lost[] {
    return (this.#drafts.get(sha)?.shots ?? []).flatMap((shot, view) =>
      shot instanceof Error && this.#latest[view] ? [{ view, why: shot.message.split('\n')[0]! }] : []
    );
  }

  /** What would be wrong with a sketched commit although it is right today, and what it puts right. */
  verdict(sha: string): Verdict[] {
    const from = { sha, date: '', title: '' },
      out: Verdict[] = [];
    for (const [view, shot] of (this.#drafts.get(sha)?.shots ?? []).entries()) {
      const known = this.#latest[view],
        now = known && this.#pages.get(`${known} ${view}`);
      if (!taken(shot) || !now) continue;
      for (const t of troubles([
        { version: 0, from, page: now },
        { version: 1, from, page: shot.page }
      ]))
        if (t.since === 1 || t.until === 1)
          out.push({
            view,
            kind: t.kind,
            note: t.note,
            text: t.text,
            loud: t.loud,
            fixed: t.until === 1,
            box: t.boxes.at(-1)?.[1] ?? null
          });
    }
    // What is wrong for everybody is told once, and not again for those who see it in another way.
    return out.filter(o => {
      const { of } = this.timeline.views[o.view]!;
      return (
        of === undefined ||
        !out.some(
          u =>
            u.view === of &&
            u.kind === o.kind &&
            u.fixed === o.fixed &&
            (u.text === o.text || (!!u.note && u.note === o.note))
        )
      );
    });
  }

  /** The same files got another name. What was seen of them stays. */
  rename(from: string, { sha }: Commit): void {
    const draft = this.#drafts.get(from);
    if (draft) this.#drafts.set(sha, draft);
    this.#same.set(sha, this.#same.get(from) ?? from);
  }

  /** A commit that changes nothing anybody can see joins the last version. */
  fold(commit: Commit): void {
    this.timeline.versions.at(-1)?.unseen.push(title(commit));
  }

  /** Puts a sketched commit at the end of the timeline. With nothing to see it joins the last version. */
  accept(commit: Commit, always = false): Version | null {
    const { versions } = this.timeline,
      last = versions.at(-1),
      draft = this.#drafts.get(commit.sha);
    if (!draft) throw new Error('That version was not sketched.');
    this.#drafts.delete(commit.sha);
    this.#days.set(commit.sha, draft.day);
    const seen = always || !last || draft.looks.some(l => l && (l.changes.length || l.differs >= NOTICEABLE));
    this.#note(commit, seen ? versions.length : versions.length - 1, draft.shots.map(pageOf));
    if (!seen) {
      last.unseen.push(title(commit));
      return null;
    }
    for (const [i, shot] of draft.shots.entries()) {
      if (shot === undefined || shot instanceof Error) continue;
      this.#latest[i] = shot && commit.sha;
      if (shot) this.#pages.set(`${commit.sha} ${i}`, shot.page);
    }
    const version = {
      sha: commit.sha,
      date: commit.date,
      title: title(commit),
      author: commit.author,
      unseen: [],
      looks: draft.looks
    };
    versions.push(version);
    return version;
  }

  async compare(a: string, b: string, view = 0, deep = true): Promise<Change[] | null> {
    const seen = (sha: string) => this.timeline.versions.find(v => v.sha === sha)?.looks[view],
      x = this.#pages.get(`${a} ${view}`),
      y = this.#pages.get(`${b} ${view}`);
    if (!seen(a) || !seen(b)) return null;
    if (!x || !y) return x ? [whole('gone')] : y ? [whole('new')] : null;
    return (await between(await this.#seen(a, view, x), await this.#seen(b, view, y), deep)).changes;
  }

  /** Everything that is different on a page from one version to a later one, also what has no words. `was` and
   * `is` are the versions with its pictures, or null where there was no such page. What did not open is
   * taken as it was before. Nothing when nobody ever saw it. */
  async net(
    from: number,
    to: number,
    view: number
  ): Promise<{ changes: Change[]; differs: number; was: number | null; is: number | null } | null> {
    const known = (version: number) => this.trail(view).findLast(s => s.version <= version && !s.dark),
      a = known(from),
      b = known(to);
    if (!a || !b) return null;
    const picture = (version: number) => {
        const i = this.timeline.versions.slice(0, version + 1).findLastIndex(v => v.looks[view]?.picture);
        return i < 0 ? null : i;
      },
      was = a.page && picture(from),
      is = b.page && picture(to);
    if (was === null || is === null)
      return { changes: was === is ? [] : [whole(is === null ? 'gone' : 'new')], differs: was === is ? 0 : 1, was, is };
    const seen = (i: number) => {
      const { sha } = this.timeline.versions[i]!;
      return this.#seen(sha, view, this.#pages.get(`${sha} ${view}`)!);
    };
    return { ...(await between(await seen(was), await seen(is))), was, is };
  }

  /** The thing at exactly this place of a version. */
  itemAt(sha: string, view: number, box: Box): Item | null {
    return this.#pages.get(`${sha} ${view}`)?.items.find(i => i.box.every((n, k) => n === box[k])) ?? null;
  }

  /** What is on a page in its newest picture, as "kind name". */
  present(view: number): Set<string> {
    const known = this.#latest[view],
      page = known && this.#pages.get(`${known} ${view}`);
    return new Set(page && !page.blocked ? page.items.map(i => `${i.kind} ${i.name}`) : []);
  }

  /** All words of a page in every version. Many versions have the same ones, so every text is there once. */
  words(view = 0): { texts: string[]; at: (number | null)[] } {
    const texts: string[] = [],
      known = new Map<string, number>();
    return {
      texts,
      at: this.timeline.versions.map(v => {
        const text = v.looks[view]?.picture ? this.#pages.get(`${v.sha} ${view}`)?.text : undefined;
        if (!text) return null;
        if (!known.has(text)) known.set(text, texts.push(text) - 1);
        return known.get(text)!;
      })
    };
  }

  /** Everything that ever was on a page, followed from version to version. */
  things(view = 0): Thing[] {
    return this.#once(`things ${view}`, () => this.#things(view));
  }
  #things(view: number): Thing[] {
    const all: Thing[] = [],
      lost = new Map<string, Thing>(),
      called = new Map<Thing, string>();
    let now = new Map<Item, Thing>();
    for (const [version, v] of this.timeline.versions.entries()) {
      const page = this.#pages.get(`${v.sha} ${view}`),
        look = v.looks[view],
        items = look?.picture && page && !page.blocked ? page.items : [];
      const same = new Map(pair([...now.keys()], items).pairs.map(([before, after]) => [after, now.get(before)!])),
        still = new Set(same.values()),
        next = new Map<Item, Thing>();
      for (const [item, thing] of now) if (!still.has(thing)) lost.set(`${item.kind} ${item.name}`, thing);
      for (const item of items) {
        const key = `${item.kind} ${item.name}`;
        let thing = same.get(item) ?? lost.get(key);
        if (!thing) {
          all.push((thing = { kind: item.kind, name: item.name, seen: [] }));
          called.set(thing, item.name);
        }
        lost.delete(key);
        thing.seen.push([version, ...item.box, ...((item.name === called.get(thing) ? [] : [item.name]) as [string?])]);
        called.set(thing, item.name);
        next.set(item, thing);
      }
      now = next;
    }
    return all;
  }

  /** What every commit left behind on a page, the oldest first. */
  trail(view: number): readonly Step[] {
    return this.#trail[view] ?? [];
  }

  /** The newest commit that was looked at. It may have changed nothing that people see, and still be another one
   * than the newest version. */
  get newest(): string | null {
    return this.#trail.map(t => t.findLast(s => !s.dark)?.from.sha).find(s => s !== undefined) ?? null;
  }

  /** How heavy every version is, and which commits changed that. */
  scales(view = 0): Scales {
    return scales(this.#trail[view] ?? [], this.timeline.versions.length);
  }

  /** The colors, letters and buttons of all pages, on the first kind of screen and by day. */
  taste(): Taste {
    return taste(this.trails(), this.timeline.versions.length);
  }
  /** What every commit left behind on those pages. */
  trails(): { view: number; trail: Step[] }[] {
    const { views } = this.timeline;
    return views.flatMap((v, view) =>
      v.of === undefined && v.screen === views[0]?.screen ? [{ view, trail: this.#trail[view]! }] : []
    );
  }

  /** How every page introduces itself to those who did not open it yet. `address` is where the app is. */
  cards(address: string | null): Shown[] {
    return this.trails().flatMap(({ view, trail }) =>
      this.timeline.views[view]!.steps.length
        ? []
        : (introduce(trail, view, this.timeline.views[view]!.name, address) ?? [])
    );
  }

  /** Everything that is or was wrong on a page, and since when. */
  checkup(view = 0): Trouble[] {
    return this.#once(`checkup ${view}`, () => troubles(this.#trail[view] ?? []));
  }

  /** Long histories take a while to go through. The answer stays the same until something is added. */
  readonly #known = new Map<string, { of: string; value: unknown }>();
  #once<T>(name: string, work: () => T): T {
    const of = `${this.timeline.versions.length} ${this.#trail.map(t => t.length)}`,
      known = this.#known.get(name);
    if (known?.of === of) return known.value as T;
    const value = work();
    this.#known.set(name, { of, value });
    return value;
  }

  /** The pictures of one commit, from the album when they are there. */
  async #capture(
    commit: Commit,
    camera: Camera,
    source: Source,
    worker: number,
    twins: string[],
    only?: number[]
  ): Promise<(Shot | undefined)[]> {
    const { views } = this.timeline,
      read = (view: number, ending: string) => readFile(this.#file(commit.sha, view, ending), 'utf8').catch(() => null);
    const shots = await Promise.all(
      views.map(async (v, i): Promise<Shot | undefined> => {
        try {
          return await this.#seen(commit.sha, i, {
            ...(JSON.parse(await readFile(this.#file(commit.sha, i, 'json'), 'utf8')) as Page),
            fold: v.height
          });
        } catch {
          return (await read(i, 'none')) === null ? undefined : null;
        }
      })
    );
    const wanted = (view: number) => shots[view] === undefined && (!only || only.includes(view));
    if (!views.some((_, i) => wanted(i))) return translated(views, shots, camera.language);
    const place = await source.place(commit.sha, worker, twins);
    try {
      for (const [i, v] of views.entries()) {
        if (!wanted(i)) continue;
        try {
          const shoot = () => camera.shoot(place.at(v.page), commit.date, v);
          // A busy computer or a slow server is no reason to leave a version out. Pages that never open are.
          const { png, rest, page } = await shoot().catch((e: unknown) => {
            if (!/too long to load|ERR_CONNECTION/.test(String(e)) || this.#again-- <= 0) throw e;
            return shoot();
          });
          if (page.weight) page.weight.from = place.kind;
          await writeFile(this.#file(commit.sha, i, 'png'), png);
          if (rest) await writeFile(this.#file(commit.sha, i, 'rest.png'), rest);
          // The list comes last. Where it is, everything else is too.
          await writeFile(this.#file(commit.sha, i, 'json'), JSON.stringify(page));
          shots[i] = { png, page, rest: rest && this.#file(commit.sha, i, 'rest.png') };
        } catch (e) {
          shots[i] = e instanceof NoPage ? null : e instanceof Error ? e : new Error(String(e));
          if (e instanceof NoPage) await writeFile(this.#file(commit.sha, i, 'none'), '');
        }
      }
    } finally {
      await place.stop?.();
    }
    return translated(views, shots, camera.language);
  }

  /** How many pictures may be tried twice. */
  #again = 6;
  #stopped = false;
  /** Leaves out the pictures that are still missing, because nobody waits for them any more. */
  stop(): void {
    this.#stopped = true;
  }

  async fill(project: Project, source: Source, camera: Camera, atOnce = 4): Promise<Timeline> {
    await mkdir(this.#dir, { recursive: true });
    const t = this.timeline,
      prints = await Promise.all(project.commits.map(c => source.print(c.sha)));
    // Commits that left the website's files alone need no picture.
    const touched = project.commits.map((_, i) => (i === 0 ? prints[0] !== '' : prints[i] !== prints[i - 1]));
    const queue = project.commits.filter((_, i) => touched[i]);
    t.total = queue.length;
    const twins = new Map<string, string[]>();
    for (let i = 0, own: string[] = []; i < touched.length; i++) {
      if (touched[i]) twins.set(project.commits[i]!.sha, (own = []));
      else own.push(project.commits[i]!.sha);
    }

    const shots = new Map<string, Promise<Shot[] | Error>>(),
      open = new Map<string, (r: Shot[] | Error) => void>();
    for (const c of queue) shots.set(c.sha, new Promise(done => open.set(c.sha, done)));
    let next = 0;
    const workers = Array.from({ length: Math.min(atOnce, queue.length) }, async (_, worker) => {
      for (let c = queue[next++]; c; c = queue[next++]) {
        open.get(c.sha)!(
          this.#stopped
            ? new Error('Lookback was closed.')
            : await this.#capture(c, camera, source, worker, twins.get(c.sha)!).then(
                all => all as Shot[],
                (e: unknown) => (e instanceof Error ? e : new Error(String(e)))
              )
        );
        t.done++;
      }
    });

    const shown: (Seen | null)[] = t.views.map(() => null);
    let dark = 0;
    for (const [i, c] of project.commits.entries()) {
      const last = t.versions.at(-1),
        got = touched[i] ? await shots.get(c.sha)! : null;
      shots.delete(c.sha);
      const fail = (why: string) => {
        t.failed.push({ sha: c.sha, title: title(c), why: why.split('\n')[0]! });
        this.miss(c);
        dark++;
      };
      const still = got ? await Promise.all(t.views.map((_, view) => this.#untouched(view, c.sha, source))) : [];
      if (last && still.length && still.every(Boolean)) {
        this.#note(c, t.versions.length - 1, still);
        last.unseen.push(title(c));
        dark = 0;
        continue;
      }
      if (got instanceof Error) {
        fail(got.message);
        continue;
      }
      if (!got) {
        last?.unseen.push(title(c));
        continue;
      }
      if (!got.some(taken)) {
        fail(got.find(s => s instanceof Error)?.message ?? 'This version has no web page.');
        continue;
      }
      const looks = await Promise.all(
        got.map(async (shot, view): Promise<Look | null> => {
          const was = shown[view] ?? null,
            page = t.views[view]!.page;
          if (shot instanceof Error || (!shot && !was)) return null;
          if (!shot) return { picture: false, changes: [whole('gone')], differs: 1, alone: false, open: null };
          const found = !was
            ? { changes: last ? [whole('new')] : [], differs: 1 }
            : still[view]
              ? { changes: [], differs: 0 }
              : await between(was, shot);
          return {
            picture: true,
            ...found,
            ...tallOf(shot.page),
            alone: shot.page.missing > 0,
            open: await source.open(c.sha, page, twins.get(c.sha)).catch(() => null)
          };
        })
      );
      const same = last && !looks.some(l => l && (l.changes.length || l.differs >= NOTICEABLE));
      this.#note(
        c,
        same ? t.versions.length - 1 : t.versions.length,
        got.map((shot, view) => still[view] ?? pageOf(shot))
      );
      if (same) {
        last.unseen.push(title(c));
        dark = 0;
        continue;
      }
      for (const [view, shot] of got.entries()) {
        if (shot instanceof Error) continue;
        shown[view] = shot;
        this.#latest[view] = shot && c.sha;
        if (shot) this.#pages.set(`${c.sha} ${view}`, shot.page);
      }
      t.versions.push({
        sha: c.sha,
        date: c.date,
        title: title(c),
        author: c.author,
        unseen: [],
        ...(last && dark && { after: dark }),
        looks
      });
      dark = 0;
    }
    await Promise.all(workers);
    for (const [i, view] of t.views.entries()) {
      const pages = this.#trail[i]!.flatMap(s => s.page ?? []);
      const lost = pages.at(-1)?.blocked;
      if (lost && pages.every(p => p.blocked)) view.lost = lost;
    }
    // Where something is there and did not open, its own reason says more.
    if (!t.versions.length && !t.failed.length) t.hint = await source.why().catch(() => null);
    t.ready = true;
    return t;
  }
}
