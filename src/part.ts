// Takes back a part of what a commit did. Git knows which lines changed, and the page tells which of them somebody
// means: some are put back, the page is opened again, and the fewest that bring it back are the right ones.
import type { Camera } from './capture.ts';
import { pair, sameColor, type Box, type Change, type Item, type Page } from './diff.ts';
import { families, fewest, namesOf, reach, split, type Names, type Piece } from './pieces.ts';
import { Refusal, type Bench, type Draft } from './restore.ts';
import type { Source } from './source.ts';
import { repeats, type Album } from './timeline.ts';

/** What a page says about some pieces: whether what was asked for is there, whether it is there in every detail, and how
 * much came along that was not asked for. */
export type Verdict = { right: boolean; exact: boolean; extra: number };
/** Finds the pieces behind what somebody asked for. `words` are on the page there, so pieces that have them are looked at
 * first. The page itself answers what is `asked`. `settle` hears of everything that would do, the best one last, for
 * those who cannot wait until the end. */
export async function find(
  given: Piece[],
  words: string[],
  names: Names,
  ask: (some: Piece[]) => Promise<Verdict>,
  settle: (found: Piece[]) => void = () => {}
): Promise<Piece[] | null> {
  const right = async (some: Piece[]) => (await ask(some)).right,
    spoken = new Set(words.flatMap(w => [...namesOf(w)])),
    from = new Map(given.flatMap(g => split([g]).map(p => [p, g] as const))),
    pieces = [...from.keys()],
    all = families(pieces, names, spoken),
    // Notes about an app say the same as the app, and change nothing.
    likely = all
      .map(f => ({
        f,
        hits: f.filter(p => mentions(p, words)),
        code: f.some(p => p.some(e => !/\.mdx?$/i.test(e.path)))
      }))
      .filter(l => l.hits.length)
      .sort((a, b) => Number(b.code) - Number(a.code) || b.hits.length - a.hits.length)
      .map(l => l.f),
    flat = (some: Piece[][]) => some.flat(),
    enough = (some: Piece[][]) => right(flat(some));
  let found: Piece[] | null = null;
  // Most of the time, one of the first ones is all it takes.
  if (all.length > 1) for (const f of likely.slice(0, 3)) if (!found && (await right(f))) found = f;
  if (found) {
    /* That was quick. */
  } else if (likely.length && likely.length < all.length && (await enough(likely)))
    found = flat(await fewest(likely, enough));
  else if (await right(pieces)) found = flat(await fewest(all, enough));
  else return null;
  settle(found);
  let now = await ask(found);

  // Something else came along. Not all that shares a name belongs together, and one line may do more than one thing.
  if (now.extra) {
    const seeds = found.filter(p => mentions(p, words)),
      less = reach(seeds, found, names);
    if (seeds.length && less.length < found.length) {
      const then = await ask(less);
      if (then.right && then.extra < now.extra) [found, now] = [less, then];
      settle(found);
    }
  }
  const whole = found,
    uncut = [...new Set(whole.map(p => from.get(p)!))];
  for (const smaller of [whole, split(whole, true), split(uncut, true)]) {
    if (!now.extra) break;
    if (smaller.length < 2 || !(await right(smaller))) continue;
    let fewer = await fewest(smaller, right),
      then = await ask(fewer);
    if (then.extra >= now.extra) continue;
    // What nobody sees may have been lost on the way, such as what a button does.
    for (const family of families(smaller, names, spoken)) {
      const more = family.filter(p => !fewer.includes(p));
      if (!more.length || more.length === family.length) continue;
      for (const some of more.length > 1 ? [more, ...more.map(p => [p])] : [more]) {
        const again = await ask([...fewer, ...some.filter(p => !fewer.includes(p))]);
        if (!again.right || again.extra > then.extra) continue;
        fewer = [...fewer, ...some.filter(p => !fewer.includes(p))];
        then = again;
        if (some === more) break;
      }
    }
    [found, now] = [fewer, then];
    settle(found);
  }

  // It is there, but not as it was. Something in the rest makes the difference, unless that changes other things too.
  if (!now.exact) {
    const base = found,
      others = all.filter(f => !f.some(p => whole.includes(p))),
      exact = async (some: Piece[][]) => {
        const v = await ask([...base, ...flat(some)]);
        return v.right && v.exact;
      };
    if (others.length && (await exact(others))) {
      const more = [...base, ...flat(await fewest(others, exact))],
        then = await ask(more);
      if (then.extra <= now.extra) [found, now] = [more, then];
    }
  }
  return found;
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/&(amp|nbsp|quot|#39|lt|gt);/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
function mentions(piece: Piece, words: string[]): boolean {
  const said = piece.map(e => [e.was, e.now].map(t => ` ${plain(Buffer.from(t, 'latin1').toString('utf8'))} `)).flat();
  return words.map(plain).some(w => w && said.some(t => t.includes(` ${w} `)));
}

/* ---- What the page says. ---- */

/** The pages that a question is about: how it is now, with everything taken back, and with only a part of it. `seen` is
 * what the part changes, and `left` what the rest would change after that. */
export type Look = { now: Page; back: Page; part: Page; seen: Change[]; left: Change[] };
const area = (b: Box) => b[2] * b[3];
const meets = ([ax, ay, aw, ah]: Box, [bx, by, bw, bh]: Box) =>
  Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx)) *
  Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
