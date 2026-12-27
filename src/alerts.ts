// Tells people on GitHub when something they would miss is gone: opens an issue with what was lost
// and in which version, and closes it when the thing is back.
import { readFile, writeFile } from 'node:fs/promises';
import type { Project } from './github.ts';
import { plain } from './markdown.ts';
import type { Checked } from './promises.ts';
import { repeats, type Album, type Version, type View } from './timeline.ts';

/** Where issues are written. */
export const MARK = 'lookback:alert';
export interface Desk {
  /** An issue that Lookback already wrote about a version. What it remembers may get lost. */
  find(sha: string): Promise<number | null>;
  open(title: string, body: string): Promise<number>;
  close(issue: number, comment: string): Promise<void>;
}
type Open = { issue: number; view: string; who: string[] };
type State = { last: string; date: string; open: Open[] };

const place = (v: View) => `${v.name}${v.screen === 'phone' ? ' on a phone' : ''}`;
const id = (v: View) => `${v.name} ${v.screen}`;

function letter(
  project: Project,
  album: Album,
  version: Version,
  before: Version | undefined,
  picture?: (v: Version, view: number) => string | null,
  torn: Checked[] = []
): { title: string; body: string; who: Omit<Open, 'issue'>[]; closes: boolean } | null {
  const { views } = album.timeline,
    lines: string[] = [],
    pictures: string[] = [],
    who: Omit<Open, 'issue'>[] = [];
  let title = '',
    closes = true;
  for (const [i, look] of version.looks.entries()) {
    const loud = look?.changes.filter(c => c.loud) ?? [];
    // What is lost by day is lost in the dark too.
    if (!loud.length || repeats(views, version.looks, i)) continue;
    const say = (c: (typeof loud)[number]) => (c.type === 'gone' ? `${c.text} is gone` : c.text);
    title ||= `${say(loud[0]!)}${views[i]!.screen === 'phone' ? ' on phones' : ''}`;
    lines.push(...loud.map(c => `- **${plain(place(views[i]!))}:** ${plain(say(c))}`));
    const lost = loud.flatMap(c => c.who ?? []);
    // An error or a blocked way is not a thing that can be seen coming back.
    if (loud.some(c => !c.who)) closes = false;
    if (lost.length) who.push({ view: id(views[i]!), who: lost });
    const was = before && picture?.(before, i),
      is = picture?.(version, i);
    if (was && is)
      pictures.push(
        `| ${plain(place(views[i]!))}, before | After |\n| --- | --- |\n| ![Before](${was}) | ![After](${is}) |`
      );
  }
  // Somebody said that this must stay, so it is told whatever else happened.
  for (const p of torn) {
    lines.push(`- **${plain(p.page)}:** ${plain(p.text)} must stay, but ${plain(p.why ?? 'it does not')}`);
    title ||= `${p.text}: ${p.why}`;
    closes = false;
  }
  if (!title) return null;
  return {
    closes,
    title: title.replace(/@/g, '@\u200b').slice(0, 200),
    who,
    body: `The version “${plain(version.title)}” (${version.sha}) lost something people may need:

${lines.join('\n')}
${pictures.length ? `\n${pictures.join('\n\n')}\n` : ''}
If that was the plan, close this issue. If not, \`npx github:meruw/lookback ${project.repo} --restore\` takes out this one change, or goes back to the version before.

<sub>Written by [Lookback](https://github.com/meruw/lookback).${closes ? ' It closes this issue by itself when everything is back.' : ''}</sub>\n<!-- ${MARK} ${version.sha} -->`
  };
}

/** Looks at the versions that came since the last time. The first time there is nothing to compare
 * with, so it only remembers where it is. */
export async function raise(
  project: Project,
  album: Album,
  desk: Desk,
  file: string,
  picture?: (v: Version, view: number) => string | null,
  promises: Checked[] = []
): Promise<{ opened: number[]; closed: number[] }> {
  const state = await readFile(file, 'utf8').then(
      t => JSON.parse(t) as State,
      () => null
    ),
    order = project.commits.map(c => c.sha),
    { versions, views } = album.timeline;
  // After a merge, the version of the last time may no longer be in line. Then its date tells.
  const opened: number[] = [],
    closed: number[] = [],
    since = !state
      ? -1
      : order.includes(state.last)
        ? order.indexOf(state.last)
        : project.commits.findLastIndex(c => new Date(c.date) <= new Date(state.date)),
    open = state?.open ?? [],
    newest = versions.length - 1;
  const save = (last: string) =>
    writeFile(file, JSON.stringify({ last, date: project.commits[order.indexOf(last)]!.date, open }));
  const torn = promises.filter(p => p.state === 'broken' && p.since && order.indexOf(p.since.sha) > since);
  if (state)
    for (const [i, v] of versions.entries()) {
      if (order.indexOf(v.sha) <= since) continue;
      const text = letter(
        project,
        album,
        v,
        versions[i - 1],
        picture,
        torn.filter(p => p.since!.sha === v.sha)
      );
      if (!text) continue;
      const before = await desk.find(v.sha),
        issue = before ?? (await desk.open(text.title, text.body));
      if (before === null) opened.push(issue);
      if (text.closes && !open.some(o => o.issue === issue)) open.push(...text.who.map(w => ({ issue, ...w })));
      // Remembered at once, so that nothing is said twice if the rest goes wrong.
      await save(v.sha);
    }
  // A commit that nobody would notice may push something down that must be seen at once.
  if (state)
    for (const sha of new Set(torn.map(p => p.since!.sha))) {
      if (versions.some(v => v.sha === sha)) continue;
      const some = torn.filter(p => p.since!.sha === sha),
        text = letter(
          project,
          album,
          { ...some[0]!.since!, author: '', unseen: [], looks: [] },
          undefined,
          undefined,
          some
        )!;
      if ((await desk.find(sha)) === null) opened.push(await desk.open(text.title, text.body));
    }
  const back = (o: Open) => {
    const view = views.findIndex(v => id(v) === o.view);
    return view >= 0 && o.who.every(w => album.present(view).has(w));
  };
  for (const issue of new Set(open.map(o => o.issue))) {
    if (!open.filter(o => o.issue === issue).every(back)) continue;
    // Somebody may have deleted it. That is an end too.
    const end = await desk
      .close(issue, `Everything is back since “${plain(versions[newest]!.title)}” (${versions[newest]!.sha}).`)
      .then(
        () => 'closed',
        (e: unknown) =>
          /HTTP 4(04|10)/.test(`${String(e)} ${(e as { stderr?: string }).stderr ?? ''}`) ? 'gone' : 'later'
      );
    // GitHub did not answer. The next time is soon enough, but it must not be forgotten.
    if (end === 'later') continue;
    if (end === 'closed') closed.push(issue);
    open.splice(0, open.length, ...open.filter(o => o.issue !== issue));
  }
  await save(order.at(-1)!);
  return { opened, closed };
}
