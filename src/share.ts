// Saves a history as a plain web page that works anywhere, without Lookback or GitHub. Only what the
// page needs goes in: no names of people, no reasons of failed builds, no code.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { entry } from './walk.ts';
import type { Camera } from './capture.ts';
import type { Box, Change } from './diff.ts';
import type { Project } from './github.ts';
import { versionBy, type Album, type Look, type Version } from './timeline.ts';

const DATA = 'history.js',
  BEGIN = 'window.LOOKBACK = ',
  PICTURES = 'pictures';
/** Points of whole pages that are compared for every view. It takes about a minute. */
const AFFORDED = 1_500_000;
type Shared = (Omit<Look, 'picture' | 'open'> & { picture: string | null; rest?: string; open: string | null }) | null;
/** The way to a screen may have what somebody wrote in a form. */
const hidden = (text: string) =>
  text
    .split(' > ')
    .map(s => {
      const { field } = entry(s);
      return field === null ? s : `${field}: …`;
    })
    .join(' > ');
/** A change that is in many places is understood after a few of them, and every pair of versions has its own list. */
const few = (boxes: Box[]) => boxes.slice(0, 8);
const clean = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

/** Says no before the long work starts, so that nothing of the person's is ever overwritten. */
export async function checkFolder(folder: string): Promise<void> {
  // Other people's pages may have a file with this name too. Only what is in it tells.
  const ours = (await readFile(join(folder, DATA), 'utf8').catch(() => '')).startsWith(BEGIN);
  if (existsSync(folder) && !ours && (await readdir(folder)).length)
    throw new Error(`${folder} isn’t empty. Choose a new folder.`);
}

/** `address` is where the page will live. Link previews need it to find their picture. */
export async function share(
  project: Project,
  album: Album,
  camera: Camera,
  folder: string,
  address?: string
): Promise<{ count: number; picture: (v: Version, view: number) => string | null }> {
  await checkFolder(folder);
  const { versions, views } = album.timeline;
  if (!versions.length) throw new Error('There are no screenshots to share.');
  await rm(join(folder, PICTURES), { recursive: true, force: true });
  await mkdir(join(folder, PICTURES), { recursive: true });

  // Many versions look the same on some page, so every picture is saved once.
  const names = new Map<string, string>(),
    below = new Map<string, string>(),
    looks: Shared[][] = versions.map(v => v.looks.map(look => look && { ...look, picture: null, open: null }));
  const save = async (png: Buffer, more: Map<string, string>) => {
    const print = createHash('sha256').update(png).digest('hex').slice(0, 16),
      name = `${print}.webp`;
    if (!names.has(print) && !below.has(print)) {
      more.set(print, name);
      await writeFile(join(folder, PICTURES, name), await camera.shrink(png));
    }
    return name;
  };
  // A few at a time, because every picture needs a lot of memory while it is made smaller.
  const jobs = versions.flatMap((v, i) =>
    v.looks.flatMap((look, view) => (look?.picture ? [{ v, i, view, look }] : []))
  );
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const { v, i, view, look } = job,
          { png, rest } = await album.whole(v.sha, view);
        looks[i]![view] = {
          ...look,
          picture: await save(png, names),
          ...(rest && { rest: await save(rest, below) }),
          open: !project.hidden && look.open?.startsWith('https://') ? look.open : null
        };
      }
    })
  );

  // Any two versions can be compared on the page, so every pair is worked out now. Comparing whole pages
  // takes long when there are many, so those closest to each other come first. For the others, words tell
  // what changed below the first screen.
  const between: Record<string, Change[]>[] = [];
  for (const view of views.keys()) {
    const pairs: (typeof between)[number] = (between[view] = {}),
      high = (v: Version) => v.looks[view]?.tall ?? 0;
    for (let apart = 1, left = AFFORDED; apart < versions.length; apart++)
      for (const [i, a] of versions.slice(0, -apart).entries()) {
        const b = versions[i + apart]!,
          points = high(a) + high(b),
          deep = points <= left;
        if (deep) left -= points;
        const found = await album.compare(a.sha, b.sha, view, deep);
        if (found)
          pairs[a.sha.slice(0, 12) + b.sha.slice(0, 12)] = found.map(({ type, text, loud, boxes, was, now }) => ({
            type,
            text,
            loud,
            boxes: few(boxes),
            ...(was && { was: few(was) }),
            ...(now && { now: few(now) })
          }));
      }
  }

  const live = versionBy(project.commits, versions)(project.live);
  const data = {
    repo: project.repo,
    branch: project.branch,
    link: project.hidden ? null : `https://github.com/${project.repo}`,
    count: project.commits.length,
    ready: true,
    failed: [],
    views: views.map(v => ({ ...v, name: hidden(v.name), steps: v.steps.map(hidden) })),
    between,
    things: views.map((_, view) => album.things(view)),
    words: views.map((_, view) => album.words(view)),
    commits: versions.map(v => v.sha),
    live: live === null ? null : versions[live]!.sha,
    versions: versions.map((v, i) => ({
      sha: v.sha,
      date: v.date,
      title: v.title,
      unseen: v.unseen.map(() => ''),
      looks: looks[i]!
    }))
  };
  await writeFile(join(folder, DATA), `${BEGIN}${JSON.stringify(data)};\n`);

  const name = clean(project.repo.split('/')[1]!),
    about = `Screenshots of ${versions.length} versions of ${name}, and what changed in each one.`;
  const cover = looks.findLast(l => l[0]?.picture)?.[0]?.picture,
    picture = address && cover && new URL(`${PICTURES}/${cover}`, address.replace(/\/?$/, '/')).href;
  const head = `<title>The history of ${name}</title>
<meta name="description" content="${about}">
<meta property="og:title" content="The history of ${name}">
<meta property="og:description" content="${about}">
<meta property="og:type" content="website">${
    picture
      ? `
<meta property="og:url" content="${clean(address)}">
<meta property="og:image" content="${clean(picture)}">
<meta name="twitter:card" content="summary_large_image">`
      : ''
  }
<script src="${DATA}"></script>`;
  const page = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  if (!/<title>[^<]*<\/title>/.test(page)) throw new Error('The page of Lookback has no title.');
  await writeFile(
    join(folder, 'index.html'),
    page.replace(/<title>[^<]*<\/title>/, () => head)
  );
  await copyFile(new URL('../src/engine.wasm', import.meta.url), join(folder, 'engine.wasm'));
  await copyFile(new URL('../engine/LICENSE-pixelmatch', import.meta.url), join(folder, 'engine-license.txt'));
  const at = new Map(versions.map((v, i) => [v.sha, looks[i]!]));
  return {
    count: names.size,
    picture: (v, view) => {
      const name = at.get(v.sha)?.[view]?.picture;
      return address && name ? new URL(`${PICTURES}/${name}`, address.replace(/\/?$/, '/')).href : null;
    }
  };
}
