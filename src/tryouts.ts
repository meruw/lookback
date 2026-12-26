// Work that is not in the app yet: branches, and the pull requests made of them. Each one is shown as
// the app would look if it were kept, next to the app of now. Nothing leaves this computer until the
// person says so.
import type { Camera } from './capture.ts';
import type { Project } from './github.ts';
import type { Repo } from './repo.ts';
import { quiet, some, touchesData, type Draft, type Restorer } from './restore.ts';
import type { Source } from './source.ts';
import type { Album, Look } from './timeline.ts';
import { Refusal, type Turn } from './turn.ts';

/** An open pull request. `own` is false when it comes from somebody else's copy of the project. */
export type Pull = { number: number; title: string; branch: string; own: boolean };
/** waiting: its picture comes later. same: nothing anybody can see. clash: the app changed in the same
 * places since then, so the two cannot be put together without help. */
export type Idea = {
  branch: string; tip: string;
  /** The version it was put together with. What is kept must continue exactly that one. */
  head: string;
  title: string; date: string; author: string; pull: number | null; commits: number;
  state: 'waiting' | 'ready' | 'same' | 'clash' | 'failed'; why: string | null;
  /** The commit that has both, which exists only here. */
  made: string | null;
  /** The commit in the picture. After a clash it is the branch alone, without the newest changes. */
  shown: string; files: number; database: boolean; looks: (Look | null)[];
};

/** More than this at once is no choice any more. */
const MOST = 12;
/** These commits are never sent anywhere. */
const HERE = { name: 'Lookback', email: 'lookback@localhost' };

export class Tryouts {
  readonly #project: Project; readonly #repo: Repo; readonly #source: Source; readonly #album: Album; readonly #studio: () => Promise<Camera>; readonly #turn: Turn; readonly #pulls: () => Promise<Pull[]>; readonly #tidy: () => Promise<void>;
  readonly #known = new Map<string, Idea>();
  #job: Promise<void> | null = null; #head = ''; #stopped = false;
  /** `others` counts what is not shown: pull requests of strangers, and branches after the newest ones. */
  ideas: Idea[] = []; strangers = 0; more = 0; read = false; problem: string | null = null;

  constructor(parts: { project: Project; repo: Repo; source: Source; album: Album; studio: () => Promise<Camera>; turn: Turn; pulls: () => Promise<Pull[]>; tidy?: () => Promise<void> }) {
    this.#project = parts.project; this.#repo = parts.repo; this.#source = parts.source; this.#album = parts.album; this.#studio = parts.studio; this.#turn = parts.turn; this.#pulls = parts.pulls; this.#tidy = parts.tidy ?? (async () => {});
  }

