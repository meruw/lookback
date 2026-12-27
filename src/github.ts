// Everything Lookback reads from GitHub goes through the REST API. The prototype borrows the
// session of the GitHub CLI, so no token is ever read, stored or printed here.
import { spawn } from 'node:child_process';
import { MARK as ALERT, type Desk } from './alerts.ts';
import type { Desk as GuardDesk, Found, Hole, Told } from './guard.ts';
import type { Desk as LetterDesk } from './digest.ts';
import { findApp, isSource } from './apps.ts';
import { isTemplate } from './hint.ts';
import type { Repo } from './repo.ts';
import { Refusal, type Hub } from './restore.ts';
import type { Pull } from './tryouts.ts';
import type { Desk as NewsDesk, Release } from './news.ts';
import type { Desk as OnlineDesk, Put, Run } from './online.ts';
import { BRANCH, FILE, type Desk as WallDesk, type Hung } from './portrait.ts';
import { MARK, type Desk as PullDesk } from './pull.ts';
import type { Desk as SavedDesk } from './saved.ts';
import type { Desk as WishDesk, Written } from './wishes.ts';

export type Commit = { sha: string; date: string; message: string; author: string };
export type Project = {
  repo: string;
  branch: string;
  /** The branch that its website comes from, when GitHub takes it from one. */
  published?: string | null;
  /** Folder that is served as the website, without slashes ("" for the root). */
  folder: string;
  /** Path the site lives under, such as "/blog/". */
  base: string;
  url: string | null;
  /** The address in the About box, and the one of GitHub Pages. */
  homepage?: string | null;
  pages?: string | null;
  /** Whether this person may add commits here. */
  writable: boolean;
  /** Whether other people cannot open the repository. */
  hidden: boolean;
  /** Commit that visitors see right now. */
  live: string | null;
  commits: Commit[];
  /** Whether there are older commits that were not read. */
  cut?: boolean;
  /** Published copies of single commits, such as Vercel or Netlify deployments. */
  links: Map<string, string>;
};

