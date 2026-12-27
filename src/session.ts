// One project that is open: its history, its pictures and the local address where people see it.
// The command opens one. The start page can have several.
import { availableParallelism, homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { raise } from './alerts.ts';
import { Answers } from './answers.ts';
import { Atlas } from './atlas.ts';
import { Builder } from './build.ts';
import { Door } from './door.ts';
import { Editor } from './edit.ts';
import { Guard } from './guard.ts';
import { steps } from './steps.ts';
import { Camera } from './capture.ts';
import { claimed } from './card.ts';
import { Ledger, week } from './digest.ts';
import { GitHubDesk, GitHubHub, isMine, readProject, readPull, readPulls, renewLinks, type Project } from './github.ts';
import { News } from './news.ts';
import { Lookout } from './online.ts';
import { banner, hang, markdown, portrait, warning } from './portrait.ts';
import { Promises, sentence } from './promises.ts';
import { letter, report, unbuilt, words } from './pull.ts';
import { Repo } from './repo.ts';
import { Refusal, Restorer } from './restore.ts';
import { Saved } from './saved.ts';
import { serve, type Host } from './server.ts';
import { Source } from './source.ts';
import { Album, repeats, viewsOf, type Timeline, type Version } from './timeline.ts';
import { explain } from './trouble.ts';
import { Tryouts, type Idea } from './tryouts.ts';
import { Turn } from './turn.ts';
import { Watcher } from './watch.ts';
import { Wishes } from './wishes.ts';

export type Settings = {
  build?: boolean;
  restore?: boolean;
  phone?: boolean;
  dark?: boolean;
  watch?: boolean;
  alert?: boolean;
  pages?: string[];
  /** Other languages to see it in. */ languages?: string[];
  /** Another branch than the main one. */ branch?: string;
  app?: string;
  env?: string;
  language?: string;
  answers?: string;
  max?: number;
  jobs?: number;
  /** Port of the local app. Without one it is the first that is free. */
  port?: number;
};

/** On Windows and macOS every person has a temporary folder of their own. On other systems all share one, and there
 * anybody could read what is in it, or put something there first. */
const ownFolder = () =>
  /^(win32|darwin)$/.test(process.platform) ? tmpdir() : process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
export const CACHE = process.env.LOOKBACK_CACHE || join(ownFolder(), 'lookback');
/** Makes the folder for copies and pictures, which nobody else may open. */
export async function ownCache(): Promise<string> {
  await mkdir(CACHE, { recursive: true, mode: 0o700 });
  if (process.getuid && (await stat(CACHE)).uid !== process.getuid())
    throw new Refusal(
      `The folder ${CACHE} belongs to somebody else, so Lookback does not use it. Set LOOKBACK_CACHE to another one.`
    );
  return CACHE;
}
export const cacheOf = (name: string) => join(CACHE, name.replace('/', '__').toLowerCase());
/** Where what the server of an app said is kept, unless the person chose a place. */
export const bookOf = (name: string, chosen?: string) =>
  chosen ? resolve(chosen) : join(cacheOf(name), 'answers.json');
const FIRST = 4173;

export class Session {
  readonly name: string;
  readonly settings: Settings;
  readonly project: Project;
  readonly album: Album;
  readonly camera: Camera;
  readonly answers: Answers | null;
  readonly promises: Promises;
  readonly watcher: Watcher | null;
  readonly #cache: string;
  readonly #repo: Repo;
  readonly #hub: GitHubHub;
  readonly #desk: GitHubDesk;
  readonly #turn = new Turn();
  readonly #builder: Builder;
  readonly #source: Source;
  readonly #tag: string;
  readonly #tryouts: Tryouts;
  readonly #atlas: Atlas;
  readonly #lookout: Lookout;
  readonly #guard: Guard;
  readonly #ledger: Ledger;
  readonly #say: (text: string) => void;
  #host!: Host;
  #filled!: Promise<Timeline>;
  #closed = false;

  /** Reads the project and starts its local app. The pictures come afterwards, see `filled`. */
  static async open(
    name: string,
    settings: Settings,
    say: (text: string) => void = () => {},
    home: Host | null = null
  ): Promise<Session> {
    const door = await Door.of(await ownCache());
    const answers = await Answers.read(bookOf(name, settings.answers));
    const [project, repo, camera] = await together([
      readProject(name, settings.max ?? 100, settings.branch),
      Repo.open(`https://github.com/${name}.git`, join(cacheOf(name), 'repo.git')),
      Camera.open(settings.language)
    ]);
    camera.answers = answers;
    if (settings.restore && !project.writable) say('You cannot add to this repository, so changing it is off.');
    try {
      const session = new Session(name, settings, say, { project, repo, camera, answers });
      await session.#listen(settings.port ?? (home === null ? FIRST : home.port + 1), door, home);
      // The pictures need the local app, because that is where old versions are.
      session.#filled = session.#fill();
      return session;
    } catch (e) {
      await camera.close();
      throw e;
    }
  }

  private constructor(
    name: string,
    settings: Settings,
    say: (text: string) => void,
    { project, repo, camera, answers }: { project: Project; repo: Repo; camera: Camera; answers: Answers | null }
  ) {
    this.name = name;
    this.settings = settings;
    this.#say = say;
    this.project = project;
    this.camera = camera;
    this.answers = answers;
    this.#repo = repo;
    this.#cache = cacheOf(name);
    this.#hub = new GitHubHub(name, project.branch, repo);
    this.#desk = new GitHubDesk(name);

    const pages = pagesOf(settings.pages?.length ? settings.pages : [answers?.last ?? '/'], project.base);
    const folder = settings.app?.replace(/^[./\\]+|[/\\]+$/g, '').replaceAll('\\', '/');
    this.#builder = new Builder(repo, this.#cache, settings.env && resolve(settings.env), folder);
    const followed = viewsOf(pages, settings.phone, settings);
    this.#source = new Source(
      project,
      repo,
      viewsOf(pages).map(v => v.page),
      this.#builder,
      settings.build,
      folder
    );
    this.#tag = [
      settings.app ?? '',
      this.#builder.tag && ` ${this.#builder.tag}`,
      settings.language ? ` in ${settings.language}` : '',
      answers ? ` with ${answers.print}` : '',
      project.folder || project.base !== '/' ? ` from ${project.folder} at ${project.base}` : ''
    ].join('');
    this.album = new Album(join(this.#cache, 'shots'), followed, this.#tag);

    // What several rooms need. Each takes what it knows by name.
    const [album, source, desk, turn] = [this.album, this.#source, this.#desk, this.#turn];
    const studio = this.#studio;
    const pulls = () => readPulls(name);
    const tidy = () => this.#builder.tidy();
    this.promises = new Promises({ project, repo, album, desk });
    this.#ledger = new Ledger({
      ...{ project, album, pulls },
      file: join(this.#cache, 'visit.json'),
      promises: () => this.promises.list()
    });
    this.#tryouts = new Tryouts({
      ...{ project, repo, source, album, studio, turn, pulls, tidy },
      vows: sha => this.promises.foresee(sha)
    });
    this.#lookout = new Lookout({ project, album, studio, desk, file: join(this.#cache, 'address.txt') });
    this.#guard = new Guard({ project, repo, source, album, desk, pulls, address: () => this.#address() });
    this.#atlas = new Atlas({
      ...{ project, repo, source, studio, turn, tidy },
      dir: join(this.#cache, 'map'),
      phone: settings.phone,
      tag: this.#tag
    });
    this.watcher = settings.watch
      ? new Watcher(
          project,
          repo,
          source,
          album,
          studio,
          () => this.#hub.head(),
          turn,
          () => renewLinks(project)
        )
      : null;
  }

  get host(): Host {
    return this.#host;
  }
  /** Ends when every picture is taken. */
  get filled(): Promise<Timeline> {
    return this.#filled;
  }
  /** Another camera for later, with the same settings as the first one. */
  readonly #studio = async (): Promise<Camera> => {
    const camera = await Camera.open(this.settings.language);
    camera.answers = this.answers;
    return camera;
  };
  /** Takes another camera for one thing, and puts it away. */
  async #with<T>(job: (camera: Camera) => Promise<T>): Promise<T> {
    const camera = await this.#studio();
    try {
      return await job(camera);
    } finally {
      await camera.close();
    }
  }
  /** Where visitors find the app: what GitHub or a person says, or what the app says about itself. */
  async #address(): Promise<string | null> {
    const { timeline } = this.album;
    return (
      (await this.#lookout.address()) ??
      claimed(timeline.views.map((_, i) => this.album.trail(i).findLast(s => !s.dark)?.page?.card))
    );
  }

  /** Starts the local app on the first port that is free, unless a person chose one. */
  async #listen(port: number, door: Door, home: Host | null): Promise<void> {
    const { project, album, answers, settings, promises, watcher } = this;
    const [repo, source, desk, studio] = [this.#repo, this.#source, this.#desk, this.#studio];
    const restorer = settings.restore && project.writable ? new Restorer(project, repo, this.#hub, this.#turn) : null;
    const rooms = {
      ...{ restorer, studio, watcher, promises, door, home: home?.address ?? null },
      tryouts: this.#tryouts,
      atlas: this.#atlas,
      lookout: this.#lookout,
      ledger: this.#ledger,
      guard: this.#guard,
      wishes: new Wishes(project, album, studio, desk, join(this.#cache, 'wishes')),
      news: new News({ project, repo, album, studio, desk }),
      saved: new Saved({ project, repo, album, desk }),
      editor: new Editor({ project, repo, source, album }),
      address: () => this.#address(),
      banner: (view: number) => this.#with(c => banner(album, c, view)),
      steps: () => steps({ project, source, album }),
      wall: {
        draw: () => this.#with(c => portrait(album, c)),
        hang: () => this.#with(c => hang(album, c, desk)),
        markdown: markdown(project),
        warning: warning(project, answers !== null)
      },
      post: (idea: Idea) => report({ project, album, idea, studio, desk, pull: idea.pull! })
    };
    for (let tries = 30; ; tries--)
      try {
        this.#host = await serve(project, source, album, { ...rooms, port });
        return;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || !tries || settings.port !== undefined) throw e;
        port++;
      }
  }

  async #fill(): Promise<Timeline> {
    const jobs =
      this.settings.jobs ??
      (this.settings.build ? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3))) : 4);
    return this.album.fill(this.project, this.#source, this.camera, jobs).finally(() => this.#builder.tidy());
  }

  /** Whether this person may add to the project. */
  get mine(): boolean {
    return isMine(this.project);
  }
  #allowed(): void {
    if (!this.mine) throw new Refusal(`You cannot add to ${this.name}, so Lookback writes nothing there.`);
  }

  /** Says on GitHub what was lost since the last time. */
  async alert(picture?: (v: Version, view: number) => string | null): Promise<void> {
    this.#allowed();
    const { opened, closed } = await raise(
      this.project,
      this.album,
      this.#desk,
      join(this.#cache, 'alerts.json'),
      picture,
      await this.promises.list().catch(() => [])
    );
    for (const issue of opened) this.#say(`Something was lost: https://github.com/${this.name}/issues/${issue}`);
    for (const issue of closed)
      this.#say(`It is back, so this was closed: https://github.com/${this.name}/issues/${issue}`);
  }

  /** Says on a pull request how the app would look with it. Answers with the address of the comment, or
   * with the words alone where GitHub does not let anybody write. */
  async pull(number: number): Promise<{
    url: string | null;
    text: string;
    /** Whether something that must stay would be lost, and GitHub does not show it. */ torn?: boolean;
  }> {
    const pull = await readPull(this.name, number),
      nothing = 'Nothing you can see changes with this pull request.';
    if (!pull.open) return { url: null, text: 'This pull request is closed, so there is nothing to show.' };
    if (pull.into !== this.project.branch)
      return {
        url: null,
        text: `This pull request goes into ${pull.into}. Lookback follows ${this.project.branch}, so it has nothing to compare it with.`
      };
    // On GitHub, the code of a stranger runs on a machine of its own, without any rights. Here it would not.
    // The kinds of runs that have rights are not for that either.
    if (!pull.own && process.env.GITHUB_EVENT_NAME !== 'pull_request')
      return {
        url: null,
        text: "This pull request comes from somebody else's copy of the project. Lookback does not run their code on your computer."
      };
    // Where the sign is a rule, a pull request without one could never be merged. So there is one in any case,
    // also when nobody said yet what must stay, or when they took it back.
    const desk = this.#desk,
      sign = (state: 'success' | 'failure', text: string, url: string | null = null) =>
        this.mine
          ? desk.judge(pull.tip, state, text, url).then(
              () => true,
              () => false
            )
          : Promise.resolve(false);
    // Nobody can blame this pull request for that, and it may be the one that puts it right.
    if (!this.album.timeline.versions.length) {
      await sign('success', 'The app cannot be shown today, so there is nothing to compare');
      return {
        url: null,
        text: `The app cannot be shown today, so there is nothing to compare with. ${this.album.timeline.failed[0]?.why ?? ''}`.trim()
      };
    }
    const idea = await this.#tryouts.one(pull),
      text = letter(this.project, this.album, idea)?.text;
    if (unbuilt(idea)) {
      await sign('failure', 'With this, the app has to be built first, and building is off');
      return {
        url: null,
        text: 'This app has to be built first. With --build Lookback does that. It runs the code of the project, so use it only if you trust it.'
      };
    }
    const said = text ? words(text) : nothing;
    if (!this.mine)
      return { url: null, text: `${said}\n\nYou cannot add to ${this.name}, so nothing was written on GitHub.` };
    // Green would say that everything is fine, and nobody knows that.
    const kept = this.promises.missed
      ? { state: 'failure' as const, text: 'What must stay could not be read from GitHub. Run this again' }
      : sentence(idea);
    let url: string | null = null,
      note = '',
      failed: { e: unknown } | null = null;
    try {
      url = await report({ project: this.project, album: this.album, idea, studio: this.#studio, desk, pull: number });
    } catch (e) {
      if (e instanceof Refusal) note = '\n\nGitHub did not let Lookback write this on the pull request.';
      else failed = { e };
    }
    // A sign next to the pull request, which can also keep it from being merged.
    const shown = await sign(kept.state, kept.text, url),
      promised = !shown && (await this.promises.count().catch(() => 0)) > 0;
    if (failed) throw failed.e;
    if (promised)
      note +=
        '\n\nGitHub did not let Lookback put a sign on the pull request. A workflow needs the permission "statuses: write" for that.';
    return { url, text: `${said}${note}`, torn: promised && kept.state === 'failure' };
  }

  /** Writes the letter of this week on GitHub, when there is something to tell. */
  async week(least = 0): Promise<{ url: string | null; text: string }> {
    this.#allowed();
    return week({
      project: this.project,
      album: this.album,
      ledger: this.#ledger,
      studio: this.#studio,
      desk: this.#desk,
      least
    });
  }

  /** Keeps the picture of the README up to date. Answers whether it was another one. */
  async hang(): Promise<boolean> {
    this.#allowed();
    return hang(this.album, this.camera, this.#desk);
  }

  /** Starts to look for new versions, once the known ones have their pictures. */
  watch(): void {
    if (this.#closed || !this.watcher || !this.album.timeline.versions.length) return;
    this.watcher.start(20, async versions => {
      for (const v of versions)
        this.#say(
          `New: ${v.title}${v.looks
            .flatMap((l, i) => (repeats(this.album.timeline.views, v.looks, i) ? [] : (l?.changes ?? [])))
            .filter(c => c.loud)
            .map(c => `\n  ${c.type === 'gone' ? 'Gone: ' : ''}${c.text}`)
            .join('')}`
        );
      if (this.settings.alert)
        await this.alert().catch((e: unknown) => {
          this.#say(explain(e, this.name));
        });
    });
  }

  /** Keeps a picture of how the app looks now, for the start page. */
  async cover(): Promise<void> {
    const at = this.album.timeline.views.findIndex(v => v.screen === 'computer'),
      v = this.album.timeline.versions.findLast(v => v.looks[at]?.picture);
    if (!v) return;
    await mkdir(this.#cache, { recursive: true });
    await writeFile(join(this.#cache, 'cover.png'), await this.album.picture(v.sha, at));
  }

  /** Puts the first camera away. What comes later takes another one. */
  rest(): Promise<void> {
    return this.camera.close().catch(() => {});
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    // Whoever still takes pictures needs the local address, so they have to hear it first.
    const walk = this.#atlas.stop(),
      tries = this.#tryouts.stop(),
      look = this.#lookout.stop(),
      watch = this.#guard.stop();
    this.watcher?.stop();
    this.host.close();
    this.album.stop();
    await Promise.all([this.#builder.stop(), this.rest()]);
    // The next one may use the same folders.
    await Promise.all([this.filled.catch(() => {}), tries, walk, look, watch]);
  }
}

/** Where a website lives below a folder, people paste its addresses with that folder. */
const pagesOf = (pages: string[], base: string): string[] =>
  pages.map(p =>
    base !== '/' && `${p.split(' > ')[0]!.replace(/^\/?/, '/')}/`.startsWith(base)
      ? `/${p.replace(/^\/?/, '/').slice(base.length)}`
      : p
  );

/** Waits for all of them, and leaves no browser behind when one fails. */
async function together<A, B>([a, b, camera]: [Promise<A>, Promise<B>, Promise<Camera>]): Promise<[A, B, Camera]> {
  try {
    return await Promise.all([a, b, camera]);
  } catch (e) {
    void camera.then(
      c => c.close(),
      () => {}
    );
    throw e;
  }
}
