// Going back to an earlier version. The old files return in a new commit on top of the branch:
// history only grows, nothing is rewritten, and going back can itself be undone.
import type { Commit, Project } from './github.ts';
import type { Repo } from './repo.ts';

/** The only three things Lookback can do to a branch. None of them can delete anything. */
export interface Hub {
  head(): Promise<string>;
  /** Stores a commit. Nobody sees it until the branch moves to it. */
  commit(tree: string, parent: string, message: string): Promise<Commit>;
  /** Moves the branch forward. Must fail when the commit does not continue the branch. */
  advance(sha: string): Promise<void>;
}

export type Plan = { sha: string; head: string; files: number; database: boolean };
export type Done = { commit: Commit; sameAs: string };

/** A reason a person can act on. Anything else is a fault in Lookback. */
export class Refusal extends Error {}

const DATABASE = /(^|\/)(migrations?|prisma|drizzle|supabase)\/|(^|\/)schema\.(sql|prisma|rb)$|\.sql$/i;
const MOVED = 'The project changed on GitHub after Lookback read it. Nothing was done. Start Lookback again to see the newest version first.';
const day = (date: string) => new Date(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

export class Restorer {
  readonly #project: Project; readonly #repo: Repo; readonly #hub: Hub;
  #busy = false;
  #last: { now: string; before: string; looked: string; date: string } | null = null;

  constructor(project: Project, repo: Repo, hub: Hub) { this.#project = project; this.#repo = repo; this.#hub = hub; }

  get #newest() { return this.#project.commits.at(-1)!.sha; }
  get canUndo() { return this.#last !== null && this.#last.now === this.#newest; }

  async plan(sha: string): Promise<Plan> {
    this.#known(sha);
    const { stdout } = await this.#repo.git('diff', '--name-only', '-z', '--no-renames', this.#newest, sha), files = stdout.split('\0').filter(Boolean);
    return { sha, head: this.#newest, files: files.length, database: files.some(f => DATABASE.test(f)) };
  }

  /** `head` is the newest version the person was looking at when they said yes. */
  async goBack(sha: string, head: string, looked: string): Promise<Done> {
    const target = this.#known(sha), date = day(target.date);
    return this.#move(sha, head, `Go back to the version from ${date}\n\nBrings back every file as it was in ${sha.slice(0, 7)}.\nThe versions in between stay in the history.\n\nMade with Lookback.`,
      commit => { this.#last = { now: commit.sha, before: head, looked, date }; return { commit, sameAs: sha }; });
  }

  async undo(head: string): Promise<Done> {
    const last = this.#last;
    if (!last || !this.canUndo) throw new Refusal('There is nothing to undo.');
    return this.#move(last.before, head, `Undo going back to the version from ${last.date}\n\nBrings back every file as it was in ${last.before.slice(0, 7)}.\n\nMade with Lookback.`,
      commit => { this.#last = null; return { commit, sameAs: last.looked }; });
  }

  #known(sha: string): Commit {
    const found = this.#project.commits.find(c => c.sha === sha);
    if (!found) throw new Refusal('Lookback does not know that version.');
    return found;
  }

  async #move(sha: string, head: string, message: string, finish: (commit: Commit) => Done): Promise<Done> {
    if (this.#busy) throw new Refusal('Lookback is already going back to a version.');
    this.#busy = true;
    try {
      if (head !== this.#newest || await this.#hub.head() !== head) throw new Refusal(MOVED);
      const tree = async (of: string) => (await this.#repo.git('rev-parse', '--verify', `${of}^{tree}`)).stdout.trim(), wanted = await tree(sha);
      if (wanted === await tree(head)) throw new Refusal('The newest version already has exactly these files.');
      const commit = await this.#hub.commit(wanted, head, message);
      await this.#hub.advance(commit.sha);
      this.#project.commits.push(commit);
      await this.#repo.fetch().catch(() => { /* Only needed for the next step back, which will say so. */ });
      return finish(commit);
    } finally { this.#busy = false; }
  }
}
