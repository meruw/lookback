// Finds the web app inside a commit, and what is needed to build it.
import { posix } from 'node:path';
import type { Repo } from './repo.ts';

export type Kind = 'vite' | 'next' | 'other';
export type App = {
  kind: Kind;
  /** Folder of the app, "" for the root of the repository. */
  folder: string;
  /** Folder where packages are installed: the one that holds the lockfile. */
  root: string;
  lock: string | null;
};
type Manifest = {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const LOCKS = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock'];
const OTHERS = [
  'react-scripts',
  'astro',
  'parcel',
  'gatsby',
  '@11ty/eleventy',
  'nuxt',
  '@sveltejs/kit',
  '@angular/cli',
  '@vue/cli-service',
  'webpack',
  'rollup',
  'esbuild'
];
const parent = (folder: string) => {
  const up = posix.dirname(folder);
  return up === '.' ? '' : up;
};
const inside = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/** A page that still points at source code cannot be shown as it is. */
export const isSource = (html: string) => /<script[^>]+src=["'][^"']*(\/src\/|\.tsx?["'?]|\.jsx["'?])/i.test(html);

export async function findApp(repo: Pick<Repo, 'files' | 'text'>, sha: string, wanted?: string): Promise<App | null> {
  const files = await repo.files(sha),
    found: (App & { rank: number })[] = [];
  const manifests = [...files.keys()]
    .filter(p => /(^|\/)package\.json$/.test(p) && !p.includes('node_modules/'))
    .slice(0, 60);
  await Promise.all(
    manifests.map(async path => {
      const folder = parent(path);
      if (wanted !== undefined && folder !== wanted) return;
      let m: Manifest;
      try {
        m = JSON.parse(await repo.text(sha, path)) as Manifest;
      } catch {
        return;
      }
      const has = (name: string) => !!(m.dependencies?.[name] ?? m.devDependencies?.[name]);
      const page = files.has(inside(folder, 'index.html'));
      const kind: Kind | null = has('next')
        ? 'next'
        : has('vite') && page
          ? 'vite'
          : m.scripts?.build && (page || OTHERS.some(has) || wanted !== undefined)
            ? 'other'
            : null;
      if (!kind) return;
      let root = folder,
        lock: string | null = null;
      for (let at = folder; ; at = parent(at)) {
        const name = LOCKS.find(l => files.has(inside(at, l)));
        if (name) {
          root = at;
          lock = inside(at, name);
          break;
        }
        if (!at) break;
      }
      const depth = folder ? folder.split('/').length : 0;
      const rank =
        depth +
        (kind === 'other' ? 2 : 0) +
        (/(^|\/)(docs?|examples?|e2e|tests?|storybook|playground|templates?)(\/|$)/.test(folder) ? 10 : 0) -
        (/(^|\/)(web|www|client|frontend|site|app)$/.test(folder) ? 0.5 : 0);
      found.push({ kind, folder, root, lock, rank });
    })
  );
  const best = found.sort((a, b) => a.rank - b.rank || a.folder.localeCompare(b.folder))[0];
  return best ? { kind: best.kind, folder: best.folder, root: best.root, lock: best.lock } : null;
}

/** Files that can change what the app looks like. Two commits with the same value need one build. */
export function appPrint(files: Map<string, string>, app: App): string {
  const own = app.folder && app.root === app.folder ? app.folder + '/' : '';
  return [...files]
    .filter(
      ([p]) =>
        p.startsWith(own) &&
        !/(^|\/)(\.github|__tests__|e2e|\.vscode)\/|\.(md|test\.\w+|spec\.\w+)$|(^|\/)LICENSE/i.test(p)
    )
    .map(([p, blob]) => p + blob)
    .join('\n');
}
