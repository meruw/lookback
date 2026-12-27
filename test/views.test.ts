// Follows two pages on two screens. The history has a button that is lost only on phones, and a page
// that appears later and goes away again.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { Builder } from '../src/build.ts';
import { Camera, type Capture } from '../src/capture.ts';
import type { Project } from '../src/github.ts';
import { comparePictures } from '../src/pictures.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Host } from '../src/server.ts';
import { share } from '../src/share.ts';
import { Source } from '../src/source.ts';
import { Album, viewsOf, type Timeline } from '../src/timeline.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work');
const page = (body: string, style = '') =>
  `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Courts</title><style>body{font:18px Arial;margin:20px}${style}</style>${body}`;
const home = '<h1>Book a court</h1><p>Open until ten.</p><button>Book</button>',
  broken = '@media(max-width:600px){button{display:none}}';
const steps: [string, Record<string, string | null>][] = [
  ['Start', { 'index.html': page(home) }],
  ['Tidy the styles', { 'index.html': page(home, broken) }],
  ['Say who we are', { 'about.html': page('<h1>About us</h1><p>Two brothers and four courts.</p>') }],
  ['Reword the page', { 'about.html': page('<h1>About us</h1><p>A family and five courts.</p>') }],
  ['Clean up', { 'about.html': null }]
];
let camera: Camera, project: Project, repo: Repo, source: Source, album: Album, timeline: Timeline, host: Host;
const views = viewsOf(['/', '/about.html'], true);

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
      date: new Date(Date.UTC(2026, 10, 1 + i, 12)).toISOString(),
      message,
      author: 'Test'
    };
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
    commits,
    links: new Map()
  };
  [repo, camera] = await Promise.all([Repo.open(work, join(dir, 'repo.git')), Camera.open()]);
  source = new Source(
    project,
    repo,
    views.map(v => v.page),
    new Builder(repo, dir)
  );
  album = new Album(join(dir, 'shots'), views);
  host = await serve(project, source, album);
  timeline = await album.fill(project, source, camera);
});
after(async () => {
  host?.close();
  await camera?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const said = (t: Timeline) =>
  t.versions.map(v => [v.title, v.looks.map(l => l && l.changes.map(c => `${c.type}: ${c.text}`))]);

test('views are named after their page', () => {
  assert.deepEqual(
    views.map(v => `${v.name} ${v.screen}`),
    ['Home computer', 'Home phone', '/about.html computer', '/about.html phone']
  );
  assert.equal(viewsOf(['/', '/'], false).length, 1);
});
test('what breaks only on a phone is noticed, and so are pages that come and go', () => {
  assert.deepEqual(said(timeline), [
    ['Start', [[], [], null, null]],
    ['Tidy the styles', [[], ['gone: Button “Book”'], null, null]],
    ['Say who we are', [[], [], ['new: Entire page'], ['new: Entire page']]],
    [
      'Reword the page',
      [
        [],
        [],
        ['changed: Text now reads “A family and five courts.”'],
        ['changed: Text now reads “A family and five courts.”']
      ]
    ],
    ['Clean up', [[], [], ['gone: Entire page'], ['gone: Entire page']]]
  ]);
});
test('circles on a phone are where the thing was', () => {
  const [box] = timeline.versions[1]!.looks[1]!.changes[0]!.boxes;
  assert.ok(box![0] < 60 && box![0] + box![2] < 390, JSON.stringify(box));
});
test('they are also right on pages that were not made for phones', async () => {
  const extra =
    '<button style="position:absolute;left:400px;top:900px;width:300px;height:120px;border:0;background:#c00">Book</button>';
  const web = createServer((q, r) => {
    r.writeHead(200, { 'content-type': 'text/html' }).end(
      `<!doctype html><title>Old</title><h1>Book a court</h1>${q.url === '/with' ? extra : ''}`
    );
  }).listen(0, '127.0.0.1');
  await once(web, 'listening');
  const [a, b] = (await Promise.all(
    ['', 'with'].map(p =>
      camera.shoot(`http://127.0.0.1:${(web.address() as AddressInfo).port}/${p}`, '2026-11-01', { screen: 'phone' })
    )
  )) as [Capture, Capture];
  web.close();
  const { width, regions } = comparePictures(a.png, b.png),
    button = b.page.items.find(i => i.name === 'Book')!;
  assert.equal(b.page.width, 390);
  for (const [i, n] of regions[0]!.box.entries())
    assert.ok(Math.abs(n / (width / 390) - button.box[i]!) <= 2, `${regions[0]!.box} ${button.box}`);
});
test('the album remembers missing pages too', async () => {
  const again = new Album(join(dir, 'shots'), views),
    blind = {
      shoot: () => {
        throw new Error('Nothing should be photographed again.');
      }
    } as unknown as Camera;
  assert.deepEqual(said(await again.fill(project, source, blind)), said(timeline));
});
test('versions are compared view by view', async () => {
  const [first, , third, , last] = timeline.versions.map(v => v.sha) as [string, string, string, string, string];
  assert.deepEqual(
    (await album.compare(first, last, 1))!.map(c => c.text),
    ['Button “Book”']
  );
  assert.deepEqual(await album.compare(first, last, 0), []);
  assert.equal(await album.compare(first, third, 2), null);
  assert.equal(await album.compare(first, last, 9), null);
});

async function visit(address: string) {
  const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' })),
    wrong: string[] = [];
  try {
    const at = await browser.newPage({ viewport: { width: 1280, height: 820 } });
    at.on('pageerror', e => {
      wrong.push(e.message);
    });
    at.on('response', r => {
      if (r.status() >= 400) wrong.push(`${r.status()} ${r.url()}`);
    });
    await at.goto(address);
    await at.locator('#film button').nth(4).waitFor();
    await at.locator('#film button').nth(1).click();
    assert.match(await at.locator('#unseen').innerText(), /No visible changes/);
    assert.equal(await at.locator('#also').innerText(), 'Also changed: Home on a phone');
    await at.locator('#also button').click();
    assert.equal(await at.locator('[data-screen=phone]').getAttribute('aria-pressed'), 'true');
    assert.match(await at.locator('#chg').innerText(), /Removed\s+Button “Book”/);
    const stage = (await at.locator('#stage').boundingBox())!;
    assert.ok(stage.height > stage.width * 2, JSON.stringify(stage));
    await at.locator('#pg').selectOption('/about.html');
    assert.match(await at.locator('#none').innerText(), /no screenshot of this page/);
    await at.locator('#film button').nth(3).click();
    assert.equal(await at.locator('#none').isVisible(), false);
    assert.match(await at.locator('#chg').innerText(), /A family and five courts/);
    await at.locator('[data-way=both]').click();
    await at.locator('#chg li').first().waitFor();
    assert.match(await at.locator('#chg').innerText(), /Text now reads/);
    // A page that is gone is missing next to the one that was there.
    await at.locator('#film button').nth(4).click();
    await at.locator('.half:last-child .none').waitFor();
    await at.locator('#chg li').first().waitFor();
    assert.match(await at.locator('#chg').innerText(), /Entire page/);
    await at.locator('[data-way=one]').click();
    assert.match(await at.locator('#none').innerText(), /exist in this version/);
    assert.deepEqual(wrong, []);
  } finally {
    await browser.close();
  }
}
test('every view can be looked at', () => visit(`http://localhost:${host.port}`));
test('and also on a shared page', async () => {
  const out = join(dir, 'out');
  assert.equal((await share(project, album, camera, out)).count, 7);
  await visit(`file:///${out.replaceAll('\\', '/').replace(/^\//, '')}/index.html`);
});
test('things are followed through all versions', () => {
  const things = album.things(1),
    find = (name: string) => things.find(t => t.name === name)!;
  assert.deepEqual(
    find('Book').seen.map(s => s[0]),
    [0]
  );
  assert.deepEqual(
    find('Book a court').seen.map(s => s[0]),
    [0, 1, 2, 3, 4]
  );
  const about = album.things(2).find(t => t.name === 'Two brothers and four courts.')!;
  assert.deepEqual(
    about.seen.map(s => [s[0], s[5]]),
    [
      [2, undefined],
      [3, 'A family and five courts.']
    ]
  );
});