/** Companies may have an underscore in the names of their people. */
export const isRepo = (value: string) => /^[A-Za-z0-9_-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(value);

type Deployment = {
  commitOid: string;
  environment: string;
  latestStatus: { environmentUrl: string | null; state: string } | null;
};
type Deployments = {
  data: {
    repository: { deployments: { nodes: Deployment[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } };
  };
};

const QUERY = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){deployments(first:100,after:$after,orderBy:{field:CREATED_AT,direction:DESC}){nodes{commitOid environment latestStatus{environmentUrl state}}pageInfo{hasNextPage endCursor}}}}`;

/** The newest deployments, those of every service and of GitHub Pages. */
async function readDeployments(repo: string): Promise<Deployment[]> {
  const [owner, name] = repo.split('/') as [string, string],
    all: Deployment[] = [];
  for (let after: string | null = null, page = 0; page < 5; page++) {
    const { nodes, pageInfo }: Deployments['data']['repository']['deployments'] = (
      await graph<Deployments>(QUERY, { owner, name, ...(after ? { after } : {}) })
    ).data.repository.deployments;
    all.push(...nodes);
    after = pageInfo.endCursor;
    if (!pageInfo.hasNextPage) break;
  }
  return all;
}
const linksOf = (all: Deployment[], commits: Commit[]) => {
  const wanted = new Set(commits.map(c => c.sha));
  return chooseLinks(all.filter(d => wanted.has(d.commitOid)));
};
/** Reads the addresses again, because a new commit gets its own only some minutes later. */
export async function renewLinks(project: Project): Promise<void> {
  for (const [sha, url] of linksOf(await readDeployments(project.repo), project.commits)) project.links.set(sha, url);
}

/** One address per commit, from the project that covers the most commits. */
export function chooseLinks(all: Deployment[]): Map<string, string> {
  const project = (d: Deployment) => d.environment.replace(/^(production|preview)\s*(–|-|:)?\s*/i, '');
  const usable = all.filter(
    d => d.environment !== 'github-pages' && /^https:\/\//.test(d.latestStatus?.environmentUrl ?? '')
  );
  const users = new Map<string, Set<string>>(),
    size = new Map<string, Set<string>>();
  for (const d of usable) {
    const url = d.latestStatus!.environmentUrl!;
    users.set(url, (users.get(url) ?? new Set()).add(d.commitOid));
    size.set(project(d), (size.get(project(d)) ?? new Set()).add(d.commitOid));
  }
  const links = new Map<string, string>();
  for (const d of usable.sort((a, b) => size.get(project(b))!.size - size.get(project(a))!.size)) {
    const url = d.latestStatus!.environmentUrl!;
    // An address shared by several commits shows the newest one, not each of them.
    if (users.get(url)!.size === 1 && !links.has(d.commitOid)) links.set(d.commitOid, url);
  }
  return links;
}

const checked = new Map<string, Promise<boolean>>();
/** Whether anyone can open the address: still there, and not behind a sign-in page. */
export function alive(url: string): Promise<boolean> {
  let answer = checked.get(url);
  if (!answer) {
    answer = fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) }).then(
      r => {
        void r.body?.cancel();
        return r.status === 200 && /text\/html/.test(r.headers.get('content-type') ?? '');
      },
      () => false
    );
    checked.set(url, answer);
  }
  return answer;
}

/** How GitHub is asked: with the program `gh`, which has the session of the person. Tests put answers of their own
 * in its place. */
export const gh = {
  ask(args: string[], input?: string): Promise<string> {
    return new Promise((done, fail) => {
      const child = spawn('gh', args, { windowsHide: true, timeout: 30_000 }),
        out: Buffer[] = [],
        err: Buffer[] = [];
      child.stdout.on('data', (b: Buffer) => {
        out.push(b);
      });
      child.stderr.on('data', (b: Buffer) => {
        err.push(b);
      });
      child.on('error', fail);
      child.on('close', code => {
        const stdout = Buffer.concat(out).toString('utf8'),
          stderr = Buffer.concat(err).toString('utf8');
        if (code === 0) done(stdout);
        else
          fail(
            Object.assign(new Error(stderr.trim() || 'GitHub did not answer.'), {
              code,
              stdout,
              stderr,
              killed: child.killed
            })
          );
      });
      // It may be gone before it heard everything, for example without a connection. The reason comes from above.
      child.stdin.on('error', () => {});
      child.stdin.end(input ?? '');
    });
  }
};
const api = async <T>(path: string): Promise<T> => JSON.parse(await gh.ask(['api', path])) as T;
const graph = async <T>(query: string, values: Record<string, string | undefined> = {}): Promise<T> =>
  JSON.parse(
    await gh.ask([
      'api',
      'graphql',
      '-f',
      `query=${query}`,
      ...Object.entries(values).flatMap(([k, v]) => (v === undefined ? [] : ['-f', `${k}=${v}`]))
    ])
  ) as T;
/** Logs are plain text, and as long as they want. Older versions of `gh` do not know the first way. */
const readLog = (path: string) => gh.ask(['api', '--allow-escape-sequences', path]).catch(() => gh.ask(['api', path]));

/** Answers of GitHub that a person can act on. */
function refusal(why: string): Refusal | null {
  if (/protected branch|rule violations|required status/i.test(why))
    return new Refusal('This branch is protected on GitHub, so Lookback cannot add to it. Nothing was changed.');
  if (/not a fast.?forward|non-fast-forward|fetch first|stale info/i.test(why))
    return new Refusal('Someone else changed the project at the same moment. Nothing was changed.');
  if (/HTTP 410|issues are disabled|issues has been disabled/i.test(why))
    return new Refusal(
      'Issues are turned off in this project on GitHub, so there is no place for a wish. Copy it for your agent instead.'
    );
  if (/HTTP 40[134]|permission denied|error: 40[13]/i.test(why))
    return new Refusal('GitHub did not let you change this project. Nothing was changed.');
  return null;
}

/** Writes to GitHub. */
async function send<T>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body: object): Promise<T> {
  try {
    const said = await gh.ask(['api', '--method', method, path, '--input', '-'], JSON.stringify(body));
    return (said.trim() ? JSON.parse(said) : null) as T;
  } catch (e) {
    throw refusal(`${(e as { stdout?: string }).stdout ?? ''} ${String((e as Error).message)}`) ?? e;
  }
}

export class GitHubHub implements Hub {
  readonly #at: string;
  readonly #ref: string;
  readonly #copy: Repo;
  readonly #branch: string;
  constructor(repo: string, branch: string, copy: Repo) {
    this.#copy = copy;
    this.#branch = branch;
    this.#at = `repos/${repo}/git`;
    this.#ref = `heads/${branch.split('/').map(encodeURIComponent).join('/')}`;
  }

  async head() {
    return (await api<{ object: { sha: string } }>(`${this.#at}/ref/${this.#ref}`)).object.sha;
  }
  async commit(tree: string, parent: string, message: string): Promise<Commit> {
    const c = await send<{ sha: string; message: string; author: { name: string }; committer: { date: string } }>(
      'POST',
      `${this.#at}/commits`,
      { message, tree, parents: [parent] }
    );
    return { sha: c.sha, date: c.committer.date, message: c.message, author: c.author.name };
  }
  // Without force, GitHub itself refuses anything that would drop a commit.
  async advance(sha: string) {
    await send('PATCH', `${this.#at}/refs/${this.#ref}`, { sha, force: false });
  }
  async publish(sha: string) {
    await this.#copy.push(sha, this.#branch).catch((e: unknown) => {
      const why = refusal((e as { stderr?: string }).stderr ?? '');
      if (why) throw why;
      throw e;
    });
  }
  // The address GitHub gives to people who keep theirs private.
  async me() {
    const { login, id } = await api<{ login: string; id: number }>('user');
    return { name: login, email: `${id}+${login}@users.noreply.github.com` };
  }
}