const equal = (a: Box, b: Box) => a.every((n, i) => n === b[i]);
const near = (a: number, b: number, by: number) => Math.max(a, b) <= Math.min(a, b) * by + 2;

/** What two things have in common that people see. */
const dressed = (a: Item, b: Item) =>
  sameColor(a.color, b.color) &&
  sameColor(a.back, b.back) &&
  near(a.size, b.size, 1.05) &&
  near(a.box[2], b.box[2], 1.15) &&
  near(a.box[3], b.box[3], 1.15);
const words = (i: Item) => i.shown ?? i.name;

/** Whether something that taking everything back would change is already so with a part of it: not at all, more or less,
 * or in every detail. */
export function met(c: Change, { now, back, part, seen, left }: Look): 0 | 1 | 2 {
  if (part.blocked !== back.blocked) return 0;
  if (!c.boxes.length) {
    if (c.about === 'back') return sameColor(part.back, back.back) ? 2 : 0;
    if (c.about === 'font') return part.font === back.font ? 2 : 0;
    if (c.about === 'colors' || c.about === 'look')
      return left.some(l => l.about === 'colors' || l.about === 'look' || l.about === 'back') ? 0 : 2;
    return seen.some(s => s.type === c.type && s.text === c.text) ? 2 : 0;
  }
  const at = (page: Page, box: Box) => page.items.find(i => equal(i.box, box));
  if (c.type === 'gone') {
    const items = c.boxes.map(b => at(now, b));
    if (items.every(i => i !== undefined)) {
      const { gone } = pair(now.items, part.items);
      return items.every(i => gone.includes(i)) ? 2 : 0;
    }
  }
  if (c.type === 'new') {
    const items = c.boxes.map(b => at(back, b));
    if (items.every(i => i !== undefined)) {
      const fresh = new Set(pair(now.items, part.items).fresh);
      let all: 1 | 2 = 2;
      for (const i of items) {
        const like = [...fresh].filter(
            f => f.kind === i.kind && (f.name === i.name || (!!f.file && f.file === i.file))
          ),
          best = like.find(f => dressed(f, i)) ?? like[0];
        if (!best) return 0;
        fresh.delete(best);
        if (!dressed(best, i)) all = 1;
      }
      return all;
    }
  }
  const aspect = c.about && aspects[c.about];
  if (aspect) {
    const old = new Map(pair(now.items, back.items).pairs.map(([a, b]) => [b, a])),
      then = new Map(pair(now.items, part.items).pairs);
    let all: 1 | 2 = 2;
    for (const b of c.boxes) {
      const to = at(back, b),
        from = to && old.get(to),
        it = from && then.get(from);
      if (!to || !it || !aspect(it, to)) return 0;
      if (!Object.values(aspects).every(like => like(from, to) || like(it, to))) all = 1;
    }
    return all;
  }
  // Only the pictures tell of the rest: something has to be different there, and nothing may be left to do.
  const hits = (boxes: Box[], all: Box[]) =>
    boxes.some(a => all.some(b => meets(a, b) > 0.2 * Math.max(1, Math.min(area(a), area(b))))) || false;
  const there = c.type === 'gone' ? (c.now ?? c.boxes) : c.boxes;
  return seen.length &&
    !hits(
      there,
      left.flatMap(l => (l.type === 'gone' ? (l.now ?? l.boxes) : l.boxes))
    )
    ? 2
    : 0;
}
/** Whether a change is about things that have a name, and not only about how a place looks. */
const ofThings = (c: Change, { now, part }: Look) =>
  c.about
    ? !follows(c)
    : c.type !== 'changed' && c.boxes.some(b => (c.type === 'gone' ? now : part).items.some(i => equal(i.box, b)));
