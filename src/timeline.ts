// Turns a list of commits into the versions a person would recognise by eye.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BuildError } from './build.ts';
import type { Camera, Capture } from './capture.ts';
import { comparePages, type Change, type Page } from './diff.ts';
import type { Commit, Project } from './github.ts';
import { comparePictures } from './pictures.ts';
import type { Source } from './source.ts';

/** Raise when a change in capture.ts makes old pictures outdated. */
const EDITION = 8;
/** Below this share of changed pixels, and with nothing new or gone, nobody would notice. */
const NOTICEABLE = .002;

export type Version = { sha: string; date: string; title: string; author: string; changes: Change[]; differs: number; unseen: string[]; open: string | null; alone: boolean };
export type Timeline = { versions: Version[]; total: number; done: number; failed: { sha: string; title: string; why: string }[]; ready: boolean };

const title = (c: Commit) => c.message.split('\n')[0]!.trim();

function between(before: Capture, after: Capture): { changes: Change[]; differs: number } {
  const look = comparePictures(before.png, after.png);
  return { changes: comparePages(before.page, after.page, look.share < NOTICEABLE ? null : look), differs: look.share };
}

export class Album {
  readonly timeline: Timeline = { versions: [], total: 0, done: 0, failed: [], ready: false };
  readonly #dir: string; readonly #path: string;
  readonly #pages = new Map<string, Page>();
  constructor(dir: string, path: string) { this.#dir = dir; this.#path = path; }

  #file(sha: string, ending: string) {
    return join(this.#dir, `${sha}-${createHash('sha256').update(`${EDITION} ${this.#path}`).digest('hex').slice(0, 8)}.${ending}`);
  }
  /** Versions that came back look like the version they came from. */
  readonly #same = new Map<string, string>();
  picture(sha: string) { return readFile(this.#file(this.#same.get(sha) ?? sha, 'png')); }

  /** Adds a version that someone just went back to. Its picture is already in the album. */
  async add(commit: Commit, sameAs: string): Promise<void> {
    const last = this.timeline.versions.at(-1), from = this.timeline.versions.find(v => v.sha === sameAs), origin = this.#same.get(sameAs) ?? sameAs, page = this.#pages.get(origin);
    if (!last || !from || !page) throw new Error('That version has no picture.');
    const before = this.#pages.get(last.sha)!, [a, b] = await Promise.all([this.picture(last.sha), this.picture(origin)]);
    this.#same.set(commit.sha, origin); this.#pages.set(commit.sha, page);
    this.timeline.versions.push({ sha: commit.sha, date: commit.date, title: title(commit), author: commit.author, ...between({ png: a, page: before }, { png: b, page }), unseen: [], open: from.open, alone: from.alone });
  }

  async compare(a: string, b: string): Promise<Change[] | null> {
    const x = this.#pages.get(a), y = this.#pages.get(b);
    if (!x || !y) return null;
    const [before, after] = await Promise.all([this.picture(a), this.picture(b)]);
    return between({ png: before, page: x }, { png: after, page: y }).changes;
  }

  async #capture(commit: Commit, camera: Camera, source: Source, worker: number, twins: string[]): Promise<Capture> {
    try {
      const [png, page] = await Promise.all([this.picture(commit.sha), readFile(this.#file(commit.sha, 'json'), 'utf8')]);
      return { png, page: JSON.parse(page) as Page };
    } catch { /* Not taken yet. */ }
    const note = this.#file(commit.sha, 'txt'), known = await readFile(note, 'utf8').catch(() => null);
    if (known) throw new BuildError(known);
    const place = await source.place(commit.sha, worker, twins).catch(async (e: unknown) => {
      if (e instanceof BuildError) await writeFile(note, e.message);
      throw e;
    });
    const shot = await camera.shoot(place.address, commit.date).finally(() => place.stop?.());
    await writeFile(this.#file(commit.sha, 'png'), shot.png);
    await writeFile(this.#file(commit.sha, 'json'), JSON.stringify(shot.page));
    return shot;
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

    const shots = new Map<string, Promise<Capture | Error>>(), open = new Map<string, (r: Capture | Error) => void>();
    for (const c of queue) shots.set(c.sha, new Promise(done => open.set(c.sha, done)));
    let next = 0;
    const workers = Array.from({ length: Math.min(atOnce, queue.length) }, async (_, worker) => {
      for (let c = queue[next++]; c; c = queue[next++]) {
        open.get(c.sha)!(await this.#capture(c, camera, source, worker, twins.get(c.sha)!).catch((e: unknown) => e instanceof Error ? e : new Error(String(e))));
        t.done++;
      }
    });

    let shown: Capture | null = null;
    for (const [i, c] of project.commits.entries()) {
      const last = t.versions.at(-1), shot = touched[i] ? await shots.get(c.sha)! : null;
      if (shot instanceof Error) { t.failed.push({ sha: c.sha, title: title(c), why: shot.message.split('\n')[0]! }); continue; }
      if (!shot) { last?.unseen.push(title(c)); continue; }
      this.#pages.set(c.sha, shot.page);
      const { changes, differs } = shown ? between(shown, shot) : { changes: [], differs: 1 };
      if (last && !changes.length && differs < NOTICEABLE) { last.unseen.push(title(c)); continue; }
      t.versions.push({ sha: c.sha, date: c.date, title: title(c), author: c.author, changes, differs, unseen: [], alone: shot.page.missing > 0, open: await source.open(c.sha, twins.get(c.sha)).catch(() => null) });
      shown = shot;
    }
    await Promise.all(workers);
    t.ready = true;
    return t;
  }
}
