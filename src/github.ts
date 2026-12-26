// Everything Lookback reads from GitHub goes through the REST API. The prototype borrows the
// session of the GitHub CLI, so no token is ever read, stored or printed here.
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { Desk } from './alerts.ts';
import type { Repo } from './repo.ts';
import { Refusal, type Hub } from './restore.ts';

const run = promisify(execFile);

export type Commit = { sha: string; date: string; message: string; author: string };
export type Project = {
  repo: string;
  branch: string;
  /** Folder that is served as the website, without slashes ("" for the root). */
  folder: string;
  /** Path the site lives under, such as "/blog/". */
  base: string;
  url: string | null;
  /** Whether this person may add commits here. */
  writable: boolean;
  /** Whether other people cannot open the repository. */
  hidden: boolean;
  /** Commit that visitors see right now. */
  live: string | null;
  commits: Commit[];
  /** Published copies of single commits, such as Vercel or Netlify deployments. */
  links: Map<string, string>;
};

export const isRepo = (value: string) => /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(value);

type Deployment = { commitOid: string; environment: string; latestStatus: { environmentUrl: string | null; state: string } | null };
type Deployments = { data: { repository: { deployments: { nodes: Deployment[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } } };

const QUERY = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){deployments(first:100,after:$after,orderBy:{field:CREATED_AT,direction:DESC}){nodes{commitOid environment latestStatus{environmentUrl state}}pageInfo{hasNextPage endCursor}}}}`;

async function readLinks(repo: string, wanted: Set<string>): Promise<Map<string, string>> {
  const [owner, name] = repo.split('/') as [string, string], all: Deployment[] = [];
  for (let after: string | null = null, page = 0; page < 5; page++) {
    const { stdout }: { stdout: string } = await run('gh', ['api', 'graphql', '-f', `query=${QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, ...(after ? ['-f', `after=${after}`] : [])], { maxBuffer: 16 * 1024 * 1024, timeout: 30_000 });
    const { nodes, pageInfo }: Deployments['data']['repository']['deployments'] = (JSON.parse(stdout) as Deployments).data.repository.deployments;
    all.push(...nodes); after = pageInfo.endCursor;
    if (!pageInfo.hasNextPage) break;
  }
  return chooseLinks(all.filter(d => wanted.has(d.commitOid)));
}

/** One address per commit, from the project that covers the most commits. */
export function chooseLinks(all: Deployment[]): Map<string, string> {
  const project = (d: Deployment) => d.environment.replace(/^(production|preview)\s*(–|-|:)?\s*/i, '');
  const usable = all.filter(d => d.environment !== 'github-pages' && /^https:\/\//.test(d.latestStatus?.environmentUrl ?? ''));
  const users = new Map<string, Set<string>>(), size = new Map<string, Set<string>>();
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
    answer = fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) }).then(r => { void r.body?.cancel(); return r.status === 200 && /text\/html/.test(r.headers.get('content-type') ?? ''); }, () => false);
    checked.set(url, answer);
  }
  return answer;
}

async function api<T>(path: string): Promise<T> {
  const { stdout } = await run('gh', ['api', path], { maxBuffer: 64 * 1024 * 1024, timeout: 30_000 });
  return JSON.parse(stdout) as T;
}

/** Answers of GitHub that a person can act on. */
function refusal(why: string): Refusal | null {
  if (/protected branch|rule violations|required status/i.test(why)) return new Refusal('This branch is protected on GitHub, so Lookback cannot add to it. Nothing was changed.');
  if (/not a fast.?forward|non-fast-forward|fetch first|stale info/i.test(why)) return new Refusal('Someone else changed the project at the same moment. Nothing was changed.');
  if (/HTTP 40[134]|permission denied|error: 40[13]/i.test(why)) return new Refusal('GitHub did not let you change this project. Nothing was changed.');
  return null;
}

/** Writes to GitHub. Used only by GitHubHub. */
function send<T>(method: 'POST' | 'PATCH', path: string, body: object): Promise<T> {
  return new Promise((done, fail) => {
    const child = spawn('gh', ['api', '--method', method, path, '--input', '-'], { windowsHide: true, timeout: 30_000 });
    let out = '', err = '';
    child.stdout.on('data', (b: Buffer) => { out += b.toString(); }); child.stderr.on('data', (b: Buffer) => { err += b.toString(); });
    child.on('error', fail);
    child.on('close', code => {
      if (code === 0) return done(JSON.parse(out) as T);
      fail(refusal(`${out} ${err}`) ?? new Error(err.trim() || 'GitHub did not answer.'));
    });
    child.stdin.end(JSON.stringify(body));
  });
}

