// Serves the files of any commit straight from the git database: no checkouts, no builds.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { session } from './signin.ts';
import { Refusal } from './turn.ts';

const run = promisify(execFile);
const silent = { ...process.env, GIT_TERMINAL_PROMPT: '0' };

/** What Git says of a copy that is no longer whole. */
const BROKEN =
  /not a git repository|bad object|corrupt|unable to read|missing (blob|tree|commit|object)|cannot lock ref|index file|loose object|did not send all necessary objects|unresolved deltas/i;

/** Files that have no names in them that anything else could use. */
const NO_CODE =
  /\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|eot|mp[34]|m4a|wav|ogg|mov|webm|pdf|zip|gz|wasm|map|lock|lockb|docx|xlsx|pptx)$|(^|\/)(package-lock|npm-shrinkwrap)\.json$|(^|\/)pnpm-lock\.yaml$|\.min\.\w+$/i;
export const NAME = /[A-Za-z_$][\w$-]{2,}/g;

export type Served = { body: Buffer; type: string };
/** What Git keeps under a name. Only a `file` has content of its own: a link and a project inside of the project do not. */
export type Blob = { mode: string; id: string; file: boolean };
/** A file to put into a commit: with this content, or as Git has it already. Without a mode it goes. */
export type Entry =
  { path: string; data: Buffer } | { path: string; mode: string; id: string } | { path: string; mode: null };

export const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mov': 'video/quicktime',
  '.docx': 'application/octet-stream',
  '.xlsx': 'application/octet-stream',
  '.pptx': 'application/octet-stream',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8'
};

export class Repo {
  readonly dir: string;
  #trees = new Map<string, Promise<Map<string, string>>>();
  #blobs = new Map<string, Promise<Buffer>>();

  constructor(dir: string) {
    this.dir = dir;
  }

  static async open(source: string, dir: string): Promise<Repo> {
    const repo = new Repo(dir);
    if (existsSync(dir)) {
      try {
        await repo.fetch();
        return repo;
      } catch (e) {
        // The system clears its temporary folder now and then, and may leave half of it. Anything else, such as no
        // connection, would keep a new copy from being made too.
        if (!BROKEN.test((e as { stderr?: string }).stderr ?? '')) throw e;
        await rm(dir, { recursive: true, force: true, maxRetries: 5 });
      }
    }
    await mkdir(dirname(dir), { recursive: true });
    // Under another name until it is complete, so that a copy that was cut off is never taken for a whole one.
    const part = `${dir}.${process.pid}.part`;
    await rm(part, { recursive: true, force: true });
    try {
      await run('git', [...session(), 'clone', '--quiet', '--bare', '--', source, part], {
        timeout: 30 * 60_000,
        env: silent
      });
      await rename(part, dir);
    } finally {
      await rm(part, { recursive: true, force: true });
    }
    return repo;
  }

