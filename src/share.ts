// Saves a history as a plain web page that works anywhere, without Lookback or GitHub. Only what the
// page needs goes in: no names of people, no reasons of failed builds, no code.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Camera } from './capture.ts';
import type { Change } from './diff.ts';
import type { Project } from './github.ts';
import type { Album, Version } from './timeline.ts';

const DATA = 'history.js', PICTURES = 'pictures';
const clean = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

/** Says no before the long work starts, so that nothing of the person's is ever overwritten. */
export async function checkFolder(folder: string): Promise<void> {
  if (existsSync(folder) && !existsSync(join(folder, DATA)) && (await readdir(folder)).length) throw new Error(`${folder} has other things in it. Choose a new folder.`);
}

/** `address` is where the page will live. Link previews need it to find their picture. */
export async function share(project: Project, album: Album, camera: Camera, folder: string, address?: string): Promise<{ count: number; picture: (v: Version, view: number) => string | null }> {
  await checkFolder(folder);
  const { versions, views } = album.timeline;
  if (!versions.length) throw new Error('There are no pictures to share.');
  await rm(join(folder, PICTURES), { recursive: true, force: true });
  await mkdir(join(folder, PICTURES), { recursive: true });

  // Many versions look the same on some page, so every picture is saved once.
  const names = new Map<string, string>(), looks = await Promise.all(versions.map(v => Promise.all(v.looks.map(async (look, view) => {
    if (!look?.picture) return look && { ...look, picture: null, open: null };
    const png = await album.picture(v.sha, view), print = createHash('sha256').update(png).digest('hex').slice(0, 16), name = `${print}.webp`;
    if (!names.has(print)) { names.set(print, name); await writeFile(join(folder, PICTURES, name), await camera.shrink(png)); }
    return { ...look, picture: name, open: look.open?.startsWith('https://') ? look.open : null };
  }))));

  // Any two versions can be compared on the page, so every pair is worked out now.
  const between: Record<string, Pick<Change, 'type' | 'text' | 'loud'>[]>[] = [];
  for (const view of views.keys()) {
    const pairs: typeof between[number] = between[view] = {};
    for (const [i, a] of versions.entries()) for (const b of versions.slice(i + 1)) {
      const found = await album.compare(a.sha, b.sha, view);
      if (found) pairs[a.sha.slice(0, 12) + b.sha.slice(0, 12)] = found.map(({ type, text, loud }) => ({ type, text, loud }));
    }
  }

  const order = project.commits.map(c => c.sha), liveAt = project.live ? order.indexOf(project.live) : -1;
  const data = {
    repo: project.repo, branch: project.branch, link: project.hidden ? null : `https://github.com/${project.repo}`, count: order.length, ready: true, failed: [], views, between, things: views.map((_, view) => album.things(view)),
    commits: versions.map(v => v.sha), live: liveAt < 0 ? null : versions.findLast(v => order.indexOf(v.sha) <= liveAt)?.sha ?? null,
    versions: versions.map((v, i) => ({ sha: v.sha, date: v.date, title: v.title, unseen: v.unseen.map(() => ''), looks: looks[i]! }))
  };
  await writeFile(join(folder, DATA), `window.LOOKBACK = ${JSON.stringify(data)};\n`);

  const name = clean(project.repo.split('/')[1]!), about = `${versions.length} versions of ${name}, from the first to the latest. See what changed in each one.`;
  const cover = looks.findLast(l => l[0]?.picture)?.[0]?.picture, picture = address && cover && new URL(`${PICTURES}/${cover}`, address.replace(/\/?$/, '/')).href;
  const head = `<title>The history of ${name}</title>
<meta name="description" content="${about}">
<meta property="og:title" content="The history of ${name}">
<meta property="og:description" content="${about}">
<meta property="og:type" content="website">${picture ? `
<meta property="og:url" content="${clean(address!)}">
<meta property="og:image" content="${clean(picture)}">
<meta name="twitter:card" content="summary_large_image">` : ''}
<script src="${DATA}"></script>`;
  const page = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  if (!/<title>[^<]*<\/title>/.test(page)) throw new Error('The page of Lookback has no title.');
  await writeFile(join(folder, 'index.html'), page.replace(/<title>[^<]*<\/title>/, () => head));
  await copyFile(new URL('../src/engine.wasm', import.meta.url), join(folder, 'engine.wasm'));
  const at = new Map(versions.map((v, i) => [v.sha, looks[i]!]));
  return { count: names.size, picture: (v, view) => { const name = at.get(v.sha)?.[view]?.picture; return address && name ? new URL(`${PICTURES}/${name}`, address.replace(/\/?$/, '/')).href : null; } };
}
