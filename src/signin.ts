// How Lookback asks GitHub. With the GitHub CLI when it is there, and then no token is ever seen here. Without it,
// the session that Git has for GitHub does as well: Git for Windows comes with a program that signs people in in
// their browser and keeps the token. Lookback asks Git for it, holds it in memory and never writes it anywhere.
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { Refusal } from './turn.ts';

const run = promisify(execFile);
type Way = 'gh' | 'git';

/** What tests put something of their own in the place of. */
export const outside = { program: 'gh', api: 'https://api.github.com' };
let way: Way | null = null;
let token: string | null = null;

/** Starts the GitHub CLI, and answers with what it says. */
function program(args: string[], input = ''): Promise<string> {
  return new Promise((done, fail) => {
    // The timer that comes with `spawn` goes on when the program is not there, and Lookback would not end before it.
    const child = spawn(outside.program, args, { windowsHide: true }),
      late = setTimeout(() => child.kill(), 30_000),
      out: Buffer[] = [],
      err: Buffer[] = [];
    child.stdout.on('data', (b: Buffer) => {
      out.push(b);
    });
    child.stderr.on('data', (b: Buffer) => {
      err.push(b);
    });
    child.on('error', e => {
      clearTimeout(late);
      fail(e);
    });
    child.on('close', code => {
      clearTimeout(late);
      const stdout = Buffer.concat(out).toString('utf8'),
        stderr = Buffer.concat(err).toString('utf8');
      if (code === 0) done(stdout);
      else fail(trouble(stderr.trim() || 'GitHub didn’t respond.', { code, stdout, stderr, killed: child.killed }));
    });
    // It may be gone before it heard everything, for example without a connection. The reason comes from above.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
const trouble = (why: string, more: object) => Object.assign(new Error(why), more);
/** Whether the GitHub CLI is not there, or knows nobody. */
const absent = (e: unknown) =>
  (e as NodeJS.ErrnoException).code === 'ENOENT' || /gh auth login/i.test(String((e as Error).message));

/** Asks Git for the session it has with GitHub. Only with `window` may it ask the person to sign in. */
async function fill(window: boolean): Promise<{ said: string; token: string } | null> {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    GCM_INTERACTIVE: window ? 'always' : 'never'
  };
  const job = run('git', ['credential', 'fill'], { env, timeout: window ? 5 * 60_000 : 15_000 });
  job.child.stdin!.on('error', () => {});
  job.child.stdin!.end('protocol=https\nhost=github.com\n\n');
  const said = await job.then(
    r => r.stdout,
    () => ''
  );
  const found = /^password=(.+)$/m.exec(said)?.[1]?.trim();
  return found ? { said, token: found } : null;
}

/** Finds out how GitHub can be asked, without bothering anybody. Nothing when somebody has to sign in first. */
export async function settle(): Promise<Way | null> {
  if (way) return way;
  // In a workflow, the token of the run is all there is.
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return (way = 'gh');
  const user = await program(['config', 'get', 'user', '-h', 'github.com']).catch((e: unknown) =>
    // An old one may not know how to answer that, but it can still do everything else.
    (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : 'somebody'
  );
  if (user?.trim()) return (way = 'gh');
  token = (await fill(false))?.token ?? null;
  return (way = token ? 'git' : null);
}
/** Whether Git can open a window where people sign in. */
export async function canSignIn(): Promise<boolean> {
  const helpers = await run('git', ['config', '--get-all', 'credential.helper']).then(
    r => r.stdout,
    () => ''
  );
  return /\b(manager|manager-core|oauth)\b/.test(helpers);
}
/** Lets the person sign in in their browser. Git remembers it, as it does after a push. */
export async function signIn(): Promise<void> {
  const got = await fill(true);
  if (!got)
    throw new Refusal('You weren’t signed in. Try again, or install the GitHub CLI from https://cli.github.com.');
  token = got.token;
  way = 'git';
  try {
    await web(['api', 'user']);
  } catch (e) {
    [token, way] = [null, null];
    await tell('reject', got.said);
    throw e;
  }
  await tell('approve', got.said);
}
async function tell(what: 'approve' | 'reject', said: string): Promise<void> {
  const job = run('git', ['credential', what], { timeout: 15_000 });
  job.child.stdin!.on('error', () => {});
  job.child.stdin!.end(`${said.trim()}\n\n`);
  await job.catch(() => {
    /* Then they sign in again the next time. */
  });
}
/** Forgets who is signed in. For tests. */
export function forget(): void {
  [way, token] = [null, null];
}

/** What Git needs to read private repos. On its own it uses the session it has. */
export const session = (): string[] =>
  way === 'git'
    ? []
    : [
        '-c',
        'credential.https://github.com.helper=',
        '-c',
        'credential.https://github.com.helper=!gh auth git-credential'
      ];

/** Asks GitHub something, in the words of the GitHub CLI: "api", an address, and maybe a method and what to send. */
export async function ask(args: string[], input?: string): Promise<string> {
  if ((await settle()) !== 'git')
    try {
      return await program(args, input);
    } catch (e) {
      if (!absent(e)) throw e;
      token = (await fill(false))?.token ?? null;
      if (!token) throw e;
      way = 'git';
    }
  return web(args, input);
}

/** The same without the GitHub CLI. What goes wrong is said as it would say it, because others read that. */
async function web(args: string[], input?: string): Promise<string> {
  const fields: Record<string, string> = {};
  let method = 'GET',
    path = '';
  for (let i = 1; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--method') method = args[++i]!;
    else if (a === '--input') i++;
    else if (a === '-f') {
      const [, key, value] = /^([^=]+)=([\s\S]*)$/.exec(args[++i]!)!;
      fields[key!] = value!;
    } else if (!a.startsWith('-')) path = a;
  }
  const graph = path === 'graphql',
    { query, ...variables } = fields,
    body = graph ? JSON.stringify({ query, variables }) : input;
  const got = await fetch(`${outside.api}/${path.replace(/^\//, '')}`, {
    method: graph ? 'POST' : method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'lookback',
      'x-github-api-version': '2022-11-28',
      ...(body !== undefined && { 'content-type': 'application/json' })
    },
    ...(body !== undefined && { body }),
    signal: AbortSignal.timeout(30_000)
  }).catch((e: unknown) => {
    if ((e as Error).name === 'TimeoutError') throw trouble('GitHub didn’t respond.', { killed: true });
    throw trouble('error connecting to api.github.com', { cause: e });
  });
  const text = await got.text(),
    said = (() => {
      try {
        return JSON.parse(text) as { message?: string; errors?: { message?: string }[] } | null;
      } catch {
        return null;
      }
    })();
  const why = !got.ok
    ? `gh: ${said?.message ?? got.statusText} (HTTP ${got.status})`
    : graph && said?.errors?.length
      ? `gh: ${said.errors[0]!.message ?? 'unknown error'}`
      : null;
  if (why) throw trouble(why, { code: 1, stdout: text, stderr: why });
  return text;
}