  /** Brings this local copy up to date. It never sends anything. */
  fetch(...more: string[]): Promise<unknown> {
    const flags = more.filter(m => m.startsWith('--')),
      job = () =>
        run(
          'git',
          [
            ...session(),
            '-C',
            this.dir,
            'fetch',
            '--quiet',
            '--force',
            '--prune',
            ...flags.filter(f => f !== '--prune'),
            'origin',
            '+refs/heads/*:refs/heads/*',
            ...more.filter(m => !flags.includes(m))
          ],
          { timeout: 120_000, env: silent }
        );
    // Two at the same moment would be in each other's way.
    return (this.#fetching = this.#fetching.then(job, job));
  }
  #fetching: Promise<unknown> = Promise.resolve();
  /** Brings in the last commit of a folder on this computer, when GitHub does not have it. The folder is only read. */
  take(folder: string): Promise<unknown> {
    const job = () =>
      run('git', ['-C', this.dir, 'fetch', '--quiet', '--no-tags', '--force', folder, '+HEAD:refs/lookback/here'], {
        timeout: 120_000,
        env: silent
      });
    return (this.#fetching = this.#fetching.then(job, job));
  }
  /** Keeps files of a folder in this copy, as they are, and answers with their names. */
  async store(folder: string, paths: string[]): Promise<string[]> {
    if (!paths.length) return [];
    const job = run('git', ['-C', this.dir, 'hash-object', '-w', '--no-filters', '--stdin-paths'], {
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024
    });
    job.child.stdin!.on('error', () => {});
    job.child.stdin!.end(paths.map(p => `${join(folder, p).replaceAll('\\', '/')}\n`).join(''));
    return (await job).stdout.trim().split('\n');
  }
  /** Sends one commit, and what it needs, to the end of a branch. Without force: when the branch has
   * moved on, the other side refuses. */
  push(sha: string, branch: string) {
    return run(
      'git',
      [
        ...session(),
        '-C',
        this.dir,
        'push',
        '--quiet',
        '--no-follow-tags',
        '--recurse-submodules=no',
        'origin',
        `${sha}:refs/heads/${branch}`
      ],
      { timeout: 300_000, env: silent }
    );
  }
  git(...args: string[]) {
    return run('git', ['-C', this.dir, ...args], { timeout: 120_000, maxBuffer: 256 * 1024 * 1024 });
  }
  /** Stores a commit in this copy only. With the same `date` it always gets the same name. */
  async commit(
    tree: string,
    parents: string[],
    message: string,
    { name, email }: { name: string; email: string },
    date?: string
  ): Promise<string> {
    const when = date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {};
    const { stdout } = await run(
      'git',
      [
        '-C',
        this.dir,
        '-c',
        'commit.gpgsign=false',
        'commit-tree',
        tree,
        ...parents.flatMap(p => ['-p', p]),
        '-m',
        message
      ],
      {
        timeout: 120_000,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: name,
          GIT_AUTHOR_EMAIL: email,
          GIT_COMMITTER_NAME: name,
          GIT_COMMITTER_EMAIL: email,
          ...when
        }
      }
    );
    return stdout.trim();
  }
  async tree(of: string) {
    return (await this.git('rev-parse', '--verify', `${of}^{tree}`)).stdout.trim();
  }
  /** The files of `head` together with what `other` changed. No file is touched. When both changed
   * the same places, it answers with the names of those files. */
  async merge(head: string, other: string): Promise<{ tree: string } | { clash: string[] }> {
    const { clean, out } = await this.git(
      'merge-tree',
      '--write-tree',
      '-z',
      '--name-only',
      '--no-messages',
      head,
      other
    ).then(
      r => ({ clean: true, out: r.stdout }),
      (e: { code?: number; stdout?: string; stderr?: string }) => {
        if (e.code === 129 || /usage:/i.test(e.stderr ?? '')) throw new Refusal('This needs Git 2.38 or newer.');
        if (e.code !== 1 || !e.stdout) throw e;
        return { clean: false, out: e.stdout };
      }
    );
    const [tree, ...files] = out.split('\0').filter(Boolean) as [string, ...string[]];
    return clean ? { tree } : { clash: files };
  }
  async changed(from: string, to: string): Promise<string[]> {
    return (await this.git('diff', '--name-only', '-z', '--no-renames', from, to)).stdout.split('\0').filter(Boolean);
  }
  /** Every file that is another one in `to`, as it was and as it is. */
  async moves(from: string, to: string): Promise<{ path: string; was: Blob | null; now: Blob | null }[]> {
    const { stdout } = await this.git('diff', '--raw', '-z', '--no-renames', '--no-abbrev', from, to),
      parts = stdout.split('\0').filter(Boolean),
      blob = (mode: string, id: string) => (/^0+$/.test(mode) ? null : { mode, id, file: mode.startsWith('100') });
    return Array.from({ length: parts.length / 2 }, (_, i) => {
      const [a, b, x, y] = parts[2 * i]!.slice(1).split(' ') as [string, string, string, string];
      return { path: parts[2 * i + 1]!, was: blob(a, x), now: blob(b, y) };
    });
  }
  /** The lines that differ between two texts: where in the first one and how many, and the same in the second one. */
  async hunks(was: string, now: string): Promise<[number, number, number, number][]> {
    const { stdout } = await this.git(
      'diff',
      '-U0',
      '--histogram',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      was,
      now
    );
    return [...stdout.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(([, x, n = '1', y, m = '1']) => {
      // Where there is no line, Git names the one before.
      const at = (line: string, many: string) => Number(line) - (many === '0' ? 0 : 1);
      return [at(x!, n), Number(n), at(y!, m), Number(m)];
    });
  }
  /** Every name in the code of a commit, such as "openCart" or "buy-button". */
  names(sha: string): Promise<Set<string>> {
    let all = this.#names.get(sha);
    if (!all) this.#names.set(sha, (all = this.#readNames(sha)));
    return all;
  }
  readonly #names = new Map<string, Promise<Set<string>>>();
  async #readNames(sha: string): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const [path, id] of await this.files(sha))
      if (!NO_CODE.test(path) && !path.includes('node_modules/')) ids.add(id);
    const names = new Set<string>();
    if (!ids.size) return names;
    const job = run('git', ['-C', this.dir, 'cat-file', '--batch', '--buffer'], {
      encoding: 'latin1',
      timeout: 120_000,
      maxBuffer: 256 * 1024 * 1024
    });
    job.child.stdin!.on('error', () => {});
    job.child.stdin!.end([...ids].map(id => `${id}\n`).join(''));
    for (const [name] of (await job).stdout.matchAll(NAME)) names.add(name);
    return names;
  }
  gitIn(dir: string, ...args: string[]) {
    return run('git', ['-C', dir, ...args], { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  }

  /** Path to blob id, for every file of a commit. */
  files(sha: string): Promise<Map<string, string>> {
    let tree = this.#trees.get(sha);
    if (!tree) {
      tree = run('git', ['-C', this.dir, 'ls-tree', '-r', '-z', sha], { maxBuffer: 64 * 1024 * 1024 }).then(
        ({ stdout }) =>
          new Map(
            stdout
              .split('\0')
              .filter(Boolean)
              .map(line => {
                const tab = line.indexOf('\t');
                return [line.slice(tab + 1), line.slice(0, tab).split(' ')[2]!] as const;
              })
          )
      );
      this.#trees.set(sha, tree);
    }
    return tree;
  }

  /** Same value for two commits means the website's files are identical. */
  async fingerprint(sha: string, folder: string): Promise<string> {
    const prefix = folder ? folder + '/' : '';
    return [...(await this.files(sha))]
      .filter(([path]) => path.startsWith(prefix))
      .map(([path, blob]) => path + blob)
      .join('\n');
  }

  /** The file behind an address, when there is one. */
  async where(sha: string, folder: string, base: string, urlPath: string): Promise<string | null> {
    let path: string;
    try {
      path = decodeURIComponent(urlPath);
    } catch {
      return null;
    }
    if (base !== '/' && (path + '/').startsWith(base)) path = '/' + path.slice(base.length);
    path = path.replace(/^\/+/, '');
    const files = await this.files(sha),
      root = folder ? folder + '/' : '';
    const hit = [path, path.replace(/\/?$/, '/index.html').replace(/^\//, ''), path + '.html']
      .map(p => root + p)
      .find(p => files.has(p));
    return hit ?? null;
  }
  async read(sha: string, folder: string, base: string, urlPath: string): Promise<Served | null> {
    const hit = await this.where(sha, folder, base, urlPath);
    if (hit === null) return null;
    return { body: await this.bytes(sha, hit), type: TYPES[extname(hit).toLowerCase()] ?? 'application/octet-stream' };
  }

  async bytes(sha: string, path: string): Promise<Buffer> {
    const id = (await this.files(sha)).get(path);
    if (!id) throw new Error(`${path} doesn’t exist in this version.`);
    return this.blob(id);
  }
  async text(sha: string, path: string): Promise<string> {
    return (await this.bytes(sha, path)).toString('utf8');
  }

  /** Files of a commit that have this word in them, in capitals or not. */
  async grep(sha: string, word: string, folder = ''): Promise<string[]> {
    const { stdout } = await this.git(
      'grep',
      '-I',
      '-l',
      '-z',
      '-i',
      '-F',
      '-e',
      word,
      sha,
      ...(folder ? ['--', folder] : [])
    ).catch((e: { code?: number }) => {
      if (e.code === 1) return { stdout: '' };
      throw e;
    });
    return stdout
      .split('\0')
      .filter(Boolean)
      .map(f => f.slice(sha.length + 1));
  }

  /** The files of a commit with other ones in some places. Nobody sees them until there is a commit with them. */
  async compose(sha: string, files: { path: string; data: Buffer }[]): Promise<string> {
    for (const { path } of files)
      // Large files may live somewhere else, and only a note about them is in the project.
      if (
        /: filter: lfs$/m.test(
          await this.git('check-attr', '--source', sha, 'filter', '--', path).then(
            r => r.stdout,
            () => ''
          )
        )
      )
        throw new Refusal(
          'This repo stores images with Git LFS, which isn’t supported. You can request the change instead.'
        );
    return this.put(sha, files);
  }
  /** The same for any kind of file, also for those that come or go. */
  async put(sha: string, files: Entry[]): Promise<string> {
    const index = join(this.dir, `lookback-${randomBytes(6).toString('hex')}`),
      git = (args: string[], input?: Buffer | string) => {
        const job = run('git', ['-C', this.dir, ...args], {
          timeout: 120_000,
          env: { ...process.env, GIT_INDEX_FILE: index }
        });
        if (input !== undefined) {
          job.child.stdin!.on('error', () => {});
          job.child.stdin!.end(input);
        }
        return job.then(r => r.stdout.trim());
      };
    try {
      await git(['read-tree', sha]);
      const lines: string[] = [];
      for (const file of files) {
        if ('mode' in file) {
          lines.push(
            file.mode === null ? `0 ${'0'.repeat(sha.length)}\t${file.path}` : `${file.mode} ${file.id}\t${file.path}`
          );
          continue;
        }
        const [mode = '100644'] = (await git(['ls-tree', sha, '--', file.path])).split(' ').filter(Boolean);
        // A link to another file, or a project inside of the project, is not a file of its own.
        if (!mode.startsWith('100')) throw new Error(`${file.path} is no file.`);
        lines.push(`${mode} ${await git(['hash-object', '-w', '--stdin'], file.data)}\t${file.path}`);
      }
      await git(['update-index', '-z', '--add', '--index-info'], lines.map(l => `${l}\0`).join(''));
      return await git(['write-tree']);
    } finally {
      await rm(index, { force: true });
    }
  }

  blob(id: string): Promise<Buffer> {
    let body = this.#blobs.get(id);
    if (!body) {
      body = run('git', ['-C', this.dir, 'cat-file', 'blob', id], {
        encoding: 'buffer',
        maxBuffer: 128 * 1024 * 1024
      }).then(r => r.stdout);
      this.#blobs.set(id, body);
    }
    return body;
  }
}
