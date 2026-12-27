// Things that must not get lost, whoever works on the app: "The button Book stays, and nobody has to
// scroll to it". People point at them. They are kept on GitHub with the project, away from its tags, and
// checked in every commit, in every try-out and on every pull request.
import { SCREENS } from './screens.ts';
import { likeness, pair, WORD, clip, type Box, type Item, type Kind, type Page } from './diff.ts';
import type { Project } from './github.ts';
import type { Repo } from './repo.ts';
import type { Desk } from './saved.ts';
import type { Album, Origin, Step } from './timeline.ts';
import { Refusal } from './turn.ts';

/** What was promised, about a thing on a page. `screens` are those where it was when that was said, and
 * `top` those where it has to be seen without scrolling. */
export type Promised = {
  id: string;
  kind: Kind;
  name: string;
  page: string;
  screens: string[];
  top: string[];
  /** Whether it has to say exactly this. */
  words: boolean;
  sha: string;
  by: string;
  date: string;
};
/** `unsure` when nobody can tell: the page is not followed now, or the thing got a new name long ago. */
export type State = 'kept' | 'broken' | 'unsure';
export type Checked = Promised & {
  text: string;
  state: State;
  why: string | null;
  /** The commit that broke it, or the one that brought it back, and the version people had with that. */
  since: Origin | null;
  back: Origin | null;
  version: number | null;
  /** The first commit that was looked at. */
  from: Origin | null;
  /** Where to see it: today, or where it was seen last. */
  view: number | null;
  box: Box | null;
  shown: number | null;
  /** What it says today, when that is something else. */
  says: string | null;
};
/** What a change that is not in the app yet does to a promise. `still` was broken before, and stays so. */
export type Vow = {
  text: string;
  does: 'breaks' | 'repairs' | 'keeps' | 'still' | 'unsure';
  why: string | null;
  /** The new words of something that is only called in another way. */
  says?: string;
};

const PLACE = 'refs/lookback/promises',
  MOST = 50,
  LONGEST = 300;
const on = (screen: string, many: boolean) => (many ? ` on a ${screen}` : '');
/** The promise as a sentence without an end: "Button “Book” on Home". */
export const wording = ({
  kind,
  name,
  page,
  screens,
  top,
  words
}: Pick<Promised, 'kind' | 'name' | 'page' | 'screens' | 'top' | 'words'>) =>
  `${WORD[kind][0]} “${clip(name, 70)}” on ${page}${top.length ? `, without scrolling${on(top[0]!, top.length < screens.length)}` : ''}${words ? ', with exactly these words' : ''}`;
/** Says why, and where that is not everywhere. */
const together = (all: [why: string, where: string][], screens: number) =>
  all.length === screens && all.every(([why]) => why === all[0]![0])
    ? all[0]![0]
    : all.map(([why, where]) => why + where).join(', and ');

/** Whether two names could be of the same thing. A button in the place of another one is not that one. */
const akin = (a: string, b: string) =>
  likeness(a, b) >= 0.4 ||
  a
    .toLowerCase()
    .split(/\s+/)
    .some(w => w.length > 2 && b.toLowerCase().split(/\s+/).includes(w));
/** The same thing without knowing what was around it. Only its own name is good enough for that: “Book court
 * 2” is there also when “Book court 1” is not. */
const named = ({ kind, name }: Pick<Item, 'kind' | 'name'>, items: Item[]) =>
  items.find(i => i.kind === kind && i.name === name);
const high = (i: Item) => i.box[1] + Math.min(i.box[3], 40);
/** Why this is not what was promised, or nothing when it is. */
function broken({ top, words, name }: Promised, screen: string, thing: Item, page: Page): string | null {
  if (words && thing.name.slice(0, LONGEST) !== name) return `it says “${clip(thing.name)}”`;
  if (top.includes(screen) && high(thing) > page.fold) return 'people have to scroll down to it';
  if (top.includes(screen) && thing.covered) return 'something covers it';
  return null;
}
/** How a thing goes from one page to the next: what it is there, or why it is gone. `before` is the page
 * that was there last, with the thing on it or without. */
