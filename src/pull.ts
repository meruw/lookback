// Says on a pull request how the app would look with it: pictures of before and after, what changes in
// plain words, and what would break. There is one comment for each pull request, and it is brought up
// to date when more work arrives.
import type { Camera } from './capture.ts';
import type { Box, Change } from './diff.ts';
import type { Project } from './github.ts';
import { plain } from './markdown.ts';
import { Refusal } from './turn.ts';
import { NOTICEABLE, repeats, type Album, type View } from './timeline.ts';
import type { Idea } from './tryouts.ts';

/** The part of GitHub that this needs. */
export interface Desk {
  /** The comment that Lookback wrote there before. */
  said(pull: number): Promise<number | null>;
  /** Puts a sign next to a commit, which everybody sees on its pull request. */
  judge?(sha: string, state: 'success' | 'failure', text: string, url: string | null): Promise<void>;
  /** Writes a comment, or a new text in an older one. Answers with its address. */
  say(pull: number, body: string, comment: number | null): Promise<string>;
  keepAll(pictures: { name: string; data: Buffer }[]): Promise<string[]>;
}

export const MARK = '<!-- lookback:pull -->';
/** More pictures than this make a comment that nobody scrolls through. */
const VIEWS = 4,
  LINES = 12,
  RINGS = 8;
const LABEL = { gone: 'Gone', new: 'New', changed: 'Changed' };
const place = (v: View) => `${v.name}${v.screen === 'phone' ? ', on a phone' : ''}`;

type Side = { view: number; which: 'before' | 'after'; sha: string; rings: Box[]; aim: Box | null };
/** `text` has `picture:0` and so on where the addresses of the pictures belong. */
export type Letter = { text: string; pictures: Side[] };