  get busy() { return this.#job !== null; }
  /** The version all of this is compared with. */
  get head() { return this.#head; }

  /** Looks for ideas and takes their pictures. Asking while that happens changes nothing. `again` also
   * tries what went wrong the last time. */
  look(again = false): Promise<void> {
    if (this.#job) return this.#job;
    if (again) for (const [key, idea] of this.#known) if (idea.state === 'failed') this.#known.delete(key);
    const head = this.#project.commits.at(-1)!.sha;
    return this.#job = this.#look(head).catch((e: unknown) => {
      this.problem = e instanceof Refusal ? e.message : 'The branches of this project could not be read. Check your connection, and look again.';
      // Old ideas were put together with another version, so they are no ideas any more.
      if (this.#head !== head) { this.ideas = []; this.#head = head; }
      this.read = true;
    }).finally(() => { this.#job = null; });
  }

  /** Ends the work, because nobody waits for it any more. */
  async stop(): Promise<void> { this.#stopped = true; await this.#job; }

  async #look(head: string): Promise<void> {
    // Both have to end, also when one goes wrong: the other still works in the folder of the project.
    const [asked, fetched] = await Promise.allSettled([this.#pulls(), this.#mine('reading the branches', () => this.#repo.fetch('--prune'))]);
    if (asked.status === 'rejected') throw asked.reason;
    if (fetched.status === 'rejected') throw fetched.reason;
    const pulls = asked.value;
    const { stdout } = await this.#repo.git('for-each-ref', `--no-merged=${head}`, '--sort=-committerdate', '--format=%(refname:lstrip=2)%00%(objectname)%00%(committerdate:iso-strict)%00%(authorname)%00%(subject)', 'refs/heads');
    const found: Idea[] = [];
    let more = 0;
    for (const line of stdout.split('\n').filter(Boolean)) {
      const [branch = '', tip = '', date = '', author = '', subject = ''] = line.split('\0');
      if (branch === this.#project.branch) continue;
      if (found.length >= MOST) { more++; continue; }
      // A branch with another beginning, such as a published website, is not an idea for this app.
      const base = await this.#repo.git('merge-base', head, tip).then(r => r.stdout.trim(), () => null);
      if (!base) continue;
      const pull = pulls.find(p => p.own && p.branch === branch), key = [head, tip, branch, pull?.title ?? ''].join('\n'), known = this.#known.get(key);
      const alone: Idea = { branch, tip, head, date, author, title: pull?.title ?? (subject || branch), pull: pull?.number ?? null, commits: Number((await this.#repo.git('rev-list', '--count', `${base}..${tip}`)).stdout), state: 'waiting', why: null, made: null, shown: tip, files: 0, database: false, looks: [] };
      // One branch that is out of the ordinary must not hide the others.
      const idea = known ?? await this.#join(head, alone).catch((e: unknown): Idea => { if (e instanceof Refusal) throw e; return { ...alone, state: 'failed', why: 'It could not be put together with your app.' }; });
      if (!idea) continue;
      this.#known.set(key, idea); found.push(idea);
    }
    // All at once, so that nobody ever sees ideas of one version under the name of another.
    this.ideas = found.sort((a, b) => Number(a.made === null) - Number(b.made === null));
    this.#head = head; this.strangers = pulls.filter(p => !p.own).length; this.more = more; this.problem = null; this.read = true;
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

  /** Puts the idea and the app of now together. Nothing when the app already has everything of it. */
  async #join(head: string, idea: Idea): Promise<Idea | null> {
    const merged = await this.#repo.merge(head, idea.tip);
    if ('clash' in merged) return { ...idea, why: `The app changed in the same places since then: ${some(merged.clash)}.` };
    if (merged.tree === await this.#repo.tree(head)) return null;
    const made = await this.#repo.commit(merged.tree, [head, idea.tip], message(idea), HERE, idea.date), files = await this.#repo.changed(head, made);
    return { ...idea, made, shown: made, files: files.length, database: touchesData(files) };
  }

  async #picture(idea: Idea, head: string, camera: Camera): Promise<void> {
    const { shown } = idea, whole = idea.made !== null;
    if (whole && await this.#source.print(shown) === await this.#source.print(head)) { idea.state = 'same'; idea.why = 'Nothing you can see changes.'; return; }
    try {
      // On the day of the picture it is compared with, so that a page with a date does not look changed.
      const date = this.#album.timeline.versions.at(-1)?.date ?? idea.date;
      idea.looks = await this.#mine('taking the picture of a try-out', () => this.#album.sketch({ sha: shown, date, message: message(idea), author: idea.author }, camera, this.#source));
      if (!whole) { idea.state = 'clash'; return; }
      const seen = idea.looks.some(l => l && (l.changes.length || l.differs >= .002));
      idea.state = seen ? 'ready' : 'same'; idea.why = seen ? null : 'Nothing you can see changes.';
    } catch (e) { idea.state = whole ? 'failed' : 'clash'; if (whole) idea.why = `It cannot be shown. ${e instanceof Error ? e.message.split('\n')[0] : ''}`.trim(); }
  }

  /** Somebody may be changing the project, or a new version may be arriving. That goes first. */
  async #mine<T>(doing: string, job: () => Promise<T>): Promise<T> {
    for (let turn = 0; !this.#turn.free && turn < 1200; turn++) { if (this.#stopped) throw new Error('Lookback was closed.'); await new Promise(done => setTimeout(done, 250)); }
    return this.#turn.take(doing, job, true);
  }

  /** What was shown, as a commit that can be sent. It has exactly the same files. */
  async real(made: string, head: string, restorer: Restorer): Promise<Draft & { seen: boolean }> {
    const idea = this.ideas.find(i => i.made === made);
    if (!idea || head !== this.#head || head !== idea.head || (await this.#repo.git('rev-parse', '--verify', `${made}^1`)).stdout.trim() !== head) throw new Refusal('That preview is out of date. Look at the try-outs again.');
    if (idea.state !== 'ready' && idea.state !== 'same') throw new Refusal(idea.state === 'waiting' ? 'Wait until you can see its picture.' : 'With this change the app cannot be shown, so it is better left alone.');
    const draft = await restorer.join(await this.#repo.tree(made), idea.tip, head, message(idea));
    this.#album.rename(made, draft.commit);
    return { ...draft, seen: idea.looks.length > 0 };
  }
}

const message = (idea: Idea) => `Keep "${quiet(idea.title)}"\n\nBrings in the branch ${quiet(idea.branch)}${idea.pull ? `, pull request #${idea.pull}` : ''}.\n\nMade with Lookback.`;