export class GitHubHub implements Hub {
  readonly #at: string; readonly #ref: string; readonly #copy: Repo; readonly #branch: string;
  constructor(repo: string, branch: string, copy: Repo) { this.#copy = copy; this.#branch = branch; this.#at = `repos/${repo}/git`; this.#ref = `heads/${branch.split('/').map(encodeURIComponent).join('/')}`; }

  async head() { return (await api<{ object: { sha: string } }>(`${this.#at}/ref/${this.#ref}`)).object.sha; }
  async commit(tree: string, parent: string, message: string): Promise<Commit> {
    const c = await send<{ sha: string; message: string; author: { name: string }; committer: { date: string } }>('POST', `${this.#at}/commits`, { message, tree, parents: [parent] });
    return { sha: c.sha, date: c.committer.date, message: c.message, author: c.author.name };
  }
  // Without force, GitHub itself refuses anything that would drop a commit.
  async advance(sha: string) { await send('PATCH', `${this.#at}/refs/${this.#ref}`, { sha, force: false }); }
  async publish(sha: string) { await this.#copy.push(sha, this.#branch).catch((e: { stderr?: string }) => { throw refusal(e.stderr ?? '') ?? e; }); }
  // The address GitHub gives to people who keep theirs private.
  async me() { const { login, id } = await api<{ login: string; id: number }>('user'); return { name: login, email: `${id}+${login}@users.noreply.github.com` }; }
}

/** Writes and closes issues. */
export class GitHubDesk implements Desk {
  readonly #at: string;
  constructor(repo: string) { this.#at = `repos/${repo}/issues`; }
  async find(sha: string) { return (await api<{ number: number; body: string | null }[]>(`${this.#at}?state=all&per_page=100`)).find(i => i.body?.includes(sha) && i.body.includes('Written by [Lookback]'))?.number ?? null; }
  async open(title: string, body: string) { return (await send<{ number: number }>('POST', this.#at, { title, body })).number; }
  async close(issue: number, comment: string) { await send('POST', `${this.#at}/${issue}/comments`, { body: comment }); await send('PATCH', `${this.#at}/${issue}`, { state: 'closed', state_reason: 'completed' }); }
}

/** For things a repository may not have, or that this session may not see. */
const optional = <T>(path: string) => api<T>(path).catch(() => null);

type Listed = { sha: string; parents: { sha: string }[]; commit: { message: string; author: { name: string }; committer: { date: string } } };

/** Follows a branch back through first parents. Work on side branches shows up when it is merged. */
export function mainLine(all: Listed[], max: number): Listed[] {
  const known = new Map(all.map(c => [c.sha, c])), line: Listed[] = [];
  for (let c: Listed | undefined = all[0]; c && line.length < max; c = known.get(c.parents[0]?.sha ?? '')) line.push(c);
  return line;
}

async function readLine(repo: string, branch: string, max: number): Promise<Listed[]> {
  const all: Listed[] = [];
  for (let page = 1; page <= 10; page++) {
    const more = await api<Listed[]>(`repos/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=100&page=${page}`);
    all.push(...more);
    if (more.length < 100 || mainLine(all, max).length >= max) break;
  }
  return mainLine(all, max);
}

export async function readProject(repo: string, max: number): Promise<Project> {
  const info = await api<{ default_branch: string; homepage: string | null; archived: boolean; private: boolean; permissions?: { push: boolean } }>(`repos/${repo}`);
  const [site, deployments, line] = await Promise.all([
    optional<{ html_url: string; source?: { path: string } }>(`repos/${repo}/pages`),
    optional<{ sha: string }[]>(`repos/${repo}/deployments?environment=github-pages&per_page=1`),
    readLine(repo, info.default_branch, max)
  ]);
  const url = site?.html_url ?? (info.homepage || null);
  const commits = line.reverse().map(c => ({ sha: c.sha, date: c.commit.committer.date, message: c.commit.message, author: c.commit.author.name }));
  return {
    repo,
    branch: info.default_branch,
    writable: !info.archived && info.permissions?.push === true,
    hidden: info.private,
    folder: (site?.source?.path ?? '').replace(/^\/|\/$/g, ''),
    base: site ? new URL(site.html_url).pathname.replace(/\/?$/, '/') : '/',
    url,
    live: deployments?.[0]?.sha ?? null,
    commits,
    links: await readLinks(repo, new Set(commits.map(c => c.sha))).catch(() => new Map<string, string>())
  };
}
