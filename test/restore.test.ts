// Going back, against a branch in a folder instead of GitHub. The rules are the same: a branch
// only moves forward, and only from where it really is.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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

const page = (body: string) => `<!doctype html><title>Courts</title><h1>Book a court</h1>${body}`;
const steps: [string, Record<string, string>][] = [
  ['Start', { 'index.html': page('<button>Book</button>'), 'server/migrations/1.sql': 'create table a();' }],
  ['Add prices', { 'index.html': page('<button>Book</button><p>From $18</p>') }],
  ['Lose the button', { 'index.html': page('<p>From $18</p>'), 'server/migrations/2.sql': 'create table b();' }]
];
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com'
};
let dir: string,
  origin: string,
  commits: Commit[],
  camera: Camera,
  project: Project,
  repo: Repo,
  hub: FolderHub,
  restorer: Restorer,
  host: Host,
  album: Album;
const git = (at: string, ...args: string[]) =>
  execFileSync('git', ['-C', at, '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...IDENTITY }
  }).trim();
const tree = (sha: string) => git(origin, 'rev-parse', `${sha}^{tree}`),
  head = () => git(origin, 'rev-parse', 'main');

class FolderHub implements Hub {
  made = 0;
  pause: Promise<void> | null = null;
  async head() {
    await this.pause;
    return head();
  }
  async commit(tree: string, parent: string, message: string) {
    this.made++;
    const sha = git(origin, 'commit-tree', tree, '-p', parent, '-m', message);
    return { sha, date: new Date().toISOString(), message, author: 'Test' };
  }
  async advance(sha: string) {
    try {
      git(origin, 'merge-base', '--is-ancestor', 'main', sha);
    } catch {
      throw new Refusal('Someone else changed the project at the same moment. Nothing was changed.');
    }
    git(origin, 'update-ref', 'refs/heads/main', sha);
  }
  async publish() {
    throw new Error('Not used here, see undo.test.ts.');
  }
  async me() {
    return { name: 'Test', email: 'test@example.com' };
  }
}

