// Decides, commit by commit, where a version can be seen: ready in the repository, already
// published somewhere, or only after a build.
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { appPrint, findApp, isSource, type App } from './apps.ts';
import type { Builder } from './build.ts';
import { alive, type Project } from './github.ts';
import { TYPES, type Repo, type Served } from './repo.ts';

export type Place = { at: (page: string) => string; stop?: () => Promise<void> };
const bare = (page: string) => page.replace(/^\//, '');
type Way = { how: 'ready' } | { how: 'app'; app: App } | { how: 'none' };

export class Source {
  readonly #project: Project; readonly #repo: Repo; readonly #builder: Builder; readonly #mayBuild: boolean; readonly #folder: string | undefined;
  readonly #ways = new Map<string, Promise<Way>>();
  /** Set once the local server is listening. */
  local: (sha: string, page?: string) => string = () => { throw new Error('The local server is not ready.'); };
  readonly pages: string[];

  constructor(project: Project, repo: Repo, pages: string[], builder: Builder, mayBuild = false, folder?: string) {
    this.#project = project; this.#repo = repo; this.pages = pages; this.#builder = builder; this.#mayBuild = mayBuild; this.#folder = folder;
  }

  #way(sha: string): Promise<Way> {
    let way = this.#ways.get(sha);
    if (!way) { way = this.#decide(sha); this.#ways.set(sha, way); }
    return way;
  }
  async #decide(sha: string): Promise<Way> {
    const { folder, base } = this.#project, app = await findApp(this.#repo, sha, this.#folder);
    if (this.#folder === undefined) {
      for (const path of ['', ...this.pages]) {
        const page = await this.#repo.read(sha, folder, base, '/' + bare(path));
        if (page?.type.startsWith('text/html')) { if (isSource(page.body.toString('utf8'))) break; return { how: 'ready' }; }
      }
    }
    return app ? { how: 'app', app } : { how: 'none' };
  }

  /** The same value for two commits means they look the same. Empty when there is nothing to see. */
  async print(sha: string): Promise<string> {
    const way = await this.#way(sha), files = await this.#repo.files(sha);
    return way.how === 'ready' ? 'ready\n' + await this.#repo.fingerprint(sha, this.#project.folder) : way.how === 'app' ? 'app\n' + appPrint(files, way.app) : '';
  }

  /** A published copy of this version, or of a twin: a later commit that left the app as it was. */
  async #published(sha: string, twins: string[]): Promise<string | null> {
    for (const s of [sha, ...twins]) {
      const link = this.#project.links.get(s);
      if (link && await alive(link)) return link;
    }
    return null;
  }

  async place(sha: string, worker: number, twins: string[] = []): Promise<Place> {
    const way = await this.#way(sha);
    if (way.how === 'ready') return { at: page => this.local(sha, page) };
    if (way.how === 'none') throw new Error('There is no web page in this version.');
    if (this.#builder.has(sha)) return { at: page => this.local(sha, page) };
    const link = await this.#published(sha, twins);
    if (link) return { at: page => new URL(bare(page), link).href };
    if (!this.#mayBuild) throw new Error('This version has to be built first. Start Lookback with --build if you trust this repository.');
    const running = await this.#builder.build(sha, way.app, worker);
    return running ? { at: page => new URL(bare(page), running.url).href, stop: running.stop } : { at: page => this.local(sha, page) };
  }

  /** Where a person can open this version later, if anywhere. */
  async open(sha: string, page: string, twins: string[] = []): Promise<string | null> {
    const way = await this.#way(sha);
    if (way.how === 'ready' || this.#builder.has(sha)) return this.local(sha, page);
    const link = way.how === 'app' ? await this.#published(sha, twins) : null;
    return link && new URL(bare(page), link).href;
  }

  async read(sha: string, urlPath: string, asPage = true): Promise<Served | null> {
    if ((await this.#way(sha)).how === 'ready') return this.#repo.read(sha, this.#project.folder, this.#project.base, urlPath);
    return this.#builder.has(sha) ? readSite(this.#builder.site(sha), this.#project.base, urlPath, asPage) : null;
  }
}

/** Files of a finished build. Visits to unknown addresses get the main page, as single-page apps expect; requests for data do not. */
export async function readSite(root: string, base: string, urlPath: string, asPage = true): Promise<Served | null> {
  let path: string;
  try { path = decodeURIComponent(urlPath); } catch { return null; }
  if (path.includes('\0')) return null;
  const short = base !== '/' && (path + '/').startsWith(base) ? '/' + path.slice(base.length) : path;
  // A build may expect to live under a folder that GitHub did not tell us about.
  const guesses = [short, path.replace(/^\/[^/]+(?=\/)/, '')].flatMap(p => [p, p.replace(/\/?$/, '/index.html'), p + '.html']);
  if (asPage && !extname(path)) guesses.push('/index.html');
  for (const guess of guesses) {
    const file = normalize(join(root, guess));
    if (!file.startsWith(normalize(root) + sep)) continue;
    const body = await readFile(file).catch(() => null);
    if (body) return { body, type: TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' };
  }
  return null;
}
