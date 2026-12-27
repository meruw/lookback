// What happened to the app while somebody was not looking: since their last visit, or in a week. It compares
// the app of then with the one of now, so what came and went in between is only told as the way there. On
// GitHub it becomes a letter in an issue, which GitHub sends by mail to everybody who watches the project.
import { readFile, writeFile } from 'node:fs/promises';
import type { Camera } from './capture.ts';
import type { Box, Change } from './diff.ts';
import type { Commit, Project } from './github.ts';
import { plain } from './markdown.ts';
import type { Checked } from './promises.ts';
import { tidy } from './pull.ts';
import { NOTICEABLE, repeats, type Album, type Trouble, type View } from './timeline.ts';
import type { Pull } from './tryouts.ts';

/** The part of GitHub that this needs. */
export interface Desk {
  /** The issue where the letters are, and what it remembers. Closed means that nobody wants them any more. */
  thread(mark: string): Promise<{ number: number; body: string; open: boolean; url: string } | null>;
  open(title: string, body: string): Promise<number>;
  /** Adds a letter, which is what sends a mail, and changes the first text, which does not. */
  tell(issue: number, body: string): Promise<string>;
  edit(issue: number, body: string): Promise<void>;
  keepAll(pictures: { name: string; data: Buffer }[]): Promise<string[]>;
}

export type Period = 'visit' | 'week' | 'month' | 'start';
export type Digest = {
  /** The day it begins with, and the version people had then. Null when there was no app yet. */
  date: string;
  from: number | null;
  commits: number;
  /** Whether older commits were not read, so that this begins later than somebody asked for. */
  cut: boolean;
  /** The versions that came since then. */
  versions: number[];
  /** What is different on every page in the end. */
  views: { view: number; changes: Change[]; differs: number; was: number | null; is: number | null }[];
  /** Pages that did not open in the end, so nobody knows. */
  blind: number[];
  /** Commits since then that could not be shown. `closed` is the first of those after the newest version: since
   * then the app does not open at all. */
  failed: { sha: string; title: string; why: string }[];
  closed: { date: string; title: string; why: string } | null;
  broke: (Trouble & { view: number })[];
  mended: (Trouble & { view: number })[];
  /** Bytes before and after, when that changed much. */
  weight: { was: number; is: number } | null;
  /** What must stay: what was lost since then, what is not right for longer or unknown, and how many things are
   * still there. */
  torn: Checked[];
  open: Checked[];
  kept: number;
  /** Pull requests that nobody decided on yet. */
  waiting: Pull[];
};
type Visit = { sha: string; date: string; before?: { sha: string; date: string } };

const DAY = 86_400_000,
  HOURS = 4 * 3_600_000;
export const MARK = 'lookback:week';

export class Ledger {
  readonly #project: Project;
  readonly #album: Album;
  readonly #file: string | null;
  readonly #promises: () => Promise<Checked[]>;
  readonly #pulls: () => Promise<Pull[]>;
  /** `file` remembers on this computer when somebody was here. */
  constructor(parts: {
    project: Project;
    album: Album;
    file?: string;
    promises?: () => Promise<Checked[]>;
    pulls?: () => Promise<Pull[]>;
  }) {
    this.#project = parts.project;
    this.#album = parts.album;
    this.#file = parts.file ?? null;
    this.#promises = parts.promises ?? (async () => []);
    this.#pulls = parts.pulls ?? (async () => []);
  }

