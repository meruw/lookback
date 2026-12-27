// Takes one change out of the middle of a history and keeps what came later, with a branch in a
// folder that gets a real push, as GitHub would.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { chromium } from 'playwright-core';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import type { Commit, Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { Refusal, Restorer, type Hub } from '../src/restore.ts';
import { serve, type Host } from '../src/server.ts';
import { Source } from '../src/source.ts';
import { Album } from '../src/timeline.ts';

const page = (menu: string, body: string) =>
  `<!doctype html>\n<html lang="en">\n<title>Courts</title>\n<link rel="stylesheet" href="style.css">\n<nav>\n${menu}\n</nav>\n\n<h1>Book a court</h1>\n<p>Open until ten.</p>\n<p>Four courts by the river.</p>\n<p>Bring your own racket.</p>\n\n${body}\n`;
const plain = 'body{font:18px Arial}\n',
  steps: [string, Record<string, string>][] = [
    ['Start', { 'index.html': page('<a href="#">Rules</a>', '<button>Book</button>'), 'style.css': plain }],
    ['Hide the button by accident', { 'style.css': `${plain}button{display:none}\n` }],
    ['Add prices', { 'index.html': page('<a href="#">Rules</a>', '<button>Book</button>\n<p>From $18</p>') }],
    [
      'Change the menu',
      {
        'index.html': page('<a href="#">House rules</a>', '<button>Book</button>\n<p>From $18</p>'),
        'migrations/1.sql': 'create table a();\n'
      }
    ],
    [
      'Change the menu again',
      { 'index.html': page('<a href="#">Our rules</a>', '<button>Book</button>\n<p>From $18</p>') }
    ]
  ];
let dir: string,
  origin: string,
  commits: Commit[],
  camera: Camera,
  project: Project,
  repo: Repo,
  restorer: Restorer,
  host: Host,
  album: Album;
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com'
};
const git = (at: string, ...args: string[]) =>
  execFileSync('git', ['-C', at, '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...IDENTITY }
  }).trim();
const head = () => git(origin, 'rev-parse', 'main'),
  file = (name: string) => git(origin, 'show', `main:${name}`);

const hub: Hub = {
  head: async () => head(),
  me: async () => ({ name: 'Dana', email: '1+dana@users.noreply.github.com' }),
  commit: async (tree, parent, message) => ({
    sha: git(origin, 'commit-tree', tree, '-p', parent, '-m', message),
    date: new Date().toISOString(),
    message,
    author: 'Dana'
  }),
  advance: async sha => {
    git(origin, 'update-ref', 'refs/heads/main', sha);
  },
  publish: async sha => {
    await repo.push(sha, 'main').catch((e: unknown) => {
      if (/rejected/.test((e as { stderr?: string }).stderr ?? ''))
        throw new Refusal('Someone else changed the project at the same moment. Nothing was changed.');
      throw e;
    });
  }
};

