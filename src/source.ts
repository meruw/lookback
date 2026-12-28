// Decides, commit by commit, where a version can be seen: ready in the repository, already
// published somewhere, or only after a build.
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { appPrint, findApp, isSource, type App } from './apps.ts';
import type { Builder } from './build.ts';
import { alive, type Project } from './github.ts';
import { hint, isTemplate, type Hint } from './hint.ts';
import { TYPES, type Repo, type Served } from './repo.ts';
import { get, HANDS_OFF } from './web.ts';

export type Place = {
  /** Where it comes from: files as they are, a build made here, or a copy that is published. */
  kind: 'files' | 'built' | 'published';
  at: (page: string) => string;
  stop?: () => Promise<void>;
};
const bare = (page: string) => page.replace(/^\//, '');
/** Files that decide which addresses exist. */
const ROUTES = ['/.nojekyll', '/_config.yml', '/_redirects', '/.htaccess', '/vercel.json', '/netlify.toml'];
type Way = { how: 'ready' } | { how: 'app'; app: App } | { how: 'none'; why: string };

export class Source {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #builder: Builder;
  readonly #mayBuild: boolean;
  readonly #folder: string | undefined;
  readonly #ways = new Map<string, Promise<Way>>();
  /** Set once the local server is listening. */
  local: (sha: string, page?: string) => string = () => {
    throw new Error('The local server isn’t ready.');
  };
  readonly pages: string[];

  constructor(project: Project, repo: Repo, pages: string[], builder: Builder, mayBuild = false, folder?: string) {
    this.#project = project;
    this.#repo = repo;
    this.pages = pages;
    this.#builder = builder;
    this.#mayBuild = mayBuild;
    this.#folder = folder;
  }

  #way(sha: string): Promise<Way> {
    let way = this.#ways.get(sha);
    if (!way) {
      way = this.#decide(sha);
      this.#ways.set(sha, way);
    }
    return way;
  }
  async #decide(sha: string): Promise<Way> {
    const { folder, base } = this.#project,
      app = await findApp(this.#repo, sha, this.#folder);
    if (this.#folder === undefined) {
      for (const path of ['', ...this.pages]) {
        const page = await this.#repo.read(sha, folder, base, '/' + bare(path));
        if (page?.type.startsWith('text/html')) {
          const html = page.body.toString('utf8');
          if (isTemplate(html))
            return {
              how: 'none',
              why: 'Jekyll sites aren’t supported yet.'
            };
          if (isSource(html)) break;
          return { how: 'ready' };
        }
      }
    }
    return app ? { how: 'app', app } : { how: 'none', why: 'This version has no web page.' };
  }

  /** Why the whole project has nothing to show, and what would help. */
  why(): Promise<Hint | null> {
    return hint(this.#project, this.#repo);
  }

  /** Whether its files are shown as they are, without a build. */
  async ready(sha: string): Promise<boolean> {
    return (await this.#way(sha)).how === 'ready';
  }
  /** The file that a page begins with, and the folder for files that go to visitors as they are. Nothing when
   * the app puts its pages together from code. */
  async page(sha: string, page: string): Promise<{ html: string; open: string } | null> {
    const way = await this.#way(sha),
      { folder, base } = this.#project,
      files = await this.#repo.files(sha);
    if (way.how === 'ready') {
      const html = await this.#repo.where(sha, folder, base, `/${bare(page)}`);
      return html?.endsWith('.html') ? { html, open: folder } : null;
    }
    if (way.how !== 'app' || way.app.kind === 'next') return null;
    const at = (name: string) => (way.app.folder ? `${way.app.folder}/${name}` : name),
      html = [at('index.html'), at('public/index.html')].find(p => files.has(p));
    return html ? { html, open: at('public') } : null;
  }

  /** Whether a commit can only be seen once somebody published it, and nobody did yet. */
  async waits(sha: string): Promise<boolean> {
    return (
      !this.#mayBuild &&
      this.#project.links.size > 0 &&
      (await this.#way(sha)).how === 'app' &&
      !this.#builder.has(sha) &&
      !this.#project.links.has(sha)
    );
  }

  /** Whether all of these addresses give the same in two commits, as far as the files of the project tell. A page
   * that asks for nothing else looks the same in both. */
  async same(a: string, b: string, paths: string[]): Promise<boolean> {
    if (!(await this.ready(a)) || !(await this.ready(b))) return false;
    const { folder, base } = this.#project,
      [was, is] = await Promise.all([this.#repo.files(a), this.#repo.files(b)]);
    for (const path of new Set([...paths, ...ROUTES])) {
      const [x, y] = await Promise.all([a, b].map(sha => this.#repo.where(sha, folder, base, path)));
      if (x !== y || (x && was.get(x) !== is.get(y!))) return false;
    }
    return true;
  }

  /** The same value for two commits means they look the same. Empty when there is nothing to see. */
  async print(sha: string): Promise<string> {
    const way = await this.#way(sha),
      files = await this.#repo.files(sha);
    return way.how === 'ready'
      ? 'ready\n' + (await this.#repo.fingerprint(sha, this.#project.folder))
      : way.how === 'app'
        ? 'app\n' + appPrint(files, way.app)
        : '';
  }

  /** A published copy of this version, or of a twin: a later commit that left the app as it was. */
  async #published(sha: string, twins: string[]): Promise<string | null> {
    for (const s of [sha, ...twins]) {
      const link = this.#project.links.get(s);
      if (link && (await alive(link))) return link;
    }
    return null;
  }

  async place(sha: string, worker: number, twins: string[] = []): Promise<Place> {
    const way = await this.#way(sha);
    if (way.how === 'ready') return { kind: 'files', at: page => this.local(sha, page) };
    if (way.how === 'none') throw new Error(way.why);
    if (this.#builder.has(sha)) return { kind: 'built', at: page => this.local(sha, page) };
    const link = await this.#published(sha, twins);
    if (link) return { kind: 'published', at: page => new URL(`./${bare(page)}`, link).href };
    if (!this.#mayBuild)
      throw new Error('This version needs a build. Start Lookback with --build if you trust the project’s code.');
    const running = await this.#builder.build(sha, way.app, worker);
    return running
      ? { kind: 'built', at: page => new URL(`./${bare(page)}`, running.url).href, stop: running.stop }
      : { kind: 'built', at: page => this.local(sha, page) };
  }

  /** Forgets a commit that was only tried. */
  async drop(sha: string): Promise<void> {
    this.#ways.delete(sha);
    this.#sent.delete(sha);
    await this.#builder.drop(sha);
  }

  /** Where a person can open this version later, if anywhere. */
  async open(sha: string, page: string, twins: string[] = []): Promise<string | null> {
    const way = await this.#way(sha);
    if (way.how === 'ready' || this.#builder.has(sha)) return this.local(sha, page);
    const link = way.how === 'app' ? await this.#published(sha, twins) : null;
    return link && new URL(`./${bare(page)}`, link).href;
  }

  /** Whether a page that is not among the files may still be there for visitors: GitHub makes some out
   * of Markdown, and one address may be shared by the websites of several projects. */
  async elsewhere(sha: string, urlPath: string): Promise<boolean> {
    const { url, folder, base } = this.#project;
    if (await this.#redirects(sha)) return true;
    if ((await this.#way(sha)).how === 'ready') {
      const files = await this.#repo.files(sha),
        at = (name: string) => files.has(folder ? `${folder}/${name}` : name),
        bare = decode(urlPath.startsWith(base) ? urlPath.slice(base.length) : urlPath).replace(
          /^\/+|\/+$|\.html$/g,
          ''
        );
      if (
        !at('.nojekyll') &&
        (at('_config.yml') ||
          [`${bare}.md`, `${bare}/index.md`, `${bare}/README.md`].some(n => at(n.replace(/^\//, ''))))
      )
        return true;
    }
    // Nobody asks for an address that may do something when it is opened. It is taken as if it were there.
    if (HANDS_OFF.test(urlPath)) return true;
    if (url === null || !/^https?:/.test(url)) return false;
    // A path may be written so that it leads to another website. That one is not ours to ask.
    const real = new URL(url),
      at = new URL(url);
    at.pathname = urlPath.replace(/^\/[/.\\]*/, '/');
    at.search = at.hash = '';
    return at.origin === real.origin && there(at.href);
  }

  /** Whether the host of the app sends people from some addresses to others. Then nobody here can tell
   * which ones exist. */
  readonly #sent = new Map<string, Promise<boolean>>();
  #redirects(sha: string): Promise<boolean> {
    let answer = this.#sent.get(sha);
    if (!answer)
      this.#sent.set(
        sha,
        (answer = this.#repo.files(sha).then(async files => {
          for (const path of files.keys()) {
            if (path.includes('node_modules/')) continue;
            if (/(^|\/)_redirects$/.test(path)) return true;
            if (
              /(^|\/)(vercel\.json|netlify\.toml|firebase\.json|staticwebapp\.config\.json|\.htaccess|next\.config\.\w+)$/.test(
                path
              ) &&
              /redirect|rewrite|"routes"|cleanUrls/i.test(await this.#repo.text(sha, path).catch(() => ''))
            )
              return true;
          }
          return false;
        }))
      );
    return answer;
  }

  async read(sha: string, urlPath: string, asPage = true): Promise<Served | null> {
    if ((await this.#way(sha)).how === 'ready')
      return this.#repo.read(sha, this.#project.folder, this.#project.base, urlPath);
    return this.#builder.has(sha) ? readSite(this.#builder.site(sha), this.#project.base, urlPath, asPage) : null;
  }
}

const decode = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
const asked = new Map<string, Promise<boolean>>();
/** Whether the published website has this page today. */
function there(url: string): Promise<boolean> {
  let answer = asked.get(url);
  if (!answer)
    asked.set(
      url,
      (answer = get(url, { patience: 6_000, most: 5_000_000 }).then(
        r => r.status < 400,
        () => true
      ))
    );
  return answer;
}

/** Files of a finished build. Visits to unknown addresses get the main page, as single-page apps expect; requests for data do not. */
export async function readSite(root: string, base: string, urlPath: string, asPage = true): Promise<Served | null> {
  let path: string;
  try {
    path = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (path.includes('\0')) return null;
  const short = base !== '/' && (path + '/').startsWith(base) ? '/' + path.slice(base.length) : path;
  // A build may expect to live under a folder that GitHub did not tell us about.
  const guesses = [short, path.replace(/^\/[^/]+(?=\/)/, '')].flatMap(p => [
    p,
    p.replace(/\/?$/, '/index.html'),
    p + '.html'
  ]);
  // "/docs/v1.2" and "/u/john.doe" are pages too: only known endings are files.
  if (asPage && !(extname(path).toLowerCase() in TYPES)) guesses.push('/index.html');
  for (const guess of guesses) {
    const file = normalize(join(root, guess));
    if (!file.startsWith(normalize(root) + sep)) continue;
    const body = await readFile(file).catch(() => null);
    if (body) return { body, type: TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' };
  }
  return null;
}
