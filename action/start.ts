// Runs Lookback inside of GitHub Actions: turns the inputs of action.yml into a command, and first
// makes sure that publishing the history would not take the place of somebody's website.
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export type Pages = { html_url: string; build_type: string | null } | null;

/** Why the history must not be published, or nothing when it can be. `page` is what is there now. */
export function obstacle(repo: string, pages: Pages, page: string | null): string | null {
  if (!pages) return `GitHub Pages is off in ${repo}. Turn it on once: open https://github.com/${repo}/settings/pages and choose "GitHub Actions" as the source. Private repositories need a paid plan for that. With "publish: false" the history is only saved in a folder.`;
  const taken = `${repo} already has a website at ${pages.html_url}, and the history would take its place. Use "publish: false" and add the folder with the history to your website.`;
  if (pages.build_type !== 'workflow') return taken;
  return page === null || page.includes('src="history.js"') ? null : taken;
}

export function command(env: NodeJS.ProcessEnv, folder: string, address: string | null, settings: string | null): string[] {
  const get = (name: string) => (env[`LOOKBACK_${name}`] ?? '').trim(), yes = (name: string) => get(name) === 'true', some = (flag: string, value: string | null) => value ? [flag, value] : [];
  return [get('REPOSITORY'), '--share', folder, ...some('--address', address), ...(yes('BUILD') ? ['--build'] : []), ...(yes('PHONE') ? ['--phone'] : []), ...(yes('ALERTS') ? ['--alert'] : []), ...get('PAGES').split(/\r?\n/).flatMap(p => some('--page', p.trim())),
    ...some('--app', get('APP')), ...some('--lang', get('LANGUAGE')), ...some('--env', settings), ...some('--answers', get('ANSWERS')), ...some('--max', get('MAX'))];
}

async function main(): Promise<number> {
  const env = process.env, repo = env.LOOKBACK_REPOSITORY ?? '', folder = resolve(env.LOOKBACK_FOLDER || 'lookback-history');
  let address: string | null = null;
  if (env.LOOKBACK_PUBLISH === 'true') {
    const here = env.GITHUB_REPOSITORY ?? repo, pages = await promisify(execFile)('gh', ['api', `repos/${here}/pages`]).then(r => JSON.parse(r.stdout) as Pages, () => null);
    const page = pages && await fetch(pages.html_url, { signal: AbortSignal.timeout(20_000) }).then(r => r.ok ? r.text() : null, () => null), why = obstacle(here, pages, page);
    if (why) { console.log(`::error title=The history was not published::${why}`); return 1; }
    address = pages!.html_url;
  }
  const settings = env.LOOKBACK_SETTINGS?.trim() ? join(env.RUNNER_TEMP ?? '.', 'lookback.env') : null;
  if (settings) writeFileSync(settings, `${env.LOOKBACK_SETTINGS}\n`);
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/main.ts', import.meta.url)), ...command(env, folder, address, settings)], { stdio: 'inherit' });
  const code = await new Promise<number>(done => { child.on('close', c => { done(c ?? 1); }); });
  if (code === 0 && env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `folder=${folder}\n`);
  return code;
}

if (import.meta.main) process.exitCode = await main();