/** A project of the person, as the start page lists them. */
export type Mine = {
  name: string;
  about: string;
  hidden: boolean;
  pushed: string;
  language: string | null;
  color: string | null;
  writable: boolean;
  /** Whether it probably has a page to show. */ web: boolean;
};
const MINE =
  'query{viewer{login repositories(first:100,ownerAffiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER],orderBy:{field:PUSHED_AT,direction:DESC}){nodes{nameWithOwner description isPrivate isArchived isEmpty pushedAt homepageUrl viewerPermission primaryLanguage{name color}}}}}';
const WEB = /^(html|css|scss|less|javascript|typescript|vue|svelte|astro|mdx|ejs|pug|handlebars|elm)$/i;

export async function readMine(): Promise<{ login: string; repos: Mine[] }> {
  type Node = {
    nameWithOwner: string;
    description: string | null;
    isPrivate: boolean;
    isArchived: boolean;
    isEmpty: boolean;
    pushedAt: string;
    homepageUrl: string | null;
    viewerPermission: string | null;
    primaryLanguage: { name: string; color: string | null } | null;
  };
  const { login, repositories } = (
    await graph<{ data: { viewer: { login: string; repositories: { nodes: Node[] } } } }>(MINE)
  ).data.viewer;
  return {
    login,
    repos: repositories.nodes
      .filter(n => !n.isEmpty)
      .map(n => ({
        name: n.nameWithOwner,
        about: n.description ?? '',
        hidden: n.isPrivate,
        pushed: n.pushedAt,
        language: n.primaryLanguage?.name ?? null,
        color: n.primaryLanguage?.color ?? null,
        writable: !n.isArchived && /^(ADMIN|MAINTAIN|WRITE)$/.test(n.viewerPermission ?? ''),
        web: !!n.homepageUrl || WEB.test(n.primaryLanguage?.name ?? '')
      }))
  };
}

/** Looks at the newest files of a project without downloading it. */
export async function peek(
  name: string
): Promise<{ writable: boolean; hidden: boolean; about: string; builds: boolean; page: boolean }> {
  const info = await api<{
    default_branch: string;
    description: string | null;
    archived: boolean;
    private: boolean;
    permissions?: { push: boolean };
  }>(`repos/${name}`);
  const [tree, site] = await Promise.all([
    api<{ tree: { path: string; type: string; sha: string }[] }>(
      `repos/${name}/git/trees/${encodeURIComponent(info.default_branch)}?recursive=1`
    ),
    maybe<{ source?: { path: string } }>(`repos/${name}/pages`)
  ]);
  const files = new Map(tree.tree.filter(f => f.type === 'blob').map(f => [f.path, f.sha]));
  const text = async (_: string, path: string) =>
    Buffer.from(
      (await api<{ content: string }>(`repos/${name}/git/blobs/${files.get(path)}`)).content,
      'base64'
    ).toString('utf8');
  const folder = (site?.source?.path ?? '').replace(/^\/|\/$/g, ''),
    page = [folder, ''].map(f => (f ? `${f}/index.html` : 'index.html')).find(p => files.has(p)),
    html = page ? await text('', page) : null,
    ready = html !== null && !isSource(html) && !isTemplate(html);
  const app = ready ? null : await findApp({ files: async () => files, text }, info.default_branch);
  return {
    writable: !info.archived && info.permissions?.push === true,
    hidden: info.private,
    about: info.description ?? '',
    builds: !!app,
    page: ready || !!app
  };
}

