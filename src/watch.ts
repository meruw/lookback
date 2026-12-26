// Keeps a history growing while people, or their agents, work: looks at the branch every now and
// then, and photographs what is new.
import type { Camera } from './capture.ts';
import type { Commit, Project } from './github.ts';
import type { Repo } from './repo.ts';
import type { Source } from './source.ts';
import type { Album, Version } from './timeline.ts';
import { Turn } from './turn.ts';

export class Watcher {
  readonly #project: Project; readonly #repo: Repo; readonly #source: Source; readonly #album: Album;
  readonly #studio: () => Promise<Camera>; readonly #head: () => Promise<string>;
  readonly #turn: Turn;
  #timer: NodeJS.Timeout | null = null; #busy: Promise<Version[]> | null = null;
  /** Why it stopped looking, if it did. */
  stopped: string | null = null;

  constructor(project: Project, repo: Repo, source: Source, album: Album, studio: () => Promise<Camera>, head: () => Promise<string>, turn = new Turn()) {
    this.#turn = turn;
    this.#project = project; this.#repo = repo; this.#source = source; this.#album = album; this.#studio = studio; this.#head = head;
  }

  /** Looks once. Answers with the versions that people can tell from the ones before. */
  look(): Promise<Version[]> {
    if (this.#busy) return this.#busy;
    // Somebody is changing the project right now. The next time is soon enough.
    if (!this.#turn.free) return Promise.resolve([]);
    return this.#busy = this.#turn.take('adding a new version', () => this.#look()).finally(() => { this.#busy = null; });
  }

  async #look(): Promise<Version[]> {
    const { commits } = this.#project, last = commits.at(-1)!, head = await this.#head();
    if (head === last.sha) return [];
    await this.#repo.fetch();
    // A forced branch may have lost the version we know. Then this history is no longer true.
    if (!await this.#repo.git('merge-base', '--is-ancestor', last.sha, head).then(() => true, () => false)) { this.stopped = 'The history of this project was rewritten. Start Lookback again to see the new one.'; this.stop(); return []; }
    const { stdout } = await this.#repo.git('log', '--first-parent', '--reverse', '-z', '--format=%H%n%cI%n%an%n%B', `${last.sha}..${head}`), added: Version[] = [];
    let fresh = stdout.split('\0').filter(Boolean).map((text): Commit => { const [sha = '', date = '', author = '', ...message] = text.split('\n'); return { sha, date, author, message: message.join('\n').trim() }; });
    // After a pull, work from before may come first in line, although nobody ever saw it without what
    // we know. Then only the end of it is a new version.
    if (fresh.length && (await this.#repo.git('rev-parse', `${fresh[0]!.sha}^1`)).stdout.trim() !== last.sha) fresh = fresh.slice(-1);
    let camera: Camera | null = null;
    try {
      for (const c of fresh) {
        const before = commits.at(-1)!, t = this.#album.timeline, title = c.message.split('\n')[0]!;
        const same = await this.#source.print(before.sha) === await this.#source.print(c.sha);
        commits.push(c);
        if (same) { t.versions.at(-1)?.unseen.push(title); continue; }
        try {
          camera ??= await this.#studio();
          await this.#album.sketch(c, camera, this.#source);
          const version = this.#album.accept(c);
          if (version) added.push(version);
        } catch (e) { this.#album.miss(c); t.failed.push({ sha: c.sha, title, why: (e instanceof Error ? e.message : String(e)).split('\n')[0]! }); }
      }
    } finally { await camera?.close(); }
    return added;
  }

  /** Looks again and again. A moment without a connection is no reason to give up. */
  start(seconds: number, tell: (versions: Version[]) => void | Promise<void>): void {
    const again = () => { this.#timer = setTimeout(() => { void this.look().then(async v => { if (v.length) await tell(v); }).catch(() => {}).finally(() => { if (!this.stopped && this.#timer) again(); }); }, seconds * 1000); };
    again();
  }
  stop(): void { if (this.#timer) clearTimeout(this.#timer); this.#timer = null; }
}
