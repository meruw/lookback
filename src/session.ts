// One project that is open: its history, its pictures and the local address where people see it.
// The command opens one. The start page can have several.
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { raise } from './alerts.ts';
import { Answers } from './answers.ts';
import { Builder } from './build.ts';
import { Camera } from './capture.ts';
import { GitHubDesk, GitHubHub, readProject, readPulls, type Project } from './github.ts';
import { Repo } from './repo.ts';
import { Restorer } from './restore.ts';
import { serve, type Host } from './server.ts';
import { Source } from './source.ts';
import { Album, viewsOf, type Timeline, type Version } from './timeline.ts';
import { explain } from './trouble.ts';
import { Tryouts } from './tryouts.ts';
import { Turn } from './turn.ts';
import { Watcher } from './watch.ts';
import { Wishes } from './wishes.ts';

export type Settings = {
  build?: boolean; restore?: boolean; phone?: boolean; watch?: boolean; alert?: boolean;
  pages?: string[]; app?: string; env?: string; language?: string; answers?: string; max?: number; jobs?: number;
  /** Port of the local app. Without one it is the first that is free. */
  port?: number;
};

export const CACHE = process.env.LOOKBACK_CACHE || join(tmpdir(), 'lookback');
export const cacheOf = (name: string) => join(CACHE, name.replace('/', '__').toLowerCase());
/** Where what the server of an app said is kept, unless the person chose a place. */
export const bookOf = (name: string, chosen?: string) => chosen ? resolve(chosen) : join(cacheOf(name), 'answers.json');
const FIRST = 4173;

export class Session {
  readonly name: string; readonly settings: Settings; readonly project: Project; readonly album: Album; readonly camera: Camera; readonly host: Host; readonly answers: Answers | null;
  readonly watcher: Watcher | null; readonly #tryouts: Tryouts; readonly #builder: Builder; readonly #source: Source; readonly #say: (text: string) => void;
  /** Ends when every picture is taken. */
  readonly filled: Promise<Timeline>;
  #closed = false;

  private constructor(name: string, settings: Settings, say: (text: string) => void, parts: { project: Project; album: Album; camera: Camera; host: Host; answers: Answers | null; watcher: Watcher | null; tryouts: Tryouts; builder: Builder; source: Source }) {
    this.name = name; this.settings = settings; this.#say = say;
    this.project = parts.project; this.album = parts.album; this.camera = parts.camera; this.host = parts.host; this.answers = parts.answers; this.watcher = parts.watcher; this.#tryouts = parts.tryouts; this.#builder = parts.builder; this.#source = parts.source;
    this.filled = this.#fill();
  }

  /** Reads the project and starts its local app. The pictures come afterwards, see `filled`. */
  static async open(name: string, settings: Settings, say: (text: string) => void = () => {}, home: number | null = null): Promise<Session> {
    const cache = cacheOf(name), answers = await Answers.read(bookOf(name, settings.answers)), pages = settings.pages?.length ? settings.pages : [answers?.last ?? '/'];
    const [project, repo, camera] = await together([readProject(name, settings.max ?? 100), Repo.open(`https://github.com/${name}.git`, join(cache, 'repo.git')), Camera.open(settings.language)]);
    try {
      camera.answers = answers;
      const builder = new Builder(repo, cache, settings.env && resolve(settings.env)), folder = settings.app?.replace(/^[./\\]+|[/\\]+$/g, '').replaceAll('\\', '/');
      const source = new Source(project, repo, viewsOf(pages).map(v => v.page), builder, settings.build, folder);
      const album = new Album(join(cache, 'shots'), viewsOf(pages, settings.phone), `${settings.app ?? ''}${builder.tag && ` ${builder.tag}`}${settings.language ? ` in ${settings.language}` : ''}${answers ? ` with ${answers.print}` : ''}`);
      if (settings.restore && !project.writable) say('You cannot add to this repository, so changing it is off.');
      const turn = new Turn(), hub = new GitHubHub(name, project.branch, repo), restorer = settings.restore && project.writable ? new Restorer(project, repo, hub, turn) : null;
      /** Another camera for later, with the same settings as the first one. */
      const studio = async () => { const c = await Camera.open(settings.language); c.answers = answers; return c; };
      const watcher = settings.watch ? new Watcher(project, repo, source, album, studio, () => hub.head(), turn) : null;
      const tryouts = new Tryouts({ project, repo, source, album, studio, turn, pulls: () => readPulls(name), tidy: () => builder.tidy() }), wishes = new Wishes(project, album, studio, new GitHubDesk(name), join(cache, 'wishes'));
      const at = async (port: number, tries: number): Promise<Host> => serve(project, source, album, { port, restorer, studio, watcher, tryouts, wishes, home }).catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'EADDRINUSE' && tries && settings.port === undefined) return at(port + 1, tries - 1);
        throw e;
      });
      return new Session(name, settings, say, { project, album, camera, host: await at(settings.port ?? (home === null ? FIRST : home + 1), 30), answers, watcher, tryouts, builder, source });
    } catch (e) { await camera.close(); throw e; }
  }

  async #fill(): Promise<Timeline> {
    const jobs = this.settings.jobs ?? (this.settings.build ? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3))) : 4);
    return this.album.fill(this.project, this.#source, this.camera, jobs).finally(() => this.#builder.tidy());
  }

  /** Says on GitHub what was lost since the last time. */
  async alert(picture?: (v: Version, view: number) => string | null): Promise<void> {
    const { opened, closed } = await raise(this.project, this.album, new GitHubDesk(this.name), join(cacheOf(this.name), 'alerts.json'), picture);
    for (const issue of opened) this.#say(`Something was lost: https://github.com/${this.name}/issues/${issue}`);
    for (const issue of closed) this.#say(`It is back, so this was closed: https://github.com/${this.name}/issues/${issue}`);
  }

  /** Starts to look for new versions, once the known ones have their pictures. */
  watch(): void {
    if (this.#closed || !this.watcher || !this.album.timeline.versions.length) return;
    this.watcher.start(20, async versions => {
      for (const v of versions) this.#say(`New: ${v.title}${v.looks.flatMap(l => l?.changes ?? []).filter(c => c.loud).map(c => `\n  ${c.type === 'gone' ? 'Gone: ' : ''}${c.text}`).join('')}`);
      if (this.settings.alert) await this.alert().catch((e: unknown) => { this.#say(explain(e, this.name)); });
    });
  }

  /** Keeps a picture of how the app looks now, for the start page. */
  async cover(): Promise<void> {
    const at = this.album.timeline.views.findIndex(v => v.screen === 'computer'), v = this.album.timeline.versions.findLast(v => v.looks[at]?.picture);
    if (!v) return;
    await mkdir(cacheOf(this.name), { recursive: true });
    await writeFile(join(cacheOf(this.name), 'cover.png'), await this.album.picture(v.sha, at));
  }

  /** Puts the first camera away. What comes later takes another one. */
  rest(): Promise<void> { return this.camera.close().catch(() => {}); }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.watcher?.stop(); this.host.close(); this.album.stop();
    await Promise.all([this.#builder.stop(), this.rest()]);
    // The next one may use the same folders.
    await Promise.all([this.filled.catch(() => {}), this.#tryouts.stop()]);
  }
}

/** Waits for all of them, and leaves no browser behind when one fails. */
async function together<A, B>([a, b, camera]: [Promise<A>, Promise<B>, Promise<Camera>]): Promise<[A, B, Camera]> {
  try { return await Promise.all([a, b, camera]); }
  catch (e) { void camera.then(c => c.close(), () => {}); throw e; }
}
