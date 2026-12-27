// Turns what can go wrong on somebody's computer into one sentence they can act on.
import { Refusal } from './restore.ts';

const ISSUES = 'https://github.com/meruw/lookback/issues';

export function explain(error: unknown, repo: string): string {
  const e = error as NodeJS.ErrnoException & { stderr?: string; port?: number },
    text = `${e?.message ?? error}\n${e?.stderr ?? ''}`;
  if (e instanceof Refusal) return e.message;
  if (e?.code === 'ENOENT' && e.syscall?.startsWith('spawn')) {
    if (/\bgh\b/.test(e.syscall))
      return 'Lookback needs the GitHub CLI. Install it from https://cli.github.com, then run: gh auth login';
    if (/\bgit\b/.test(e.syscall)) return 'Lookback needs Git. Install it from https://git-scm.com';
  }
  if (e?.code === 'EADDRINUSE') return `Port ${e.port} is already in use. Choose another one with --port.`;
  if ((e as { killed?: boolean })?.killed) return `Loading ${repo} took too long. Check your connection and try again.`;
  if (/gh auth login|HTTP 401|Bad credentials/i.test(text))
    return 'You’re not signed in to the GitHub CLI. Run: gh auth login';
  if (/rate limit/i.test(text)) return 'You’ve reached GitHub’s rate limit. Try again in a few minutes.';
  if (/HTTP 409|Git Repository is empty/i.test(text)) return `${repo} doesn’t have any commits yet.`;
  if (/HTTP 404|repository .* not found/i.test(text))
    return `${repo} wasn’t found, or you don’t have access. Run gh auth status to check your account.`;
  if (/could not read Username|Authentication failed|HTTP 403/i.test(text))
    return `You don’t have access to ${repo}. Run gh auth status to check your account.`;
  if (/could not resolve host|error connecting|ENOTFOUND|ETIMEDOUT/i.test(text))
    return 'GitHub can’t be reached. Check your connection.';
  // Of a command that failed, its own words say more than the command.
  const lines = text
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const why = lines.find(l => /^(fatal|error|gh):/i.test(l)) ?? lines[0] ?? 'unknown error';
  return `Something went wrong: ${why}\nIf it happens again, report it at ${ISSUES}. Set LOOKBACK_DEBUG=1 for details.`;
}
