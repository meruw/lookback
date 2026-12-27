// What visitors see right now: which version is published, how it differs from the newest one, and why
// the last try to publish it went wrong, if it did.
import { readFile, writeFile } from 'node:fs/promises';
import type { Camera, Capture } from './capture.ts';
import { reason } from './build.ts';
import type { Change } from './diff.ts';
import { alive, type Project } from './github.ts';
import { tidy } from './pull.ts';
import { NOTICEABLE, versionBy, type Album } from './timeline.ts';
import { Refusal } from './turn.ts';

/** Something that was put online, or tried to be. `run` is the workflow that did it. */
export type Put = {
  sha: string;
  date: string;
  done: boolean | null;
  url: string | null;
  run: number | null;
  /** What it was put on, such as "Production" or "github-pages". */ place: string;
};
/** One run of a workflow on the main branch. */
export type Run = {
  id: number;
  workflow: number;
  name: string;
  path: string;
  sha: string;
  date: string;
  url: string;
  /** One that was stopped says nothing: another one took its place. */
  state: 'running' | 'done' | 'failed' | 'stopped';
};
/** The part of GitHub that this needs. */
export interface Desk {
  /** What was put online, the newest first. */
  puts(): Promise<Put[]>;
  runs(branch: string): Promise<Run[]>;
  /** Where a run went wrong: the step, and what it said. */
  trouble(run: number): Promise<{ step: string; said: string } | null>;
  again(run: number): Promise<void>;
}

/** How a page looks for visitors, next to the newest version. */
export type Seen = {
  view: number;
  state: 'same' | 'differs' | 'failed';
  changes: Change[];
  tall: number | null;
  why: string | null;
  /** Whether the two show other data, so that a difference says nothing about the version. */
  data: boolean;
};
export type Try = {
  state: 'running' | 'failed' | 'done';
  run: number | null;
  url: string | null;
  date: string;
  sha: string;
  title: string | null;
  step: string | null;
  why: string | null;
};
export type Online = {
  /** Where the app is, as far as GitHub knows. */
  url: string | null;
  /** The commit that is online, the version it belongs to, and how many came after it. */
  live: { sha: string; date: string; version: number | null; behind: number | null } | null;
  /** The last time something tried to publish it. */
  last: Try | null;
  seen: Seen[];
};

/** The same website, however its address is written. */
const same = (a: string, b: string) => {
  const bare = (u: string) => u.replace(/^https?:\/\/(www\.)?|\/+$/g, '').toLowerCase();
  return bare(a) === bare(b);
};
const PUBLISHES = /deploy|publish|pages|release|ship|hosting/i,
  VIEWS = 4;

/** Which workflow publishes the app: the one that did it before. Only where nothing is known of that, the
 * one that is called like it: a workflow that releases a package has such a name too. */
export function publisher(puts: Put[], runs: Run[]): number | null {
  const did = puts.map(p => runs.find(r => r.id === p.run)).find(Boolean);
  if (puts.length) return did?.workflow ?? null;
  return (
    (
      runs.find(r => r.path.startsWith('dynamic/pages')) ??
      runs.find(r => PUBLISHES.test(r.name) || PUBLISHES.test(r.path.split('/').at(-1)!))
    )?.workflow ?? null
  );
}

export class Lookout {
  readonly #project: Project;
  readonly #album: Album;
  readonly #studio: () => Promise<Camera>;
  readonly #desk: Desk;
  readonly #file: string | null;
  #job: Promise<void> | null = null;
  #eyes = false;
  #more = false;
  #stopped = false;
  #for = '';
  #camera: Camera | null = null;
  readonly #pictures = new Map<number, Pick<Capture, 'png' | 'rest'>>();
  now: Online = { url: null, live: null, last: null, seen: [] };
  read = false;
  problem: string | null = null;
  /** Counts the visits, so that nobody takes an old picture for a new one. */
  visits = 0;
  /** `file` remembers the address that a person wrote down, where GitHub does not know one. */
  constructor(parts: { project: Project; album: Album; studio: () => Promise<Camera>; desk: Desk; file?: string }) {
    this.#file = parts.file ?? null;
    this.#project = parts.project;
    this.#album = parts.album;
    this.#studio = parts.studio;
    this.#desk = parts.desk;
  }

