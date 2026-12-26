// Saves a history as a plain web page that works anywhere, without Lookback or GitHub. Only what the
// page needs goes in: no names of people, no reasons of failed builds, no code.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Camera } from './capture.ts';
import type { Change } from './diff.ts';
import type { Project } from './github.ts';
import type { Album } from './timeline.ts';

const DATA = 'history.js', PICTURES = 'pictures';
const clean = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

/** Says no before the long work starts, so that nothing of the person's is ever overwritten. */
export async function checkFolder(folder: string): Promise<void> {
  if (existsSync(folder) && !existsSync(join(folder, DATA)) && (await readdir(folder)).length) throw new Error(`${folder} has other things in it. Choose a new folder.`);
}

/** `address` is where the page will live. Link previews need it to find their picture. */
export async function share(project: Project, album: Album, camera: Camera, folder: string, address?: string): Promise<number> {
  await checkFolder(folder);
  const { versions } = album.timeline;
  if (!versions.length) throw new Error('There are no pictures to share.');
  await rm(join(folder, PICTURES), { recursive: true, force: true });
  await mkdir(join(folder, PICTURES), { recursive: true });
  await Promise.all(versions.map(async v => { await writeFile(join(folder, PICTURES, `${v.sha.slice(0, 12)}.webp`), await camera.shrink(await album.picture(v.sha))); }));

  // Any two versions can be compared on the page, so every pair is worked out now.
  const between: Record<string, Pick<Change, 'type' | 'text' | 'loud'>[]> = {};
  for (const [i, a] of versions.entries()) for (const b of versions.slice(i + 1)) between[a.sha.slice(0, 12) + b.sha.slice(0, 12)] = (await album.compare(a.sha, b.sha) ?? []).map(({ type, text, loud }) => ({ type, text, loud }));

  const order = project.commits.map(c => c.sha), liveAt = project.live ? order.indexOf(project.live) : -1;
  const data = {
    repo: project.repo, branch: project.branch, link: project.hidden ? null : `https://github.com/${project.repo}`, count: order.length, ready: true, failed: [], between,
    commits: versions.map(v => v.sha), live: liveAt < 0 ? null : versions.findLast(v => order.indexOf(v.sha) <= liveAt)?.sha ?? null,
    versions: versions.map(v => ({ sha: v.sha, date: v.date, title: v.title, changes: v.changes, differs: v.differs, unseen: v.unseen.map(() => ''), alone: v.alone, open: v.open?.startsWith('https://') ? v.open : null }))
  };
  await writeFile(join(folder, DATA), `window.LOOKBACK = ${JSON.stringify(data)};\n`);

  const name = clean(project.repo.split('/')[1]!), about = `${versions.length} versions of ${name}, from the first to the latest. See what changed in each one.`;
  const picture = address && new URL(`${PICTURES}/${versions.at(-1)!.sha.slice(0, 12)}.webp`, address.replace(/\/?$/, '/')).href;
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
  return versions.length;
}
