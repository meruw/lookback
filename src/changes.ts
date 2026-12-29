// What people can change from the local page: every request that writes something, here or on GitHub. Each one
// is checked, does one thing, and says in plain words when it could not.
import type { Camera } from './capture.ts';
import type { Box } from './diff.ts';
import { TITLES, type Duties, type Job as Duty } from './duties.ts';
import type { Editor, Plan } from './edit.ts';
import type { Project } from './github.ts';
import type { Folders } from './folders.ts';
import type { News, Told } from './news.ts';
import type { Lookout } from './online.ts';
import type { Promises } from './promises.ts';
import { Parting, type Choice } from './part.ts';
import { Clash, Refusal, type Done, type Draft, type Restorer } from './restore.ts';
import type { Saved } from './saved.ts';
import type { Source } from './source.ts';
import type { Album, Version } from './timeline.ts';
import type { Tracer } from './trace.ts';
import type { Idea, Tryouts } from './tryouts.ts';
import type { Asked, Wishes } from './wishes.ts';

const LATER = 'Done, but the timeline couldn’t be updated. Restart Lookback to see the new version.';
const OFF = 'Lookback is read-only.';
const WAIT = 'Please wait until all screenshots are ready.';

/** What the page says. Nothing in it is certain, not even its kind. */
export type Said = Readonly<Record<string, unknown>>;
export type Answer = { status: number; body: object };
const text = (value: unknown, otherwise = ''): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : otherwise;
const boxOf = (value: unknown): Box => (Array.isArray(value) ? value.map(Number) : []) as unknown as Box;

/** What a project has of all this. Without a `restorer`, the person did not allow changes. */
export type Parts = {
  project: Project;
  source: Source;
  album: Album;
  restorer: Restorer | null;
  studio: (() => Promise<Camera>) | null;
  tryouts: Tryouts | null;
  wishes: Wishes | null;
  news: News | null;
  lookout: Lookout | null;
  saved: Saved | null;
  promises: Promises | null;
  editor: Editor | null;
  address: (() => Promise<string | null>) | null;
  banner: ((view: number) => Promise<Buffer>) | null;
  wall: { hang: () => Promise<boolean> } | null;
  post: ((idea: Idea) => Promise<string | null>) | null;
  tracer: Tracer | null;
  here: Folders | null;
  duties: Duties | null;
};
type Job = {
  /** The longest that a request for this may be. */
  most: number;
  /** What to say when something happened that nobody expected. */
  otherwise: string;
  run: (said: Said) => Promise<object>;
};

export class Changes {
  readonly #parts: Parts;
  /** Commits that are not in the project, but that people may look at. */
  readonly drafts = new Set<string>();
  /** The last thing that was offered to a person. Only that can be made real. */
  #draft: Draft | null = null;
  /** The commit that somebody wants to undo, all that this would change, and the search for a part of it. */
  #whole: { sha: string; draft: Draft; choices: Choice[] } | null = null;
  readonly #parting: Parting;
  #posting = false;
  readonly #jobs: Map<string, Job>;

