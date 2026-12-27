// Versions that somebody wants to find again, under a name of their own: "Before the new look", or "The
// one my client liked". They are kept on GitHub with the project, away from its tags, so that everybody
// who opens the project with Lookback sees them and no workflow takes them for a release.
import type { Project } from './github.ts';
import type { Repo } from './repo.ts';
import { versionBy, type Album } from './timeline.ts';
import { Refusal } from './turn.ts';

export type Point = {
  id: string;
  name: string;
  sha: string;
  by: string;
  date: string;
  /** The version it belongs to, when that one is on the timeline. */
  version: number | null;
};
/** The part of GitHub that this needs. */
export interface Desk {
  /** Names a commit. `ref` is the full name of the place where that is kept. */
  mark(ref: string, name: string, sha: string): Promise<void>;
  unmark(ref: string): Promise<void>;
}

const PLACE = 'refs/lookback/saved',
  LONGEST = 60,
  MOST = 100;

export class Saved {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #album: Album;
  readonly #desk: Desk;
  constructor(parts: { project: Project; repo: Repo; album: Album; desk: Desk }) {
    this.#project = parts.project;
    this.#repo = parts.repo;
    this.#album = parts.album;
    this.#desk = parts.desk;
  }

  /** All of them, the newest version first. */
  async list(): Promise<Point[]> {
    await this.#repo.fetch('--prune', `+${PLACE}/*:${PLACE}/*`).catch(() => {
      /* The ones from before still help. */
    });
    const { stdout } = await this.#repo.git(
      'for-each-ref',
      '--format=%(refname:lstrip=3)%00%(*objectname)%00%(taggername)%00%(taggerdate:iso-strict)%00%(contents:subject)',
      PLACE
    );
    const { commits } = this.#project;
    const version = versionBy(commits, this.#album.timeline.versions);
    const at = (p: Point) => commits.findIndex(c => c.sha === p.sha);
    return stdout
      .split('\n')
      .filter(Boolean)
      .map((line): Point => {
        const [id = '', sha = '', by = '', date = '', name = ''] = line.split('\0');
        return { id, sha, by, date, name, version: version(sha) };
      })
      .filter(p => p.sha && p.name)
      .sort((a, b) => at(b) - at(a));
  }

  async save(sha: string, name: string): Promise<Point> {
    const text = name.replace(/\s+/g, ' ').trim(),
      all = await this.list();
    if (!this.#album.timeline.versions.some(v => v.sha === sha))
      throw new Refusal('Lookback does not know that version.');
    if (!text) throw new Refusal('Give it a name, so that you find it again.');
    if (text.length > LONGEST) throw new Refusal(`That name is too long. Use at most ${LONGEST} letters.`);
    if (all.some(p => p.name.toLowerCase() === text.toLowerCase()))
      throw new Refusal(`There is a saved version called “${text}” already.`);
    if (all.length >= MOST)
      throw new Refusal(`There are ${MOST} saved versions already. Remove a name you no longer need.`);
    const id = Date.now().toString(36);
    await this.#desk.mark(`${PLACE}/${id}`, text, sha);
    return (
      (await this.list()).find(p => p.id === id) ?? {
        id,
        sha,
        name: text,
        by: '',
        date: new Date().toISOString(),
        version: this.#album.timeline.versions.findIndex(v => v.sha === sha)
      }
    );
  }

  /** Takes the name away. The version itself stays where it is. */
  async forget(id: string): Promise<void> {
    if (!(await this.list()).some(p => p.id === id)) throw new Refusal('That name is gone already.');
    await this.#desk.unmark(`${PLACE}/${id}`);
  }
}
