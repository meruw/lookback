// What people changed in the folder on their computer and did not commit yet, shown as the app would look with it.
// The folder is only read: its files go into the copy that Lookback keeps, and nothing leaves this computer.
import { execFile } from 'node:child_process';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { isRepo, type Project } from './github.ts';
import type { Entry, Repo } from './repo.ts';
import { some } from './restore.ts';
import type { Idea, Tryouts } from './tryouts.ts';
import { Refusal } from './turn.ts';

const run = promisify(execFile);
/** Asks Git about a folder of a person. It must not write there, not even to remember what it saw. */
export const git = async (folder: string, ...args: string[]): Promise<string> =>
  (
    await run('git', ['-c', 'core.fsmonitor=false', '-C', folder, ...args], {
      timeout: 60_000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }
    })
  ).stdout;

/** Settings that people keep out of a repo, in case they forgot to. */
const SECRET = /(^|\/)\.env(?!\.(example|sample|template)$)[^/]*$/i;
/** More than this is no work of somebody, but a folder that should be ignored. */
const MOST = 3000;
const LARGE = 60_000_000;
/** How long a folder has to be quiet before its picture is taken: agents save many files in a row. */
const QUIET = 600;

/** The projects on GitHub that a folder belongs to, as owner/repo, and where that folder begins. */
export async function cloneAt(folder: string): Promise<{ root: string; repos: string[] } | null> {
  try {
    const root = (await git(folder, 'rev-parse', '--show-toplevel')).trim(),
      remotes = await git(root, 'config', '--get-regexp', '^remote\\..*\\.url$').catch(() => '');
    const repos = remotes
      .split('\n')
      .flatMap(line => /github\.com(?::\d+)?[/:]+([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(line.trim())?.[1] ?? [])
      .filter(isRepo);
    // The one that people push to comes first.
    return root ? { root, repos } : null;
  } catch {
    return null;
  }
}

/** The same in words, for a terminal or an agent. `bad` says whether something was lost or broke. */
export function told({ root, idea, files, problem }: Here, title: string): { text: string; bad: boolean } {
  if (!root) return { text: 'This folder isn’t a copy of the repo. Name it with --folder.', bad: true };
  if (problem) return { text: problem, bad: true };
  if (!idea) return { text: 'Nothing to commit. The folder is the same as the latest version on GitHub.', bad: false };
  if (idea.state === 'clash') return { text: `GitHub has newer changes. ${idea.why} Pull them first.`, bad: true };
  if (idea.state === 'failed')
    return { text: `The app doesn’t open with your changes. ${idea.broken ?? ''}`.trim(), bad: true };
  const LABEL = { gone: 'Removed', new: 'Added', changed: 'Changed' },
    changes = idea.looks.flatMap(l => l?.changes ?? []),
    broken = idea.verdict.filter(v => !v.fixed),
    lost = idea.vows.filter(v => v.does === 'breaks');
  const lines = [
    ...changes.map(c => `${LABEL[c.type]}: ${c.text}`),
    ...broken.map(v => `New problem: ${v.text}`),
    ...lost.map(v => `Removes a required element: ${v.text}`),
    ...idea.lost.map(l => `A page couldn’t be opened: ${l.why}`)
  ];
  const said = [...new Set(lines)].map(l => `  ${l}`);
  return {
    text: said.length
      ? `Your uncommitted changes, compared with “${title}” on GitHub:\n${said.join('\n')}`
      : `${files === 1 ? '1 file isn’t' : `${files} files aren’t`} committed, but the app looks the same.`,
    bad:
      changes.some(c => c.type === 'gone' && c.loud) ||
      broken.some(v => v.loud) ||
      lost.length > 0 ||
      idea.lost.length > 0
  };
}

type State = {
  /** The last commit in the folder. */ tip: string;
  branch: string | null;
  /** Files that differ from it, and whether they are still there. */
  files: { path: string; there: boolean }[];
  clash: string[];
  /** When the newest of these files was saved. */ time: number;
  /** The same for two moments without a change between them. */
  print: string;
};

export type Place = {
  project: Project;
  repo: Repo;
  tryouts: Tryouts;
  /** Where to look first. */ folder?: string | null;
  /** Remembers the folder that a person wrote down. */ file?: string | null;
  slow?: boolean;
  /** The folder itself, when it is known already. */ root?: string;
  /** Whether another folder shows this picture too. */ shared?: (sha: string) => boolean;
};

export class Here {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #tryouts: Tryouts;
  readonly #file: string | null;
  readonly #shared: (sha: string) => boolean;
  #folder: string | null;
  /** What the picture shows, and what was there the last time. */
  #print = '';
  #seen = '';
  #job: Promise<void> | null = null;
  #old: string[] = [];
  #stopped = false;
  #drawing = false;
  /** Whether a picture takes a build, which is too much to do whenever a file is saved. */
  readonly slow: boolean;
  /** Whether something changed since the last picture. */
  stale = false;
  root: string | null = null;
  branch: string | null = null;
  /** Files that are not committed, and commits that are not on GitHub. */
  files = 0;
  ahead = 0;
  /** When somebody last changed something here. */
  time = 0;
  idea: Idea | null = null;
  head: string | null = null;
  read = false;
  problem: string | null = null;

  constructor(parts: Place) {
    this.slow = parts.slow ?? false;
    this.#project = parts.project;
    this.#repo = parts.repo;
    this.#tryouts = parts.tryouts;
    this.#folder = parts.folder ?? null;
    this.#file = parts.file ?? null;
    this.#shared = parts.shared ?? (() => false);
    this.root = parts.root ?? null;
  }

  /** What people call it: the branch, or the folder when it is on none. */
  get name(): string {
    return this.branch ?? basename(this.root ?? '');
  }
  /** Whether there is anything here that the newest version on GitHub does not have. */
  get full(): boolean {
    return this.stale || this.idea !== null || this.problem !== null;
  }

  /** Whether a picture is on its way. Looking for changes alone is over in a moment. */
  get busy(): boolean {
    return this.#drawing;
  }

  /** Remembers where the project is on this computer. */
  async place(text: string): Promise<void> {
    const path = text
      .trim()
      .replace(/^(["'])(.*)\1$/, '$2')
      .replace(/^~(?=$|[\\/])/, homedir());
    if (!isAbsolute(path)) throw new Refusal('Enter the full path of the folder, such as C:\\projects\\my-app.');
    const found = await cloneAt(path);
    if (!found) throw new Refusal('There’s no Git repo in this folder.');
    if (!this.#mine(found.repos)) throw new Refusal(`This folder isn’t a copy of ${this.#project.repo}.`);
    this.root = found.root;
    this.#print = this.#seen = '';
    this.idea = null;
    this.stale = false;
    this.read = false;
    if (this.#file) await writeFile(this.#file, found.root);
  }
  #mine(repos: string[]): boolean {
    return repos.some(r => r.toLowerCase() === this.#project.repo.toLowerCase());
  }
  async #find(): Promise<string | null> {
    const kept = this.#file && (await readFile(this.#file, 'utf8').catch(() => null));
    for (const folder of [this.#folder, kept, process.cwd()]) {
      const found = folder ? await cloneAt(folder) : null;
      if (found && this.#mine(found.repos)) return found.root;
    }
    return null;
  }

  /** Looks whether something changed. With `draw` it also takes a picture of it. Asking while that happens
   * changes nothing. */
  look(draw = true, again = false): Promise<void> {
    if (this.#job) return this.#job;
    this.#sure = new Promise(done => {
      this.#tell = done;
    });
    return (this.#job = this.#look(draw, again)
      .catch((e: unknown) => {
        this.problem = e instanceof Refusal ? e.message : 'The folder couldn’t be read. Check that it still exists.';
        this.#print = this.#seen = '';
        this.stale = false;
      })
      .finally(() => {
        this.read = true;
        this.#drawing = false;
        this.#job = null;
        this.#tell();
      }));
  }
  /** Waits until it is known whether something changed, but not for the picture of it. */
  sure(): Promise<void> {
    return this.#sure;
  }
  #sure: Promise<void> = Promise.resolve();
  #tell = () => {};
  async stop(): Promise<void> {
    this.#stopped = true;
    await this.#job;
  }
  /** The folder is gone, and so are its pictures. */
  async leave(): Promise<void> {
    await this.stop();
    for (const sha of [...this.#old, ...(this.idea ? [this.idea.shown] : [])]) await this.#forget(sha);
  }
  async #forget(sha: string): Promise<void> {
    if (!this.#shared(sha)) await this.#tryouts.forget(sha);
  }

  async #look(draw: boolean, again: boolean): Promise<void> {
    this.root ??= await this.#find();
    if (!this.root) return;
    const head = this.#project.commits.at(-1)!.sha;
    let now = await this.#state(this.root);
    const print = `${head} ${now.print}`;
    if (!again && ((!this.stale && this.#print === print) || (!draw && this.#seen === print))) return;
    this.#drawing = draw;
    if (draw) this.#tell();
    // What is the same as the last time was quiet since then.
    for (let tries = 0; tries < 20 && !this.#stopped && this.#seen !== `${head} ${now.print}`; tries++) {
      await new Promise(done => setTimeout(done, QUIET));
      const next = await this.#state(this.root),
        quiet = next.print === now.print;
      now = next;
      if (quiet) break;
    }
    this.branch = now.branch;
    this.files = now.files.length;
    if (now.time) this.time = now.time;
    if (now.clash.length) throw new Refusal(`There’s a merge conflict in ${some(now.clash)}. Fix it first.`);
    if (now.files.length > MOST)
      throw new Refusal(`${now.files.length} files aren’t committed. Add folders such as node_modules to .gitignore.`);
    const tip = await this.#snapshot(this.root, now, head);
    this.head = head;
    this.problem = null;
    this.#seen = `${head} ${now.print}`;
    if (!tip) {
      this.idea = null;
      this.stale = false;
      this.#print = `${head} ${now.print}`;
      return;
    }
    const { stdout } = await this.#repo.git('log', '-1', '--format=%cI', now.tip);
    if (!now.time) this.time = Date.parse(stdout.trim());
    this.stale = true;
    if (!draw || this.#stopped) return;
    const idea = await this.#tryouts.here({
      tip,
      head,
      date: stdout.trim(),
      branch: now.branch ?? now.tip.slice(0, 7),
      title: 'Uncommitted changes',
      commits: this.ahead
    });
    // The page may still show the picture of a moment ago.
    if (this.idea && this.idea.shown !== idea.shown) this.#old.push(this.idea.shown);
    this.idea = idea;
    this.stale = false;
    this.#print = `${head} ${now.print}`;
    while (this.#old.length > 1) {
      const sha = this.#old.shift()!;
      if (sha !== idea.shown) await this.#forget(sha);
    }
  }

  async #state(root: string): Promise<State> {
    const [tip, branch, status] = await Promise.all([
      git(root, 'rev-parse', '--verify', 'HEAD').catch(() => {
        throw new Refusal('This folder has no commits yet.');
      }),
      git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD').catch(() => ''),
      git(root, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all', '--no-renames')
    ]);
    const clash: string[] = [],
      paths: string[] = [];
    for (const line of status.split('\0').filter(Boolean)) {
      const path = line.slice(3);
      if (/^(DD|AU|UD|UA|DU|AA|UU)/.test(line)) clash.push(path);
      // A folder in this list is another repo inside of this one.
      else if (!path.endsWith('/') && !path.includes('\n') && !SECRET.test(path)) paths.push(path);
    }
    const seen = await Promise.all(
      paths.slice(0, MOST + 1).map(async path => {
        const at = await lstat(join(root, path)).catch(() => null);
        return { path, at };
      })
    );
    const files = seen
      .filter(({ at }) => !at || (at.isFile() && at.size <= LARGE))
      .map(({ path, at }) => ({ path, there: at !== null }));
    return {
      tip: tip.trim(),
      branch: branch.trim() || null,
      files,
      clash,
      time: Math.max(0, ...seen.map(({ at }) => at?.mtimeMs ?? 0)),
      print: [tip.trim(), status, ...seen.map(({ at }) => (at ? `${at.mtimeMs} ${at.size}` : '-'))].join('\n')
    };
  }

  /** Puts what is in the folder into the copy of Lookback, as a commit that only exists there. Nothing when GitHub
   * has all of it. */
  async #snapshot(root: string, { tip, files }: State, head: string): Promise<string | null> {
    const known = () =>
      this.#repo.git('cat-file', '-e', `${tip}^{commit}`).then(
        () => true,
        () => false
      );
    if (!(await known())) await this.#repo.take(root);
    this.ahead = Number((await this.#repo.git('rev-list', '--count', `${head}..${tip}`)).stdout);
    const there = files.filter(f => f.there).map(f => f.path),
      ids = await this.#repo.store(root, there);
    const entries: Entry[] = [
      // What goes makes room for what comes: a file may have become a folder with the same name.
      ...files.filter(f => !f.there).map(({ path }) => ({ path, mode: null })),
      ...there.map((path, i) => ({ path, mode: '100644', id: ids[i]! }))
    ];
    const tree = entries.length ? await this.#repo.put(tip, entries) : await this.#repo.tree(tip);
    const same = tree === (await this.#repo.tree(tip));
    if (same) return this.ahead ? tip : null;
    const { stdout } = await this.#repo.git('log', '-1', '--format=%cI', tip);
    return this.#repo.commit(
      tree,
      [tip],
      'Uncommitted changes',
      { name: 'Lookback', email: 'lookback@localhost' },
      stdout.trim()
    );
  }
}
