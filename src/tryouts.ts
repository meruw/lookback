// Work that is not in the app yet: branches, and the pull requests made of them. Each one is shown as
// the app would look if it were kept, next to the app of now. Nothing leaves this computer until the
// person says so.
import type { Camera } from './capture.ts';
import type { Project } from './github.ts';
import type { Vow } from './promises.ts';
import type { Repo } from './repo.ts';
import { quiet, some, touchesData, type Draft, type Restorer } from './restore.ts';
import type { Source } from './source.ts';
import { NOTICEABLE, type Album, type Look, type Lost, type Verdict } from './timeline.ts';
import { Refusal, type Turn } from './turn.ts';

/** An open pull request. `own` is false when it comes from somebody else's copy of the project. */
export type Pull = { number: number; title: string; branch: string; own: boolean };
/** waiting: its picture comes later. same: nothing anybody can see. clash: the app changed in the same
 * places since then, so the two cannot be put together without help. */
export type Idea = {
  branch: string;
  tip: string;
  /** The version it was put together with. What is kept must continue exactly that one. */
  head: string;
  title: string;
  date: string;
  author: string;
  pull: number | null;
  commits: number;
  state: 'waiting' | 'ready' | 'same' | 'clash' | 'failed';
  why: string | null;
  /** The commit that has both, which exists only here. */
  made: string | null;
  /** The commit in the picture. After a clash it is the branch alone, without the newest changes. */
  shown: string;
  files: number;
  database: boolean;
  looks: (Look | null)[];
  /** What would be wrong with it, and what it puts right. */
  verdict: Verdict[];
  /** What it does to the things that must stay. */
  vows: Vow[];
  /** Pages that can be seen today, but not with it. `broken` says why, when that is all of them. */
  lost: Lost[];
  broken: string | null;
};

/** More than this at once is no choice any more. */
const MOST = 12;
/** These commits are never sent anywhere. */
const HERE = { name: 'Lookback', email: 'lookback@localhost' };

export class Tryouts {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #source: Source;
  readonly #album: Album;
  readonly #studio: () => Promise<Camera>;
  readonly #turn: Turn;
  readonly #pulls: () => Promise<Pull[]>;
  readonly #tidy: () => Promise<void>;
  readonly #vows: (sha: string) => Promise<Vow[]>;
  readonly #known = new Map<string, Idea>();
  /** What somebody asked for by itself: one pull request, or what is in a folder of this computer. */
  readonly #alone = new Set<string>();
  /** Whether this commit is one of those that are looked at here. Nobody else needs to see it. */
  shows(sha: string): boolean {
    return this.#alone.has(sha) || this.ideas.some(i => i.shown === sha);
  }
  #job: Promise<void> | null = null;
  #head = '';
  #stopped = false;
  /** `others` counts what is not shown: pull requests of strangers, and branches after the newest ones. */
  ideas: Idea[] = [];
  strangers = 0;
  more = 0;
  read = false;
  problem: string | null = null;

  constructor(parts: {
    project: Project;
    repo: Repo;
    source: Source;
    album: Album;
    studio: () => Promise<Camera>;
    turn: Turn;
    pulls: () => Promise<Pull[]>;
    tidy?: () => Promise<void>;
    vows?: (sha: string) => Promise<Vow[]>;
  }) {
    this.#vows = parts.vows ?? (async () => []);
    this.#project = parts.project;
    this.#repo = parts.repo;
    this.#source = parts.source;
    this.#album = parts.album;
    this.#studio = parts.studio;
    this.#turn = parts.turn;
    this.#pulls = parts.pulls;
    this.#tidy = parts.tidy ?? (async () => {});
  }

  get busy() {
    return this.#job !== null;
  }
  /** The version all of this is compared with. */
  get head() {
    return this.#head;
  }

