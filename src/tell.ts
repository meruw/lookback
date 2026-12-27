// What the terminal says about a history: how much of it there is, every version in words, and what is not right.
import { LABEL } from './diff.ts';
import type { Session } from './session.ts';
import { NOTICEABLE, repeats, type Timeline, type Trouble, type View } from './timeline.ts';

export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const short = (sha: string) => sha.slice(0, 7);
const day = (date: string) => date.slice(0, 10);

/** How it went, and what could not be shown. */
export function sum({ project, album, answers }: Session, seconds: number): string[] {
  const { versions, failed, views, hint } = album.timeline;
  const out = [
    `${count(project.commits.length, 'commit', 'commits')} became ${count(versions.length, 'version', 'versions')} with visible changes, in ${seconds.toFixed(1)} s.`
  ];
  const alone = versions.filter(v => v.looks.some(l => l?.alone)).length;
  if (alone)
    out.push(
      `  ${alone} of them are missing data because their server isn’t running.${answers ? '' : ' Use --record to add it.'}`
    );
  // One reason is told once, however many versions it keeps away.
  const whys = new Map<string, string[]>();
  for (const f of failed) whys.set(f.why, [...(whys.get(f.why) ?? []), short(f.sha)]);
  for (const [why, all] of whys)
    out.push(
      all.length > 3
        ? `  No screenshot for ${all.length} commits, from ${all[0]} to ${all.at(-1)}: ${why}`
        : `  No screenshot for ${all.join(', ')}: ${why}`
    );
  for (const view of views)
    if (view.lost)
      out.push(
        `  ${view.name}: “${view.lost}” wasn’t found in any version, so these screenshots show a different screen.`
      );
  if (hint) out.push(`  ${hint.text}${hint.option ? ` Try: ${hint.option}` : ''}`);
  return out;
}

/** Every version, and what changed there. Screens where the same happened are named together. */
export function history({ views, versions }: Timeline): string[] {
  const out: string[] = [];
  for (const [n, v] of versions.entries()) {
    out.push(`\n${day(v.date)}  ${short(v.sha)}  ${v.title}`);
    if (v.after)
      out.push(
        `   The change may also come from ${v.after === 1 ? 'the previous commit' : `one of the ${v.after} previous commits`}, which couldn’t be opened`
      );
    const said = new Map<string, View[]>();
    // Before the first one there is nothing to compare it with.
    for (const [i, view] of n ? views.entries() : []) {
      const look = v.looks[i];
      if (!look || repeats(views, v.looks, i) || (!look.changes.length && look.differs < NOTICEABLE)) continue;
      const lines = look.changes.length
        ? look.changes.map(c => `   ${LABEL[c.type].padEnd(8)}${c.text}`)
        : [`   Same content, but ${Math.max(1, Math.round(look.differs * 100))}% of the screenshot is different`];
      const text = lines.join('\n');
      said.set(text, [...(said.get(text) ?? []), view]);
    }
    for (const [text, where] of said) out.push(...(views.length > 1 ? [` ${places(where)}`] : []), text);
    if (v.unseen.length) out.push(`   + ${count(v.unseen.length, 'commit', 'commits')} without visible changes`);
  }
  return out;
}
function places(views: View[]): string {
  const names = new Map<string, string[]>();
  for (const v of views) names.set(v.name, [...(names.get(v.name) ?? []), v.screen]);
  return [...names].map(([name, screens]) => `${name}, ${screens.join(' and ')}`).join('; ');
}

/** What is wrong today, and since when. The same thing many times is told once. */
export function wrong({ album }: Session): string[] {
  const { views } = album.timeline;
  const out: string[] = [];
  for (const [i, view] of views.entries()) {
    const lines = new Map<string, { t: Trouble; n: number }>();
    for (const t of album.checkup(i)) {
      if (t.until !== null) continue;
      const key = `${t.text} ${t.began.sha}`;
      lines.set(key, { t, n: (lines.get(key)?.n ?? 0) + 1 });
    }
    if (lines.size && views.length > 1) out.push(` ${view.name}, ${view.screen}`);
    for (const { t, n } of lines.values())
      out.push(`   since ${day(t.began.date)}  ${short(t.began.sha)}  ${t.text}${n > 1 ? ` (${n} times)` : ''}`);
  }
  return out.length ? ['\nProblems', ...out] : [];
}

/** What people said must stay, and is not there. */
export async function torn({ promises }: Session): Promise<string[]> {
  const broken = (await promises.list().catch(() => [])).filter(p => p.state === 'broken');
  if (!broken.length) return [];
  return [
    '\nMissing required elements',
    ...broken.map(p => `   since ${day(p.since!.date)}  ${short(p.since!.sha)}  ${p.text}: ${p.why}`)
  ];
}
