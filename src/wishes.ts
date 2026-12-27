// What a person wants to be different: they point at something, say it in their own words, and it
// becomes an issue on GitHub with a picture of what they meant. Whoever makes the app, a person or
// an agent, finds everything there. When it is done, Lookback shows it before and after.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { told } from './walk.ts';
import type { Camera } from './capture.ts';
import { clip, place, WORD, type Box, type Kind } from './diff.ts';
import type { Project } from './github.ts';
import { plain } from './markdown.ts';
import { Refusal } from './restore.ts';
import { versionBy, type Album, type View } from './timeline.ts';

/** `shot` is the commit in the picture, when it is not the version itself but one that came right after
 * it and looks almost the same. */
export type Asked = {
  text: string;
  sha: string;
  shot?: string;
  view: number;
  box: Box | null;
  kind: Kind | null;
  name: string;
};
/** What an issue remembers about the place somebody pointed at. */
type Memory = { sha: string; view: string; box: Box | null; kind: Kind | null; name: string };
export type Written = {
  number: number;
  title: string;
  body: string;
  open: boolean;
  dropped: boolean;
  date: string;
  closed: string | null;
  /** The commit that closed it, if one did. */ by: string | null;
};
export type Wish = {
  number: number;
  url: string;
  text: string;
  date: string;
  state: 'open' | 'done' | 'dropped';
  what: string | null;
  where: string;
  view: number | null;
  box: Box | null;
  /** Versions on the timeline: what the person saw, and the first one where it is done or mentioned. */
  seen: number | null;
  done: number | null;
  mentioned: number | null;
};

/** The part of GitHub that wishes need. */
export interface Desk {
  issues(): Promise<Written[]>;
  open(title: string, body: string): Promise<number>;
  reopen(issue: number, comment: string): Promise<void>;
  /** Keeps a picture with the project, where only people who can see the project can see it. */
  keep(picture: Buffer, name: string): Promise<string>;
}

const MARK = 'lookback:wish',
  LONGEST = 2000,
  stamp = () => Date.now().toString(36);
/** How somebody has to look to see what is meant. */
const guise = ({ as }: View) =>
  `${as?.dark ? ', on a device that is dark' : ''}${as?.language ? `, with a browser that asks for ${as.language}` : ''}`;
const id = (v: View) => `${v.name} ${v.screen}`,
  where = (v: View) => `${v.name}${v.screen === 'phone' ? ', on a phone' : ''}`;

export class Wishes {
  readonly #project: Project;
  readonly #album: Album;
  readonly #studio: () => Promise<Camera>;
  readonly #desk: Desk;
  readonly #repo: string;
  readonly #folder: string;
  /** `folder` is where pictures for an agent on this computer are kept. */
  constructor(project: Project, album: Album, studio: () => Promise<Camera>, desk: Desk, folder: string) {
    this.#project = project;
    this.#album = album;
    this.#studio = studio;
    this.#desk = desk;
    this.#repo = project.repo;
    this.#folder = folder;
  }

  /** Checks what came from the page, and says it in words. */
  #read({ text, sha, shot, view, box, kind, name }: Asked) {
    const { views, versions } = this.#album.timeline,
      v = views[view],
      version = versions.find(v => v.sha === sha),
      wish = text.trim();
    if (!v || !version?.looks[view]?.picture) throw new Refusal('Lookback does not know that version.');
    if (shot !== undefined && !this.#project.commits.some(c => c.sha === shot))
      throw new Refusal('Lookback does not know that version.');
    if (!wish) throw new Refusal('Say what should be different.');
    if (wish.length > LONGEST) throw new Refusal('That is too long for one wish. Make several of it.');
    const page = this.#album.page(sha, view),
      inside =
        box &&
        box.every(n => Number.isInteger(n)) &&
        box[0] < v.width &&
        box[1] < (page?.tall ?? v.height) &&
        box[2] > 0 &&
        box[3] > 0
          ? box
          : null,
      word = kind && WORD[kind]?.[0];
    const thing = inside
      ? `${word ? `${word}${name ? ` “${clip(name.replace(/\s+/g, ' '), 80)}”` : ''}` : 'What is inside the red ring'}, ${place(inside, { width: v.width, fold: v.height, items: page?.items.filter(i => i.name !== name) })}`
      : null;
    return { wish, v, version, box: inside, thing, item: inside && this.#album.itemAt(sha, view, inside) };
  }

  async #picture(asked: Asked, box: Box | null, v: View, type: 'image/png' | 'image/webp'): Promise<Buffer> {
    const camera = await this.#studio();
    try {
      return await camera.circle(
        await this.#album.whole(asked.shot ?? asked.sha, asked.view),
        box ? [box] : [],
        v.width,
        type
      );
    } finally {
      await camera.close();
    }
  }

