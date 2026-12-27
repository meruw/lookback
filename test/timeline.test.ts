// Builds a small website with a known history and checks what Lookback says about it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import type { Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Host } from '../src/server.ts';
import { Source } from '../src/source.ts';
import { comparePictures } from '../src/pictures.ts';
import { Album, type Timeline } from '../src/timeline.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work');
let camera: Camera, host: Host, project: Project, timeline: Timeline, album: Album, source: Source;

const html = (body: string) =>
  `<!doctype html><html lang="en"><title>Courts</title><link rel="stylesheet" href="/style.css"><body>${body}</body></html>`;
const plain = 'body{font:16px Arial}';
const club =
  'body{font:16px Arial;background:#0f1830;color:#fff}button{background:#d6ea3c;font-size:20px;padding:14px 30px}';
const form = '<h1>Book a court</h1><label>Day <input id="day"></label>';
const steps: [message: string, files: Record<string, string | null>][] = [
  ['Start with a form', { 'index.html': html(`${form}<button>Submit</button>`), 'style.css': plain }],
  ['Club colors', { 'style.css': club }],
  ['Write the readme', { 'README.md': '# Courts' }],
  ['Tidy the styles', { 'style.css': `/* Club look */${club}` }],
  ['Clearer button', { 'index.html': html(`${form}<button>Book court 3</button>`) }],
  ['Show the next game', { 'index.html': html(`${form}<h2>Your next game</h2><p>Saturday at ten, court 1</p>`) }],
  [
    'Bring the button back',
    { 'index.html': html(`${form}<h2>Your next game</h2><p>Saturday at ten, court 1</p><button>Book court 3</button>`) }
  ],
  [
    'Add a banner',
    {
      'index.html': html(
        `${form}<h2>Your next game</h2><p>Saturday at ten, court 1</p><button>Book court 3</button><div style="position:fixed;inset:0;background:#0008"></div>`
      )
    }
  ],
  [
    'Add moving stars',
    {
      'index.html': html(
        `<canvas id="c" width="900" height="500"></canvas><script>const x=c.getContext('2d');(function f(){x.fillStyle='#fff';x.fillRect(0,0,900,500);x.fillStyle='#000';for(let i=0;i<300;i++)x.fillRect(Math.random()*900,Math.random()*500,6,6);requestAnimationFrame(f)})()</script>`
      )
    }
  ],
  [
    'Ask a server',
    { 'index.html': html(`<h1>Orders</h1><p>Nothing to show</p><script>fetch('/api/orders')</script>`) }
  ],
  ['Oops', { 'index.html': null }]
];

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
  const commits = steps.map(([message, files], i) => {
    for (const [name, text] of Object.entries(files))
      text === null ? rmSync(join(work, name)) : writeFileSync(join(work, name), text);
    git('add', '--all');
    git('commit', '--quiet', '--message', message);
    return {
      sha: git('rev-parse', 'HEAD'),
      date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
      message,
      author: 'Test'
    };
  });
  project = {
    repo: 'test/courts',
    branch: 'main',
    folder: '',
    base: '/',
    writable: false,
    hidden: false,
    url: null,
    live: null,
    commits,
    links: new Map()
  };
  const [repo, eye] = await Promise.all([Repo.open(work, join(dir, 'repo.git')), Camera.open()]);
  camera = eye;
  album = new Album(join(dir, 'shots'));
  source = new Source(project, repo, ['/'], new Builder(repo, dir));
  host = await serve(project, source, album);
  timeline = await album.fill(project, source, camera);
});
after(async () => {
  await camera?.close();
  host?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const said = (title: string) =>
  timeline.versions.find(v => v.title === title)?.looks[0]!.changes.map(c => `${c.type}: ${c.text}`);

test('only the versions a person could tell apart are kept', () => {
  assert.deepEqual(
    timeline.versions.map(v => v.title),
    [
      'Start with a form',
      'Club colors',
      'Clearer button',
      'Show the next game',
      'Bring the button back',
      'Add a banner',
      'Add moving stars',
      'Ask a server'
    ],
    JSON.stringify(timeline.versions.map(v => [v.title, v.looks[0]!.differs, v.looks[0]!.changes.map(c => c.text)]))
  );
  assert.deepEqual(timeline.versions[1]!.unseen, ['Write the readme', 'Tidy the styles']);
});
test('a new look is noticed', () => {
  assert.ok(said('Club colors')!.includes('changed: New background color'));
});
test('a reworded button is noticed', () => {
  assert.deepEqual(said('Clearer button'), ['changed: Button “Submit” now says “Book court 3”']);
});
test('the moment the button vanished is noticed', () => {
  assert.deepEqual(said('Show the next game'), [
    'gone: Button “Book court 3”',
    'new: Title “Your next game”',
    'new: Text “Saturday at ten, court 1”'
  ]);
});
test('its return is noticed', () => {
  assert.deepEqual(said('Bring the button back'), ['new: Button “Book court 3”']);
});
test('a button that can no longer be pressed is noticed', () => {
  assert.ok(said('Add a banner')!.includes('changed: Button “Book court 3” is covered by something else'));
});
test('a version without a page is listed apart', () => {
  assert.deepEqual(
    timeline.failed.map(f => f.title),
    ['Oops']
  );
});
test('an app that misses its server is marked', () => {
  assert.deepEqual(
    timeline.versions.filter(v => v.looks[0]!.alone).map(v => v.title),
    ['Ask a server']
  );
});
test('any two versions can be compared', async () => {
  const [first, , , next] = timeline.versions;
  assert.ok((await album.compare(first!.sha, next!.sha))!.some(c => c.type === 'gone' && c.text === 'Button “Submit”'));
});
test('moving pages give the same picture every time', async () => {
  const stars = project.commits[8]!,
    [first, ...others] = await Promise.all(
      Array.from({ length: 8 }, () => camera.shoot(source.local(stars.sha), stars.date))
    );
  for (const other of others) assert.equal(comparePictures(first!.png, other.png).share, 0);
});

const ask = (path: string, hostName: string, method = 'GET') =>
  new Promise<number>((done, fail) => {
    request({ host: '127.0.0.1', port: host.port, path, method, headers: { host: hostName } }, r => {
      r.resume();
      done(r.statusCode!);
    })
      .on('error', fail)
      .end();
  });
test('the local server answers only what it should', async () => {
  assert.deepEqual(
    await Promise.all([
      ask('/api/timeline', 'localhost'),
      ask('/api/timeline', 'evil.example'),
      ask('/', 'localhost', 'POST'),
      ask('/shots/..%2f..%2fpackage.json', 'localhost'),
      ask('/', `v${'0'.repeat(40)}.localhost`),
      ask('/api/timeline', `v${project.commits[0]!.sha}.localhost`)
    ]),
    [200, 403, 405, 404, 404, 404]
  );
});