/** What may differ between two things that are the same one, and is worth telling. */
const aspects: { [about in NonNullable<Change['about']>]?: (a: Item, b: Item) => boolean } = {
  kind: (a, b) => a.kind === b.kind,
  words: (a, b) => words(a) === words(b),
  covered: (a, b) => a.covered === b.covered,
  loads: (a, b) => !!a.lacks === !!b.lacks,
  colors: (a, b) => sameColor(a.color, b.color) && sameColor(a.back, b.back),
  size: (a, b) => (a.kind === 'picture' ? near(area(a.box), area(b.box), 1.4) : near(a.size, b.size, 1.15))
};

/** Words that the lines behind a change probably have. */
export function wordsIn(c: Change, now: Page, back: Page): string[] {
  const items = [now, back].flatMap(p =>
    p.items.filter(i => c.boxes.some(b => equal(b, i.box)) || c.was?.some(b => equal(b, i.box)))
  );
  return [
    ...new Set(
      items.flatMap(i => [i.name, i.shown, i.src?.split('/').at(-1)]).filter(w => w !== undefined && w.length > 1)
    )
  ] as string[];
}
/** What follows from other changes, and is nothing that somebody could ask for. */
const follows = (c: Change) => c.about === 'fold' || c.about === 'moved' || c.about === 'error' || c.about === 'screen';

/** Something that taking everything back would change, wherever it can be seen: [view, number of the change]. When it is
 * `fixed`, it follows from the others. */
export type Choice = {
  type: Change['type'];
  text: string;
  loud: boolean;
  at: [view: number, change: number][];
  fixed?: true;
};
/** How long people wait for an answer. After that the best one so far has to do. */
const PATIENCE = 4 * 60_000;
/** How much of that goes into a better one, once there is a right one. */
const POLISH = 40_000;

/** Looks for the lines behind some of the things that a commit changed. */
export class Parting {
  readonly #album: Album;
  readonly #source: Source;
  /** How many pages were opened so far, while it is looking. */
  tries: number | null = null;
  #stopped = false;

  constructor(album: Album, source: Source) {
    this.#album = album;
    this.#source = source;
  }

  /** What there is to choose from, once taking everything back was drawn. The same change on another screen is the same
   * choice, and what only follows from others is none. */
  choices(whole: string): Choice[] {
    const { views } = this.#album.timeline,
      looks = this.#album.sketched(whole),
      all = new Map<string, Choice>();
    for (const [view, look] of looks.entries()) {
      if (!look || repeats(views, looks, view)) continue;
      for (const [n, c] of look.changes.entries()) {
        const key = `${c.type} ${c.text}`,
          known = all.get(key);
        if (known) known.at.push([view, n]);
        else
          all.set(key, {
            type: c.type,
            text: c.text,
            loud: c.loud,
            at: [[view, n]],
            ...(follows(c) && { fixed: true })
          });
      }
    }
    return [...all.values()];
  }

  /** Somebody waits, and has not left since. */
  start(): void {
    this.#stopped = false;
    this.tries = 0;
  }
  /** Nobody waits any more. */
  stop(): void {
    this.#stopped = true;
  }