/** The open pull requests of a project. */
export async function readPulls(repo: string): Promise<Pull[]> {
  const all = await maybe<
    { number: number; title: string; head: { ref: string; repo: { full_name: string } | null } }[]
  >(`repos/${repo}/pulls?state=open&per_page=100`);
  return (all ?? []).map(p => ({
    number: p.number,
    title: p.title,
    branch: p.head.ref,
    own: p.head.repo?.full_name.toLowerCase() === repo.toLowerCase()
  }));
}

/** One pull request, and the branch it wants to go into. */
export async function readPull(
  repo: string,
  number: number
): Promise<Pull & { open: boolean; into: string; tip: string }> {
  const p = await maybe<{
    number: number;
    title: string;
    state: string;
    base: { ref: string };
    head: { ref: string; sha: string; repo: { full_name: string } | null };
  }>(`repos/${repo}/pulls/${number}`);
  if (!p) throw new Refusal(`There is no pull request ${number} in ${repo}, or GitHub does not show it to you.`);
  return {
    number: p.number,
    title: p.title,
    branch: p.head.ref,
    own: p.head.repo?.full_name.toLowerCase() === repo.toLowerCase(),
    open: p.state === 'open',
    into: p.base.ref,
    tip: p.head.sha
  };
}

/** The action and a person may take turns, so either may have written it. Whoever may not change the project
 * could write the same mark, and that is not ours. */
const ours = (c: { user: { type: string } | null; author_association: string }) =>
  c.user?.type === 'Bot' || /^(OWNER|MEMBER|COLLABORATOR)$/.test(c.author_association);

