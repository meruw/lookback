// Serves the files of any commit straight from the git database: no checkouts, no builds.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, extname } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
/** Lets git use the session of the GitHub CLI, so private repositories need no setup of their own. */
const SESSION = ['-c', 'credential.https://github.com.helper=', '-c', 'credential.https://github.com.helper=!gh auth git-credential'], silent = { ...process.env, GIT_TERMINAL_PROMPT: '0' };

export type Served = { body: Buffer; type: string };

export const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8'
};

export class Repo {
  readonly dir: string;
  #trees = new Map<string, Promise<Map<string, string>>>();
  #blobs = new Map<string, Promise<Buffer>>();

  constructor(dir: string) { this.dir = dir; }

  static async open(source: string, dir: string): Promise<Repo> {
    const repo = new Repo(dir);
    if (existsSync(dir)) await repo.fetch();
    else {
      await mkdir(dirname(dir), { recursive: true });
      await run('git', [...SESSION, 'clone', '--quiet', '--bare', '--', source, dir], { timeout: 300_000, env: silent });
    }
    return repo;
  }

  /** Brings this local copy up to date. It never sends anything. */
  fetch() { return run('git', [...SESSION, '-C', this.dir, 'fetch', '--quiet', '--force', 'origin', '+refs/heads/*:refs/heads/*'], { timeout: 120_000, env: silent }); }
  /** Sends one commit, and what it needs, to the end of a branch. Without force: when the branch has
   * moved on, the other side refuses. */
  push(sha: string, branch: string) { return run('git', [...SESSION, '-C', this.dir, 'push', '--quiet', '--no-follow-tags', '--recurse-submodules=no', 'origin', `${sha}:refs/heads/${branch}`], { timeout: 300_000, env: silent }); }
  git(...args: string[]) { return run('git', ['-C', this.dir, ...args], { timeout: 120_000 }); }
  gitIn(dir: string, ...args: string[]) { return run('git', ['-C', dir, ...args], { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 }); }

  /** Path to blob id, for every file of a commit. */
  files(sha: string): Promise<Map<string, string>> {
    let tree = this.#trees.get(sha);
    if (!tree) {
      tree = run('git', ['-C', this.dir, 'ls-tree', '-r', '-z', sha], { maxBuffer: 64 * 1024 * 1024 }).then(({ stdout }) =>
        new Map(stdout.split('\0').filter(Boolean).map(line => {
          const tab = line.indexOf('\t');
          return [line.slice(tab + 1), line.slice(0, tab).split(' ')[2]!] as const;
        })));
      this.#trees.set(sha, tree);
    }
    return tree;
  }

  /** Same value for two commits means the website's files are identical. */
  async fingerprint(sha: string, folder: string): Promise<string> {
    const prefix = folder ? folder + '/' : '';
    return [...await this.files(sha)].filter(([path]) => path.startsWith(prefix)).map(([path, blob]) => path + blob).join('\n');
  }

  async read(sha: string, folder: string, base: string, urlPath: string): Promise<Served | null> {
    let path: string;
    try { path = decodeURIComponent(urlPath); } catch { return null; }
    if (base !== '/' && (path + '/').startsWith(base)) path = '/' + path.slice(base.length);
    path = path.replace(/^\/+/, '');
    const files = await this.files(sha), root = folder ? folder + '/' : '';
    const hit = [path, path.replace(/\/?$/, '/index.html').replace(/^\//, ''), path + '.html'].map(p => root + p).find(p => files.has(p));
    if (!hit) return null;
    return { body: await this.#blob(files.get(hit)!), type: TYPES[extname(hit).toLowerCase()] ?? 'application/octet-stream' };
  }

  async text(sha: string, path: string): Promise<string> {
    const id = (await this.files(sha)).get(path);
    if (!id) throw new Error(`${path} is not in this version.`);
    return (await this.#blob(id)).toString('utf8');
  }

  #blob(id: string): Promise<Buffer> {
    let body = this.#blobs.get(id);
    if (!body) {
      body = run('git', ['-C', this.dir, 'cat-file', 'blob', id], { encoding: 'buffer', maxBuffer: 128 * 1024 * 1024 }).then(r => r.stdout);
      this.#blobs.set(id, body);
    }
    return body;
  }
}