  constructor(parts: Parts) {
    this.#parts = parts;
    const { wishes, news, lookout, saved, promises, wall, restorer, tracer, here, duties } = parts;
    this.#parting = new Parting(parts.album, parts.source);
    const look = (where: string) => `Something went wrong. Check ${where} before you try again.`;
    const job = (there: unknown, path: string, otherwise: string, run: Job['run'], most = 12_000) =>
      there ? [[path, { most, otherwise, run }] as const] : [];
    this.#jobs = new Map([
      ...job(wishes, '/api/wish', look('the repo’s issues'), s => this.#wish(wishes!, s)),
      ...job(news, '/api/news', look('the repo’s releases'), s => this.#announce(news!, s), 60_000),
      ...job(lookout, '/api/online', look('the repo on GitHub'), s => this.#online(lookout!, s)),
      ...job(saved, '/api/saved', look('the saved versions'), s => this.#save(saved!, s)),
      ...job(promises, '/api/promises', look('the check-up'), s => this.#promise(promises!, s)),
      ...job(wall, '/api/portrait', look('the repo’s branches'), async () => {
        this.#allowed();
        return { fresh: await wall!.hang() };
      }),
      ...job(tracer, '/api/trace', 'The window couldn’t be opened.', async () => {
        if (!parts.album.timeline.ready) throw new Refusal(WAIT);
        return { found: await tracer!.take() };
      }),
      // Where a folder is stays on this computer, so nobody has to allow it.
      ...job(here, '/api/here', 'The folder couldn’t be saved.', async s => {
        await here!.place(text(s.folder));
        return {};
      }),
      ...job(duties, '/api/duties', look('the repo on GitHub'), s => this.#duty(duties!, s)),
      ...job(restorer, '/api/draft', 'Something went wrong. Nothing was changed.', s => this.#undoing(s)),
      ...job(restorer, '/api/part', 'Something went wrong. Nothing was changed.', s => this.#part(s)),
      ...job(restorer, '/api/edit', 'Something went wrong. Nothing was changed.', s => this.#edit(s), 16_000_000),
      ...job(restorer, '/api/restore', look('the repo on GitHub'), s => this.#restore(s))
    ]);
  }

  /** The longest that a request to this address may be, or null when there is nothing to change there. */
  most(path: string): number | null {
    return this.#jobs.get(path)?.most ?? null;
  }
  async answer(path: string, said: Said): Promise<Answer> {
    const { run, otherwise } = this.#jobs.get(path)!;
    try {
      return { status: 200, body: await run(said) };
    } catch (e) {
      const refused = e instanceof Refusal;
      return { status: refused ? 409 : 500, body: { why: refused ? e.message : otherwise } };
    }
  }

  /** Nothing is written on GitHub without permission. */
  #allowed(otherwise = ''): Restorer {
    if (!this.#parts.restorer) throw new Refusal(`${OFF}${otherwise && ` ${otherwise}`}`);
    return this.#parts.restorer;
  }
  /** Another camera, with everything that is known of the project complete. */
  async #camera(): Promise<Camera> {
    const { album, studio } = this.#parts;
    if (!album.timeline.ready || !album.timeline.versions.length) throw new Refusal(WAIT);
    if (!studio) throw new Refusal('Screenshots aren’t available right now.');
    return studio();
  }

  async #save(saved: Saved, said: Said): Promise<object> {
    this.#allowed();
    if (said.forget === undefined) return saved.save(text(said.sha), text(said.name));
    await saved.forget(text(said.forget));
    return {};
  }

  async #promise(promises: Promises, said: Said): Promise<object> {
    this.#allowed();
    let made: object = {};
    if (said.forget !== undefined) await promises.release(text(said.forget));
    else
      made = await promises.make({
        ...(said.instead !== undefined && { instead: text(said.instead) }),
        sha: text(said.sha),
        view: Number(said.view),
        box: boxOf(said.box),
        top: said.top === true,
        words: said.words === true
      });
    await this.#parts.tryouts?.judge();
    return made;
  }

  /** Turns something on or off that GitHub does by itself. */
  async #duty(duties: Duties, said: Said): Promise<object> {
    const restorer = this.#allowed(),
      { album } = this.#parts,
      id = text(said.id),
      looked = album.timeline.versions.at(-1)?.sha;
    if (!album.timeline.ready || !looked) throw new Refusal(WAIT);
    if (!Object.hasOwn(TITLES, id)) throw new Refusal('This doesn’t exist.');
    const { files, message } = duties.change(id as Duty, said.on === true),
      draft = await restorer.write(text(said.head), files, message);
    const { sha } = await restorer.keep(draft, looked, kept => {
      album.fold(kept);
    });
    return { sha };
  }

  async #online(lookout: Lookout, said: Said): Promise<object> {
    // An address is only remembered on this computer.
    if (said.address !== undefined) await lookout.place(text(said.address));
    else {
      this.#allowed();
      await lookout.again(Number(said.again));
    }
    return {};
  }

  async #announce(news: News, said: Said): Promise<object> {
    this.#allowed('Copy the text instead.');
    const told = (Array.isArray(said.told) ? said.told : []).map((t: unknown): Told => {
      const { sha, text: words, view, box } = Object(t) as Said;
      return {
        sha: text(sha),
        text: text(words),
        view: Number.isInteger(view) ? (view as number) : null,
        box: Array.isArray(box) && box.length === 4 ? boxOf(box) : null
      };
    });
    return { url: await news.save({ tag: text(said.tag).trim(), name: text(said.name), told }) };
  }

  async #wish(wishes: Wishes, said: Said): Promise<object> {
    // To copy it, nothing has to be written anywhere.
    if (said.how !== 'copy') this.#allowed('Copy the prompt instead.');
    if (said.again !== undefined) {
      await wishes.again(Number(said.again), text(said.text));
      return { again: Number(said.again) };
    }
    const wish = {
      text: text(said.text),
      sha: text(said.sha),
      ...(typeof said.shot === 'string' && { shot: said.shot }),
      view: Number(said.view),
      box: Array.isArray(said.box) && said.box.length === 4 ? boxOf(said.box) : null,
      kind: typeof said.kind === 'string' ? said.kind : null,
      name: text(said.name)
    } as Asked;
    return said.how === 'copy' ? { text: await wishes.copy(wish) } : { number: await wishes.make(wish) };
  }

  /** Puts away what was offered before, with its pictures. */
  async #shelve(but?: string): Promise<void> {
    const old = [this.#draft, this.#whole?.draft].flatMap(d => d?.commit.sha ?? []).filter(sha => sha !== but);
    this.#draft = null;
    if (but !== this.#whole?.draft.commit.sha) this.#whole = null;
    for (const sha of old) {
      this.drafts.delete(sha);
      await this.#parts.album.drop(sha);
    }
  }

  /** Takes one change out, and shows how the app would look without it. */
  async #undoing(said: Said): Promise<object> {
    const { album, source } = this.#parts;
    const restorer = this.#allowed();
    const [undone, head] = [text(said.sha), text(said.head)];
    const camera = await this.#camera();
    let looks: Version['looks'] = [];
    const look = async ({ commit }: Draft) => {
      this.drafts.add(commit.sha);
      // On the day of the picture it is compared with, so that a page with a date does not look changed.
      try {
        looks = await album.sketch({ ...commit, date: album.day }, camera, source);
      } catch (e) {
        throw new Refusal(`The app can’t be opened without this change. ${reason(e)}`);
      }
    };
    try {
      await this.#shelve();
      let rest = false;
      const made = await restorer.draft(undone, head, look).catch(async (e: unknown) => {
        if (!(e instanceof Clash)) throw e;
        // What later commits left alone can still be undone.
        const left = await restorer.part(undone, head, async bench => {
          const some = await bench.make(bench.pieces);
          if (some) await look(some);
          return some;
        });
        if (left && looks.some(l => l?.changes.length)) {
          rest = true;
          return left;
        }
        if (left) await album.drop(left.commit.sha);
        throw e;
      });
      const { sha } = made.commit;
      const choices = album.timeline.versions.length ? this.#parting.choices(sha) : [];
      this.#draft = made;
      this.#whole = { sha: undone, draft: made, choices };
      const divides = choices.filter(c => !c.fixed).length > 1 && (await restorer.divides(undone));
      return {
        ...{ sha, files: made.files, database: made.database, looks, rest },
        ...(divides && { choices })
      };
    } finally {
      await camera.close();
    }
  }

  /** How far the search for a part is. */
  get tries(): number | null {
    return this.#parting.tries;
  }
  /** Undoes only some of what was offered as a whole, and shows how the app would look. */
  async #part(said: Said): Promise<object> {
    if (said.stop === true) {
      this.#parting.stop();
      return {};
    }
    const { album, source } = this.#parts;
    const restorer = this.#allowed();
    const whole = this.#whole;
    if (!whole || whole.draft.commit.sha !== said.draft)
      throw new Refusal('This preview is out of date. Please try again.');
    const picked = new Set((Array.isArray(said.want) ? said.want : []).map(Number));
    const wanted = whole.choices.filter((c, n) => !c.fixed && picked.has(n));
    if (!wanted.length) throw new Refusal('Select at least one change.');
    this.#parting.start();
    const camera = await this.#camera();
    try {
      await this.#shelve(whole.draft.commit.sha);
      const { draft, extra } = await restorer.part(whole.sha, whole.draft.head, async bench => {
        const found = await this.#parting.take(bench, whole.draft.commit.sha, wanted, camera, (sha, on) => {
          if (on) this.drafts.add(sha);
          else this.drafts.delete(sha);
        });
        // The search only opened the pages that it needed.
        await album.sketch({ ...found.draft.commit, date: album.day }, camera, source);
        return found;
      });
      const { sha } = draft.commit;
      this.#draft = draft;
      return {
        ...{ sha, files: draft.files, database: draft.database, looks: album.sketched(sha) },
        extra: extra.map(c => c.text),
        // What was wrong before the commit comes back with it, and is no news.
        warnings: this.#warnings(sha).filter(w => !this.#warnings(whole.draft.commit.sha).includes(w))
      };
    } finally {
      await camera.close();
    }
  }

  /** Changes something by hand, and shows how it would look. The first way that gives what was asked for wins. */
  async #edit(said: Said): Promise<object> {
    const { album, source, editor } = this.#parts;
    if (!editor) throw new Refusal('This project can’t be edited here.');
    if (!album.timeline.ready) throw new Refusal(WAIT);
    if (said.ask === true) return editor.ask(Number(said.view), boxOf(said.box));

    const restorer = this.#allowed();
    const view = Number(said.view);
    const plan = await this.#plan(editor, view, said);
    const camera = await this.#camera();
    let looks: Version['looks'] = [];
    let broke: string | null = null;
    try {
      await this.#shelve();
      const files = plan.tries.map(t => t.files);
      const made = await restorer.attempt(text(said.head), files, plan.message, async ({ commit }, turn) => {
        broke = null;
        this.drafts.add(commit.sha);
        editor.looking(commit.sha);
        try {
          looks = await album.sketch({ ...commit, date: album.day }, camera, source);
        } catch (e) {
          broke = reason(e);
        }
        if (broke === null && (await plan.tries[turn]!.right(view))) return true;
        this.drafts.delete(commit.sha);
        await album.drop(commit.sha);
        return false;
      });
      if (!made) throw new Refusal(whyNot(broke, plan));
      this.#draft = made;
      return {
        sha: made.commit.sha,
        title: made.commit.message.split('\n')[0],
        files: made.files,
        database: made.database,
        looks,
        warnings: this.#warnings(made.commit.sha, plan.careful)
      };
    } finally {
      await camera.close();
    }
  }
  /** What has to be written for what people asked for. */
  async #plan(editor: Editor, view: number, said: Said): Promise<Plan> {
    const { address, banner } = this.#parts;
    const data = typeof said.data === 'string' ? Buffer.from(said.data.replace(/^data:[^,]*,/, ''), 'base64') : null;
    const what = said.what === 'title' || said.what === 'about' || said.what === 'picture' ? said.what : null;
    if (what) {
      const picture = async () => (data?.length ? data : await banner!(view));
      const at = (await address?.().catch(() => null)) ?? null;
      return editor.card(view, what, what === 'picture' ? await picture() : text(said.text), at);
    }
    const box = boxOf(said.box);
    return data ? editor.picture(view, box, data) : editor.words(view, box, text(said.text), said.all === true);
  }
  /** What people should know before they say yes. */
  #warnings(sha: string, careful?: string | null): string[] {
    const { album } = this.#parts;
    const lost = album.lost(sha).map(o => `${album.timeline.views[o.view]!.name} couldn’t be opened: ${o.why}`);
    const wrong = album.verdict(sha).filter(o => !o.fixed && o.loud);
    return [...(careful ? [careful] : []), ...lost, ...wrong.map(o => `New problem: ${o.text}`)];
  }

  /** Makes something real: what was offered, a try-out, or a way back. */
  async #restore(said: Said): Promise<object> {
    const { album, tryouts, post } = this.#parts;
    const { versions, ready } = album.timeline;
    const head = text(said.head);
    const looked = versions.at(-1)?.sha;
    if (!ready || !looked) throw new Refusal(WAIT);
    if (said.draft !== undefined) return this.#keepDraft(text(said.draft), looked);
    if (said.post !== undefined && tryouts && post) return this.#post(tryouts, post, text(said.post), head);
    if (said.keep !== undefined && tryouts) return this.#keepIdea(tryouts, text(said.keep), head, looked);

    const restorer = this.#allowed();
    if (said.undo !== true && !versions.some(v => v.sha === said.sha)) throw new Refusal('This version doesn’t exist.');
    let note: string | undefined;
    const picture = ({ commit, sameAs }: Done) =>
      album.add(commit, sameAs).catch(() => {
        note = LATER;
      });
    const { commit } =
      said.undo === true
        ? await restorer.undo(head, picture)
        : await restorer.goBack(text(said.sha), head, looked, picture);
    return { sha: commit.sha, note };
  }
  async #keepDraft(sha: string, looked: string): Promise<object> {
    const draft = [this.#draft, this.#whole?.draft].find(d => d?.commit.sha === sha);
    if (!draft) throw new Refusal('This preview is out of date. Please try again.');
    // The project has changed by then. Whatever happens to the picture is no failure of that.
    let note: string | undefined;
    const commit = await this.#allowed().keep(draft, looked, kept => {
      try {
        this.#parts.album.accept(kept, true);
      } catch {
        note = LATER;
      }
    });
    await this.#shelve(sha);
    this.#whole = null;
    return { sha: commit.sha, note };
  }
  async #keepIdea(tryouts: Tryouts, made: string, head: string, looked: string): Promise<object> {
    const { album } = this.#parts;
    const restorer = this.#allowed();
    const chosen = await tryouts.real(made, head, restorer);
    // People can still open it after the other try-outs are gone.
    this.drafts.add(made);
    let note: string | undefined;
    const commit = await restorer.keep(chosen, looked, kept => {
      try {
        if (chosen.seen) album.accept(kept);
        else album.fold(kept);
      } catch {
        note = LATER;
      }
    });
    return { sha: commit.sha, note };
  }
  async #post(tryouts: Tryouts, post: NonNullable<Parts['post']>, shown: string, head: string): Promise<object> {
    const idea = tryouts.ideas.find(i => i.shown === shown);
    if (!idea?.pull || tryouts.head !== head || idea.state === 'waiting')
      throw new Refusal('This preview is out of date. Refresh the branches.');
    // Twice at the same time would be two comments.
    if (this.#posting) throw new Refusal('Another pull request is being updated. Try again in a moment.');
    this.#posting = true;
    try {
      return { url: await post(idea) };
    } finally {
      this.#posting = false;
    }
  }
}

const reason = (e: unknown): string => (e instanceof Error ? e.message.split('\n')[0]! : String(e));
/** Why no way of writing it was the right one. */
function whyNot(broke: string | null, plan: Plan): string {
  if (/--build\b/.test(broke ?? ''))
    return 'This app needs a build to preview the result. Turn on builds if you trust the project.';
  if (broke !== null && plan.tries.length === 1)
    return `The app can’t be opened with this change, so nothing was saved. ${broke}`;
  return plan.otherwise;
}