/** Reasons come from tools that name folders of this computer. Those are nobody else's business. */
export const tidy = (why: string) =>
  why.replace(
    /(["'`(]?)(?:file:\/\/\/?)?(?:[A-Za-z]:(?:\\\\|[\\/])|\/(?:home|Users|root|tmp|var|private|opt|mnt|github|__w|workspace)\/)[^\s"'`)]*[\\/]([^\s"'`)\\/]+)/g,
    '$1$2'
  );
/** Building is a setting of the person who looks, so it says nothing about the pull request. */
export const unbuilt = (idea: Idea) => /--build\b/.test(idea.broken ?? '');

/** What to say about it, or nothing when nobody could see a difference. */
export function letter(project: Project, album: Album, idea: Idea): Letter | null {
  const { views, versions } = album.timeline,
    now = versions.at(-1),
    lines: string[] = [],
    pictures: Side[] = [],
    after = idea.tip.slice(0, 7);
  const end = (body: string[]) =>
    `${body.join('\n\n')}\n\n<sub>Pictures by [Lookback](https://github.com/meruw/lookback) of ${after}${idea.made ? `, together with the newest version of ${plain(project.branch)}` : ''}. \`npx github:meruw/lookback ${project.repo}\` opens both on your computer.</sub>\n${MARK}`;
  const clash =
    idea.state === 'clash'
      ? [
          `> [!NOTE]\n> ${plain(idea.why ?? 'The app changed in the same places since then.')} So this is about the branch by itself, without the newest changes.`
        ]
      : [];
  if (idea.state === 'failed' || idea.broken !== null)
    return {
      pictures,
      text: end([
        `### With this pull request, the app cannot be shown`,
        ...clash,
        plain(tidy(idea.broken ?? idea.why ?? 'It did not open.'))
      ])
    };
  const torn = idea.vows.filter(v => v.does === 'breaks'),
    mended = idea.vows.filter(v => v.does === 'repairs');
  if (idea.state === 'same' && !idea.verdict.length && !idea.lost.length && !torn.length) return null;

  const seen = views.map((v, view) => ({
    v,
    view,
    look: idea.looks[view] ?? null,
    verdict: idea.verdict.filter(o => o.view === view),
    lost: idea.lost.find(l => l.view === view) ?? null
  }));
  const moved = seen.filter(
    ({ look, verdict, view, ...s }) =>
      (look && (look.changes.length || look.differs >= NOTICEABLE) && !repeats(views, idea.looks, view)) ||
      verdict.length ||
      s.lost
  );
  if (!moved.length && !torn.length) return null;
  // What somebody said must stay comes first, before anything that is only different.
  const calm = idea.vows.filter(v => v.does === 'keeps'),
    renamed = idea.vows.filter(v => v.says),
    blind = idea.vows.filter(v => v.does === 'still' || v.does === 'unsure');
  const vows = [
    ...(torn.length
      ? [
          `> [!CAUTION]\n> **${torn.length === 1 ? 'Something that must stay would be lost' : `${torn.length} things that must stay would be lost`}**\n${torn.map(v => `> - ${plain(v.text)}: ${plain(v.why ?? '')}`).join('\n')}`
        ]
      : []),
    ...(mended.length ? [mended.map(v => `- Back again, as promised: ${plain(v.text)}`).join('\n')] : [])
  ];
  for (const [n, { v, view, look, verdict, lost: dark }] of moved.entries()) {
    const changes = look?.changes ?? [],
      boxes = (which: (c: Change) => boolean, of: (c: Change) => Box[] | undefined) =>
        changes
          .filter(which)
          .flatMap(c => of(c) ?? [])
          .filter(b => b[2] * b[3] < v.width * v.height * 0.6);
    const fresh = boxes(
        c => c.type !== 'gone',
        c => c.boxes
      ),
      lost = boxes(
        c => c.type === 'gone',
        c => c.boxes
      ),
      wrong = verdict.filter(o => !o.fixed);
    const part = [`#### ${plain(place(v))}`];
    if (dark)
      part.push(
        `> [!WARNING]\n> This page can be seen today, but not with this pull request. ${plain(tidy(dark.why))}`
      );
    if (n < VIEWS) {
      const was = now?.looks[view]?.picture ? now.sha : null,
        is = look?.picture ? idea.shown : null,
        one = (side: Omit<Side, 'view'>, text: string) => {
          pictures.push({ view, ...side });
          return `<img src="picture:${pictures.length - 1}" alt="${text}"${v.screen === 'phone' ? ' width="280"' : ''}>`;
        };
      // Both sides show the same part of the page, so that they can be compared.
      const top =
        fresh[0] ??
        wrong.find(o => o.box)?.box ??
        boxes(
          c => c.type === 'gone',
          c => c.now ?? c.boxes
        )[0] ??
        null;
      const left =
          was && one({ which: 'before', sha: was, rings: lost.slice(0, RINGS), aim: lost[0] ?? top }, 'The app today'),
        right =
          is &&
          one({ which: 'after', sha: is, rings: fresh.slice(0, RINGS), aim: top }, 'The app with this pull request');
      if (left && right) part.push(`| Today | With this pull request |\n| --- | --- |\n| ${left} | ${right} |`);
      else if (left ?? right) part.push(`${left ?? right}`);
    }
    const loud = (c: { loud: boolean }) => (c.loud ? '**' : '');
    if (changes.length)
      part.push(
        [
          ...changes.slice(0, LINES).map(c => `- ${LABEL[c.type]}: ${loud(c)}${plain(c.text)}${loud(c)}`),
          ...(changes.length > LINES ? [`- And ${changes.length - LINES} more`] : [])
        ].join('\n')
      );
    else if (look && look.differs >= NOTICEABLE)
      part.push(
        `The same content, but ${Math.max(1, Math.round(look.differs * 100))}% of the picture looks different.`
      );
    if (wrong.length)
      part.push(
        `> [!WARNING]\n${wrong
          .slice(0, LINES)
          .map(o => `> Not right with it: ${plain(o.text)}`)
          .join('\n>\n')}`
      );
    const right = verdict.filter(o => o.fixed);
    if (right.length)
      part.push(
        right
          .slice(0, LINES)
          .map(o => `- Solved: ${plain(o.text)}`)
          .join('\n')
      );
    lines.push(part.join('\n\n'));
  }
  const still = seen
    .filter(s => s.look && !moved.includes(s) && !repeats(views, idea.looks, s.view))
    .map(s => place(s.v));
  return {
    pictures,
    text: end([
      '### How your app looks with this pull request',
      ...clash,
      ...vows,
      ...lines,
      ...(!torn.length && calm.length
        ? [`What must stay is still there: ${calm.length === 1 ? plain(calm[0]!.text) : `${calm.length} things`}.`]
        : []),
      ...(renamed.length || blind.length
        ? [
            [
              ...renamed.map(v => `- ${plain(v.text)}: it says “${plain(v.says!)}” now`),
              ...blind.map(
                v =>
                  `- ${v.does === 'still' ? 'Not right before either' : 'Could not be checked'}: ${plain(v.text)}: ${plain(v.why ?? '')}`
              )
            ].join('\n')
          ]
        : []),
      ...(still.length ? [`Nothing changes on ${still.map(plain).join('; ')}.`] : [])
    ])
  };
}

/** Takes the pictures of a letter, with rings around what is gone on one side and what is new on the other. */
async function draw(
  album: Album,
  camera: Camera,
  { pictures }: Letter,
  name: string
): Promise<{ name: string; data: Buffer }[]> {
  const out: { name: string; data: Buffer }[] = [];
  for (const [i, { view, which, sha, rings, aim }] of pictures.entries())
    out.push({
      name: `${name}-${i}-${which}.webp`,
      data: await camera.circle(
        await album.whole(sha, view),
        rings,
        album.timeline.views[view]!.width,
        'image/webp',
        aim
      )
    });
  return out;
}

/** Writes it down. Without a difference there is no new comment, but an old one is not left with
 * pictures of something that is no longer true. */
export async function report(parts: {
  project: Project;
  album: Album;
  idea: Idea;
  studio: () => Promise<Camera>;
  desk: Desk;
  pull: number;
}): Promise<string | null> {
  if (unbuilt(parts.idea))
    throw new Refusal('This app has to be built first, and building is off. So there are no pictures to put there.');
  const { project, album, idea, studio, desk, pull } = parts,
    said = letter(project, album, idea),
    before = await desk.said(pull);
  if (!said)
    return before === null
      ? null
      : desk.say(
          pull,
          `### Nothing you can see changes with this pull request\n\n<sub>Checked by [Lookback](https://github.com/meruw/lookback) at ${idea.tip.slice(0, 7)}.</sub>\n${MARK}`,
          before
        );
  let urls: string[] = [];
  if (said.pictures.length) {
    const camera = await studio();
    try {
      urls = await desk.keepAll(await draw(album, camera, said, `pull-${pull}-${Date.now().toString(36)}`));
    } finally {
      await camera.close();
    }
  }
  return desk.say(
    pull,
    said.text.replace(/"picture:(\d+)"/g, (_, n: string) => `"${urls[Number(n)]}"`),
    before
  );
}

/** The same without pictures, for places that cannot show them. */
export const words = (text: string) =>
  text
    .replace(/\n\n<sub>[^]*$/, '')
    .replace(/\| Today \| With this pull request \|\n\| --- \| --- \|\n.*\n\n?/g, '')
    .replace(/<img [^>]*>\n\n?/g, '');