before(async () => {
  camera = await Camera.open();
});
after(async () => {
  await camera?.close();
});
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'lb-'));
  origin = join(dir, 'origin');
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', origin]);
  commits = steps.map(([message, files], i) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(origin, name)), { recursive: true });
      writeFileSync(join(origin, name), text);
    }
    git(origin, 'add', '--all');
    git(origin, 'commit', '--quiet', '--message', message);
    return { sha: head(), date: new Date(Date.UTC(2026, 10, 1 + i, 12)).toISOString(), message, author: 'Test' };
  });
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
  hub = new FolderHub();
  restorer = new Restorer(project, repo, hub);
  const source = new Source(project, repo, ['/'], new Builder(repo, dir));
  album = new Album(join(dir, 'shots'));
  host = await serve(project, source, album, { restorer });
  await album.fill(project, source, camera);
});
afterEach(() => {
  host.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const refused = (why: RegExp) => (e: unknown) => e instanceof Refusal && why.test(e.message);

test('going back adds one commit with the old files and keeps the rest', async () => {
  const [first, , last] = commits as [Commit, Commit, Commit];
  const { commit } = await restorer.goBack(first.sha, last.sha, last.sha);
  assert.equal(head(), commit.sha);
  assert.equal(tree(commit.sha), tree(first.sha));
  assert.equal(git(origin, 'rev-parse', `${commit.sha}^`), last.sha);
  assert.equal(git(origin, 'rev-list', '--count', 'main'), '4');
  assert.match(commit.message, /^Go back to the version from November 1, 2026\n/);
});

test('undo brings the newer files back with another commit', async () => {
  const [first, , last] = commits as [Commit, Commit, Commit];
  const { commit } = await restorer.goBack(first.sha, last.sha, last.sha);
  assert.equal(restorer.canUndo, true);
  await restorer.undo(commit.sha);
  assert.equal(tree(head()), tree(last.sha));
  assert.equal(git(origin, 'rev-list', '--count', 'main'), '5');
  assert.equal(restorer.canUndo, false);
  await assert.rejects(restorer.undo(head()), refused(/nothing to undo/));
});

test('nothing happens when someone else changed the project', async () => {
  const [first, , last] = commits as [Commit, Commit, Commit];
  git(origin, 'commit', '--quiet', '--allow-empty', '--message', 'Someone else');
  const theirs = head();
  await assert.rejects(restorer.goBack(first.sha, last.sha, last.sha), refused(/changed on GitHub/));
  assert.equal(head(), theirs);
  assert.equal(hub.made, 0);
});

test('a change in the very last moment is not lost either', async () => {
  const [first, , last] = commits as [Commit, Commit, Commit],
    store = hub.commit.bind(hub);
  hub.commit = async (...args) => {
    const made = await store(...args);
    git(origin, 'commit', '--quiet', '--allow-empty', '--message', 'Someone else');
    return made;
  };
  await assert.rejects(restorer.goBack(first.sha, last.sha, last.sha), refused(/same moment/));
  assert.equal(git(origin, 'log', '-1', '--format=%s', 'main'), 'Someone else');
});

test('a double click goes back once', async () => {
  const [first, , last] = commits as [Commit, Commit, Commit];
  const results = await Promise.allSettled([
    restorer.goBack(first.sha, last.sha, last.sha),
    restorer.goBack(first.sha, last.sha, last.sha)
  ]);
  assert.deepEqual(
    results.map(r => r.status),
    ['fulfilled', 'rejected']
  );
  assert.equal(hub.made, 1);
});

test('unknown and identical versions are refused', async () => {
  const last = commits[2]!;
  await assert.rejects(restorer.goBack('f'.repeat(40), last.sha, last.sha), refused(/does not know/));
  await assert.rejects(restorer.goBack(last.sha, last.sha, last.sha), refused(/already has exactly/));
  assert.equal(hub.made, 0);
});

test('the plan counts files and notices the database', async () => {
  assert.deepEqual(await restorer.plan(commits[1]!.sha, commits[2]!.sha), {
    sha: commits[1]!.sha,
    head: commits[2]!.sha,
    files: 2,
    database: true
  });
});

const ask = (headers: Record<string, string>, body: object, method = 'POST', path = '/api/restore') =>
  new Promise<{ status: number; text: string }>((done, fail) => {
    const r = request(
      { host: '127.0.0.1', port: host.port, path, method, headers: { host: `localhost:${host.port}`, ...headers } },
      a => {
        let text = '';
        a.on('data', d => {
          text += d;
        }).on('end', () => done({ status: a.statusCode!, text }));
      }
    );
    r.on('error', fail);
    r.end(method === 'POST' ? JSON.stringify(body) : undefined);
  });
test('only the app itself can ask for a change', async () => {
  const key = (JSON.parse((await ask({}, {}, 'GET', '/api/timeline')).text) as { key: string }).key,
    own = `http://localhost:${host.port}`,
    json = 'application/json';
  const wish = { sha: commits[0]!.sha, head: commits[2]!.sha },
    good = { origin: own, 'x-lookback-key': key, 'content-type': json };
  const tries = await Promise.all([
    ask({ ...good, origin: 'https://evil.example' }, wish),
    ask({ ...good, origin: `http://v${commits[0]!.sha}.localhost:${host.port}` }, wish),
    ask({ 'x-lookback-key': key, 'content-type': json }, wish),
    ask({ ...good, 'x-lookback-key': 'guess' }, wish),
    ask({ ...good, 'content-type': 'text/plain' }, wish),
    ask({ ...good, host: `v${commits[0]!.sha}.localhost` }, wish),
    ask({ ...good, host: 'evil.example' }, wish),
    ask(good, wish, 'GET')
  ]);
  assert.deepEqual(
    tries.map(t => t.status),
    [403, 403, 403, 403, 403, 405, 405, 404]
  );
  assert.equal(head(), commits[2]!.sha);
  assert.equal((await ask(good, wish)).status, 200);
});

test('without permission there is no key and no way to change anything', async () => {
  const closed = await serve(project, new Source(project, repo, ['/'], new Builder(repo, dir)), album),
    was = host;
  host = closed;
  try {
    assert.equal('key' in JSON.parse((await ask({}, {}, 'GET', '/api/timeline')).text), false);
    assert.equal(
      (await ask({ origin: `http://localhost:${closed.port}`, 'content-type': 'application/json' }, {})).status,
      405
    );
  } finally {
    closed.close();
    host = was;
  }
});

test('a person can go back and undo it in the app', async () => {
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' }));
  try {
    const view = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await view.goto(`http://localhost:${host.port}`);
    const frames = view.locator('#film button'),
      dialog = view.locator('#ask');
    await frames.nth(1).click();
    await view.getByRole('button', { name: 'Go back to this version' }).click();
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /2 files change in test\/courts/);
    assert.equal(await view.locator('#askd').isVisible(), true);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(head(), commits[2]!.sha);

    await view.getByRole('button', { name: 'Go back to this version' }).click();
    await dialog.getByRole('button', { name: 'Go back' }).click();
    await view.getByText('Nothing was deleted.').waitFor();
    assert.equal(await frames.count(), 4);
    assert.match(await view.locator('#chg').innerText(), /New\s+Button “Book”/);
    assert.equal(tree(head()), tree(commits[1]!.sha));

    await view.getByRole('button', { name: 'Undo' }).click();
    await view.getByText('Undone.').waitFor();
    assert.equal(await frames.count(), 5);
    assert.equal(tree(head()), tree(commits[2]!.sha));
    assert.equal(git(origin, 'rev-list', '--count', 'main'), '5');
  } finally {
    await browser.close();
  }
});