function step(
  promise: Promised,
  screen: string,
  thing: Item,
  before: Page | null,
  page: Page
): { thing: Item | null; why: string | null } {
  if (page.blocked)
    return { thing: null, why: `people cannot get to it, because “${clip(page.blocked)}” is not there` };
  let next: Item | undefined;
  if (before && !before.blocked) {
    const { pairs, fresh } = pair(before.items, page.items);
    // What was somebody else before is still that.
    next =
      pairs.find(([a]) => a === thing)?.[1] ??
      named(thing, fresh) ??
      named(promise, fresh) ??
      fresh
        .filter(i => i.kind === thing.kind)
        .map(i => ({ i, like: likeness(i.name, thing.name) }))
        .filter(o => o.like >= 0.8)
        .sort((a, b) => b.like - a.like)[0]?.i;
  } else next = named(thing, page.items) ?? named(promise, page.items);
  if (!next) return { thing: null, why: 'it is gone' };
  if (next.name !== thing.name && !akin(next.name, promise.name) && !(next.key && next.key === thing.key))
    return { thing: null, why: next.name ? `“${clip(next.name)}” took its place` : 'it is gone' };
  return { thing: next, why: broken(promise, screen, next, page) };
}

type Trace = {
  view: number;
  screen: string;
  state: State;
  why: string | null;
  from: Origin | null;
  since: Origin | null;
  back: Origin | null;
  version: number | null;
  /** Whether it is on the page at all today, how it was the last time, and the page of today. */
  here: boolean;
  thing: Item | null;
  shown: number | null;
  page: Page | null;
};
/** Follows a promise on one kind of screen, commit by commit, from the one where it was made to the newest. */
function follow(promise: Promised, view: number, screen: string, steps: Step[]): Trace {
  const out: Trace = {
    view,
    screen,
    state: 'unsure',
    why: 'Lookback does not find it. It may have another name by now.',
    from: null,
    since: null,
    back: null,
    version: null,
    here: false,
    thing: null,
    shown: null,
    page: null
  };
  for (const { page, from, version, dark } of steps) {
    // Nobody could see this commit, so nobody knows.
    if (dark) continue;
    if (!out.thing) {
      const first = page && !page.blocked ? named(promise, page.items) : undefined;
      if (!first || !page) continue;
      const why = broken(promise, screen, first, page);
      Object.assign(out, {
        thing: first,
        here: true,
        page,
        shown: version,
        from,
        why,
        state: why ? 'broken' : 'kept',
        since: why ? from : null,
        version: why ? version : null
      });
      continue;
    }
    const now = page
      ? step(promise, screen, out.thing, out.page, page)
      : { thing: null, why: 'the whole page is gone' };
    out.here = now.thing !== null;
    out.page = page;
    if (now.thing) {
      out.thing = now.thing;
      out.shown = version;
    }
    if (now.why && out.state !== 'broken') Object.assign(out, { state: 'broken', since: from, back: null, version });
    if (!now.why && out.state === 'broken') Object.assign(out, { state: 'kept', since: null, back: from, version });
    out.why = now.why;
  }
  return out;
}

export class Promises {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #album: Album;
  readonly #desk: Desk;
  constructor(parts: { project: Project; repo: Repo; album: Album; desk: Desk }) {
    this.#project = parts.project;
    this.#repo = parts.repo;
    this.#album = parts.album;
    this.#desk = parts.desk;
  }

