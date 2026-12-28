// Cuts what a commit did into pieces that can be taken back one by one. It knows no language: what opens and closes, and
// how far in a line begins, is enough to keep together what belongs together.
import { likeness } from './diff.ts';
import { NAME, type Blob, type Entry, type Repo } from './repo.ts';

/** One place where a commit changed a file. `from` and `to` say where it is in the new one, in bytes, and texts have one
 * letter for each byte. A file that came, went or is no text only changes as a whole. */
export type Edit = {
  path: string;
  from: number;
  to: number;
  was: string;
  now: string;
  /** The file as it was, or null when there was none. */
  whole?: Blob | null;
  /** The order of those that are in the same place. */
  turn?: number;
};
/** What only works together: lines that open and close the same thing, or a list of packages and its lock. */
export type Piece = Edit[];

/** Files above this size are not looked into. */
const LARGE = 1_000_000;
const PACKAGES =
  /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/;
const VOID = 'area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr|!doctype|!--';
const OPENS = new RegExp(`<(?!(?:${VOID})\\b|/|!)[a-z][\\w.:-]*(?=[\\s>/]|$)`, 'gi');

const isBinary = (text: string) => text.slice(0, 8000).includes('\0');
/** The lines of a text, each with its end. */
const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const count = (text: string, what: RegExp) => text.match(what)?.length ?? 0;

/** How many things a text opens and leaves open. Below zero, it closes what was opened before. */
export function balance(text: string): number {
  // An arrow is no tag, and neither is a comparison.
  const code = text.replace(/=>/g, '  ');
  return (
    count(code, OPENS) - count(code, /<\/[a-z][\w.:-]*\s*>|\/>/gi) + count(code, /[({[]/g) - count(code, /[)}\]]/g)
  );
}
/** Puts together what opens something and what closes it. What never closes stays on its own. */
function together(edits: Edit[]): Piece[] {
  const out: Piece[] = [];
  for (let i = 0; i < edits.length; i++) {
    let sum = 0,
      end = i;
    for (let j = i; j < edits.length && edits[j]!.path === edits[i]!.path; j++) {
      sum += balance(edits[j]!.was) - balance(edits[j]!.now);
      if (sum) continue;
      end = j;
      break;
    }
    out.push(edits.slice(i, end + 1));
    i = end;
  }
  return out;
}

type Moved = { path: string; was: Blob | null; now: Blob | null };
/** What to write into a file to get the one it was before. */
async function editsOf(repo: Repo, { path, was, now }: Moved): Promise<Edit[]> {
  const [a, b] = (await Promise.all(
    [was, now].map(async f => (f?.file ? (await repo.blob(f.id)).toString('latin1') : ''))
  )) as [string, string];
  if (!was?.file || !now?.file || was.mode !== now.mode || [a, b].some(t => t.length > LARGE || isBinary(t)))
    return [{ path, from: 0, to: b.length, was: a, now: b, whole: was }];
  const old = linesOf(a),
    at = [0];
  for (const line of linesOf(b)) at.push(at.at(-1)! + line.length);
  return (await repo.hunks(was.id, now.id)).map(([x, n, y, m]) => ({
    path,
    from: at[y]!,
    to: at[y + m]!,
    was: old.slice(x, x + n).join(''),
    now: b.slice(at[y], at[y + m])
  }));
}
async function editsOfAll(repo: Repo, files: Moved[]): Promise<Edit[]> {
  const out: Edit[] = [];
  for (let i = 0; i < files.length; i += 8)
    out.push(...(await Promise.all(files.slice(i, i + 8).map(f => editsOf(repo, f)))).flat());
  return out;
}

/** Everything that a commit did, in pieces that can be taken back one by one. */
export async function piecesOf(repo: Repo, before: string, after: string): Promise<Piece[]> {
  const edits = await editsOfAll(repo, await repo.moves(before, after)),
    packages = edits.filter(e => PACKAGES.test(e.path));
  return [...(packages.length ? [packages] : []), ...together(edits.filter(e => !PACKAGES.test(e.path)))];
}