  /** Finds the fewest lines that bring back what is `wanted`, and as little as possible of the rest. `show` lets the
   * browser open a commit, or not any more. */
  async take(
    bench: Bench,
    whole: string,
    wanted: Choice[],
    camera: Camera,
    show: (sha: string, on: boolean) => void
  ): Promise<{ draft: Draft; extra: Choice[] }> {
    const asked = (c: Pick<Change, 'type' | 'text'>) => wanted.some(w => w.type === c.type && w.text === c.text);
    const album = this.#album,
      looks = album.sketched(whole),
      others = this.choices(whole).filter(c => !c.fixed && !asked(c)),
      views = [...new Set(wanted.map(w => w.at[0]![0]))],
      known = new Set(album.verdict(whole).map(v => `${v.view} ${v.kind} ${v.note || v.text}`)),
      seen = new Map<string, Promise<Verdict & { came: Choice[] }>>(),
      made = new Map<string, Draft>();
    let until = Date.now() + PATIENCE,
      settled: Piece[] | null = null,
      least: { pieces: Piece[]; size: number } | null = null;
    this.tries = 0;

    const NO = { right: false, exact: false, extra: 0, came: [] };
    const judge = async (draft: Draft): Promise<Verdict & { came: Choice[] }> => {
      const { sha } = draft.commit;
      if (this.#stopped) throw new Refusal('Stopped. Nothing was changed.');
      if (Date.now() > until) throw new Late();
      this.tries!++;
      show(sha, true);
      try {
        await album.sketch({ ...draft.commit, date: album.day }, camera, this.#source, views);
      } catch {
        // Half of a change may not even open.
        return NO;
      }
      const on = new Map<number, Look>(),
        /** Pages that are only there now, or only were before, and whether that is already so. */
        whether = new Map<number, boolean>();
      for (const view of views) {
        const [now, back, part] = [album.newestPage(view), album.drafted(whole, view), album.drafted(sha, view)];
        if (part === undefined) return NO;
        if (!now || !back) {
          whether.set(view, !part === !back);
          continue;
        }
        if (!part) return NO;
        const left = await album.apart(sha, whole, view);
        on.set(view, { now, back, part, seen: album.sketched(sha)[view]?.changes ?? [], left });
      }
      if (album.verdict(sha).some(v => !v.fixed && !known.has(`${v.view} ${v.kind} ${v.note || v.text}`))) return NO;
      const at = (view: number, n: number) => {
        const look = on.get(view);
        return look ? met(looks[view]!.changes[n]!, look) : whether.has(view) ? (whether.get(view) ? 2 : 0) : null;
      };
      // Of screens that were not opened nobody knows anything yet.
      const level = (c: Choice) => Math.min(2, ...c.at.flatMap(([view, n]) => at(view, n) ?? []));
      const levels = wanted.map(level),
        came = others.filter(o => o.at.some(([view]) => views.includes(view)) && level(o) > 0),
        more = [...on.values()].flatMap(l => l.seen.filter(c => !asked(c) && ofThings(c, l)));
      return {
        right: levels.every(l => l > 0),
        exact: levels.every(l => l === 2),
        extra: Math.max(came.length, more.length),
        came
      };
    };
    const ask = async (some: Piece[]) => {
      const draft = await bench.make(some);
      if (!draft) return NO;
      const { sha } = draft.commit;
      made.set(sha, draft);
      if (!seen.has(sha)) seen.set(sha, judge(draft));
      const verdict = await seen.get(sha)!,
        size = some.flat().reduce((n, e) => n + e.was.length + e.now.length, 0);
      if (verdict.right && (!least || size < least.size)) least = { pieces: some, size };
      return verdict;
    };
    const said = wanted.flatMap(w =>
      w.at.flatMap(([view, n]) => {
        const [now, back] = [album.newestPage(view), album.drafted(whole, view)];
        return now && back ? wordsIn(looks[view]!.changes[n]!, now, back) : [];
      })
    );
    let chosen: Draft | null = null,
      came: Choice[] = [];
    try {
      const found = await find(bench.pieces, said, bench.names, ask, some => {
        // From here on, there is something to show. A better one is worth a while, and no more.
        if (!settled) until = Math.min(until, Date.now() + POLISH);
        settled = some;
      }).catch((e: unknown) => {
        if (e instanceof Late) return settled ?? (least as { pieces: Piece[] } | null)?.pieces ?? null;
        throw e;
      });
      chosen = found && (await bench.make(found));
      if (!chosen) throw new Refusal('These changes can’t be undone separately. You can still undo the whole commit.');
      came = (await seen.get(chosen.commit.sha))?.came ?? [];
      return { draft: chosen, extra: came };
    } finally {
      this.tries = null;
      for (const sha of made.keys())
        if (sha !== chosen?.commit.sha) {
          show(sha, false);
          await album.drop(sha);
          await this.#source.drop(sha);
        }
    }
  }
}
/** It took longer than anybody waits. */
class Late extends Error {}
