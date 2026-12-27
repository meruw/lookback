// What to tell the people who use the app: the versions since the last release, in the words of the
// person, with a picture of each. It becomes a draft on GitHub, which nobody else sees until the person
// publishes it there.
import type { Camera } from './capture.ts';
import type { Box } from './diff.ts';
import type { Project } from './github.ts';
import { plain } from './markdown.ts';
import type { Repo } from './repo.ts';
import { Refusal } from './restore.ts';
import { versionBy, type Album } from './timeline.ts';

/** A release as GitHub knows it. A draft has no tag in the repository yet. */
export type Release = { tag: string; name: string; draft: boolean; date: string | null; url: string };
/** One thing to tell. `box` is what the picture should show, and without `view` there is no picture. */
export type Told = { sha: string; text: string; view: number | null; box: Box | null };
/** The part of GitHub that news need. */
export interface Desk {
  releases(): Promise<Release[]>;
  /** Saves a draft and answers with its address. */
  draft(release: { tag: string; target: string; name: string; body: string }): Promise<string>;
  /** Keeps pictures with the project, where only people who can see the project can see them. */
  keepAll(pictures: { name: string; data: Buffer }[]): Promise<string[]>;
}
/** A release and the version people had with it, when that one is on the timeline. */
export type Flag = Release & { version: number | null };

const MOST = 40,
  LONGEST = 600,
  stamp = () => Date.now().toString(36);

/** What comes after a name such as v1.4.0. Without a number to count on, the day is a good name. */
export function next(tags: string[], today = new Date()): string {
  for (const tag of tags) {
    const [, start = '', major, minor, , patch] = /^(\D{0,20}?)(\d{1,6})\.(\d{1,6})(\.(\d{1,6}))?$/.exec(tag) ?? [];
    if (major !== undefined)
      for (let n = Number(minor) + 1; ; n++) {
        const name = `${start}${major}.${n}${patch === undefined ? '' : '.0'}`;
        if (!tags.includes(name)) return name;
      }
  }
  // In Sweden, dates are written like this. The day is the one of the person, and not the one of Greenwich.
  const day = today.toLocaleDateString('sv-SE');
  for (let n = 1; ; n++) {
    const name = n === 1 ? day : `${day}.${n}`;
    if (!tags.includes(name)) return name;
  }
}

export class News {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #album: Album;
  readonly #studio: () => Promise<Camera>;
  readonly #desk: Desk;
  /** What is known of the releases. The history shows them too. */
  flags: Flag[] = [];
  constructor(parts: { project: Project; repo: Repo; album: Album; studio: () => Promise<Camera>; desk: Desk }) {
    this.#project = parts.project;
    this.#repo = parts.repo;
    this.#album = parts.album;
    this.#studio = parts.studio;
    this.#desk = parts.desk;
  }

  /** The releases, the newest first, and a good name for the next one. */
  async list(): Promise<{ flags: Flag[]; next: string }> {
    const [all, tags] = await Promise.all([this.#desk.releases(), this.#tags()]);
    const version = versionBy(this.#project.commits, this.#album.timeline.versions);
    this.flags = all.map(r => ({ ...r, version: r.draft ? null : version(tags.get(r.tag)) }));
    return { flags: this.flags, next: next([...all.filter(r => !r.draft).map(r => r.tag), ...tags.keys()]) };
  }

  /** Every tag and the commit it is for, the highest number first. */
  async #tags(): Promise<Map<string, string>> {
    await this.#repo.fetch('--tags').catch(() => {
      /* The ones from before still help. */
    });
    const { stdout } = await this.#repo.git(
      'for-each-ref',
      '--sort=-v:refname',
      '--format=%(refname:lstrip=2)%00%(objectname)%00%(*objectname)',
      'refs/tags'
    );
    return new Map(
      stdout
        .split('\n')
        .filter(Boolean)
        .map(line => {
          const [name = '', at = '', real = ''] = line.trim().split('\0');
          return [name, real || at];
        })
    );
  }

  /** Saves everything as a draft. Answers with its address. */
  async save({ tag, name, told }: { tag: string; name: string; told: Told[] }): Promise<string> {
    const { versions, views } = this.#album.timeline,
      title = name.trim().slice(0, 200) || tag;
    if (!/^[A-Za-z0-9][\w.+-]{0,60}$/.test(tag) || /\.\.|\.$|\.lock$/.test(tag))
      throw new Refusal('The short name can have letters, numbers, dots and dashes, such as v1.2.0.');
    if (!told.length) throw new Refusal('Choose at least one thing to tell.');
    if (told.length > MOST) throw new Refusal(`That is a lot to read. Choose at most ${MOST} things.`);
    for (const t of told) {
      if (!t.text.trim()) throw new Refusal('One of the things you chose has no words.');
      if (t.text.length > LONGEST) throw new Refusal('One of the texts is too long.');
      if (!versions.some(v => v.sha === t.sha) || (t.view !== null && !views[t.view]))
        throw new Refusal('Lookback does not know that version.');
    }
    const [all, tags] = await Promise.all([this.#desk.releases(), this.#tags()]),
      same = all.find(r => r.tag === tag);
    if (same?.draft)
      throw new Refusal(
        `There is a draft called ${tag} already. Delete that one on GitHub first, or choose another short name.`
      );
    // GitHub would take the code that the tag was made for, and not the one of today.
    if (same || tags.has(tag)) throw new Refusal(`${tag} is taken already. Choose another short name.`);
    const camera = told.some(t => t.view !== null) ? await this.#studio() : null,
      mark = stamp(),
      pictures: { name: string; data: Buffer; of: Told }[] = [];
    try {
      for (const [i, of] of told.entries()) {
        const { sha, view, box } = of;
        if (!camera || view === null || !versions.find(o => o.sha === sha)!.looks[view]?.picture) continue;
        const place = box?.every(n => Number.isInteger(n)) && box[2] > 0 && box[3] > 0 ? box : null;
        pictures.push({
          of,
          name: `news-${mark}-${i}.webp`,
          data: await camera.circle(await this.#album.whole(sha, view), [], views[view]!.width, 'image/webp', place)
        });
      }
    } finally {
      await camera?.close();
    }
    const urls = pictures.length ? await this.#desk.keepAll(pictures) : [];
    const parts = told.map(t => {
      const [first = '', ...more] = t.text.trim().split('\n'),
        rest = more.join('\n').trim(),
        url = urls[pictures.findIndex(p => p.of === t)],
        name = plain(first);
      // A phone is narrow, so its picture stays small.
      const picture = !url
        ? ''
        : views[t.view!]!.screen === 'phone'
          ? `\n\n<img src="${url}" width="300" alt="${name.replace(/"/g, '&quot;')}">`
          : `\n\n![${name}](${url})`;
      return `### ${first.replace(/^#+\s*/, '')}${rest && `\n\n${rest}`}${picture}`;
    });
    return this.#desk.draft({
      tag,
      target: this.#project.commits.at(-1)!.sha,
      name: title,
      body: `${parts.join('\n\n')}${urls.length ? '\n\n<sub>Pictures by [Lookback](https://github.com/meruw/lookback).</sub>' : ''}`
    });
  }
}
