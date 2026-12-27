// Turns what can go wrong on somebody's computer into one sentence they can act on.
import { Refusal } from './restore.ts';

const ISSUES = 'https://github.com/meruw/lookback/issues';

export function explain(error: unknown, repo: string): string {
  const e = error as NodeJS.ErrnoException & { stderr?: string; port?: number },
    text = `${e?.message ?? error}\n${e?.stderr ?? ''}`;
  if (e instanceof Refusal) return e.message;
  if (e?.code === 'ENOENT' && e.syscall?.startsWith('spawn')) {
    if (/\bgh\b/.test(e.syscall))
      return 'Lookback needs the GitHub CLI. Get it at https://cli.github.com and then run: gh auth login';
    if (/\bgit\b/.test(e.syscall)) return 'Lookback needs Git. Get it at https://git-scm.com';
  }
  if (e?.code === 'EADDRINUSE')
    return `Port ${e.port} is being used by another program. Choose another one with --port.`;
  if ((e as { killed?: boolean })?.killed)
    return `Reading ${repo} took too long, so Lookback gave up. Check your connection, and try again.`;
  if (/gh auth login|HTTP 401|Bad credentials/i.test(text))
    return 'The GitHub CLI is not signed in. Run: gh auth login';
  if (/rate limit/i.test(text)) return 'GitHub asks to wait before reading more. Try again in a few minutes.';
  if (/HTTP 409|Git Repository is empty/i.test(text)) return `${repo} is empty: it has no commits yet.`;
  if (/HTTP 404|repository .* not found/i.test(text))
    return `GitHub does not show ${repo} to you. Check the name, and with gh auth status the account you are using.`;
  if (/could not read Username|Authentication failed|HTTP 403/i.test(text))
    return `GitHub did not let you read ${repo}. Check with gh auth status the account you are using.`;
  if (/could not resolve host|error connecting|ENOTFOUND|ETIMEDOUT/i.test(text))
    return 'GitHub could not be reached. Check your connection.';
  // Of a command that failed, its own words say more than the command.
  const lines = text
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const why = lines.find(l => /^(fatal|error|gh):/i.test(l)) ?? lines[0] ?? 'no reason was given';
  return `Something went wrong: ${why}\nIf it happens again, tell us at ${ISSUES}. Set LOOKBACK_DEBUG=1 to see all the details.`;
}
