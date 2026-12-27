// Saves a history as a page, puts it under a folder of a website, and visits it like anybody would.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import type { Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { serve } from '../src/server.ts';
import { checkFolder, share } from '../src/share.ts';
import { Source } from '../src/source.ts';
import { Album } from '../src/timeline.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work'),
  out = join(dir, 'site', 'my history');
const steps: [string, string | null][] = [
  ['Start', '<h1>Book a court</h1><button>Book</button>'],
  ['Tidy up', '<!-- tidy --><h1>Book a court</h1><button>Book</button>'],
  ['Add <img src=x onerror=alert(1)> prices', '<h1>Book a court</h1><p>From $18</p>'],
  ['Oops', null],
  ['Bring it back', '<h1>Book a court</h1><p>From $18</p><button>Book</button>']
];
let camera: Camera, album: Album, project: Project, site: Server;

before(async () => {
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
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', work]);
  const commits = steps.map(([message, body], i) => {
    body === null
      ? rmSync(join(work, 'index.html'))
      : writeFileSync(
          join(work, 'index.html'),
          `<!doctype html><html lang="en"><title>Courts</title><style>body{font:18px Arial}</style>${body}`
        );
    git('add', '--all');
    git('commit', '--quiet', '--message', message);
    return {
      sha: git('rev-parse', 'HEAD'),
      date: new Date(Date.UTC(2026, 10, 1 + i, 12)).toISOString(),
      message: `${message}\n\nA longer secret note`,
      author: 'Private Person'
    };
  });
  project = {
    repo: 'test/courts',
    branch: 'main',
    folder: '',
    base: '/',
    writable: true,
    hidden: true,
    url: null,
    live: commits[2]!.sha,
    commits,
    links: new Map()
  };
  const [repo, eye] = await Promise.all([Repo.open(work, join(dir, 'repo.git')), Camera.open()]);
  camera = eye;
  album = new Album(join(dir, 'shots'));
  const source = new Source(project, repo, ['/'], new Builder(repo, dir)),
    host = await serve(project, source, album);
  await album.fill(project, source, camera);
  host.close();
  await share(project, album, camera, out, 'https://example.com/my-history');
  const types: Record<string, string> = {
    html: 'text/html; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    webp: 'image/webp'
  };
  site = createServer((q, r) => {
    const path = join(dir, 'site', decodeURIComponent(q.url!.endsWith('/') ? `${q.url}index.html` : q.url!));
    existsSync(path)
      ? r.writeHead(200, { 'content-type': types[path.split('.').at(-1)!]! }).end(readFileSync(path))
      : r.writeHead(404).end();
  });
  await new Promise<void>(done => {
    site.listen(0, '127.0.0.1', done);
  });
});
after(async () => {
  await camera?.close();
  site?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('only what the page needs is saved', () => {
  assert.deepEqual(readdirSync(out).sort(), [
    'engine-license.txt',
    'engine.wasm',
    'history.js',
    'index.html',
    'pictures'
  ]);
  assert.equal(readdirSync(join(out, 'pictures')).length, 3);
  const all = readFileSync(join(out, 'history.js'), 'utf8') + readFileSync(join(out, 'index.html'), 'utf8');
  for (const secret of ['Private Person', 'secret note', 'Tidy up', 'Oops', 'localhost', tmpdir()])
    assert.ok(!all.includes(secret), secret);
  assert.match(all, /og:image" content="https:\/\/example\.com\/my-history\/pictures\/[0-9a-f]{16}\.webp"/);
});

test('a visitor can look around, compare and nothing else', async () => {
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' }));
  try {
    const view = await browser.newPage({ viewport: { width: 1280, height: 820 } }),
      asked: string[] = [],
      wrong: string[] = [];
    view.on('request', r => {
      asked.push(r.url());
    });
    view.on('pageerror', e => {
      wrong.push(e.message);
    });
    view.on('dialog', d => {
      wrong.push(d.message());
      void d.dismiss();
    });
    await view.goto(`http://127.0.0.1:${(site.address() as AddressInfo).port}/my%20history/`);
    await view.locator('#film button').nth(2).waitFor();
    assert.equal(await view.title(), 'The history of courts');
    assert.equal(await view.locator('#state').innerText(), '5 commits, 3 versions with visible changes');
    assert.equal(await view.locator('#film button').nth(1).locator('em').innerText(), 'Live');
    await view.locator('#film button').nth(1).click();
    assert.equal(await view.locator('#title').innerText(), 'Add <img src=x onerror=alert(1)> prices');
    assert.match(await view.locator('#chg').innerText(), /Removed\s+Button “Book”/);
    assert.equal(await view.locator('[data-act=back]').count(), 0);
    await view.locator('[data-way=both]').click();
    assert.match(await view.locator('#chg').innerText(), /Added\s*Text “From \$18”/);
    assert.equal(await view.locator('.half').count(), 2);
    // Any other two versions can be compared too, and the page brings what is needed for that.
    await view.locator('#film button').nth(2).click();
    await view.locator('#from').selectOption({ index: 0 });
    assert.equal(await view.locator('#title').innerText(), 'All changes between these versions');
    // The address says what is on screen, so a comparison can be sent to somebody.
    const [first, , last] = album.timeline.versions.map(v => v.sha.slice(0, 7)),
      hash = () => view.evaluate(() => location.hash);
    assert.equal(await hash(), `#${first}..${last}`);
    await view.evaluate(to => (location.hash = to), `${first}..${last}/slide`);
    await view.locator('#bar').waitFor();
    await view.evaluate(to => (location.hash = to), last!);
    await view.locator('#title').getByText('Bring it back').waitFor();
    assert.equal(await view.locator('[data-way=one]').getAttribute('aria-pressed'), 'true');
    await view.evaluate(() => (location.hash = 'nothing'));
    await view.locator('#film button').nth(1).click();
    assert.equal(await hash(), `#${album.timeline.versions[1]!.sha.slice(0, 7)}`);
    assert.equal(await view.locator('#repo').getAttribute('href'), null);
    await view.locator('#film button').nth(2).click();
    await view.locator('#play').click();
    assert.equal(await view.locator('#title').innerText(), 'Start');
    assert.equal(await view.locator('#play').getAttribute('aria-pressed'), 'true');
    await view.locator('#play[aria-pressed=false]').waitFor({ timeout: 6000 });
    assert.equal(await view.locator('#title').innerText(), 'Bring it back');
    assert.ok(
      await view.evaluate(() =>
        [...document.images].filter(i => i.src).every(i => i.complete && i.naturalWidth === 1280)
      )
    );
    assert.deepEqual(wrong, []);
    assert.deepEqual(
      asked.filter(u => u.includes('/api/') || u.includes('/shots/')),
      []
    );
  } finally {
    await browser.close();
  }
});

test('a folder with other things is left alone, and an old history is replaced', async () => {
  const mine = join(dir, 'mine');
  mkdirSync(mine);
  writeFileSync(join(mine, 'thesis.txt'), 'years of work');
  await assert.rejects(share(project, album, camera, mine), /isn’t empty/);
  assert.deepEqual(readdirSync(mine), ['thesis.txt']);
  writeFileSync(join(out, 'pictures', 'old.webp'), 'old');
  await checkFolder(out);
  assert.equal((await share(project, album, camera, out)).count, 3);
  assert.ok(!existsSync(join(out, 'pictures', 'old.webp')));
});