  /** Looks for ideas and takes their pictures. Asking while that happens changes nothing. `again` also
   * tries what went wrong the last time. */
  look(again = false): Promise<void> {
    if (this.#job) return this.#job;
    if (again) for (const [key, idea] of this.#known) if (idea.state === 'failed') this.#known.delete(key);
    const head = this.#project.commits.at(-1)!.sha;
    return (this.#job = this.#look(head)
      .catch((e: unknown) => {
        this.problem =
          e instanceof Refusal ? e.message : 'The branches couldn’t be loaded. Check your connection and try again.';
        // Old ideas were put together with another version, so they are no ideas any more.
        if (this.#head !== head) {
          this.ideas = [];
          this.#head = head;
        }
        this.read = true;
      })
      .finally(() => {
        this.#job = null;
      }));
  }

  /** Ends the work, because nobody waits for it any more. */
  async stop(): Promise<void> {
    this.#stopped = true;
    await this.#job;
  }

  async #look(head: string): Promise<void> {
    // Both have to end, also when one goes wrong: the other still works in the folder of the project.
    const [asked, fetched] = await Promise.allSettled([
      this.#pulls(),
      this.#mine('reading the branches', () => this.#repo.fetch('--prune'))
    ]);
    if (asked.status === 'rejected') throw asked.reason;
    if (fetched.status === 'rejected') throw fetched.reason;
    const pulls = asked.value;
    const { stdout } = await this.#repo.git(
      'for-each-ref',
      `--no-merged=${head}`,
      '--sort=-committerdate',
      '--format=%(refname:lstrip=2)%00%(objectname)%00%(committerdate:iso-strict)%00%(authorname)%00%(subject)',
      'refs/heads'
    );
    const found: Idea[] = [];
    let more = 0;
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [branch = '', tip = '', date = '', author = '', subject = ''] = line.split('\0');
      if (branch === this.#project.branch) continue;
      if (found.length >= MOST) {
        more++;
        continue;
      }
      // A branch with another beginning, such as a published website, is not an idea for this app.
      const base = await this.#repo.git('merge-base', head, tip).then(
        r => r.stdout.trim(),
        () => null
      );
      if (!base) continue;
      const pull = pulls.find(p => p.own && p.branch === branch),
        key = [head, tip, branch, pull?.title ?? ''].join('\n'),
        known = this.#known.get(key);
      const alone: Idea = {
        branch,
        tip,
        head,
        date,
        author,
        title: pull?.title ?? (subject || branch),
        pull: pull?.number ?? null,
        commits: Number((await this.#repo.git('rev-list', '--count', `${base}..${tip}`)).stdout),
        state: 'waiting',
        why: null,
        made: null,
        shown: tip,
        files: 0,
        database: false,
        looks: [],
        verdict: [],
        vows: [],
        lost: [],
        broken: null
      };
      // One branch that is out of the ordinary must not hide the others.
      const idea =
        known ??
        (await this.#join(head, alone).catch((e: unknown): Idea => {
          if (e instanceof Refusal) throw e;
          return { ...alone, state: 'failed', why: 'It couldn’t be merged with your app.' };
        }));
      if (!idea) continue;
      this.#known.set(key, idea);
      found.push(idea);
      // Since then, somebody may have said that something else must stay.
      if (known) await this.#judge(known);
    }
    // All at once, so that nobody ever sees ideas of one version under the name of another.
    this.ideas = found.sort((a, b) => Number(a.made === null) - Number(b.made === null));
    this.#head = head;
    this.strangers = pulls.filter(p => !p.own).length;
    this.more = more;
    this.problem = null;
    this.read = true;
    let camera: Camera | null = null;
    try {
      for (const idea of found) {
        if (this.#stopped) return;
        if (idea.state !== 'waiting') continue;
        camera ??= await this.#studio();
        await this.#picture(idea, head, camera);
      }
    } finally {
      await camera?.close();
      if (camera) await this.#mine('putting its tools away', () => this.#tidy()).catch(() => {});
    }
  }