  /** When somebody was here before, and which commit was the newest one then. Coming back after a short
   * while is still the same visit. `here` says that somebody really looks at it now: a page that is open
   * somewhere asks by itself, too. */
  async visit(now = new Date(), here = true): Promise<{ sha: string; date: string } | null> {
    const head = this.#project.commits.at(-1)!.sha,
      old = this.#file
        ? await readFile(this.#file, 'utf8').then(
            t => JSON.parse(t) as Visit,
            () => null
          )
        : null;
    const last = !old
      ? null
      : now.getTime() - new Date(old.date).getTime() < HOURS
        ? (old.before ?? null)
        : { sha: old.sha, date: old.date };
    if (this.#file && here)
      await writeFile(
        this.#file,
        JSON.stringify({ sha: head, date: now.toISOString(), ...(last && { before: last }) })
      ).catch(() => {});
    return last;
  }

  /** What happened after this commit. Without one, everything did. */
  async since(sha: string | null, date: string): Promise<Digest> {
    const { commits } = this.#project,
      { versions, views, failed } = this.#album.timeline,
      order = new Map(commits.map((c, i) => [c.sha, i])),
      at = (s: string) => order.get(s) ?? -1,
      last = versions.length - 1;
    const asked = sha === null ? -1 : at(sha),
      oldest = versions[0] ? at(versions[0].sha) : -1,
      cut = asked < 0 && !!this.#project.cut && oldest >= 0;
    // Where the history was cut off, the oldest version that is known is the best beginning there is.
    const seen = cut ? oldest : asked,
      base = versions.findLastIndex(v => at(v.sha) <= seen),
      from = base < 0 ? null : base;
    // What is wrong for everybody is not told again for those who see it in the dark or in another language.
    const once = (list: Digest['broke']) =>
      list.filter(t => {
        const { of } = views[t.view]!;
        return (
          of === undefined ||
          !list.some(u => u.view === of && u.kind === t.kind && (u.text === t.text || (!!u.note && u.note === t.note)))
        );
      });
    const all = views.flatMap((_, view) => this.#album.checkup(view).map(t => ({ ...t, view })));
    const weights = views.length ? this.#album.scales(0).versions : [],
      was = from === null ? null : weights.slice(0, from + 1).findLast(Boolean),
      is = weights.findLast(Boolean),
      [promises, waiting] = await Promise.all([this.#promises().catch(() => []), this.#pulls().catch(() => [])]);
    const dark = failed.filter(f => at(f.sha) > seen),
      opened = at(this.#album.trail(0).findLast(s => !s.dark)?.from.sha ?? ''),
      first = dark.find(f => at(f.sha) > opened),
      torn = promises.filter(p => p.state === 'broken' && p.since && (from === null || at(p.since.sha) > seen));
    const closed =
      first && this.#album.trail(0).at(-1)?.dark
        ? { date: commits[at(first.sha)]!.date, title: first.title, why: first.why }
        : null;
    // When only one page did not open, nobody knows what became of it. When nothing opens any more, that is told by
    // itself, and here is what happened until then. Of a page that never was there, nobody has to be told.
    const blind =
      closed || from === null
        ? []
        : [...views.keys()].filter(
            view => this.#album.trail(view).at(-1)?.dark && this.#album.trail(view).some(s => s.page)
          );
    const found = await Promise.all(
        views.map(async (_, view) =>
          from === null || last < 0 || blind.includes(view) ? null : this.#album.net(from, last, view)
        )
      ),
      looks = found.map(f => f && { picture: true, alone: false, open: null, ...f });
    return {
      date: cut ? versions[0]!.date : date,
      from,
      commits: commits.length - 1 - seen,
      cut,
      versions: [...versions.keys()].filter(i => from === null || i > from),
      views: looks.flatMap((l, view) =>
        l && (l.changes.length || l.differs >= NOTICEABLE) && !repeats(views, looks, view)
          ? [{ view, changes: l.changes, differs: l.differs, was: l.was, is: l.is }]
          : []
      ),
      blind,
      failed: dark,
      closed,
      broke: from === null ? [] : once(all.filter(t => t.until === null && at(t.began.sha) > seen)),
      mended: once(all.filter(t => t.ended && at(t.began.sha) <= seen && at(t.ended.sha) > seen)),
      weight:
        was && is && was.from === is.from && Math.abs(is.total - was.total) >= Math.max(100_000, was.total / 10)
          ? { was: was.total, is: is.total }
          : null,
      torn,
      open: promises.filter(p => p.state !== 'kept' && !torn.includes(p)),
      kept: promises.filter(p => p.state === 'kept').length,
      waiting: waiting.filter(p => p.own)
    };
  }

  /** The newest commit of that day, or nothing when the project is younger. */
  #before(date: Date): Commit | undefined {
    return this.#project.commits.findLast(c => new Date(c.date) <= date);
  }
  /** A commit by its name, or by its day when the history was written anew since. */
  #place(last: { sha: string; date: string }): string | null {
    return this.#project.commits.some(c => c.sha === last.sha)
      ? last.sha
      : (this.#before(new Date(last.date))?.sha ?? null);
  }
  async read(period: Period, now = new Date(), here = true): Promise<Digest & { visit: string | null }> {
    const visit = await this.visit(now, here),
      first = this.#album.timeline.versions[0]!,
      days = period === 'month' ? 30 : 7,
      day = new Date(now.getTime() - days * DAY);
    const digest =
      period === 'visit' && visit
        ? await this.since(this.#place(visit), visit.date)
        : period === 'start'
          ? await this.since(first.sha, first.date)
          : await this.since(this.#before(day)?.sha ?? null, day.toISOString());
    return { ...digest, visit: visit?.date ?? null };
  }

  /** What the letter of this week is about: everything since the last one, or since seven days ago. */
  async week(last: { sha: string; date: string } | null, now = new Date()): Promise<Digest> {
    if (last) return this.since(this.#place(last), last.date);
    const day = new Date(now.getTime() - 7 * DAY);
    return this.since(this.#before(day)?.sha ?? null, day.toISOString());
  }
}

const MOST = 4,
  LINES = 10,
  long = (date: string) =>
    new Date(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }),
  many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`,
  size = (n: number) => (n >= 999_500 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
const where = (v: View) => `${v.name}${v.screen === 'phone' ? ', on a phone' : ''}`,
  LABEL = { gone: 'Gone', new: 'New', changed: 'Changed' };
type Side = { view: number; sha: string; rings: Box[]; aim: Box | null };

/** The letter, or nothing when there is nothing to tell. `picture:0` stands where the address of a picture
 * belongs. */
export function letter(
  project: Project,
  album: Album,
  d: Digest,
  now = new Date()
): { text: string; pictures: Side[] } | null {
  const { views, versions } = album.timeline,
    last = versions.at(-1),
    pictures: Side[] = [],
    parts: string[] = [];
  if (!last || (!d.versions.length && !d.broke.length && !d.mended.length && !d.torn.length && !d.failed.length))
    return null;
  const some = (all: string[], most = LINES) =>
      [...all.slice(0, most), ...(all.length > most ? [`- And ${all.length - most} more`] : [])].join('\n'),
    list = (title: string, all: string[]) => {
      if (all.length) parts.push(`**${title}**\n\n${some(all)}`);
    };
  if (d.closed)
    parts.push(
      `> [!CAUTION]\n> **Since ${long(d.closed.date)} your app cannot be shown**\n> ${plain(d.closed.title)}: ${plain(tidy(d.closed.why))}`
    );
  if (d.torn.length)
    parts.push(
      `> [!CAUTION]\n> **What must stay and does not**\n${d.torn.map(p => `> - ${plain(p.text)}: ${plain(p.why ?? '')}`).join('\n')}`
    );
  for (const [n, { view, changes, differs, was, is }] of d.views.entries()) {
    const v = views[view]!,
      part = [`#### ${plain(where(v))}`],
      small = (b: Box) => b[2] * b[3] < v.width * v.height * 0.6,
      fresh = changes
        .filter(c => c.type !== 'gone')
        .flatMap(c => c.boxes)
        .filter(small),
      lost = changes
        .filter(c => c.type === 'gone')
        .flatMap(c => c.boxes)
        .filter(small);
    const before = was === null ? null : versions[was]!,
      after = is === null ? null : versions[is]!;
    if (n < MOST && !(before && after) && (before ?? after))
      part.push(
        `<img src="picture:${pictures.push({ view, sha: (before ?? after)!.sha, rings: [], aim: null }) - 1}" alt="${before ? 'The app then' : 'The app now'}"${v.screen === 'phone' ? ' width="280"' : ''}>`
      );
    if (n < MOST && before && after) {
      const top = fresh[0] ?? changes.find(c => c.type === 'gone')?.now?.[0] ?? null,
        one = (side: Side, text: string) =>
          `<img src="picture:${pictures.push(side) - 1}" alt="${text}"${v.screen === 'phone' ? ' width="280"' : ''}>`;
      part.push(
        `| ${long(d.date)} | Now |\n| --- | --- |\n| ${one({ view, sha: before.sha, rings: lost.slice(0, 8), aim: lost[0] ?? top }, 'The app then')} | ${one({ view, sha: after.sha, rings: fresh.slice(0, 8), aim: top }, 'The app now')} |`
      );
    }
    part.push(
      changes.length
        ? some(changes.map(c => `- ${LABEL[c.type]}: ${c.loud ? '**' : ''}${plain(c.text)}${c.loud ? '**' : ''}`))
        : `The same content, but ${Math.max(1, Math.round(differs * 100))}% of the picture looks different.`
    );
    parts.push(part.join('\n\n'));
  }
  // An app that is new has nothing to be compared with, but it can be seen.
  if (d.from === null)
    for (const [view, v] of views.entries())
      if (v.of === undefined && last.looks[view]?.picture && pictures.length < 2)
        parts.push(
          `#### ${plain(where(v))}\n\n<img src="picture:${pictures.push({ view, sha: last.sha, rings: [], aim: null }) - 1}" alt="The app now"${v.screen === 'phone' ? ' width="280"' : ''}>`
        );
  if (d.versions.length && !d.views.length && !d.blind.length && !d.closed && d.from !== null)
    parts.push('In the end, your app looks as it did before.');
  if (d.blind.length && !d.closed)
    parts.push(
      `**Did not open in the end, so nobody knows:** ${d.blind.map(view => plain(where(views[view]!))).join('; ')}.`
    );
  const problems = (all: Digest['broke']) =>
    [...Map.groupBy(all, t => t.text)].map(
      ([text, some]) =>
        `- ${plain(text)}${views.length > 1 ? ` (${plain([...new Set(some.map(t => where(views[t.view]!)))].join('; '))})` : ''}`
    );
  list('Not right since then', problems(d.broke));
  list('Put right', problems(d.mended));
  if (d.weight)
    parts.push(
      `**${d.weight.is > d.weight.was ? 'Heavier' : 'Lighter'}:** people download ${size(d.weight.is)} before they see the first screen. It was ${size(d.weight.was)}.`
    );
  list(
    'Must stay, and is not right for longer',
    d.open.map(p => `- ${plain(p.text)}: ${plain(p.why ?? '')}`)
  );
  if (d.kept)
    parts.push(
      `**${d.torn.length || d.open.length ? 'What must stay and is there' : 'What must stay is still there'}:** ${many(d.kept, 'thing')}.`
    );
  list('Could not be shown', d.closed ? [] : d.failed.map(f => `- ${plain(f.title)}: ${plain(tidy(f.why))}`));
  list('How it got there', d.versions.map(i => `- ${long(versions[i]!.date)}: ${plain(versions[i]!.title)}`).reverse());
  list(
    'Waiting for you',
    d.waiting.map(p => `- #${p.number} ${plain(p.title)}`)
  );
  return {
    pictures,
    text: `### ${long(d.date)} to ${long(now.toISOString())}\n\n${many(d.versions.length, 'new version')} from ${many(d.commits, 'commit')}.${d.cut ? ' There are older commits that Lookback did not read, so this begins with the oldest one it knows.' : ''}\n\n${parts.join('\n\n')}\n\n<sub>Written by [Lookback](https://github.com/meruw/lookback). \`npx github:meruw/lookback ${project.repo}\` shows all of it on your computer.</sub>`
  };
}

const TITLE = 'What happens in your app',
  memory = (sha: string, date: string) => `<!-- ${MARK} ${sha} ${date} -->`,
  about =
    'Once a week, [Lookback](https://github.com/meruw/lookback) writes here what changed in the app, with pictures. GitHub sends it by mail to everybody who watches this project. **Close this issue** when you no longer want it.';
/** Writes the letter of this week. After less than `least` days, it is too early for another one. */
export async function week(parts: {
  project: Project;
  album: Album;
  ledger: Ledger;
  studio: () => Promise<Camera>;
  desk: Desk;
  least?: number;
  now?: Date;
}): Promise<{ url: string | null; text: string }> {
  const { project, album, ledger, studio, desk, least = 0, now = new Date() } = parts,
    there = await desk.thread(MARK),
    [, sha = '', date = ''] = new RegExp(`<!-- ${MARK} ([0-9a-f]{40}) (\\S+) -->`).exec(there?.body ?? '') ?? [];
  if (there && !there.open)
    return {
      url: there.url,
      text: 'The issue with the letters was closed, so nobody wants them. Open it again to get them.'
    };
  const last = sha && !Number.isNaN(Date.parse(date)) ? { sha, date } : null;
  if (last && now.getTime() - Date.parse(last.date) < least * DAY)
    return { url: there!.url, text: `The last letter is from ${long(last.date)}, so it is too early for another one.` };
  const digest = await ledger.week(last, now),
    said = letter(project, album, digest, now),
    mark = memory(project.commits.at(-1)!.sha, now.toISOString());
  if (!said) return { url: there?.url ?? null, text: 'Nothing that people could see happened, so there is no letter.' };
  let urls: string[] = [];
  if (said.pictures.length) {
    const camera = await studio(),
      name = `week-${now.getTime().toString(36)}`,
      drawn: { name: string; data: Buffer }[] = [];
    try {
      for (const [i, { view, sha, rings, aim }] of said.pictures.entries())
        drawn.push({
          name: `${name}-${i}.webp`,
          data: await camera.circle(
            await album.whole(sha, view),
            rings,
            album.timeline.views[view]!.width,
            'image/webp',
            aim
          )
        });
    } finally {
      await camera.close();
    }
    urls = await desk.keepAll(drawn);
  }
  const text = said.text.replace(/"picture:(\d+)"/g, (_, n: string) => `"${urls[Number(n)]}"`);
  if (!there) {
    const issue = await desk.open(TITLE, `${text}\n\n---\n\n${about}\n${mark}`);
    return { url: `https://github.com/${project.repo}/issues/${issue}`, text };
  }
  const url = await desk.tell(there.number, text);
  // Only once it is told: if that goes wrong, the next letter has it too.
  await desk.edit(
    there.number,
    last ? there.body.replace(memory(last.sha, last.date), () => mark) : `${there.body}\n${mark}`
  );
  return { url, text };
}