  get busy() {
    return this.#job !== null;
  }
  /** Does not wait for a website that takes its time. */
  async stop(): Promise<void> {
    this.#stopped = true;
    await this.#camera?.close().catch(() => {});
    await this.#job;
  }
  picture(view: number, rest = false): Buffer | null {
    const p = this.#pictures.get(view);
    return p ? (rest ? p.rest : p.png) : null;
  }

  /** Asks GitHub, and then has a look at the website itself. `eyes` is off when only the news matter. */
  look(eyes = true): Promise<void> {
    if (this.#job) {
      this.#more ||= eyes && !this.#eyes;
      return this.#job;
    }
    this.#eyes = eyes;
    return (this.#job = (async () => {
      for (let see = eyes; ; see = this.#eyes = true) {
        this.#more = false;
        try {
          await this.#look(see);
          this.problem = null;
        } catch {
          this.problem = 'GitHub did not answer. Check your connection, and look again.';
        }
        this.read = true;
        if (!this.#more || this.#stopped) return;
      }
    })().finally(() => {
      this.#job = null;
    }));
  }

  async #look(eyes: boolean): Promise<void> {
    const { commits, branch } = this.#project,
      { versions, views } = this.#album.timeline,
      version = versionBy(commits, versions);
    const [all, runs, told] = await Promise.all([
      this.#desk.puts(),
      this.#desk.runs(branch),
      this.#file && readFile(this.#file, 'utf8').catch(() => null)
    ]);
    // A project may have more than one website, such as the app itself and a page about it. What the person
    // wrote down counts most, and then the address in the About box.
    const web = (u: string | null | undefined): u is string => !!u && /^https?:\/\//.test(u),
      known = [told, this.#project.homepage, this.#project.url].find(web) ?? null;
    const pages = known !== null && !!this.#project.pages && same(known, this.#project.pages),
      fits = all.filter(p => (p.place === 'github-pages') === pages),
      mine = fits.length ? fits : known === null || pages ? all : [],
      puts = mine.filter(p => p.place === mine[0]?.place),
      workflow = publisher(puts, runs),
      tries = runs.flatMap(({ state, ...r }) =>
        r.workflow === workflow && state !== 'stopped' ? [{ ...r, state }] : []
      );

    // What was put online last. Only where GitHub does not write that down, a workflow that ended well did it.
    const put = puts.find(p => p.done),
      ran = puts.length ? undefined : tries.find(r => r.state === 'done'),
      done = put ?? ran ?? null;
    const at = done && version(done.sha),
      live = done && {
        sha: done.sha,
        date: done.date,
        version: at,
        behind: at === null ? null : versions.length - 1 - at
      };

    const newest = tries[0],
      first = puts[0];
    let last: Try | null = null;
    if (newest)
      last = {
        state: newest.state,
        run: newest.id,
        url: newest.url,
        date: newest.date,
        sha: newest.sha,
        title: null,
        step: null,
        why: null
      };
    else if (first)
      last = {
        state: first.done === null ? 'running' : first.done ? 'done' : 'failed',
        run: first.run,
        url: null,
        date: first.date,
        sha: first.sha,
        title: null,
        step: null,
        why: null
      };
    // A run may put the app online and then fail at something else, such as telling a chat about it.
    if (last && put && ((put.run !== null && put.run === last.run) || new Date(put.date) > new Date(last.date)))
      last.state = 'done';
    if (last)
      last.title =
        commits
          .find(c => c.sha === last.sha)
          ?.message.split('\n')[0]!
          .trim() ?? null;
    if (last?.state === 'failed' && last.run !== null) {
      const found = await this.#desk.trouble(last.run).catch(() => null);
      if (found) {
        last.step = found.step;
        last.why = tidy(said(found.said)) || null;
      }
    }
    // The address of a deployment may be a private copy, so it is only used when anybody can open it.
    const own = put?.url,
      url = known ?? (web(own) && (await alive(own)) ? own : null),
      what = `${versions.at(-1)?.sha} ${live?.sha} ${url}`;
    // Something else is online, or there is something newer: then the pictures from before are old.
    const see = eyes || (this.now.seen.length > 0 && what !== this.#for);
    this.now = { url, live, last, seen: see ? [] : this.now.seen };
    if (!url || !see || !versions.length) return;

    const camera = (this.#camera = await this.#studio());
    try {
      // What was recorded belongs to one person. Visitors do not have it.
      const recorded = camera.answers !== null;
      camera.answers = null;
      this.#for = what;
      this.visits++;
      for (const [view, v] of [...views.entries()].filter(([, v]) => !v.steps.length).slice(0, VIEWS)) {
        if (this.#stopped) return;
        const address = new URL(`./${v.page.replace(/^\//, '')}`, url.replace(/\/?$/, '/')).href;
        try {
          // On the day of the picture it is compared with, so that a page with a date does not look changed.
          const shot = await camera.shoot(address, this.#album.day, { screen: v.screen, live: true, as: v.as }),
            found = await this.#album.against(shot, view);
          this.#pictures.set(view, { png: shot.png, rest: shot.rest });
          this.now.seen.push({
            view,
            state: found && (found.changes.length || found.differs >= NOTICEABLE) ? 'differs' : 'same',
            changes: found?.changes ?? [],
            tall: shot.page.rest ? shot.page.tall : null,
            why: null,
            data: recorded || versions.at(-1)!.looks[view]?.alone === true
          });
        } catch (e) {
          if (this.#stopped) return;
          this.now.seen.push({
            view,
            state: 'failed',
            changes: [],
            tall: null,
            data: false,
            why: (e instanceof Error ? e.message : String(e)).split('\n')[0]!
          });
        }
      }
    } finally {
      this.#camera = null;
      await camera.close().catch(() => {});
    }
  }

  /** Where visitors find the app: what the person wrote down, the About box, or GitHub Pages. */
  async address(): Promise<string | null> {
    const told = this.#file && (await readFile(this.#file, 'utf8').catch(() => null));
    return (
      [told?.trim(), this.#project.homepage, this.#project.url, this.now.url].find(
        u => !!u && /^https?:\/\//.test(u)
      ) ?? null
    );
  }

  /** Remembers where the app is, on this computer only. Without an address it asks GitHub again. */
  async place(address: string): Promise<void> {
    const text = address.trim(),
      url =
        text && URL.canParse(text.includes('://') ? text : `https://${text}`)
          ? new URL(text.includes('://') ? text : `https://${text}`)
          : null;
    if (
      text &&
      (!url || !/^https?:$/.test(url.protocol) || !/[.:]|^localhost$/.test(url.host) || url.username || url.password)
    )
      throw new Refusal('That is no address of a website. It looks like this: https://example.com');
    if (this.#file) await writeFile(this.#file, url ? url.href : '');
    this.now = { ...this.now, url: url?.href ?? null, seen: [] };
  }

  /** Lets the same run try once more. */
  async again(run: number): Promise<void> {
    if (this.now.last?.run !== run || this.now.last.state !== 'failed')
      throw new Refusal('That is no longer the last try. Look again first.');
    await this.#desk.again(run);
    this.now.last = { ...this.now.last, state: 'running', step: null, why: null };
  }
}

/** The one line of a log that a person can use. GitHub puts the time in front of every line. */
export function said(log: string): string {
  const every = log
    .replace(/^\uFEFF/, '')
    .split('\n')
    .map(l => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, ''));
  // The log is of all steps. Only the one that failed counts: others may tell of errors that were expected.
  const end = every.findIndex(l => l.startsWith('##[error]')),
    start = every.slice(0, end + 1).findLastIndex(l => l.startsWith('##[group]Run '));
  const step =
      end < 0 ? every : every.slice(start + 1, every.findIndex((l, i) => i >= end && !l.startsWith('##[error]')) >>> 0),
    lines = step
      .slice(step.findIndex(l => l.startsWith('##[endgroup]')) + 1)
      .filter(l => !/^##\[(group|endgroup|debug)\]|Process completed with exit code|^\s*$/.test(l));
  const marked = lines
    .filter(l => l.startsWith('##[error]'))
    .map(l => l.slice(9).trim())
    .filter(Boolean);
  // Tools begin the line that matters with a sign or with the name of the error.
  const plain = lines.map(l => l.replace(/\x1b\[[0-9;]*m/g, '').trim()),
    named = plain.find(
      l =>
        l.length > 12 &&
        !/failing tests|:$/.test(l) &&
        /^(✖|×|✘|FAIL\b|not ok\b|fatal:|error(\s?\[\w+\]|\s\w+\d+)?:|[\w.]*Error( \[\w+\])?:)/i.test(l)
    );
  if (!lines.length) return '';
  return reason((marked.length ? marked : named ? [named] : lines.slice(-80)).join('\n'));
}
