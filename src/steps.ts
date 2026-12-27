// Every commit that people can try, to find the one that broke something. A commit may break what a button
// does and change nothing that a picture shows, so these are commits and not only versions.
import type { Project } from './github.ts';
import type { Source } from './source.ts';
import { versionBy, type Album } from './timeline.ts';

export type Trial = {
  sha: string;
  date: string;
  title: string;
  author: string;
  /** The version that was on screen by then. */ version: number;
  /** Where to try it, or null when it cannot run here. */
  open: string | null;
  /** How many later commits left the app as it was. */ quiet: number;
};

export async function steps({
  project,
  source,
  album
}: {
  project: Project;
  source: Source;
  album: Album;
}): Promise<Trial[]> {
  const { versions, failed, views } = album.timeline,
    versionOf = versionBy(project.commits, versions),
    broken = new Set(failed.map(f => f.sha)),
    out: Trial[] = [],
    page = views[0]!.page;
  const prints = await Promise.all(project.commits.map(c => source.print(c.sha)));
  for (const [i, c] of project.commits.entries()) {
    const version = versionOf(c.sha);
    // Before the first version there was nothing to see, and so nothing to try.
    if (version === null || !prints[i]) continue;
    // A version always counts, also one that brought back older files.
    if (i && prints[i] === prints[i - 1] && out.length && versions[version]!.sha !== c.sha) {
      out.at(-1)!.quiet++;
      continue;
    }
    out.push({
      sha: c.sha,
      date: c.date,
      title: c.message.split('\n')[0]!.trim(),
      author: c.author,
      version,
      open: null,
      quiet: 0
    });
  }
  await Promise.all(
    out.map(async s => {
      if (!broken.has(s.sha)) s.open = await source.open(s.sha, page).catch(() => null);
    })
  );
  return out;
}
