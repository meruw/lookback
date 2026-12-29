// Runs Lookback inside of GitHub Actions: turns the inputs of action.yml into a command, and first
// makes sure that publishing the history would not take the place of somebody's website.
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export type Pages = { html_url: string; build_type: string | null } | null;

/** Why the history must not be published, or nothing when it can be. `page` is what is there now. */
export function obstacle(repo: string, pages: Pages, page: string | null): string | null {
  if (!pages)
    return `GitHub Pages is off in ${repo}. Go to https://github.com/${repo}/settings/pages and choose "GitHub Actions" as the source. Private repos need a paid plan. Use "publish: false" to only save the history in a folder.`;
  const taken = `${repo} already publishes ${pages.html_url}, and the history would replace it. Use "publish: false" and add the folder to your site.`;
  if (pages.build_type !== 'workflow') return taken;
  return page === null || page.includes('src="history.js"') ? null : taken;
}

/** GitHub may give an address with http:// for a site that also has a certificate. Chat apps skip pictures without one. */
export const secure = async (address: string, answers: (url: string) => Promise<unknown>): Promise<string> => {
  const safe = address.replace(/^http:/, 'https:');
  return answers(safe).then(
    () => safe,
    () => address
  );
};

/** What to do: save the history in a folder, or say on a pull request how the app looks with it. */
export function command(
  env: NodeJS.ProcessEnv,
  job: { folder: string; address: string | null } | { pull: number },
  settings: string | null
): string[] {
  const get = (name: string) => (env[`LOOKBACK_${name}`] ?? '').trim(),
    yes = (name: string) => get(name) === 'true',
    some = (flag: string, value: string | null) => (value ? [flag, value] : []);
  const what =
    'pull' in job ? ['--pull', String(job.pull)] : ['--share', job.folder, ...some('--address', job.address)];
  return [
    get('REPOSITORY'),
    ...what,
    ...(yes('BUILD') ? ['--build'] : []),
    ...(yes('PHONE') ? ['--phone'] : []),
    ...(yes('DARK') ? ['--dark'] : []),
    ...get('LANGUAGES')
      .split(/[\s,;]+/)
      .flatMap(l => some('--also', l)),
    ...(yes('ALERTS') && !('pull' in job) ? ['--alert'] : []),
    ...(yes('PICTURE') && !('pull' in job) ? ['--readme'] : []),
    ...(yes('WEEK') && !('pull' in job) ? ['--week'] : []),
    ...get('PAGES')
      .split(/\r?\n/)
      .flatMap(p => some('--page', p.trim())),
    ...some('--app', get('APP')),
    ...some('--lang', get('LANGUAGE')),
    ...some('--env', settings),
    ...some('--answers', get('ANSWERS')),
    ...('pull' in job ? [] : some('--max', get('MAX')))
  ];
}

/** The pull request that started this run, if one did. */
export function pullOf(env: NodeJS.ProcessEnv, read = (path: string) => readFileSync(path, 'utf8')): number | null {
  // The other kind of event gives the code of strangers all the rights of the project.
  if (env.GITHUB_EVENT_NAME === 'pull_request_target')
    throw new Error(
      'Use "pull_request" to trigger this workflow. With "pull_request_target", code from a fork could change your repo.'
    );
  if (env.GITHUB_EVENT_NAME !== 'pull_request' || !env.GITHUB_EVENT_PATH) return null;
  // The number is one of this repository, and means something else in any other.
  if (
    env.LOOKBACK_REPOSITORY &&
    env.GITHUB_REPOSITORY &&
    env.LOOKBACK_REPOSITORY.toLowerCase() !== env.GITHUB_REPOSITORY.toLowerCase()
  )
    throw new Error('Remove "repository". Lookback can only comment on pull requests in the repo where it runs.');
  const { number } = JSON.parse(read(env.GITHUB_EVENT_PATH)) as { number?: number };
  return Number.isInteger(number) ? number! : null;
}

async function main(): Promise<number> {
  const env = process.env,
    repo = env.LOOKBACK_REPOSITORY ?? '',
    folder = resolve(env.LOOKBACK_FOLDER || 'lookback-history');
  let address: string | null = null,
    pull: number | null = null;
  try {
    pull = pullOf(env);
  } catch (e) {
    console.log(`::error title=Lookback failed::${(e as Error).message}`);
    return 1;
  }
  if (pull === null && env.LOOKBACK_PUBLISH === 'true') {
    const here = env.GITHUB_REPOSITORY ?? repo,
      pages = await promisify(execFile)('gh', ['api', `repos/${here}/pages`]).then(
        r => JSON.parse(r.stdout) as Pages,
        () => null
      );
    const page =
        pages &&
        (await fetch(pages.html_url, { signal: AbortSignal.timeout(20_000) }).then(
          r => (r.ok ? r.text() : null),
          () => null
        )),
      why = obstacle(here, pages, page);
    if (why) {
      console.log(`::error title=Not published::${why}`);
      return 1;
    }
    address = await secure(pages!.html_url, url => fetch(url, { signal: AbortSignal.timeout(20_000) }));
  }
  const settings = env.LOOKBACK_SETTINGS?.trim() ? join(env.RUNNER_TEMP ?? '.', 'lookback.env') : null;
  if (settings) writeFileSync(settings, `${env.LOOKBACK_SETTINGS}\n`);
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL('../src/main.ts', import.meta.url)),
      ...command(env, pull === null ? { folder, address } : { pull }, settings)
    ],
    { stdio: 'inherit' }
  );
  const code = await new Promise<number>(done => {
    child.on('close', c => {
      done(c ?? 1);
    });
  });
  if (code === 0 && pull === null && env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `folder=${folder}\n`);
  return code;
}

if (import.meta.main) process.exitCode = await main();
