// How much a person has to download before they see the first screen, and which commit made it more.
import type { Page } from './diff.ts';

/** One file, by the name people would recognize it by. */
export type Load = [name: string, bytes: number, kind: 'code' | 'picture' | 'font' | 'other'];
export type Weight = {
  total: number;
  count: number;
  /** The largest ones. */
  files: Load[];
  /** Where the version was measured. A copy that is published is smaller than one that was built here. */
  from?: 'files' | 'built' | 'published';
};
/** A commit that made the app heavier or lighter. `file` is the one that did most of it. */
export type Jump = {
  sha: string;
  date: string;
  title: string;
  version: number;
  by: number;
  file: string | null;
  fresh: boolean;
  /** Whether a commit before it could not be shown, and may have done it. */
  unsure: boolean;
};
export type Scales = {
  versions: (Weight | null)[];
  jumps: Jump[];
  /** Whether versions were measured in different places. */ mixed: boolean;
};

/** Less than this, or less than a tenth of the app, is no news. */
const LEAST = 100_000,
  KEPT = 40,
  TOLD = 6;

/** Builds put a print of the content in the name of a file, so it changes with every version. Only for
 * telling which file is which: people have to find the real one. */
const plain = (name: string) => name.replace(/[-.](?=[\w-]*[\dA-Z])[\w-]{6,}(?=(?:\.min)?\.\w+$)/, '');

/** Adds up what was loaded. Places that are not the app's own keep their name. */
export function weigh(all: { url: string; type: string; bytes: number }[], home: string): Weight {
  const files = new Map<string, Load>();
  for (const { url, type, bytes } of all) {
    const at = new URL(url),
      own = at.origin === home,
      base = (() => {
        try {
          return decodeURIComponent(at.pathname.split('/').at(-1)!);
        } catch {
          return at.pathname;
        }
      })();
    const name =
        type === 'document'
          ? 'The page itself'
          : own
            ? base || at.pathname
            : `${type === 'font' ? 'Lettering' : base || 'A file'} from ${at.host}`,
      kind = /^(script|stylesheet|document|fetch|xhr)$/.test(type)
        ? 'code'
        : /^(image|media)$/.test(type)
          ? 'picture'
          : type === 'font'
            ? 'font'
            : 'other';
    const old = files.get(name);
    if (old) old[1] += bytes;
    else files.set(name, [name.slice(0, 80), bytes, kind]);
  }
  const list = [...files.values()].filter(f => f[1] > 0).sort((a, b) => b[1] - a[1]);
  return { total: list.reduce((n, f) => n + f[1], 0), count: all.length, files: list.slice(0, KEPT) };
}

type Step = { version: number; from: { sha: string; date: string; title: string }; page: Page | null; dark?: boolean };
/** What every file weighs, by the name that stays the same. The label is the largest one's. */
function shelf(w: Weight): Map<string, { label: string; bytes: number }> {
  const all = new Map<string, { label: string; bytes: number }>();
  for (const [name, bytes] of w.files) {
    const [file = '', place] = name.split(' from '),
      key = `${plain(file)} ${place ?? ''}`,
      old = all.get(key);
    if (old) old.bytes += bytes;
    else all.set(key, { label: name, bytes });
  }
  return all;
}
/** Goes through all commits, also those that changed nothing people can see. */
export function scales(trail: Step[], versions: number): Scales {
  const out: Scales = { versions: Array.from({ length: versions }, () => null), jumps: [], mixed: false };
  let before: Weight | null = null,
    gap = false;
  for (const { version, from, page, dark } of trail) {
    if (dark) {
      gap = true;
      continue;
    }
    const now = page && !page.blocked ? page.weight : undefined;
    if (!now) continue;
    out.versions[version] = { ...now, files: now.files.slice(0, TOLD) };
    // The same code weighs something else where it is published, and no commit did that.
    if (before && before.from !== now.from) out.mixed = true;
    else if (before) {
      const by = now.total - before.total,
        was = shelf(before),
        is = shelf(now);
      if (Math.abs(by) >= LEAST && Math.abs(by) >= before.total / 10) {
        const most = [...new Set([...was.keys(), ...is.keys()])]
          .map(name => ({ name, by: (is.get(name)?.bytes ?? 0) - (was.get(name)?.bytes ?? 0) }))
          .sort((a, b) => (b.by - a.by) * Math.sign(by))[0];
        const key = most && most.by * Math.sign(by) >= Math.abs(by) / 3 ? most.name : null;
        out.jumps.push({
          ...from,
          version,
          by,
          file: key === null ? null : (is.get(key) ?? was.get(key))!.label,
          fresh: key !== null && !was.has(key),
          unsure: gap
        });
      }
    }
    before = now;
    gap = false;
  }
  return out;
}