before(async () => {
  camera = await Camera.open();
});
after(async () => {
  await camera?.close();
});
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'lb-'));
  origin = join(dir, 'origin.git');
  const work = join(dir, 'work');
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', work]);
  commits = steps.map(([message, files], i) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(work, name, '..'), { recursive: true });
      writeFileSync(join(work, name), text);
    }
    git(work, 'add', '--all');
    git(work, 'commit', '--quiet', '--message', message);
    return {
      sha: git(work, 'rev-parse', 'HEAD'),
      date: new Date(Date.UTC(2026, 10, 1 + i, 12)).toISOString(),
      message,
      author: 'Test'
    };
  });
  execFileSync('git', ['clone', '--quiet', '--bare', work, origin]);
  project = {
    repo: 'test/courts',
    branch: 'main',
    folder: '',
    base: '/',
    writable: true,
    hidden: false,
    url: null,
    live: null,
    commits: [...commits],
    links: new Map()
  };
  repo = await Repo.open(origin, join(dir, 'repo.git'));
  restorer = new Restorer(project, repo, hub);
  const source = new Source(project, repo, ['/'], new Builder(repo, dir));
  album = new Album(join(dir, 'shots'));
  host = await serve(project, source, album, { restorer, studio: () => Camera.open() });
  await album.fill(project, source, camera);
});
afterEach(() => {
  host.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('one change goes, and what came later stays', async () => {
  const last = commits.at(-1)!.sha,
    draft = await restorer.draft(commits[1]!.sha, last);
  assert.equal(head(), last, "a draft is nobody else's business");
  assert.deepEqual([draft.files, draft.database], [1, false]);
  await restorer.keep(draft, last);
  assert.equal(head(), draft.commit.sha);
  assert.equal(file('style.css'), plain.trim());
  assert.match(file('index.html'), /Our rules[\s\S]*From \$18/);
  assert.equal(
    git(origin, 'log', '-1', '--format=%an <%ae> %s', 'main'),
    'Dana <1+dana@users.noreply.github.com> Undo "Hide the button by accident"'
  );
  assert.equal(git(origin, 'rev-list', '--count', 'main'), '6');
});
test('a change that later ones built on is refused, by name', async () => {
  await assert.rejects(
    restorer.draft(commits[3]!.sha, commits.at(-1)!.sha),
    (e: unknown) => e instanceof Refusal && /same places.*index\.html/.test(e.message)
  );
  await assert.rejects(restorer.draft(commits[0]!.sha, commits.at(-1)!.sha), /where the project starts/);
  await assert.rejects(restorer.draft(commits[1]!.sha, commits[2]!.sha), /changed on GitHub/);
  assert.equal(head(), commits.at(-1)!.sha);
});
test('nothing happens when someone else was faster', async () => {
  const last = commits.at(-1)!.sha,
    draft = await restorer.draft(commits[1]!.sha, last),
    other = git(origin, 'commit-tree', `${last}^{tree}`, '-p', last, '-m', 'Someone else');
  git(origin, 'update-ref', 'refs/heads/main', other);
  await assert.rejects(restorer.keep(draft, last), /changed on GitHub/);
  hub.head = async () => last;
  try {
    await assert.rejects(restorer.keep(draft, last), /at the same moment/);
  } finally {
    hub.head = async () => head();
  }
  assert.equal(head(), other);
});
test('it can be taken back', async () => {
  const last = commits.at(-1)!.sha;
  await restorer.keep(await restorer.draft(commits[1]!.sha, last), last);
  const { sameAs } = await restorer.undo(head());
  assert.equal(sameAs, last);
  assert.equal(git(origin, 'rev-parse', 'main^{tree}'), git(origin, 'rev-parse', `${last}^{tree}`));
  assert.match(git(origin, 'log', '-1', '--format=%s', 'main'), /^Take back: Undo "Hide the button/);
});
test('a quoted title does not do its work again, and no tag goes along', async () => {
  const work = join(dir, 'work');
  writeFileSync(join(work, 'style.css'), `${plain}button{display:none}\nh1{color:red}\n`);
  git(work, 'commit', '--quiet', '--all', '--message', 'Fix it, closes #12 for @dana [skip ci]');
  git(work, 'tag', '--annotate', '--message', 'Old release', 'v1');
  git(work, 'push', '--quiet', origin, 'main', 'v1');
  const sha = git(work, 'rev-parse', 'HEAD');
  await repo.fetch();
  git(repo.dir, 'fetch', '--quiet', 'origin', '--tags');
  git(repo.dir, 'config', 'push.followTags', 'true');
  git(origin, 'tag', '--delete', 'v1');
  project.commits.push({
    sha,
    date: '2026-11-06T12:00:00Z',
    message: 'Fix it, closes #12 for @dana [skip ci]',
    author: 'Test'
  });
  await restorer.keep(await restorer.draft(sha, sha), sha);
  assert.equal(git(origin, 'log', '-1', '--format=%s', 'main'), 'Undo "Fix it, closes # 12 for @ dana (skip ci)"');
  assert.equal(git(origin, 'tag', '--list'), '');
});
test('only one thing happens at a time', async () => {
  const last = commits.at(-1)!.sha;
  await restorer.draft(commits[1]!.sha, last, async () => {
    await assert.rejects(restorer.goBack(commits[0]!.sha, last, last), /preparing a preview/);
    await assert.rejects(restorer.plan(commits[0]!.sha, last), /just arriving/);
  });
  await assert.rejects(restorer.plan(commits[0]!.sha, commits[2]!.sha), /just arriving/);
  assert.equal(head(), last);
});
test('people see how it will look before they say yes', async () => {
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' })),
    wrong: string[] = [];
  try {
    const at = await browser.newPage({ viewport: { width: 1280, height: 820 } });
    at.on('pageerror', e => {
      wrong.push(e.message);
    });
    await at.goto(`http://localhost:${host.port}`);
    await at.locator('#film button').nth(4).waitFor();
    await at.locator('#film button').nth(1).click();
    assert.match(await at.locator('#chg').innerText(), /Gone\s+Button “Book”/);
    await at.locator('[data-act=only]').click();
    await at.locator('#sure').waitFor();
    assert.equal(await at.locator('#suret').innerText(), 'Undo “Hide the button by accident”?');
    assert.match(await at.locator('#surel').innerText(), /New\s+Button “Book”/);
    await at.waitForFunction(() =>
      [...document.querySelectorAll('#pair img:not([hidden])')].every(
        i => (i as HTMLImageElement).naturalWidth === 1280
      )
    );
    assert.equal(head(), commits.at(-1)!.sha);
    await at.locator('#sure button[value=yes]').click();
    await at.locator('#toast').getByText('is undone').waitFor();
    assert.equal(await at.locator('#film button').count(), 6);
    assert.match(await at.locator('#chg').innerText(), /New\s+Button “Book”/);
    assert.equal(file('style.css'), plain.trim());
    await at.locator('[data-act=undo]').click();
    await at.locator('#toast').getByText('as it was before').waitFor();
    assert.match(file('style.css'), /display:none/);
    assert.deepEqual(wrong, []);
  } finally {
    await browser.close();
  }
});
test('only Lookback itself can ask for a draft', async () => {
  const at = `http://localhost:${host.port}`,
    ask = (headers: Record<string, string>) =>
      fetch(`${at}/api/draft`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ sha: commits[1]!.sha, head: commits.at(-1)!.sha })
      }).then(r => r.status);
  assert.deepEqual(
    await Promise.all([
      ask({}),
      ask({ 'content-type': 'application/json', origin: at }),
      ask({ 'content-type': 'application/json', 'x-lookback-key': 'guess' })
    ]),
    [403, 403, 403]
  );
});