  /** One pull request, also from somebody else's copy of the project. Whoever asks for that has to know
   * whose code it is. */
  async one(pull: Pull): Promise<Idea> {
    const head = this.#project.commits.at(-1)!.sha,
      name = `refs/lookback/pull-${pull.number}`;
    await this.#mine('reading the pull request', () => this.#repo.fetch(`+refs/pull/${pull.number}/head:${name}`));
    const { stdout } = await this.#repo.git('log', '-1', '--format=%H%x00%cI%x00%an', name),
      [tip = '', date = '', author = ''] = stdout.trim().split('\0');
    const alone: Idea = {
      branch: pull.branch,
      tip,
      head,
      date,
      author,
      title: pull.title,
      pull: pull.number,
      commits: Number((await this.#repo.git('rev-list', '--count', `${head}..${tip}`)).stdout),
      state: 'waiting',
      why: null,
      made: null,
      shown: tip,
      files: 0,
      database: false,
      looks: [],
      verdict: [],
      vows: [],
      lost: [],
      broken: null
    };
    return (await this.#single(head, alone)) ?? { ...alone, state: 'same', why: 'Already merged.' };
  }

  /** What is in a folder of this computer. `tip` is a commit that only this copy has. */
  async here(of: Pick<Idea, 'tip' | 'head' | 'date' | 'branch' | 'title' | 'commits'>): Promise<Idea> {
    const alone: Idea = {
      ...{ ...of, author: '', pull: null, state: 'waiting', why: null, made: null, shown: of.tip, files: 0 },
      ...{ database: false, looks: [], verdict: [], vows: [], lost: [], broken: null }
    };
    return (await this.#single(of.head, alone)) ?? { ...alone, state: 'same', why: 'No visible changes.' };
  }
  /** Nobody wants to see this any more. */
  async forget(sha: string): Promise<void> {
    this.#alone.delete(sha);
    await this.#album.drop(sha);
  }

  async #single(head: string, alone: Idea): Promise<Idea | null> {
    const idea = await this.#join(head, alone);
    if (!idea) return null;
    this.#alone.add(idea.shown);
    const camera = await this.#studio();
    try {
      await this.#picture(idea, head, camera);
    } finally {
      await camera.close();
      await this.#mine('putting its tools away', () => this.#tidy()).catch(() => {});
    }
    return idea;
  }

  /** Puts the idea and the app of now together. Nothing when the app already has everything of it. */
  async #join(head: string, idea: Idea): Promise<Idea | null> {
    const merged = await this.#repo.merge(head, idea.tip);
    if ('clash' in merged) return { ...idea, why: `Conflicts in ${some(merged.clash)}.` };
    if (merged.tree === (await this.#repo.tree(head))) return null;
    const made = await this.#repo.commit(merged.tree, [head, idea.tip], message(idea), HERE, idea.date),
      files = await this.#repo.changed(head, made);
    return { ...idea, made, shown: made, files: files.length, database: touchesData(files) };
  }

  async #picture(idea: Idea, head: string, camera: Camera): Promise<void> {
    const { shown } = idea,
      whole = idea.made !== null;
    if (whole && (await this.#source.print(shown)) === (await this.#source.print(head))) {
      idea.state = 'same';
      idea.why = 'No visible changes.';
      return;
    }
    try {
      // On the day of the picture it is compared with, so that a page with a date does not look changed.
      const date = this.#album.timeline.versions.length ? this.#album.day : idea.date;
      idea.looks = await this.#mine('taking the picture of a try-out', () =>
        this.#album.sketch({ sha: shown, date, message: message(idea), author: idea.author }, camera, this.#source)
      );
      idea.verdict = this.#album.verdict(shown);
      idea.lost = this.#album.lost(shown);
      await this.#judge(idea);
      if (!whole) {
        idea.state = 'clash';
        return;
      }
      const seen = idea.lost.length > 0 || idea.looks.some(l => l && (l.changes.length || l.differs >= NOTICEABLE));
      idea.state = seen ? 'ready' : 'same';
      idea.why = seen ? null : 'No visible changes.';
    } catch (e) {
      idea.state = whole ? 'failed' : 'clash';
      idea.broken = e instanceof Error ? e.message.split('\n')[0]! : 'It couldn’t be opened.';
      if (whole) idea.why = `It couldn’t be opened. ${idea.broken}`;
    }
  }

  /** Asks what it does to the things that must stay. After a clash the picture is of the branch alone, and it
   * may only be older than those. */
  async #judge(idea: Idea): Promise<void> {
    if (idea.made && idea.looks.length) idea.vows = await this.#vows(idea.shown).catch(() => []);
  }
  /** The same for all of them, after somebody changed what must stay. */
  async judge(): Promise<void> {
    for (const idea of this.ideas) await this.#judge(idea);
  }

  /** Somebody may be changing the project, or a new version may be arriving. That goes first. */
  async #mine<T>(doing: string, job: () => Promise<T>): Promise<T> {
    for (let turn = 0; !this.#turn.free && turn < 1200; turn++) {
      if (this.#stopped) throw new Error('Lookback was closed.');
      await new Promise(done => setTimeout(done, 250));
    }
    return this.#turn.take(doing, job, true);
  }

  /** What was shown, as a commit that can be sent. It has exactly the same files. */
  async real(made: string, head: string, restorer: Restorer): Promise<Draft & { seen: boolean }> {
    const idea = this.ideas.find(i => i.made === made);
    if (
      !idea ||
      head !== this.#head ||
      head !== idea.head ||
      (await this.#repo.git('rev-parse', '--verify', `${made}^1`)).stdout.trim() !== head
    )
      throw new Refusal('This preview is out of date. Refresh the branches.');
    if (idea.state !== 'ready' && idea.state !== 'same')
      throw new Refusal(
        idea.state === 'waiting' ? 'Please wait for the screenshot.' : 'The app can’t be opened with this branch.'
      );
    const draft = await restorer.join(await this.#repo.tree(made), idea.tip, head, message(idea));
    this.#album.rename(made, draft.commit);
    return { ...draft, seen: idea.looks.length > 0 };
  }
}

const message = (idea: Idea) =>
  `Merge "${quiet(idea.title)}"\n\nMerges the branch ${quiet(idea.branch)}${idea.pull ? `, pull request #${idea.pull}` : ''}.\n\nMade with Lookback.`;