  /** The wish as a message for an agent on this computer, with a picture it can open. */
  async copy(asked: Asked): Promise<string> {
    const { wish, v, version, box, thing, item } = this.#read(asked),
      file = join(this.#folder, `${stamp()}.png`),
      picture = await this.#picture(asked, box, v, 'image/png');
    await mkdir(this.#folder, { recursive: true });
    await writeFile(file, picture);
    // An agent reads this as it is, so nothing has to be hidden from it.
    return [
      wish.replaceAll('\u200b', ''),
      '',
      `Where: ${where(v)} (page ${v.page}${v.steps.length ? `, then ${told(v.steps)}` : ''}, ${v.width} by ${v.height}${guise(v)})`,
      ...(thing ? [`What: ${thing}`] : []),
      ...(item ? [`On the page: ${hints(item, box!)}`] : []),
      `Seen in: ${this.#repo}, version “${version.title}” (${version.sha.slice(0, 7)})`,
      `Picture${box ? ', with a red ring around it' : ''}: ${file}`
    ].join('\n');
  }

  async make(asked: Asked): Promise<number> {
    const { wish, v, version, box, thing, item } = this.#read(asked),
      url = await this.#desk.keep(await this.#picture(asked, box, v, 'image/webp'), `${stamp()}.webp`);
    const memory: Memory = {
      sha: asked.sha,
      view: id(v),
      box,
      kind: box && asked.kind,
      name: asked.name.slice(0, 200)
    };
    const first = wish.split('\n')[0]!.trim(),
      body = `${wish}

**Where:** ${plain(where(v))}${thing ? `\n**What:** ${plain(thing)}` : ''}
**Seen in:** the version “${plain(version.title)}” (${version.sha})

![The app${box ? ', with a red ring around what this is about' : ''}](${url})

<details><summary>For whoever makes the change</summary>

- Page \`${v.page.replace(/`/g, '')}\`${v.steps.length ? `, then ${told(v.steps, plain)}` : ''}, on a screen of ${v.width} by ${v.height}${guise(v)}${item ? `\n- On the page: ${plain(hints(item, box!))}` : ''}
- Write \`Fixes\` and the number of this issue in the message of the commit. Then it closes by itself, and Lookback shows the person before and after.

</details>

<sub>Written with [Lookback](https://github.com/meruw/lookback).</sub>
<!-- ${MARK} ${JSON.stringify(memory).replace(/[<>&-]/g, c => `\\u00${c.charCodeAt(0).toString(16)}`)} -->`;
    return this.#desk.open(first.length > 90 ? `${first.slice(0, 89).trimEnd()}…` : first, body);
  }

  async again(issue: number, why: string): Promise<void> {
    if (!(await this.list()).some(w => w.number === issue && w.state !== 'open'))
      throw new Refusal('That wish is still open.');
    await this.#desk.reopen(
      issue,
      `${why.trim().slice(0, LONGEST) || 'This is not how I meant it yet.'}\n\n<sub>Written with [Lookback](https://github.com/meruw/lookback).</sub>`
    );
  }

  async list(): Promise<Wish[]> {
    const { commits } = this.#project,
      { versions, views } = this.#album.timeline,
      version = versionBy(commits, versions);
    return (await this.#desk.issues()).flatMap((issue): Wish[] => {
      const memory = recall(issue.body);
      if (!memory) return [];
      const view = views.findIndex(v => id(v) === memory.view),
        said = new RegExp(`#${issue.number}(?!\\d)`);
      // The commit that closed it may have come in with a branch. Then the day tells which version has it.
      const closed =
        issue.by && commits.some(c => c.sha === issue.by)
          ? issue.by
          : issue.closed
            ? commits.findLast(c => new Date(c.date) <= new Date(issue.closed!))?.sha
            : null;
      return [
        {
          number: issue.number,
          url: `https://github.com/${this.#repo}/issues/${issue.number}`,
          text: issue.body.split('\n**Where:**')[0]!.trim() || issue.title,
          date: issue.date,
          state: issue.open ? 'open' : issue.dropped ? 'dropped' : 'done',
          what: memory.kind ? `${WORD[memory.kind][0]}${memory.name ? ` “${clip(memory.name)}”` : ''}` : null,
          where: memory.view.replace(/ (computer|phone)$/, (_, s: string) => (s === 'phone' ? ', on a phone' : '')),
          view: view < 0 ? null : view,
          box: memory.box,
          seen: version(memory.sha),
          done: issue.open || issue.dropped ? null : version(closed),
          mentioned: version(commits.findLast(c => said.test(c.message))?.sha)
        }
      ];
    });
  }
}

/** What helps to find the thing in the code. */
function hints(
  item: { kind: Kind; name: string; key: string; size: number; color: string; back: string },
  box: Box
): string {
  return [
    `${item.kind}${item.name ? ` with the text “${clip(item.name, 120)}”` : ''}`,
    item.key && (/^[#/]|^https?:/.test(item.key) ? `link to ${item.key}` : `id or address ${item.key}`),
    `letters of ${Math.round(item.size * 10) / 10}px in ${item.color}${item.back ? ` on ${item.back}` : ''}`,
    `${box[2]} by ${box[3]} at ${box[0]}, ${box[1]}`
  ]
    .filter(Boolean)
    .join('; ');
}

/** What an issue says about its place. Anybody can write an issue, so nothing in it is believed. */
function recall(body: string): Memory | null {
  const text = new RegExp(`<!-- ${MARK} (\\{.*\\}) -->`).exec(body)?.[1];
  if (!text) return null;
  try {
    const { sha, view, box, kind, name } = JSON.parse(text) as Record<string, unknown>;
    if (typeof sha !== 'string' || typeof view !== 'string') return null;
    const real = Array.isArray(box) && box.length === 4 && box.every(n => Number.isInteger(n));
    return {
      sha,
      view: view.slice(0, 200),
      box: real ? (box as Box) : null,
      kind: typeof kind === 'string' && Object.hasOwn(WORD, kind) ? (kind as Kind) : null,
      name: typeof name === 'string' ? name.slice(0, 200) : ''
    };
  } catch {
    return null;
  }
}
