// Turning on what GitHub does by itself: the files are the ones of the guide, and each button makes one commit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { Duties, jobsIn, workflow } from '../src/duties.ts';
import { GitHubHub } from '../src/github.ts';
import type { Repo } from '../src/repo.ts';
import { Refusal, Restorer, type Hub } from '../src/restore.ts';
import { Site } from './site.ts';

let site: Site, refuse: Error | null;
const docs = readFileSync(new URL('../docs/automation.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n'),
  examples = [...docs.matchAll(/```yaml\n([\s\S]*?)```/g)].map(m => m[1]!);
const main = () => site.git('-C', site.origin, 'rev-parse', 'main'),
  files = () => site.git('-C', site.origin, 'ls-tree', '-r', '--name-only', 'main').split('\n'),
  file = (path: string) => site.git('-C', site.origin, 'show', `main:${path}`);

before(async () => {
  site = await Site.make(
    [['Start', { 'index.html': '<!doctype html><title>Shop</title><h1>Shop</h1><p>Open today.</p>\n' }]],
    {
      extras: s => {
        const hub: Hub = {
          head: async () => s.git('-C', s.origin, 'rev-parse', 'main'),
          me: async () => ({ name: 'Dana', email: '1+dana@users.noreply.github.com' }),
          commit: () => Promise.reject(new Error('Not needed.')),
          advance: () => Promise.reject(new Error('Not needed.')),
          publish: async sha => {
            if (refuse) throw refuse;
            await s.repo.push(sha, 'main');
          }
        };
        return {
          restorer: new Restorer(s.project, s.repo, hub),
          duties: new Duties({ project: s.project, repo: s.repo, build: true })
        };
      }
    }
  );
});
after(() => site?.close());

test('the files are the same as in the guide', () => {
  for (const id of ['looks', 'week', 'picture'] as const) {
    const at = { branch: 'main', build: true },
      own = (text: string) => text.replace(/ {2}# only if your app has a build step/g, '').trim();
    assert.ok(examples.map(own).includes(workflow(id, at).trim()), `${id}:\n${workflow(id, at)}`);
    assert.ok(!workflow(id, { ...at, build: false }).includes('build'));
    assert.deepEqual(jobsIn(workflow(id, at)), [id]);
  }
  assert.match(workflow('looks', { branch: 'main', build: false }), /- uses: meruw\/lookback@v1\n$/);
  assert.match(workflow('picture', { branch: 'a, b', build: false }), /branches: \["a, b"\]/);
});

test('a workflow that somebody wrote is known too', () => {
  const own = (more: string) =>
    `on:\n  push:\n  # pull_request: later\njobs:\n  a:\n    steps:\n      - uses: 'meruw/lookback@v0'\n        with:\n${more}`;
  assert.deepEqual(jobsIn(own('          week: "true"\n          picture: true\n')), ['week', 'picture']);
  assert.deepEqual(jobsIn(own('          # week: true\n')), []);
  assert.deepEqual(jobsIn('on: pull_request\njobs: {a: {steps: [{uses: actions/checkout@v4}]}}'), []);
});

test('people turn it on and off, and see the file first', () =>
  site.visit(async at => {
    const start = main(),
      button = at.locator('[data-duty=week]');
    await at.locator('[data-room=duties]').click();
    await button.getByText('Turn on').click();
    await at.locator('#dutyd summary').click();
    assert.match(await at.locator('#dutyf').innerText(), /week: true\n\s+publish: false\n\s+build: true/);
    await at.locator('#duty button[value=no]').click();
    assert.equal(main(), start);

    refuse = new Refusal('GitHub needs one more permission.');
    await button.click();
    await at.locator('#dutyy').click();
    await at.locator('#toast').getByText('GitHub needs one more permission.').waitFor();
    assert.equal(main(), start);
    refuse = null;

    await button.click();
    await at.locator('#dutyy').click();
    await button.getByText('Turn off').waitFor();
    assert.deepEqual(files(), ['.github/workflows/lookback-week.yml', 'index.html']);
    assert.equal(file('.github/workflows/lookback-week.yml'), workflow('week', { branch: 'main', build: true }).trim());
    assert.equal(site.git('-C', site.origin, 'log', '-1', '--format=%s', 'main'), 'Turn on the weekly summary');
    assert.equal(await at.locator('#film button').count(), 1);

    await button.click();
    await at.locator('#dutyy').click();
    await button.getByText('Turn on').waitFor();
    assert.deepEqual(files(), ['index.html']);
    assert.equal(site.git('-C', site.origin, 'rev-list', '--count', 'main'), '3');
  }));

test('GitHub may want one more permission for a workflow, and says it in its own words', async () => {
  const stderr =
      '! [remote rejected] main -> main (refusing to allow an OAuth App to create or update workflow `.github/workflows/a.yml` without `workflow` scope)',
    copy = { push: () => Promise.reject(Object.assign(new Error('git push'), { stderr })) } as unknown as Repo;
  await assert.rejects(new GitHubHub('you/app', 'main', copy).publish('0'.repeat(40)), /gh auth refresh -s workflow/);
});

test('only a file of Lookback can be turned off here', async () => {
  const path = '.github/workflows/mine.yml';
  const sha = site.put('My own', { [path]: workflow('looks', { branch: 'main', build: false }) });
  site.git('push', '--quiet', '--force', site.origin, 'HEAD:refs/heads/other');
  await site.repo.fetch();
  const duties = new Duties({
    project: { ...site.project, commits: [...site.project.commits, { sha, date: '', message: '', author: '' }] },
    repo: site.repo
  });
  const [looks, week] = await duties.list();
  assert.deepEqual(
    [looks!.path, looks!.ours, looks!.url],
    [path, false, `https://github.com/test/app/blob/main/${path}`]
  );
  assert.deepEqual([week!.path, week!.ours, week!.url], [null, false, null]);
});
