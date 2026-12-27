// A project that grows while Lookback is looking. A button is lost and comes back, and GitHub hears
// about both.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { raise, type Desk } from '../src/alerts.ts';
import { Builder } from '../src/build.ts';
import { Camera, type Wish } from '../src/capture.ts';
import type { Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Host } from '../src/server.ts';
import { Restorer, type Hub } from '../src/restore.ts';
import { Source } from '../src/source.ts';
import { Album, viewsOf } from '../src/timeline.ts';
import { Turn } from '../src/turn.ts';
import { Watcher } from '../src/watch.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work'),
  state = join(dir, 'alerts.json');
const page = (body: string) =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Courts</title><style>body{font:18px Arial}</style><h1>Book a court</h1>${body}`;
const turn = new Turn();
let camera: Camera, host: Host, project: Project, album: Album, watcher: Watcher, copy: Repo, place: Source;
const git = (...args: string[]) =>
  execFileSync(
    'git',
    [
      '-C',
      work,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.autocrlf=false',
      ...args
    ],
    { encoding: 'utf8' }
  ).trim();
const commit = (message: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(work, name), text);
  git('add', '--all');
  git('commit', '--quiet', '--message', message);
  return git('rev-parse', 'HEAD');
};
const written: { title: string; body: string }[] = [],
  closed: [number, string][] = [];
const desk: Desk = {
  find: async sha => {
    const i = written.findIndex(w => w.body.includes(sha));
    return i < 0 ? null : i + 1;
  },
  open: async (title, body) => written.push({ title, body }),
  close: async (issue, comment) => {
    closed.push([issue, comment]);
  }
};

before(async () => {
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', work]);
  const sha = commit('Start', { 'index.html': page('<button>Book</button>') });
  project = {
    repo: 'test/courts',
    branch: 'main',
    folder: '',
    base: '/',
    writable: false,
    hidden: false,
    url: null,
    live: null,
    commits: [{ sha, date: '2026-11-01T12:00:00Z', message: 'Start', author: 'Test' }],
    links: new Map()
  };
  const [repo, eye] = await Promise.all([Repo.open(work, join(dir, 'repo.git')), Camera.open()]),
    views = viewsOf(['/'], true);
  camera = eye;
  const source = new Source(project, repo, ['/'], new Builder(repo, dir)),
    studio = () => Camera.open();
  album = new Album(join(dir, 'shots'), views);
  copy = repo;
  place = source;
  watcher = new Watcher(project, repo, source, album, studio, async () => git('rev-parse', 'main'), turn);
  host = await serve(project, source, album, { studio, watcher });
  await album.fill(project, source, camera);
});
after(async () => {
  watcher?.stop();
  host?.close();
  await camera?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('nothing new is nothing', async () => {
  assert.deepEqual(await watcher.look(), []);
  assert.deepEqual(await raise(project, album, desk, state), { opened: [], closed: [] });
});
test('several commits at once are told apart', async () => {
  commit('Write the readme', { 'README.md': '# Courts' });
  commit('Tidy, says @dana [now](http://evil.example)', { 'index.html': page('<p>From $18</p>') });
  const added = await watcher.look();
  assert.deepEqual(
    added.map(v => v.title),
    ['Tidy, says @dana [now](http://evil.example)']
  );
  assert.deepEqual(album.timeline.versions[0]!.unseen, ['Write the readme']);
  assert.equal(project.commits.length, 3);
});
test('what was lost is written down once, and nobody is called by accident', async () => {
  const at = (v: { sha: string }, view: number) => `https://example.com/pictures/${v.sha.slice(0, 4)}-${view}.webp`;
  assert.deepEqual(await raise(project, album, desk, state, at), { opened: [1], closed: [] });
  assert.deepEqual(await raise(project, album, desk, state, at), { opened: [], closed: [] });
  const [{ title, body }] = written as [{ title: string; body: string }];
  assert.equal(title, 'Button “Book” is gone');
  assert.match(body, /- \*\*Home:\*\* Button “Book” is gone\n- \*\*Home on a phone:\*\* Button “Book” is gone/);
  assert.match(body, /!\[Before\]\(https:\/\/example\.com\/pictures\/\w{4}-1\.webp\)/);
  assert.ok(!/@dana/.test(body) && !/\[now\]\(http/.test(body), body);
});
test('when it is back, the issue is closed', async () => {
  commit('Bring it back', { 'index.html': page('<p>From $18</p><button>Book</button>') });
  await watcher.look();
  assert.deepEqual(await raise(project, album, desk, state), { opened: [], closed: [1] });
  assert.match(closed[0]![1], /^Everything is back since “Bring it back”/);
});
test('nobody goes back over a version they have not seen', async () => {
  const hub = { head: async () => git('rev-parse', 'main') } as unknown as Hub,
    restorer = new Restorer(project, copy, hub, turn),
    known = project.commits.at(-1)!.sha,
    first = project.commits[0]!.sha;
  commit('Someone is faster', { 'index.html': page('<p>From $20</p><button>Book</button>') });
  const looking = watcher.look();
  await assert.rejects(restorer.goBack(first, known, known), /adding a new version/);
  assert.deepEqual(
    (await looking).map(v => v.title),
    ['Someone is faster']
  );
  await assert.rejects(restorer.goBack(first, known, known), /changed on GitHub/);
  await turn.take('changing the project', async () => {
    commit('Later', { 'index.html': page('<p>From $25</p><button>Book</button>') });
    assert.deepEqual(await watcher.look(), []);
  });
  assert.deepEqual(
    (await watcher.look()).map(v => v.title),
    ['Later']
  );
});
test('a preview and a view that failed do not get in the way', async () => {
  const at = (message: string, body: string) => ({
      sha: commit(message, { 'index.html': page(body) }),
      date: new Date().toISOString(),
      message,
      author: 'Test'
    }),
    blind = {
      shoot: (url: string, date: string, wish: Wish) =>
        wish.screen === 'phone' ? Promise.reject(new Error('It took too long.')) : camera.shoot(url, date, wish)
    } as unknown as Camera;
  const one = at('One', '<h2>One</h2><button>Book</button>'),
    two = at('Two', '<h2>Two</h2><button>Book</button>'),
    three = at('Three', '<h2>Three</h2><button>Book</button>');
  await copy.fetch();
  project.commits.push(one, two, three);
  await album.sketch(one, blind, place);
  await album.sketch(two, camera, place);
  album.accept(one);
  album.accept(two);
  const last = album.timeline.versions.at(-1)!;
  assert.equal(album.timeline.versions.at(-2)!.looks[1], null);
  assert.ok(
    last.looks[1]!.changes.some(c => c.text === 'Title “Two”') &&
      !last.looks[1]!.changes.some(c => c.text === 'This whole page'),
    JSON.stringify(last.looks[1]!.changes)
  );
  await album.sketch(three, camera, place);
  album.accept(three);
  assert.equal(album.timeline.versions.at(-1)!.title, 'Three');
});
test('older work that comes in with a pull is no loss', async () => {
  const base = git('rev-parse', 'HEAD');
  commit('Add a way to pay', {
    'pay.html': '<p>Pay</p>',
    'index.html': page('<h2>Three</h2><button>Book</button><button>Pay</button>')
  });
  assert.deepEqual(
    (await watcher.look()).map(v => v.title),
    ['Add a way to pay']
  );
  const pay = git('rev-parse', 'HEAD');
  git('checkout', '--quiet', '-b', 'mine', base);
  commit('My older work', { 'mine.txt': 'mine' });
  git('merge', '--quiet', '--no-edit', '--message', 'Merge main', pay);
  git('branch', '--force', 'main', 'mine');
  git('checkout', '--quiet', 'main');
  assert.deepEqual(await watcher.look(), []);
  assert.deepEqual(
    [project.commits.at(-1)!.message, project.commits.filter(c => c.message === 'My older work').length],
    ['Merge main', 0]
  );
  assert.equal(album.timeline.versions.at(-1)!.title, 'Add a way to pay');
});
test('issues are closed when everything is back, and only then', async () => {
  const file = join(dir, 'other alerts.json'),
    all: string[] = [],
    shut: number[] = [],
    other: Desk = {
      find: async sha => {
        const i = all.findIndex(b => b.includes(sha));
        return i < 0 ? null : i + 1;
      },
      open: async (_, body) => all.push(body),
      close: async issue => {
        shut.push(issue);
      }
    };
  await raise(project, album, other, file);
  // Reworded first and lost later: it is the name of now that has to come back.
  commit('Reword it', { 'index.html': page('<h2>Three</h2><button>Book</button><button>Pay now, please</button>') });
  await watcher.look();
  commit('Lose it', { 'index.html': page('<h2>Three</h2><button>Book</button>') });
  await watcher.look();
  assert.deepEqual((await raise(project, album, other, file)).opened, [1]);
  rmSync(file);
  await raise(project, album, other, file);
  assert.equal(all.length, 1);
  commit('Find it', { 'index.html': page('<h2>Three</h2><button>Book</button><button>Pay now, please</button>') });
  await watcher.look();
  commit('Break it', { 'index.html': page('<h2>Three</h2><button>Book</button><script>nothing()</script>') });
  await watcher.look();
  commit('Only the button is back', {
    'index.html': page('<h2>Three</h2><button>Book</button><button>Pay now, please</button><script>nothing()</script>')
  });
  await watcher.look();
  assert.deepEqual(await raise(project, album, other, file), { opened: [2], closed: [] });
  assert.ok(!all[1]!.includes('closes this issue by itself'));
});
test('people see new versions arrive', async () => {
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' }));
  try {
    const at = await browser.newPage({ viewport: { width: 1280, height: 820 } });
    await at.goto(`http://localhost:${host.port}`);
    const before = album.timeline.versions.length;
    await at
      .locator('#film button')
      .nth(before - 1)
      .waitFor();
    assert.equal(await at.locator('#eye').innerText(), 'Watching');
    const told: string[] = [];
    watcher.start(0.5, versions => {
      told.push(...versions.map(v => v.title));
    });
    commit('Hide it again', { 'index.html': page('<p>From $18</p>') });
    await at.locator('#toast').getByText('Button “Book” is gone since “Hide it again”').waitFor({ timeout: 20_000 });
    assert.equal(await at.locator('#film button').count(), before + 1);
    assert.equal(await at.locator('#title').innerText(), 'Hide it again');
    // The page hears of it first. The terminal does when the browser that took the picture is closed, which takes a
    // while on a slow computer.
    for (let turn = 0; !told.length && turn < 300; turn++) await new Promise(done => setTimeout(done, 100));
    assert.deepEqual(told, ['Hide it again']);
    git('reset', '--quiet', '--hard', 'HEAD~2');
    commit('Another story', { 'index.html': page('<p>New</p>') });
    await at.locator('#eye').getByText('Stopped').waitFor({ timeout: 20_000 });
  } finally {
    await browser.close();
  }
});