/** Writes issues and drafts of releases, and keeps the pictures that belong to them. */
export class GitHubDesk
  implements Desk, WishDesk, NewsDesk, PullDesk, OnlineDesk, SavedDesk, WallDesk, LetterDesk, GuardDesk
{
  readonly #at: string;
  readonly #repo: string;
  constructor(repo: string) {
    this.#repo = repo;
    this.#at = `repos/${repo}/issues`;
  }
  async find(sha: string): Promise<number | null> {
    // Anybody may write an issue that looks like one of Lookback. Older alerts have no mark of their own.
    const mine = (body: string) =>
      body.includes(`<!-- ${ALERT} ${sha} -->`) ||
      (body.includes(`(${sha}) lost something people may need`) && body.includes('Written by [Lookback]'));
    for (let page = 1; page <= 5; page++) {
      const some = await api<
          {
            number: number;
            body: string | null;
            user: { type: string } | null;
            author_association: string;
            pull_request?: object;
          }[]
        >(`${this.#at}?state=all&per_page=100&page=${page}`),
        own = some.find(i => !i.pull_request && ours(i) && mine(i.body ?? ''));
      if (own) return own.number;
      if (some.length < 100) break;
    }
    return null;
  }
  async open(title: string, body: string) {
    return (await send<{ number: number }>('POST', this.#at, { title, body })).number;
  }
  async close(issue: number, comment: string) {
    await send('POST', `${this.#at}/${issue}/comments`, { body: comment });
    await send('PATCH', `${this.#at}/${issue}`, { state: 'closed', state_reason: 'completed' });
  }
  async reopen(issue: number, comment: string) {
    await send('PATCH', `${this.#at}/${issue}`, { state: 'open' });
    await send('POST', `${this.#at}/${issue}/comments`, { body: comment });
  }

  async issues(): Promise<Written[]> {
    const [owner, name] = this.#repo.split('/') as [string, string];
    const all: IssueNode[] = [];
    for (let after: string | null = null, page = 0; page < 5; page++) {
      const { nodes, pageInfo }: Issues['data']['repository']['issues'] = (
        await graph<Issues>(ISSUES, { owner, name, ...(after ? { after } : {}) })
      ).data.repository.issues;
      all.push(...nodes);
      after = pageInfo.endCursor;
      if (!pageInfo.hasNextPage) break;
    }
    return all.map(i => {
      const c = i.timelineItems.nodes[0]?.closer;
      return {
        number: i.number,
        title: i.title,
        body: i.body,
        open: i.state === 'OPEN',
        dropped: i.stateReason === 'NOT_PLANNED' || i.stateReason === 'DUPLICATE',
        date: i.createdAt,
        closed: i.closedAt,
        by: c?.oid ?? c?.mergeCommit?.oid ?? null
      };
    });
  }

  async thread(mark: string): Promise<{ number: number; body: string; open: boolean; url: string } | null> {
    // Every letter changes it, so it is never far down.
    for (let page = 1; page <= 5; page++) {
      const some = await api<
          {
            number: number;
            body: string | null;
            state: string;
            html_url: string;
            user: { type: string } | null;
            author_association: string;
            pull_request?: object;
          }[]
        >(`${this.#at}?state=all&sort=updated&per_page=100&page=${page}`),
        own = some.find(i => !i.pull_request && ours(i) && i.body?.includes(`<!-- ${mark} `));
      if (own) return { number: own.number, body: own.body!, open: own.state === 'open', url: own.html_url };
      if (some.length < 100) break;
    }
    return null;
  }
  async tell(issue: number, body: string): Promise<string> {
    return this.say(issue, body, null);
  }
  async edit(issue: number, body: string): Promise<void> {
    await send('PATCH', `${this.#at}/${issue}`, { body });
  }

  async said(pull: number): Promise<number | null> {
    for (let page = 1; page <= 5; page++) {
      const some = await api<
          { id: number; body: string | null; user: { type: string } | null; author_association: string }[]
        >(`${this.#at}/${pull}/comments?per_page=100&page=${page}`),
        own = some.find(c => ours(c) && c.body?.includes(MARK));
      if (own) return own.id;
      if (some.length < 100) break;
    }
    return null;
  }
  async judge(sha: string, state: 'success' | 'failure', text: string, url: string | null): Promise<void> {
    await send('POST', `repos/${this.#repo}/statuses/${sha}`, {
      state,
      context: 'Lookback: what must stay',
      description: text,
      ...(url && { target_url: url })
    });
  }
  async say(pull: number, body: string, comment: number | null): Promise<string> {
    return (
      await (comment === null
        ? send<{ html_url: string }>('POST', `${this.#at}/${pull}/comments`, { body })
        : send<{ html_url: string }>('PATCH', `${this.#at}/comments/${comment}`, { body }))
    ).html_url;
  }

  async hung(): Promise<Hung> {
    const at = `repos/${this.#repo}`,
      ref = await maybe<{ object: { sha: string } }>(`${at}/git/ref/heads/${BRANCH}`);
    if (!ref) return null;
    const { message, parents, tree } = await api<{ message: string; parents: unknown[]; tree: { sha: string } }>(
        `${at}/git/commits/${ref.object.sha}`
      ),
      { tree: files } = await api<{ tree: { path: string }[] }>(`${at}/git/trees/${tree.sha}`);
    // Only one commit with only these files. Anything else belongs to somebody.
    const ours =
      !parents.length &&
      /^Made with Lookback\.$/m.test(message) &&
      files.every(f => f.path === FILE || f.path === 'vercel.json');
    return { ours, print: ours ? (/^Picture: ([0-9a-f]{16})$/m.exec(message)?.[1] ?? null) : null };
  }
  async hang(picture: Buffer, _print: string, message: string): Promise<void> {
    const at = `repos/${this.#repo}/git`,
      there = await this.hung();
    if (there && !there.ours)
      throw new Refusal(`The branch ${BRANCH} is no longer the one that Lookback made. It is left alone.`);
    const blob = await send<{ sha: string }>('POST', `${at}/blobs`, {
      content: picture.toString('base64'),
      encoding: 'base64'
    });
    // Services that publish every branch would try to build this one.
    const tree = await send<{ sha: string }>('POST', `${at}/trees`, {
      tree: [
        { path: FILE, mode: '100644', type: 'blob', sha: blob.sha },
        { path: 'vercel.json', mode: '100644', type: 'blob', content: '{ "git": { "deploymentEnabled": false } }\n' }
      ]
    });
    // A person may keep their address private. A workflow has no person behind it, and GitHub names it.
    const me = await maybe<{ login: string; id: number }>('user'),
      who = me && {
        name: me.login,
        email: `${me.id}+${me.login}@users.noreply.github.com`,
        date: new Date().toISOString()
      };
    const commit = await send<{ sha: string }>('POST', `${at}/commits`, {
      message,
      tree: tree.sha,
      parents: [],
      ...(who && { author: who, committer: who })
    });
    // The only branch that is ever forced. It holds one picture and no history, so that it stays small.
    await (there
      ? send('PATCH', `${at}/refs/heads/${BRANCH}`, { sha: commit.sha, force: true })
      : send('POST', `${at}/refs`, { ref: `refs/heads/${BRANCH}`, sha: commit.sha }));
  }
  async mark(ref: string, name: string, sha: string): Promise<void> {
    const at = `repos/${this.#repo}/git`,
      { login, id } = await api<{ login: string; id: number }>('user');
    // Without a name, GitHub would write down the address that the person may keep private.
    const tag = await send<{ sha: string }>('POST', `${at}/tags`, {
      tag: ref.split('/').at(-1),
      message: name,
      object: sha,
      type: 'commit',
      tagger: { name: login, email: `${id}+${login}@users.noreply.github.com`, date: new Date().toISOString() }
    });
    await send('POST', `${at}/refs`, { ref, sha: tag.sha });
  }
  async unmark(ref: string): Promise<void> {
    await send('DELETE', `repos/${this.#repo}/git/${ref}`, {});
  }

  async puts(): Promise<Put[]> {
    type Listed = {
      id: number;
      sha: string;
      environment: string;
      created_at: string;
      production_environment?: boolean;
    };
    // Services make a copy of every branch, to try it. Visitors only get the real one, and many copies may hide it.
    const real: Listed[] = [];
    for (let page = 1; page <= 4 && real.length < 6; page++) {
      const some = (await maybe<Listed[]>(`repos/${this.#repo}/deployments?per_page=100&page=${page}`)) ?? [];
      real.push(
        ...some.filter(
          d =>
            (d.production_environment !== false || d.environment === 'github-pages') &&
            !/preview|staging|development|\btest\b/i.test(d.environment)
        )
      );
      if (some.length < 100) break;
    }
    real.splice(6);
    const puts = await Promise.all(
      real.map(async (d): Promise<Put | null> => {
        const [last] =
            (await maybe<
              { state: string; environment_url: string | null; target_url: string | null; log_url: string | null }[]
            >(`repos/${this.#repo}/deployments/${d.id}/statuses?per_page=1`)) ?? [],
          from = /\/actions\/runs\/(\d+)/.exec(last?.log_url || last?.target_url || '')?.[1];
        // Nobody ever said what became of it. After an hour, nobody will.
        if (!last && Date.now() - new Date(d.created_at).getTime() > 3_600_000) return null;
        return {
          sha: d.sha,
          date: d.created_at,
          place: d.environment,
          done: /^(success|inactive)$/.test(last?.state ?? '')
            ? true
            : /^(failure|error)$/.test(last?.state ?? '')
              ? false
              : null,
          url: last?.environment_url || null,
          run: from ? Number(from) : null
        };
      })
    );
    return puts.filter(p => p !== null);
  }
  async runs(branch: string): Promise<Run[]> {
    type Listed = {
      id: number;
      workflow_id: number;
      name: string | null;
      path: string;
      event: string;
      head_sha: string;
      created_at: string;
      html_url: string;
      status: string;
      conclusion: string | null;
    };
    const all = await maybe<{ workflow_runs: Listed[] }>(
      `repos/${this.#repo}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=60`
    );
    return (all?.workflow_runs ?? [])
      .filter(r => r.event !== 'pull_request')
      .map(r => ({
        id: r.id,
        workflow: r.workflow_id,
        name: r.name ?? '',
        path: r.path,
        sha: r.head_sha,
        date: r.created_at,
        url: r.html_url,
        state:
          r.status !== 'completed'
            ? 'running'
            : r.conclusion === 'success'
              ? 'done'
              : /^(failure|timed_out|startup_failure)$/.test(r.conclusion ?? '')
                ? 'failed'
                : 'stopped'
      }));
  }
  async trouble(run: number): Promise<{ step: string; said: string } | null> {
    const { jobs } = await api<{
        jobs: {
          id: number;
          name: string;
          conclusion: string | null;
          steps?: { name: string; conclusion: string | null }[];
        }[];
      }>(`repos/${this.#repo}/actions/runs/${run}/jobs?per_page=100`),
      job = jobs.find(j => /^(failure|timed_out)$/.test(j.conclusion ?? ''));
    if (!job) return null;
    // Logs go away after some weeks. Then the name of the step is all there is.
    const said = await readLog(`repos/${this.#repo}/actions/jobs/${job.id}/logs`).catch(() => '');
    return { step: job.steps?.find(s => s.conclusion === 'failure')?.name ?? job.name, said };
  }
  async again(run: number): Promise<void> {
    await send('POST', `repos/${this.#repo}/actions/runs/${run}/rerun-failed-jobs`, {});
  }

  async holes(): Promise<Told<Hole>> {
    type Listed = {
      dependency: { package: { name: string }; scope: string | null };
      security_advisory: { summary: string };
      security_vulnerability: { severity: string; first_patched_version: { identifier: string } | null };
      html_url: string;
      created_at: string;
    };
    const all = await warned<Listed>(`repos/${this.#repo}/dependabot/alerts?state=open&per_page=100`);
    return {
      ...all,
      all: all.all.map(a => ({
        name: a.dependency.package.name,
        level: a.security_vulnerability.severity,
        what: a.security_advisory.summary,
        fixed: a.security_vulnerability.first_patched_version?.identifier ?? null,
        url: a.html_url,
        making: a.dependency.scope === 'development',
        date: a.created_at
      }))
    };
  }
  async keys(): Promise<Told<Found>> {
    // GitHub would send the keys themselves. Nobody needs them here.
    const all = await warned<{ secret_type_display_name: string; html_url: string; created_at: string }>(
      `repos/${this.#repo}/secret-scanning/alerts?state=open&per_page=100&hide_secret=true`
    );
    return {
      ...all,
      all: all.all.map(a => ({ name: a.secret_type_display_name, url: a.html_url, date: a.created_at }))
    };
  }

  async releases(): Promise<Release[]> {
    const all = await api<
      { tag_name: string; name: string | null; draft: boolean; published_at: string | null; html_url: string }[]
    >(`repos/${this.#repo}/releases?per_page=100`);
    return all.map(r => ({
      tag: r.tag_name,
      name: r.name || r.tag_name,
      draft: r.draft,
      date: r.published_at,
      url: r.html_url
    }));
  }
  async draft({
    tag,
    target,
    name,
    body
  }: {
    tag: string;
    target: string;
    name: string;
    body: string;
  }): Promise<string> {
    return (
      await send<{ html_url: string }>('POST', `repos/${this.#repo}/releases`, {
        tag_name: tag,
        target_commitish: target,
        name,
        body,
        draft: true
      })
    ).html_url;
  }

  // Pictures get a place of their own, away from branches and tags: it starts no workflow, and
  // nobody downloads it with the code.
  async keepAll(pictures: { name: string; data: Buffer }[]): Promise<string[]> {
    const at = `repos/${this.#repo}/git`,
      ref = 'lookback/pictures',
      blobs: { sha: string }[] = [];
    for (let i = 0; i < pictures.length; i += 4)
      blobs.push(
        ...(await Promise.all(
          pictures
            .slice(i, i + 4)
            .map(p =>
              send<{ sha: string }>('POST', `${at}/blobs`, { content: p.data.toString('base64'), encoding: 'base64' })
            )
        ))
      );
    for (let turn = 0; ; turn++) {
      const before = (await maybe<{ object: { sha: string } }>(`${at}/ref/${ref}`))?.object.sha;
      const tree = await send<{ sha: string }>('POST', `${at}/trees`, {
        ...(before && { base_tree: before }),
        tree: pictures.map((p, i) => ({ path: p.name, mode: '100644', type: 'blob', sha: blobs[i]!.sha }))
      });
      const commit = await send<{ sha: string }>('POST', `${at}/commits`, {
        message: `Keep ${pictures.length === 1 ? `the picture ${pictures[0]!.name}` : `${pictures.length} pictures`}\n\nMade with Lookback.`,
        tree: tree.sha,
        parents: before ? [before] : []
      });
      try {
        await (before
          ? send('PATCH', `${at}/refs/${ref}`, { sha: commit.sha, force: false })
          : send('POST', `${at}/refs`, { ref: `refs/${ref}`, sha: commit.sha }));
      } catch (e) {
        // Something else kept a picture at the same moment. Without force nothing of it is lost.
        if (turn === 4 || !/same moment|already exists|HTTP 422/i.test(String(e))) throw e;
        await new Promise(done => setTimeout(done, 300 * (turn + 1)));
        continue;
      }
      return pictures.map(p => `https://github.com/${this.#repo}/blob/${commit.sha}/${p.name}?raw=true`);
    }
  }
  async keep(picture: Buffer, name: string): Promise<string> {
    return (await this.keepAll([{ name, data: picture }]))[0]!;
  }
}

type IssueNode = {
  number: number;
  title: string;
  body: string;
  state: string;
  stateReason: string | null;
  createdAt: string;
  closedAt: string | null;
  timelineItems: { nodes: { closer: { oid?: string; mergeCommit?: { oid: string } | null } | null }[] };
};
type Issues = {
  data: {
    repository: { issues: { nodes: IssueNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } };
  };
};
const ISSUES = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){issues(first:100,after:$after,orderBy:{field:CREATED_AT,direction:DESC}){nodes{number title body state stateReason createdAt closedAt timelineItems(last:1,itemTypes:[CLOSED_EVENT]){nodes{...on ClosedEvent{closer{...on Commit{oid}...on PullRequest{mergeCommit{oid}}}}}}}pageInfo{hasNextPage endCursor}}}}`;

/** For things a repository may not have. Anything else that goes wrong is no answer, and must not be taken
 * for one. */
const maybe = <T>(path: string) =>
  api<T>(path).catch((e: unknown) => {
    const why = `${(e as { stderr?: string }).stderr ?? ''} ${String(e)}`;
    if (/HTTP (404|403|409|410|451)/.test(why) && !/rate limit/i.test(why)) return null;
    throw e;
  });
/** What GitHub warns about, or why it does not: because nobody turned it on, or because this person may not know. */
async function warned<T>(path: string): Promise<Told<T>> {
  try {
    return { state: 'on', all: await api<T[]>(path) };
  } catch (e) {
    const why = `${(e as { stderr?: string }).stderr ?? ''} ${(e as { stdout?: string }).stdout ?? ''} ${String(e)}`;
    if (/(is|are) disabled|not enabled/i.test(why)) return { state: 'off', all: [] };
    if (/HTTP (40[134]|451)/.test(why) && !/rate limit/i.test(why)) return { state: 'closed', all: [] };
    throw e;
  }
}

type Listed = {
  sha: string;
  parents: { sha: string }[];
  commit: { message: string; author: { name: string }; committer: { date: string } };
};

/** Follows a branch back through first parents. Work on side branches shows up when it is merged. */
export function mainLine(all: Listed[], max: number): Listed[] {
  const known = new Map(all.map(c => [c.sha, c])),
    line: Listed[] = [];
  for (let c: Listed | undefined = all[0]; c && line.length < max; c = known.get(c.parents[0]?.sha ?? '')) line.push(c);
  return line;
}

async function readLine(repo: string, branch: string, max: number): Promise<Listed[]> {
  const all: Listed[] = [];
  for (let page = 1; page <= 10; page++) {
    const more = await api<Listed[]>(
      `repos/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=100&page=${page}`
    );
    all.push(...more);
    if (more.length < 100 || mainLine(all, max).length >= max) break;
  }
  return mainLine(all, max);
}

/** Whether this person may add to a project. GitHub lets anybody open an issue or write a comment, but nobody wants
 * those of a program that a stranger started. A workflow has the rights that its own project gave it. */
export function isMine({ repo, writable }: Pick<Project, 'repo' | 'writable'>, env = process.env): boolean {
  return writable || (!!env.GITHUB_ACTIONS && env.GITHUB_REPOSITORY?.toLowerCase() === repo.toLowerCase());
}

/** `chosen` is the branch to follow, when that is not the main one. */
export async function readProject(repo: string, max: number, chosen?: string): Promise<Project> {
  const info = await api<{
    default_branch: string;
    homepage: string | null;
    archived: boolean;
    private: boolean;
    permissions?: { push: boolean };
  }>(`repos/${repo}`);
  const branch = chosen ?? info.default_branch;
  const [site, line] = await Promise.all([
    maybe<{ html_url: string; build_type?: string | null; source?: { branch: string; path: string } | null }>(
      `repos/${repo}/pages`
    ),
    readLine(repo, branch, max).catch((e: unknown) => {
      if (chosen === undefined || !/HTTP 404/.test(`${(e as { stderr?: string }).stderr ?? ''} ${String(e)}`)) throw e;
      throw new Refusal(`There is no branch ${chosen} in ${repo}.`);
    })
  ]);
  // A website that a workflow publishes comes from no branch, whatever GitHub says about the time before.
  const published = site?.build_type === 'workflow' ? null : (site?.source?.branch ?? null);
  const url = site?.html_url ?? (info.homepage || null);
  const cut = (line.at(-1)?.parents.length ?? 0) > 0,
    commits = line.reverse().map(c => ({
      sha: c.sha,
      date: c.commit.committer.date,
      message: c.commit.message,
      author: c.commit.author.name
    }));
  const put = await readDeployments(repo).catch(() => []);
  return {
    repo,
    branch,
    published,
    writable: !info.archived && info.permissions?.push === true,
    hidden: info.private,
    folder: published === null || published === branch ? (site?.source?.path ?? '').replace(/^\/|\/$/g, '') : '',
    base: site ? new URL(site.html_url).pathname.replace(/\/?$/, '/') : '/',
    url,
    homepage: info.homepage || null,
    pages: site?.html_url ?? null,
    // The newest one may have failed, and then people still see the one before it.
    live: put.find(d => d.environment === 'github-pages' && d.latestStatus?.state === 'SUCCESS')?.commitOid ?? null,
    commits,
    cut,
    links: linksOf(put, commits)
  };
}