/** What later commits did to the files of these pieces, written in the same way: from the later file to this one. */
export async function sinceThen(repo: Repo, sha: string, head: string, pieces: Piece[]): Promise<Map<string, Edit[]>> {
  const paths = new Set(pieces.flat().map(e => e.path)),
    files = sha === head ? [] : (await repo.moves(sha, head)).filter(f => paths.has(f.path)),
    out = new Map<string, Edit[]>();
  for (const e of await editsOfAll(
    repo,
    files.map(({ path, was, now }) => ({ path, was: now, now: was }))
  ))
    out.set(e.path, [...(out.get(e.path) ?? []), e]);
  return out;
}
/** Whether two changes to one file are in each other's way. Side by side they are not. */
const clash = (a: Edit, b: Edit) =>
  a.whole !== undefined ||
  b.whole !== undefined ||
  (a.from < b.to && b.from < a.to) ||
  (a.from === b.from && a.to === b.to && a.from !== a.to);

/** The files that are other ones in the newest version when these pieces of an older commit are taken back. Nothing when
 * later commits changed the same places. */
export async function takeBack(
  repo: Repo,
  sha: string,
  pieces: Piece[],
  later: Map<string, Edit[]>
): Promise<Entry[] | null> {
  const files = new Map<string, Edit[]>();
  for (const e of pieces.flat()) files.set(e.path, [...(files.get(e.path) ?? []), e]);
  const out: Entry[] = [];
  for (const [path, edits] of files) {
    const since = later.get(path) ?? [];
    if (edits.some(e => since.some(s => clash(e, s)))) return null;
    const whole = edits.find(e => e.whole !== undefined);
    if (whole) {
      out.push(whole.whole ? { path, mode: whole.whole.mode, id: whole.whole.id } : { path, mode: null });
      continue;
    }
    const text = (await repo.bytes(sha, path)).toString('latin1');
    let done = '',
      at = 0;
    for (const e of [...edits, ...since].sort(
      (a, b) => a.from - b.from || a.to - b.to || (a.turn ?? 0) - (b.turn ?? 0)
    )) {
      done += text.slice(at, e.from) + e.was;
      at = e.to;
    }
    out.push({ path, data: Buffer.from(done + text.slice(at), 'latin1') });
  }
  return out;
}

/** Parts of a text that belong together: a line, and all lines below it that are further in. */
function blocksOf(text: string): string[] {
  const lines = linesOf(text),
    far = (l: string) =>
      /^\s*/
        .exec(l)![0]
        .replace(/\t/g, '    ')
        .replace(/[\r\n]/g, '').length,
    base = Math.min(...lines.filter(l => l.trim()).map(far)),
    blocks: string[] = [];
  for (const line of lines) {
    const begins = line.trim() && far(line) === base && !/^\s*(<\/|\/>|[)\]}>]|(else|catch|finally)\b)/.test(line);
    if (blocks.length && (!begins || balance(blocks.at(-1)!) > 0)) blocks[blocks.length - 1] += line;
    else blocks.push(line);
  }
  return blocks;
}
/** The same, in single words, for lines where more than one thing changed. */
const wordsOf = (text: string): string[] => text.match(/[\w\x80-\xff-]+|\s+|[^\w\s]/g) ?? [];

/** Pairs what is alike in two lists and keeps the order of both. Answers with the numbers of each pair. */
function align<T>(a: T[], b: T[], alike: (x: T, y: T) => number): [number, number][] {
  const best = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      const s = alike(a[i]!, b[j]!);
      best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, s && s + best[i + 1]![j + 1]!);
    }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const s = alike(a[i]!, b[j]!);
    if (s && best[i]![j] === s + best[i + 1]![j + 1]!) pairs.push([i++, j++]);
    else if (best[i]![j] === best[i + 1]![j]) i++;
    else j++;
  }
  return pairs;
}

