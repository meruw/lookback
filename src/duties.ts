// What GitHub can do by itself with the action of Lookback. Each job is one file in the repo, which is added or
// removed with a commit of its own.
import type { Project } from './github.ts';
import type { Entry, Repo } from './repo.ts';

export type Job = 'looks' | 'week' | 'picture';
/** A job, and the file that does it. Only a file that Lookback wrote is one that it may remove. */
export type Duty = { id: Job; path: string | null; ours: boolean; url: string | null; file: string };

const FOLDER = '.github/workflows/';
const pathOf = (id: Job) => `${FOLDER}lookback-${id}.yml`;
export const TITLES: Record<Job, string> = {
  looks: 'screenshots on pull requests',
  week: 'the weekly summary',
  picture: 'the README screenshot'
};

/** The file for a job, the same as in docs/automation.md. */
export function workflow(id: Job, { branch, build }: { branch: string; build: boolean }): string {
  // A name such as "feature: new" would mean something else without quotes.
  const on = /^[\w./-]+$/.test(branch) ? branch : JSON.stringify(branch);
  const step = (...settings: string[]) =>
    [
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: meruw/lookback@v1',
      ...(settings.length || build ? ['        with:'] : []),
      ...[...settings, ...(build ? ['build: true'] : [])].map(s => `          ${s}`)
    ].join('\n');
  return {
    looks: `name: Looks
on: pull_request
permissions:
  contents: write       # stores the screenshots, outside your branches
  pull-requests: write  # posts the comment
  statuses: write       # adds the check for required elements
jobs:
  looks:
${step()}
`,
    week: `name: Week
on:
  schedule:
    - cron: '0 7 * * 1'  # Mondays at 7:00 UTC
permissions:
  contents: write  # stores the screenshots, outside your branches
  issues: write    # writes the summary
jobs:
  week:
${step('week: true', 'publish: false')}
`,
    picture: `name: Picture
on:
  push:
    branches: [${on}]
permissions:
  contents: write  # updates the lookback branch
jobs:
  picture:
${step('picture: true', 'publish: false', 'max: 1       # only the latest version is needed')}
`
  }[id];
}

/** What a workflow does with Lookback, whoever wrote it. */
export function jobsIn(text: string): Job[] {
  const said = text.replace(/(^|\s)#.*$/gm, '');
  if (!/\buses:\s*['"]?meruw\/lookback@/i.test(said)) return [];
  const yes = (name: string) => new RegExp(`\\b${name}:\\s*['"]?true\\b`).test(said);
  return [
    ...(/\bpull_request\b/.test(said) ? (['looks'] as const) : []),
    ...(yes('week') ? (['week'] as const) : []),
    ...(yes('picture') ? (['picture'] as const) : [])
  ];
}

export class Duties {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #build: boolean;
  constructor(parts: { project: Project; repo: Repo; build?: boolean }) {
    this.#project = parts.project;
    this.#repo = parts.repo;
    this.#build = parts.build ?? false;
  }

  /** What is on, in the newest version. */
  async list(): Promise<Duty[]> {
    const { repo, branch, commits } = this.#project,
      head = commits.at(-1)!.sha,
      found = new Map<Job, string>();
    for (const path of (await this.#repo.files(head)).keys())
      if (path.startsWith(FOLDER) && /\.ya?ml$/.test(path))
        for (const id of jobsIn(await this.#repo.text(head, path)))
          // One that Lookback wrote is the one that people can turn off here.
          if (!found.has(id) || path === pathOf(id)) found.set(id, path);
    return (['looks', 'week', 'picture'] as const).map(id => {
      const path = found.get(id) ?? null;
      return {
        id,
        path,
        ours: path === pathOf(id),
        url: path && `https://github.com/${repo}/blob/${branch.split('/').map(encodeURIComponent).join('/')}/${path}`,
        file: workflow(id, { branch, build: this.#build })
      };
    });
  }

  /** The files of a commit that turns a job on or off, and what it says. */
  change(id: Job, on: boolean): { files: Entry[]; message: string } {
    const path = pathOf(id),
      file = workflow(id, { branch: this.#project.branch, build: this.#build });
    return {
      files: [on ? { path, data: Buffer.from(file) } : { path, mode: null }],
      message: `Turn ${on ? 'on' : 'off'} ${TITLES[id]}\n\n${on ? 'Adds' : 'Removes'} a workflow for the GitHub Action of Lookback.\n\nMade with Lookback.`
    };
  }
}
