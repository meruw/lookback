// Going back to an earlier version. The old files return in a new commit on top of the branch:
// history only grows, nothing is rewritten, and going back can itself be undone.
import type { Commit, Project } from './github.ts';
import type { Repo } from './repo.ts';
import { Refusal, Turn } from './turn.ts';

/** The only things Lookback can do to a branch. None of them can delete anything. */
export interface Hub {
  head(): Promise<string>;
  /** Stores a commit. Nobody sees it until the branch moves to it. */
  commit(tree: string, parent: string, message: string): Promise<Commit>;
  /** Moves the branch forward. Must fail when the commit does not continue the branch. */
  advance(sha: string): Promise<void>;
  /** Sends a commit that was made here and moves the branch to it, under the same condition. */
  publish(sha: string): Promise<void>;
  /** Who the commits made here are from. */
  me(): Promise<{ name: string; email: string }>;
}

export type Plan = { sha: string; head: string; files: number; database: boolean };
export type Done = { commit: Commit; sameAs: string };
/** What undoing one change would do. The commit exists only here until it is published. */
export type Draft = { commit: Commit; head: string; files: number; database: boolean };

export { Refusal };
type File = { path: string; data: Buffer };
/** What belongs to a change and has to happen before anything else does, such as its picture. */
type Then<T> = (made: T) => Promise<void> | void;