  /** Whether GitHub did not answer the last time. Then the ones from before still help, but there may be others. */
  missed = false;
  async #read(): Promise<Promised[]> {
    this.missed = await this.#repo.fetch('--prune', `+${PLACE}/*:${PLACE}/*`).then(
      () => false,
      () => true
    );
    const { stdout } = await this.#repo.git(
      'for-each-ref',
      '--sort=taggerdate',
      '--format=%(refname:lstrip=3)%00%(*objectname)%00%(taggername)%00%(taggerdate:iso-strict)%00%(contents:subject)',
      PLACE
    );
    return stdout
      .split('\n')
      .filter(Boolean)
      .flatMap((line): Promised[] => {
        const [id = '', sha = '', by = '', date = '', text = ''] = line.split('\0'),
          said = recall(text);
        return said && sha ? [{ ...said, id, sha, by, date }] : [];
      });
  }
  /** How many there are, whatever became of them. */
  async count(): Promise<number> {
    return (await this.#read()).length;
  }

  /** One for each kind of screen that is followed, and the number of those that are not. */
  #traces(p: Promised): { traces: Trace[]; blind: number } {
    const order = new Map(this.#project.commits.map((c, i) => [c.sha, i])),
      at = order.get(p.sha),
      { views } = this.#album.timeline;
    const traces = p.screens.flatMap(screen => {
      const view = views.findIndex(v => v.name === p.page && v.screen === screen),
        all = view < 0 ? null : this.#album.trail(view);
      if (!all) return [];
      // The commit itself may have changed nothing here. Then the one before it says how things were.
      const start =
        at === undefined
          ? 0
          : Math.max(
              0,
              all.findLastIndex(s => (order.get(s.from.sha) ?? -1) <= at)
            );
      return [follow(p, view, screen, all.slice(start))];
    });
    return { traces, blind: p.screens.length - traces.length };
  }

  /** All promises and what became of them, the broken ones first. */
  async list(): Promise<Checked[]> {
    const RANK = { broken: 0, unsure: 1, kept: 2 };
    return (await this.#read())
      .map((p): Checked => {
        const { traces, blind } = this.#traces(p),
          when = (o: Origin | null) => (o ? new Date(o.date).getTime() : 0),
          bad = traces.filter(t => t.state === 'broken').sort((a, b) => when(a.since) - when(b.since)),
          lost = traces.find(t => t.state === 'unsure');
        // Good news only when it is good everywhere.
        const one = bad[0] ?? lost ?? traces.toSorted((a, b) => when(b.back) - when(a.back))[0];
        const none = {
          ...p,
          text: wording(p),
          state: 'unsure' as const,
          why: `${traces.length ? 'This page is only followed on some screens' : 'This page is not followed'} now.`,
          since: null,
          back: null,
          version: null,
          from: null,
          view: null,
          box: null,
          shown: null,
          says: null
        };
        if (!one) return none;
        const seen = one.thing ? one : (traces.find(t => t.thing) ?? one),
          place = {
            view: seen.view,
            box: seen.thing?.box ?? null,
            shown: seen.shown,
            says: seen.thing && seen.thing.name.slice(0, LONGEST) !== p.name ? seen.thing.name : null
          };
        if (blind && !bad.length) return { ...none, ...place };
        return {
          ...none,
          ...place,
          state: one.state,
          why: bad.length
            ? together(
                bad.map(t => [t.why!, on(t.screen, traces.length > 1)]),
                traces.length
              )
            : one.why,
          since: one.since,
          back: one.back,
          version: one.version,
          from: one.from
        };
      })
      .sort((a, b) => RANK[a.state] - RANK[b.state]);
  }

  /** What a commit would do to them that has pictures, but is not on the timeline. */
  async foresee(sha: string): Promise<Vow[]> {
    return (await this.#read()).map((p): Vow => {
      const { traces, blind } = this.#traces(p),
        text = wording(p),
        many = traces.length > 1;
      const said = traces.map((t): Vow & { where: string } => {
        const page = this.#album.drafted(sha, t.view),
          where = on(t.screen, many),
          say = (does: Vow['does'], why: string | null = null, says?: string) => ({
            text,
            does,
            why,
            where,
            ...(says && { says })
          });
        if (!t.thing) {
          const now = page && !page.blocked ? named(p, page.items) : undefined;
          return now && !broken(p, t.screen, now, page!) ? say('repairs') : say('unsure', t.why);
        }
        // It can be seen today. With this, nobody knows.
        if (page === undefined) return say(t.here ? 'breaks' : 'still', 'its page cannot be shown');
        const now = page ? step(p, t.screen, t.thing, t.page, page) : { thing: null, why: 'the whole page is gone' },
          { why } = now;
        // Something that is only too far down today can still be lost.
        if (why)
          return t.state === 'kept' || (t.here && !now.thing)
            ? say('breaks', why.replace(/ is gone$/, ' would be gone'))
            : say('still', why);
        return say(
          t.state === 'kept' ? 'keeps' : 'repairs',
          null,
          now.thing!.name !== t.thing.name ? now.thing!.name : undefined
        );
      });
      const all = (does: Vow['does']) => said.filter(s => s.does === does),
        told = (does: Vow['does']) => ({
          text,
          does,
          why: together(
            all(does).map(b => [b.why!, b.where]),
            said.length
          )
        });
      for (const does of ['breaks', 'still', 'unsure'] as const) if (all(does).length) return told(does);
      if (blind)
        return {
          text,
          does: 'unsure',
          why: traces.length ? 'its page is only followed on some screens here' : 'its page is not followed here'
        };
      const says = said.find(s => s.says)?.says;
      return { text, does: all('repairs').length ? 'repairs' : 'keeps', why: null, ...(says && { says }) };
    });
  }

  /** Promises that the thing at this place stays. `instead` is an older promise about it, which goes. */
  async make({
    sha,
    view,
    box,
    top,
    words,
    instead
  }: {
    sha: string;
    view: number;
    box: Box;
    top: boolean;
    words: boolean;
    instead?: string;
  }): Promise<Promised> {
    const { views, versions } = this.#album.timeline,
      v = views[view],
      thing = v && versions.some(o => o.sha === sha) ? this.#album.itemAt(sha, view, box) : null;
    if (!v || !thing) throw new Refusal('Lookback does not know that thing. Click on it again.');
    if (!thing.name.trim())
      throw new Refusal('This has no name, so Lookback could not find it again for sure. Choose something with words.');
    const all = (await this.#read()).filter(p => p.id !== instead),
      there = views.flatMap((o, i) => {
        const page = o.name === v.name ? this.#album.page(sha, i) : null,
          item = i === view ? thing : page && !page.blocked ? named(thing, page.items) : undefined;
        return item ? [{ screen: o.screen, first: high(item) <= SCREENS[o.screen].height && !item.covered }] : [];
      });
    // On a phone it may have been further down from the beginning. Nobody can promise what is not so.
    const said = {
      kind: thing.kind,
      name: thing.name.slice(0, LONGEST),
      page: v.name,
      screens: there.map(t => t.screen),
      top: top ? there.filter(t => t.first).map(t => t.screen) : [],
      words
    };
    if (all.some(p => p.kind === said.kind && p.name === said.name && p.page === said.page))
      throw new Refusal('That is promised already. You see it in the check-up.');
    if (all.length >= MOST)
      throw new Refusal(`There are ${MOST} promises already. Remove one that you no longer need.`);
    const id = Date.now().toString(36);
    // It is one line, and it may have any letter in it.
    await this.#desk.mark(
      `${PLACE}/${id}`,
      JSON.stringify(said).replace(/[\u007f-\uffff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`),
      sha
    );
    if (instead !== undefined) await this.release(instead);
    return { ...said, id, sha, by: '', date: new Date().toISOString() };
  }

  async release(id: string): Promise<void> {
    if (!(await this.#read()).some(p => p.id === id)) throw new Refusal('That promise is gone already.');
    await this.#desk.unmark(`${PLACE}/${id}`);
  }
}

/** Reads what was written down. Whoever may write to the project could write anything there. */
function recall(text: string): Omit<Promised, 'id' | 'sha' | 'by' | 'date'> | null {
  try {
    const { kind, name, page, screens, top, words } = JSON.parse(text) as Record<string, unknown>,
      known = (all: unknown): string[] =>
        Array.isArray(all) ? all.filter((s): s is string => s === 'computer' || s === 'phone') : [];
    if (
      typeof kind !== 'string' ||
      !Object.hasOwn(WORD, kind) ||
      typeof name !== 'string' ||
      !name ||
      typeof page !== 'string' ||
      !known(screens).length
    )
      return null;
    return {
      kind: kind as Kind,
      name: name.slice(0, LONGEST),
      page: page.slice(0, 200),
      screens: known(screens),
      top: top === true ? known(screens) : known(top),
      words: words === true
    };
  } catch {
    return null;
  }
}

/** One line for GitHub, which shows it next to the pull request. `idea` says what became of its pictures.
 * There is always an answer: where the sign is a rule, a pull request without one could never be merged.
 * Green never says more than what was looked at. */
export function sentence({ state, broken: closed, vows }: { state: string; broken: string | null; vows: Vow[] }): {
  state: 'success' | 'failure';
  text: string;
} {
  const all = (does: Vow['does']) => vows.filter(v => v.does === does),
    bad = all('breaks'),
    still = all('still').length,
    blind = all('unsure').length,
    well = all('keeps').length + all('repairs').length,
    says = vows.find(v => v.says),
    things = (n: number) => (n === 1 ? 'One thing' : `${n} things`);
  const say = (state: 'success' | 'failure', text: string) => ({ state, text: clip(text, 138) });
  if (state === 'clash') return say('failure', 'The app changed in the same places, so this cannot be checked');
  if (state === 'failed' || closed !== null)
    return say('failure', 'The app cannot be shown with this, so nobody knows');
  if (bad.length)
    return say(
      'failure',
      bad.length === 1 ? `${bad[0]!.text}: ${bad[0]!.why}` : `${bad.length} things that must stay would be lost`
    );
  if (!vows.length)
    return say('success', state === 'same' ? 'Nothing that people can see changes' : 'Nobody said yet what must stay');
  if (still || blind)
    return say(
      'success',
      [
        well && `${things(well)} ${well === 1 ? 'is' : 'are'} still there`,
        still && `${things(still)} ${still === 1 ? 'was' : 'were'} not right before either`,
        blind && `${things(blind)} could not be checked here`
      ]
        .filter(Boolean)
        .join('. ')
    );
  return say(
    'success',
    `${well === 1 ? 'What must stay is still there' : `All ${well} things that must stay are still there`}${says ? `. One says “${clip(says.says!, 50)}” now` : ''}`
  );
}
