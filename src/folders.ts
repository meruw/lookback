// Every folder of this computer where somebody may be working on the project: the one that people name, and the
// copies that Git makes of it, which it calls worktrees. Coding agents often work in one each.
import { realpath } from 'node:fs/promises';
import { git, Here, type Place } from './here.ts';

/** More folders than this are not looked at, and more pictures than this are not taken. */
const MOST = 24;
const DRAWN = 6;
/** How many folders are read at the same time. */
const HANDS = 4;

/** The other folders of the same clone. None when this one is the only one, or when Git is too old to say. */
export async function copiesOf(root: string): Promise<string[]> {
  const said = await git(root, 'worktree', 'list', '--porcelain', '-z').catch(() => ''),
    own = await realpath(root).catch(() => root),
    found: string[] = [];
  for (const one of said.split('\0\0')) {
    const lines = one.split('\0'),
      path = lines.find(l => l.startsWith('worktree '))?.slice(9);
    // One that is bare has no files, and one that Git would tidy up is not there any more.
    if (!path || lines.some(l => l === 'bare' || /^prunable\b/.test(l))) continue;
    const real = await realpath(path).catch(() => null);
    if (real && real !== own) found.push(path);
  }
  return found;
}

export class Folders {
  readonly first: Here;
  readonly #place: Place;
  #others: Here[] = [];
  #job: Promise<void> | null = null;
  #drawing = false;
  #stopped = false;
  #sure: Promise<void> = Promise.resolve();
  #tell = () => {};

  constructor(place: Place) {
    this.#place = place;
    this.first = this.#make();
  }
  #make(root?: string): Here {
    const here: Here = new Here({
      ...this.#place,
      ...(root && { root, file: null }),
      // Two folders with the same changes share one picture.
      shared: sha => this.all.some(h => h !== here && h.idea?.shown === sha)
    });
    return here;
  }

  get all(): Here[] {
    return [this.first, ...this.#others];
  }
  get slow(): boolean {
    return this.first.slow;
  }
  /** Those with something to see, in an order that stays while people work in them. `more` are too old to be shown. */
  get shown(): { folders: Here[]; more: number } {
    const full = this.all.filter(h => h.full),
      // The one that people named is always among them.
      age = (h: Here) => (h === this.first ? Infinity : h.time),
      newest = new Set(full.toSorted((a, b) => age(b) - age(a)).slice(0, DRAWN));
    return { folders: full.filter(h => newest.has(h)), more: full.length - newest.size };
  }
  /** Whether a picture is on its way. */
  get busy(): boolean {
    return this.#drawing;
  }

  async place(text: string): Promise<void> {
    await this.first.place(text);
    const others = this.#others;
    this.#others = [];
    for (const here of others) await here.leave();
  }

  /** Looks whether something changed anywhere, and takes a picture of what did. `only` names one folder. */
  look(draw = true, again = false, only: string | null = null): Promise<void> {
    if (this.#job) return this.#job;
    this.#sure = new Promise(done => {
      this.#tell = done;
    });
    return (this.#job = this.#look(draw, again, only).finally(() => {
      this.#drawing = false;
      this.#job = null;
      this.#tell();
    }));
  }
  /** Waits until it is known what changed, but not for the pictures. */
  sure(): Promise<void> {
    return this.#sure;
  }
  async stop(): Promise<void> {
    this.#stopped = true;
    await Promise.all(this.all.map(h => h.stop()));
    await this.#job;
  }

  async #look(draw: boolean, again: boolean, only: string | null): Promise<void> {
    await this.first.look(false);
    await this.#gather();
    const others = this.#others[Symbol.iterator]();
    await Promise.all(
      Array.from({ length: HANDS }, async () => {
        for (const here of others) if (!this.#stopped) await here.look(false);
      })
    );
    if (!draw) return;
    // One after the other: each picture takes a browser, and maybe a build.
    for (const here of this.shown.folders) {
      if (this.#stopped) return;
      if (only ? here.root !== only : !again && !here.stale) continue;
      const job = here.look(true, again);
      await here.sure();
      if (here.busy) {
        this.#drawing = true;
        this.#tell();
      }
      await job;
    }
  }

  /** Finds folders that are new, and forgets those that are gone. */
  async #gather(): Promise<void> {
    const { root } = this.first,
      paths = root ? (await copiesOf(root)).slice(0, MOST) : [],
      before = this.#others;
    this.#others = paths.map(path => before.find(h => h.root === path) ?? this.#make(path));
    for (const here of before) if (!this.#others.includes(here)) await here.leave();
  }
}
