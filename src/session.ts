// One project that is open: its history, its pictures and the local address where people see it.
// The command opens one. The start page can have several.
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { raise } from './alerts.ts';
import { Answers } from './answers.ts';
import { Atlas } from './atlas.ts';
import { Builder } from './build.ts';
import { Editor } from './edit.ts';
import { Guard } from './guard.ts';
import { steps } from './steps.ts';
import { Camera } from './capture.ts';
import { claimed } from './card.ts';
import { Ledger, week } from './digest.ts';
import { GitHubDesk, GitHubHub, readProject, readPull, readPulls, type Project } from './github.ts';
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
import { Tryouts } from './tryouts.ts';
import { Turn } from './turn.ts';
import { Watcher } from './watch.ts';
import { Wishes } from './wishes.ts';

export type Settings = {
  build?: boolean; restore?: boolean; phone?: boolean; dark?: boolean; watch?: boolean; alert?: boolean;
  pages?: string[]; /** Other languages to see it in. */ languages?: string[]; app?: string; env?: string; language?: string; answers?: string; max?: number; jobs?: number;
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
  readonly watcher: Watcher | null; readonly #tryouts: Tryouts; readonly #atlas: Atlas; readonly #lookout: Lookout; readonly #guard: Guard; readonly promises: Promises; readonly #ledger: Ledger; readonly #builder: Builder; readonly #source: Source; readonly #studio: () => Promise<Camera>; readonly #say: (text: string) => void;
  /** Ends when every picture is taken. */
  readonly filled: Promise<Timeline>;
  #closed = false;

  private constructor(name: string, settings: Settings, say: (text: string) => void, parts: { project: Project; album: Album; camera: Camera; host: Host; answers: Answers | null; watcher: Watcher | null; tryouts: Tryouts; atlas: Atlas; lookout: Lookout; guard: Guard; promises: Promises; ledger: Ledger; builder: Builder; source: Source; studio: () => Promise<Camera> }) {
    this.name = name; this.settings = settings; this.#say = say;
    this.project = parts.project; this.album = parts.album; this.camera = parts.camera; this.host = parts.host; this.answers = parts.answers; this.watcher = parts.watcher; this.#tryouts = parts.tryouts; this.#atlas = parts.atlas; this.#lookout = parts.lookout; this.#guard = parts.guard; this.promises = parts.promises; this.#ledger = parts.ledger; this.#builder = parts.builder; this.#source = parts.source; this.#studio = parts.studio;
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
      const tag = `${settings.app ?? ''}${builder.tag && ` ${builder.tag}`}${settings.language ? ` in ${settings.language}` : ''}${answers ? ` with ${answers.print}` : ''}`, album = new Album(join(cache, 'shots'), viewsOf(pages, settings.phone, settings), tag);
      if (settings.restore && !project.writable) say('You cannot add to this repository, so changing it is off.');
      const turn = new Turn(), hub = new GitHubHub(name, project.branch, repo), restorer = settings.restore && project.writable ? new Restorer(project, repo, hub, turn) : null;
      /** Another camera for later, with the same settings as the first one. */
      const studio = async () => { const c = await Camera.open(settings.language); c.answers = answers; return c; };
      const watcher = settings.watch ? new Watcher(project, repo, source, album, studio, () => hub.head(), turn) : null;
      const promises = new Promises({ project, repo, album, desk: new GitHubDesk(name) }), ledger = new Ledger({ project, album, file: join(cache, 'visit.json'), promises: () => promises.list(), pulls: () => readPulls(name) });
      const tryouts = new Tryouts({ vows: sha => promises.foresee(sha), project, repo, source, album, studio, turn, pulls: () => readPulls(name), tidy: () => builder.tidy() }), wishes = new Wishes(project, album, studio, new GitHubDesk(name), join(cache, 'wishes'));
      const lookout = new Lookout({ project, album, studio, desk: new GitHubDesk(name), file: join(cache, 'address.txt') });
      const address = async () => await lookout.address() ?? claimed(album.timeline.views.map((_, i) => album.trail(i).findLast(s => !s.dark)?.page?.card));
      const guard = new Guard({ project, repo, source, album, desk: new GitHubDesk(name), pulls: () => readPulls(name), address }), snap = async (view: number) => { const c = await studio(); try { return await banner(album, c, view); } finally { await c.close(); } };
      const news = new News({ project, repo, album, studio, desk: new GitHubDesk(name) });
      const atlas = new Atlas({ project, repo, source, studio, turn, dir: join(cache, 'map'), phone: settings.phone, tag, tidy: () => builder.tidy() });
      const at = async (port: number, tries: number): Promise<Host> => serve(project, source, album, { port, restorer, studio, watcher, tryouts, wishes, atlas, news, lookout, promises, ledger, editor: new Editor({ project, repo, source, album }), address, banner: snap, steps: () => steps({ project, source, album }), guard, saved: new Saved({ project, repo, album, desk: new GitHubDesk(name) }), wall: { draw: async () => { const c = await studio(); try { return await portrait(album, c); } finally { await c.close(); } }, hang: async () => { const c = await studio(); try { return await hang(project, album, c, new GitHubDesk(name)); } finally { await c.close(); } }, markdown: markdown(project), warning: warning(project, answers !== null) }, home, post: idea => report({ project, album, idea, studio, desk: new GitHubDesk(name), pull: idea.pull! }) }).catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'EADDRINUSE' && tries && settings.port === undefined) return at(port + 1, tries - 1);
        throw e;
      });
      return new Session(name, settings, say, { project, album, camera, host: await at(settings.port ?? (home === null ? FIRST : home + 1), 30), answers, watcher, tryouts, atlas, lookout, guard, promises, ledger, builder, source, studio });
    } catch (e) { await camera.close(); throw e; }
  }

  async #fill(): Promise<Timeline> {
    const jobs = this.settings.jobs ?? (this.settings.build ? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3))) : 4);
    return this.album.fill(this.project, this.#source, this.camera, jobs).finally(() => this.#builder.tidy());
  }

  /** Says on GitHub what was lost since the last time. */
  async alert(picture?: (v: Version, view: number) => string | null): Promise<void> {
    const { opened, closed } = await raise(this.project, this.album, new GitHubDesk(this.name), join(cacheOf(this.name), 'alerts.json'), picture, await this.promises.list().catch(() => []));
    for (const issue of opened) this.#say(`Something was lost: https://github.com/${this.name}/issues/${issue}`);
    for (const issue of closed) this.#say(`It is back, so this was closed: https://github.com/${this.name}/issues/${issue}`);
  }

  /** Says on a pull request how the app would look with it. Answers with the address of the comment, or
   * with the words alone where GitHub does not let anybody write. */
  async pull(number: number): Promise<{ url: string | null; text: string; /** Whether something that must stay would be lost, and GitHub does not show it. */ torn?: boolean }> {
    const pull = await readPull(this.name, number), nothing = 'Nothing you can see changes with this pull request.';
    if (!pull.open) return { url: null, text: 'This pull request is closed, so there is nothing to show.' };
    if (pull.into !== this.project.branch) return { url: null, text: `This pull request goes into ${pull.into}. Lookback follows ${this.project.branch}, so it has nothing to compare it with.` };
    // On GitHub, the code of a stranger runs on a machine of its own, without any rights. Here it would not.
    if (!pull.own && !process.env.GITHUB_ACTIONS) return { url: null, text: 'This pull request comes from somebody else\'s copy of the project. Lookback does not run their code on your computer.' };
    // Where the sign is a rule, a pull request without one could never be merged. So there is one in any case,
    // also when nobody said yet what must stay, or when they took it back.
    const desk = new GitHubDesk(this.name), sign = (state: 'success' | 'failure', text: string, url: string | null = null) => desk.judge(pull.tip, state, text, url).then(() => true, () => false);
    // Nobody can blame this pull request for that, and it may be the one that puts it right.
    if (!this.album.timeline.versions.length) { await sign('success', 'The app cannot be shown today, so there is nothing to compare'); return { url: null, text: `The app cannot be shown today, so there is nothing to compare with. ${this.album.timeline.failed[0]?.why ?? ''}`.trim() }; }
    const idea = await this.#tryouts.one(pull), text = letter(this.project, this.album, idea)?.text;
    if (unbuilt(idea)) { await sign('failure', 'With this, the app has to be built first, and building is off'); return { url: null, text: 'This app has to be built first. With --build Lookback does that. It runs the code of the project, so use it only if you trust it.' }; }
    const said = text ? words(text) : nothing, kept = sentence(idea);
    let url: string | null = null, note = '', wrong: unknown = null;
    try { url = await report({ project: this.project, album: this.album, idea, studio: this.#studio, desk, pull: number }); }
    catch (e) { if (e instanceof Refusal) note = '\n\nGitHub did not let Lookback write this on the pull request.'; else wrong = e; }
    // A sign next to the pull request, which can also keep it from being merged.
    const shown = await sign(kept.state, kept.text, url), promised = !shown && await this.promises.count().catch(() => 0) > 0;
    if (wrong) throw wrong;
    if (promised) note += '\n\nGitHub did not let Lookback put a sign on the pull request. A workflow needs the permission "statuses: write" for that.';
    return { url, text: `${said}${note}`, torn: promised && kept.state === 'failure' };
  }

  /** Writes the letter of this week on GitHub, when there is something to tell. */
  week(least = 0): Promise<{ url: string | null; text: string }> { return week({ project: this.project, album: this.album, ledger: this.#ledger, studio: this.#studio, desk: new GitHubDesk(this.name), least }); }

  /** Keeps the picture of the README up to date. Answers whether it was another one. */
  hang(): Promise<boolean> { return hang(this.project, this.album, this.camera, new GitHubDesk(this.name)); }

  /** Starts to look for new versions, once the known ones have their pictures. */
  watch(): void {
    if (this.#closed || !this.watcher || !this.album.timeline.versions.length) return;
    this.watcher.start(20, async versions => {
      for (const v of versions) this.#say(`New: ${v.title}${v.looks.flatMap((l, i) => repeats(this.album.timeline.views, v.looks, i) ? [] : l?.changes ?? []).filter(c => c.loud).map(c => `\n  ${c.type === 'gone' ? 'Gone: ' : ''}${c.text}`).join('')}`);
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
    // Whoever still takes pictures needs the local address, so they have to hear it first.
    const walk = this.#atlas.stop(), tries = this.#tryouts.stop(), look = this.#lookout.stop(), watch = this.#guard.stop();
    this.watcher?.stop(); this.host.close(); this.album.stop();
    await Promise.all([this.#builder.stop(), this.rest()]);
    // The next one may use the same folders.
    await Promise.all([this.filled.catch(() => {}), tries, walk, look, watch]);
  }
}

/** Waits for all of them, and leaves no browser behind when one fails. */
async function together<A, B>([a, b, camera]: [Promise<A>, Promise<B>, Promise<Camera>]): Promise<[A, B, Camera]> {
  try { return await Promise.all([a, b, camera]); }
  catch (e) { void camera.then(c => c.close(), () => {}); throw e; }
}