const DATABASE = /(^|\/)(migrations?|prisma|drizzle|supabase)\/|(^|\/)schema\.(sql|prisma|rb)$|\.sql$/i;
export const touchesData = (files: string[]) => files.some(f => DATABASE.test(f));
/** The first names of a list, and how many more there are. */
export const some = (files: string[]) =>
  `${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more files` : ''}`;
const MOVED =
  'The project changed on GitHub after Lookback read it. Nothing was done. Start Lookback again to see the newest version first.';
const ARRIVED = 'A new version is just arriving. Nothing was done. Look at it first, and then try again.';
/** A title that is quoted in a new commit must not do its work again: close an issue, call somebody,
 * or keep the project from being published. */
export const quiet = (title: string) =>
  title
    .replace(/\[(skip ci|ci skip|no ci|skip actions|actions skip)\]/gi, '($1)')
    .replace(/#(?=\d)/g, '# ')
    .replace(/\bGH-(?=\d)/gi, 'GH ')
    .replace(/@(?=\w)/g, '@ ')
    .replace(/(issues|pull)\/(?=\d)/g, '$1 ');
const day = (date: string) =>
  new Date(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

export class Restorer {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #hub: Hub;
  readonly #turn: Turn;
  #last: { now: string; before: string; looked: string; date: string; undone?: string } | null = null;

  constructor(project: Project, repo: Repo, hub: Hub, turn = new Turn()) {
    this.#project = project;
    this.#repo = repo;
    this.#hub = hub;
    this.#turn = turn;
  }

  get #newest() {
    return this.#project.commits.at(-1)!.sha;
  }
  get canUndo() {
    return this.#last !== null && this.#last.now === this.#newest;
  }

  /** `head` is the newest version on the screen of the person who asks. */
  async plan(sha: string, head: string): Promise<Plan> {
    this.#known(sha);
    if (this.#turn.changing || head !== this.#newest) throw new Refusal(ARRIVED);
    const files = await this.#repo.changed(this.#newest, sha);
    return { sha, head: this.#newest, files: files.length, database: touchesData(files) };
  }

  /** `head` is the newest version the person was looking at when they said yes. */
  async goBack(sha: string, head: string, looked: string, then?: Then<Done>): Promise<Done> {
    const target = this.#known(sha),
      date = day(target.date);
    return this.#move(
      sha,
      head,
      `Go back to the version from ${date}\n\nBrings back every file as it was in ${sha.slice(0, 7)}.\nThe versions in between stay in the history.\n\nMade with Lookback.`,
      commit => {
        this.#last = { now: commit.sha, before: head, looked, date };
        return { commit, sameAs: sha };
      },
      then
    );
  }

  async undo(head: string, then?: Then<Done>): Promise<Done> {
    const last = this.#last;
    if (!last || !this.canUndo) throw new Refusal('There is nothing to undo.');
    return this.#move(
      last.before,
      head,
      `${last.undone ? `Take back: ${last.undone}` : `Undo going back to the version from ${last.date}`}\n\nBrings back every file as it was in ${last.before.slice(0, 7)}.\n\nMade with Lookback.`,
      commit => {
        this.#last = null;
        return { commit, sameAs: last.looked };
      },
      then
    );
  }

  /** Takes one change out and leaves everything that came later. Nobody sees it yet. */
  draft(sha: string, head: string, then?: Then<Draft>): Promise<Draft> {
    return this.#turn.take('preparing a preview', async () => {
      const made = await this.#draft(sha, head);
      await then?.(made);
      return made;
    });
  }
  async #draft(sha: string, head: string): Promise<Draft> {
    const target = this.#known(sha);
    if (head !== this.#newest || (await this.#hub.head()) !== head) throw new Refusal(MOVED);
    const parent = await this.#repo.git('rev-parse', '--verify', '--quiet', `${sha}^1`).then(
      r => r.stdout.trim(),
      () => null
    );
    if (!parent) throw new Refusal('This is where the project starts, so there is nothing to go back to.');
    const me = await this.#hub.me();
    // The newest files, minus what this change did: a merge with a commit that only takes it back.
    // Nobody ever sees that commit.
    const merged = await this.#repo.merge(head, await this.#repo.commit(`${parent}^{tree}`, [sha], 'back', me));
    if ('clash' in merged)
      throw new Refusal(
        `Later changes touched the same places, so this one cannot be undone by itself. It is about ${some(merged.clash)}. Nothing was changed.`
      );
    if (merged.tree === (await this.#repo.tree(head)))
      throw new Refusal('Nothing is left of this change, so there is nothing to undo.');
    const title = quiet(target.message.split('\n')[0]!.trim());
    const message = `Undo "${title}"\n\nTakes out what ${sha.slice(0, 7)} did and keeps everything that came later.\n\nMade with Lookback.`;
    const made = await this.#repo.commit(merged.tree, [head], message, me),
      changed = await this.#repo.changed(head, made);
    return {
      commit: { sha: made, date: new Date().toISOString(), message, author: me.name },
      head,
      files: changed.length,
      database: touchesData(changed)
    };
  }

  /** Puts other files in the place of some. Several ways may be tried, and `fits` says which one is right. Nobody
   * sees any of them yet. */
  attempt(
    head: string,
    tries: File[][],
    message: string,
    fits: (made: Draft, turn: number) => Promise<boolean>
  ): Promise<Draft | null> {
    return this.#turn.take('preparing a preview', async () => {
      if (head !== this.#newest || (await this.#hub.head()) !== head) throw new Refusal(MOVED);
      const me = await this.#hub.me();
      for (const [turn, files] of tries.entries()) {
        const sha = await this.#repo.commit(await this.#repo.compose(head, files), [head], message, me),
          made: Draft = {
            commit: { sha, date: new Date().toISOString(), message, author: me.name },
            head,
            files: files.length,
            database: touchesData(files.map(f => f.path))
          };
        if (await fits(made, turn)) return made;
      }
      return null;
    });
  }

  /** Turns a merge that was shown in a preview into a commit that can be kept. */
  async join(tree: string, other: string, head: string, message: string): Promise<Draft> {
    if (head !== this.#newest) throw new Refusal(MOVED);
    const me = await this.#hub.me(),
      sha = await this.#repo.commit(tree, [head, other], message, me),
      changed = await this.#repo.changed(head, sha);
    return {
      commit: { sha, date: new Date().toISOString(), message, author: me.name },
      head,
      files: changed.length,
      database: touchesData(changed)
    };
  }

  /** Makes a draft real. `looked` is the newest version the person has a picture of. */
  keep({ commit, head }: Draft, looked: string, then?: Then<Commit>): Promise<Commit> {
    return this.#turn.take('changing the project', async () => {
      if (head !== this.#newest || (await this.#hub.head()) !== head) throw new Refusal(MOVED);
      await this.#hub.publish(commit.sha);
      this.#project.commits.push(commit);
      this.#last = {
        now: commit.sha,
        before: head,
        looked,
        date: day(commit.date),
        undone: commit.message.split('\n')[0]!
      };
      await this.#repo.fetch().catch(() => {
        /* Only needed for the next step, which will say so. */
      });
      await then?.(commit);
      return commit;
    });
  }

  #known(sha: string): Commit {
    const found = this.#project.commits.find(c => c.sha === sha);
    if (!found) throw new Refusal('Lookback does not know that version.');
    return found;
  }

  async #move(
    sha: string,
    head: string,
    message: string,
    finish: (commit: Commit) => Done,
    then?: Then<Done>
  ): Promise<Done> {
    return this.#turn.take('changing the project', async () => {
      if (head !== this.#newest || (await this.#hub.head()) !== head) throw new Refusal(MOVED);
      const wanted = await this.#repo.tree(sha);
      if (wanted === (await this.#repo.tree(head)))
        throw new Refusal('The newest version already has exactly these files.');
      const commit = await this.#hub.commit(wanted, head, message);
      await this.#hub.advance(commit.sha);
      this.#project.commits.push(commit);
      await this.#repo.fetch().catch(() => {
        /* Only needed for the next step back, which will say so. */
      });
      const done = finish(commit);
      await then?.(done);
      return done;
    });
  }
}
