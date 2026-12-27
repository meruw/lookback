// The picture of an app for its README: how it looks today, in the frame of a window, with a phone in
// front of it. It lives on a branch of its own, so its address stays the same and the picture does not
// get old.
import { createHash } from 'node:crypto';
import type { Camera } from './capture.ts';
import type { Project } from './github.ts';
import type { Album } from './timeline.ts';
import { Refusal } from './turn.ts';

/** Raise when the frame changes, so that pictures that are out there are made again. */
const EDITION = 1;
export const BRANCH = 'lookback',
  FILE = 'app.webp';

/** What is on that branch now. `ours` is false when somebody else uses a branch with this name. */
export type Hung = { print: string | null; ours: boolean } | null;
/** The part of GitHub that this needs. */
export interface Desk {
  hung(): Promise<Hung>;
  /** Puts the picture there, in place of the one before. */
  hang(picture: Buffer, print: string, message: string): Promise<void>;
}

/** The newest version of the first page that people can see, on every screen it was taken on. */
function newest(album: Album): { sha: string; computer: number; phone: number } | null {
  const { views, versions } = album.timeline,
    page = views[0]?.name,
    view = (screen: string) => views.findIndex(v => v.name === page && v.screen === screen),
    computer = view('computer'),
    phone = view('phone');
  const v = versions.findLast(v => v.looks[computer]?.picture ?? v.looks[phone]?.picture);
  return v
    ? { sha: v.sha, computer: v.looks[computer]?.picture ? computer : -1, phone: v.looks[phone]?.picture ? phone : -1 }
    : null;
}

/** Tells one picture from another without making it. */
export async function print(album: Album): Promise<string | null> {
  const now = newest(album);
  if (!now) return null;
  const hash = createHash('sha256').update(`${EDITION}`);
  for (const view of [now.computer, now.phone]) hash.update(view < 0 ? '-' : await album.picture(now.sha, view));
  return hash.digest('hex').slice(0, 16);
}

/** A picture for chats: the first screen of a page in a window, on its own color. They want it twice as wide as
 * high, and not heavy. */
export async function banner(album: Album, camera: Camera, view = 0): Promise<Buffer> {
  const { versions, views } = album.timeline,
    v = versions.findLast(v => v.looks[view]?.picture),
    { width = 1280, height = 800 } = views[view] ?? {};
  if (!v) throw new Refusal('There is no picture of this page yet.');
  const page = await camera.stage();
  try {
    await page.setViewportSize({ width: 1200, height: 630 });
    await page.setContent(
      `<!doctype html><style>*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;overflow:hidden;display:grid;place-items:start center;padding-top:56px;background:#e9e9ec}div{width:1040px;border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 30px 80px #0004,0 0 0 1px #0002}i{display:block;height:34px;background:#f7f7f8;border-bottom:1px solid #0001}img{display:block;width:100%}</style><div><i></i><img></div>`
    );
    await page.evaluate(
      async ({ data, ratio }) => {
        const img = document.querySelector('img')!;
        img.src = data;
        await img.decode();
        // The color that the edges of the app have, so that both belong together.
        const c = new OffscreenCanvas(8, 1).getContext('2d')!;
        c.drawImage(img, 0, 0, img.naturalWidth, img.naturalWidth * ratio, 0, 0, 8, 1);
        const [r, g, b] = c.getImageData(0, 0, 1, 1).data as unknown as [number, number, number],
          light = 0.299 * r + 0.587 * g + 0.114 * b,
          mix = (n: number) => Math.round(light > 200 ? n * 0.86 : n + (255 - n) * 0.16);
        document.body.style.background = `rgb(${mix(r)},${mix(g)},${mix(b)})`;
      },
      { data: `data:image/png;base64,${(await album.picture(v.sha, view)).toString('base64')}`, ratio: height / width }
    );
    return await page.screenshot({ type: 'jpeg', quality: 86 });
  } finally {
    await page.close();
  }
}

/** Draws it. The space around it is see-through, so it fits a light and a dark README. */
export async function portrait(
  album: Album,
  camera: Camera,
  type: 'image/webp' | 'image/png' = 'image/webp'
): Promise<Buffer> {
  const now = newest(album);
  if (!now) throw new Refusal('There is no picture of this app yet.');
  const at = async (view: number) =>
      view < 0 ? null : `data:image/png;base64,${(await album.picture(now.sha, view)).toString('base64')}`,
    computer = await at(now.computer),
    phone = await at(now.phone),
    page = await camera.stage();
  try {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(`<style>*{box-sizing:border-box}html,body{margin:0;background:transparent}#all{position:relative;width:1200px;padding:${computer ? '14px 78px 64px 22px' : '14px 40px 50px'}}img{display:block;width:100%}
      .window{border-radius:12px;overflow:hidden;background:#fff;box-shadow:0 0 0 1px #0000002e,0 16px 34px #00000038}.bar{height:34px;display:flex;align-items:center;gap:8px;padding-left:16px;background:#ececee;border-bottom:1px solid #0000001f}.bar i{width:11px;height:11px;border-radius:50%;background:#c4c4c8}
      .phone{${computer ? 'position:absolute;right:38px;bottom:42px;width:218px' : 'width:330px;margin:auto'};padding:8px;border-radius:32px;background:#161618;box-shadow:0 0 0 1px #ffffff40,0 14px 34px #00000059}.phone img{border-radius:25px}</style>
      <div id="all">${computer ? `<div class="window"><div class="bar"><i></i><i></i><i></i></div><img src="${computer}"></div>` : ''}${phone ? `<div class="phone"><img src="${phone}"></div>` : ''}</div>`);
    await page.evaluate(() => Promise.all([...document.images].map(i => i.decode())).then(() => true));
    const png = await page.locator('#all').screenshot({ omitBackground: true });
    return type === 'image/png' ? png : await camera.shrink(png);
  } finally {
    await page.close();
  }
}

/** Who will see it, and what of the person may be in it. */
export const warning = (project: Project, recorded: boolean) =>
  `${project.hidden ? 'Only people who can open the project see it.' : 'The project is public, so everybody can see it.'}${recorded ? ' It shows the data that you recorded.' : ''}`;
export const address = (repo: string) => `https://github.com/${repo}/blob/${BRANCH}/${FILE}?raw=true`;
/** What to write in the README. With an address of the app, the picture leads there. */
export function markdown(project: Project): string {
  const picture = `![How ${project.repo.split('/')[1]} looks today](${address(project.repo)})`;
  return project.url && /^https?:\/\/[^\s()]+$/.test(project.url) ? `[${picture}](${project.url})` : picture;
}

/** Puts the picture of today on GitHub, unless it is there already. Answers whether it had to. */
export async function hang(album: Album, camera: Camera, desk: Desk): Promise<boolean> {
  const [now, there] = await Promise.all([print(album), desk.hung()]),
    seen = newest(album);
  if (!now || !seen) throw new Refusal('There is no picture of this app yet.');
  if (there && !there.ours)
    throw new Refusal(
      `The project has a branch called ${BRANCH} that Lookback did not make. It is left alone, so there is no place for the picture.`
    );
  if (there?.print === now) return false;
  await desk.hang(
    await portrait(album, camera),
    now,
    `Show how the app looks at ${seen.sha.slice(0, 7)} [skip ci]\n\nMade with Lookback.\nPicture: ${now}`
  );
  return true;
}