/** Cuts pieces into smaller ones. With `fine` it goes into the lines. */
export function split(pieces: Piece[], fine = false): Piece[] {
  return pieces.flatMap(piece => {
    if (piece.some(e => e.whole !== undefined || PACKAGES.test(e.path))) return [piece];
    return together(piece.flatMap(e => (fine ? within(e) : apart(e))));
  });
}
/** The name that a line gives to something. */
const called = (block: string): string | undefined =>
  /^\s*(?:export\s+|default\s+|async\s+)*(?:(?:const|let|var|function|class|type|interface|enum)\s+([\w$]+)|([\w$.'"-]+)\s*[:=](?!=))/
    .exec(block)
    ?.slice(1)
    .find(Boolean);
function apart(e: Edit): Edit[] {
  const [a, b] = [blocksOf(e.was), blocksOf(e.now)];
  if (a.length * b.length > 250_000) return [e];
  // Something may get another value and still be the same thing.
  const pairs = align(a, b, (x, y) => {
      const like = likeness(x.trim(), y.trim());
      return like >= 0.5 || (called(x) && called(x) === called(y)) ? 1 + like : 0;
    }),
    out: Edit[] = [];
  let i = 0,
    j = 0,
    at = e.from;
  const put = (was: string, now: string) => {
    if (was !== now) out.push({ path: e.path, from: at, to: at + now.length, was, now, turn: out.length });
    at += now.length;
  };
  for (const [x, y] of [...pairs, [a.length, b.length] as const]) {
    while (i < x) put(a[i++]!, '');
    while (j < y) put('', b[j++]!);
    if (i < a.length && j < b.length) put(a[i++]!, b[j++]!);
  }
  return out;
}
function within(e: Edit): Edit[] {
  const [a, b] = [wordsOf(e.was), wordsOf(e.now)];
  if (!a.length || !b.length || a.length * b.length > 1_000_000) return [e];
  const same = align(a, b, (x, y) => (x === y ? (/\w/.test(x) ? 3 : 1) : 0)),
    out: Edit[] = [];
  let i = 0,
    j = 0,
    at = e.from,
    gap = '';
  for (const [x, y] of [...same, [a.length, b.length] as const]) {
    const was = a.slice(i, x).join(''),
      now = b.slice(j, y).join(''),
      last = out.at(-1);
    if (was || now) {
      // Between two words that changed, a sign or a space says nothing of its own.
      if (last && !/[\w\x80-\xff]/.test(gap)) {
        last.was += gap + was;
        last.now += gap + now;
        last.to = at + now.length;
      } else out.push({ path: e.path, from: at, to: at + now.length, was, now });
      gap = '';
    }
    at += now.length + (b[y]?.length ?? 0);
    gap += b[y] ?? '';
    [i, j] = [x + 1, y + 1];
  }
  return out;
}

/** The names in a text. */
export const namesOf = (text: string) => new Set(text.match(NAME));
/** The names that a file of code gives to things of its own, or takes from other files. */
function given(text: string): Set<string> {
  const parts = [
    ...text.matchAll(/\bimport\s+(?:type\s+)?([^;'"]*?)\s*from\b/g),
    ...text.matchAll(/\b(?:const|let|var)\s+([\w$]+|\{[^}=]*\}|\[[^\]=]*\])\s*[=:]/g),
    ...text.matchAll(/\b(?:function\*?|class|type|interface|enum)\s+([\w$]+)/g)
  ];
  return namesOf(parts.map(p => p[1]).join('\n'));
}
const CODE = /\.([cm]?[jt]sx?|vue|svelte|astro)$/i;
export type Names = {
  was: Set<string>;
  now: Set<string>;
  /** The same for single files: what each of them has in it, and what it has a name for. */
  files: Map<string, { was: Set<string>; now: Set<string>; given: { was: Set<string>; now: Set<string> } }>;
};
/** All names in the code before a commit and since then. */
export async function namesAround(repo: Repo, before: string, after: string, pieces: Piece[]): Promise<Names> {
  const [was, now] = await Promise.all([before, after].map(sha => repo.names(sha))),
    files: Names['files'] = new Map(),
    paths = new Set(pieces.flat().flatMap(e => (e.whole === undefined && CODE.test(e.path) ? e.path : [])));
  for (const path of paths) {
    const [a, b] = await Promise.all([before, after].map(sha => repo.text(sha, path)));
    files.set(path, { was: namesOf(a!), now: namesOf(b!), given: { was: given(a!), now: given(b!) } });
  }
  return { was: was!, now: now!, files };
}

/** Puts together the pieces that need each other: when a name is nowhere since the commit, whatever had it has to come
 * back at once, and when it was nowhere before, all of it has to go. In one file that counts for what it takes from
 * others too. `spoken` are words on the page, which are no names. */
export function families(pieces: Piece[], names: Names, spoken: Set<string>): Piece[][] {
  const to = pieces.map((_, i) => i),
    first = (i: number): number => (to[i] === i ? i : (to[i] = first(to[i]!)));
  for (const [side, other] of [
    ['was', 'now'],
    ['now', 'was']
  ] as const) {
    const known = new Map<string, number>(),
      join = (key: string, i: number) => {
        const k = known.get(key);
        if (k === undefined) known.set(key, i);
        else to[first(i)] = first(k);
      };
    for (const [i, p] of pieces.entries())
      for (const e of p) {
        const file = names.files.get(e.path);
        for (const name of namesOf(e[side])) {
          if (!names[other].has(name)) {
            if (!spoken.has(name)) join(name, i);
          } else if (file?.given[side].has(name) && !file[other].has(name)) join(`${name} in ${e.path}`, i);
        }
      }
  }
  const all = new Map<number, Piece[]>();
  for (const [i, p] of pieces.entries()) all.set(first(i), [...(all.get(first(i)) ?? []), p]);
  return [...all.values()];
}

/** What some pieces need to work, and nothing that only needs them: where the names come from that they bring back, and
 * everything that uses a name they take away. */
export function reach(seeds: Piece[], pieces: Piece[], names: Names): Piece[] {
  const found = new Set(seeds),
    source = (name: string, text: string) =>
      given(text).has(name) || new RegExp(`(^|[^\\w$-])${name.replace(/\$/g, '\\$')}['"]?\\s*[:={]`).test(text),
    missing = (name: string, path: string, side: 'was' | 'now', other: 'was' | 'now') => {
      const file = names.files.get(path);
      return !names[other].has(name) ? 'all' : file?.given[side].has(name) && !file[other].has(name) ? 'file' : null;
    };
  for (const p of found)
    for (const [side, other] of [
      ['was', 'now'],
      ['now', 'was']
    ] as const)
      for (const e of p)
        for (const name of namesOf(e[side])) {
          const where = missing(name, e.path, side, other);
          if (!where || (side === 'now' && !source(name, e.now))) continue;
          for (const q of pieces)
            if (
              !found.has(q) &&
              q.some(
                o =>
                  (where === 'all' || o.path === e.path) &&
                  namesOf(o[side]).has(name) &&
                  (side === 'now' || o.path === e.path || source(name, o.was))
              )
            )
              found.add(q);
        }
  return pieces.filter(p => found.has(p));
}

/** The fewest of them that are still enough. All of them together have to be. It asks about large parts first, so the
 * number of questions grows with what is found and hardly with what there is. */
export async function fewest<T>(all: T[], enough: (some: T[]) => Promise<boolean>): Promise<T[]> {
  // `kept` and `some` are enough together. What is asked is how much of `some` that takes.
  const least = async (kept: T[], some: T[], fresh: boolean): Promise<T[]> => {
    if (fresh && kept.length && (await enough(all.filter(x => kept.includes(x))))) return [];
    if (some.length < 2) return some;
    const half = Math.ceil(some.length / 2),
      [a, b] = [some.slice(0, half), some.slice(half)],
      late = await least([...kept, ...a], b, true),
      early = await least([...kept, ...late], a, late.length > 0);
    return [...early, ...late];
  };
  return least([], all, false);
}
