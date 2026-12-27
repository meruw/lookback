// Pages that open but have something wrong, next to pages that only look as if they had. A false
// alarm is worse than a problem that was missed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { PNG } from 'pngjs';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import type { Screen } from '../src/screens.ts';
import { mark, ownErrors, tell } from '../src/checkup.ts';
import type { Page } from '../src/diff.ts';
import type { Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Host } from '../src/server.ts';
import { Source } from '../src/source.ts';
import { Album, troubles } from '../src/timeline.ts';

const dir = mkdtempSync(join(tmpdir(), 'lb-')),
  work = join(dir, 'work');
/** All buttons do something, because that is another test. */
const page = (body: string, style = '', head = '<meta name="viewport" content="width=device-width">') =>
  `<!doctype html><html lang="en">${head}<title>Courts</title><style>body{font:18px Arial;margin:20px}${style}</style>${body}<script>for (const b of document.querySelectorAll("button")) b.onclick = () => { b.title = "Done" }</script>`;
/** A bright photograph, more or less. */
const photo = (() => {
  const p = new PNG({ width: 600, height: 200 });
  for (let i = 0; i < p.data.length; i += 4) {
    const v = 205 + (((i * 7919) >> 5) % 46);
    p.data.set([v, v - 6, v - 14, 255], i);
  }
  return PNG.sync.write(p);
})();
const pages: Record<string, string> = {
  fine: page(
    '<h1>Book a court</h1><p>Open until ten.</p><a href="#prices">Prices</a> <a href="/about">About</a><button>Book</button><h2 id="prices">Prices</h2><img src="/photo.png" alt="A court" width="300">'
  ),
  about: page('<h1>About</h1>'),
  broken: page(
    '<h1>Book a court</h1><img src="/gone.png" alt="A court" width="300" height="100"><p><a href="/nowhere">Our courts</a> <a href="#nothing">Prices</a></p><script src="/gone.js"></script><script>null.play</script><button style="width:44px;height:44px"></button>'
  ),
  pale: page(
    '<p id="a">Nobody can read this line.</p><p id="b">This one is fine to read.</p><h2 id="c">A quiet title</h2><p id="d">Half gone by now.</p><button disabled>Not yet</button>',
    '#a{color:#d0d0d0}#b{color:#767676}#c{color:#a8a8a8;font-size:40px}#d{opacity:.2}button{color:#ddd}'
  ),
  photo: page(
    '<div id="hero"><h1>White on white</h1></div><div id="dark"><h1>Dark on white</h1></div>',
    'div{width:600px;height:200px;background:url(/photo.png)}h1{margin:0;padding:60px}#hero{color:#fff}#dark{color:#222}'
  ),
  tricky: page(
    '<h1 class="g">Colors run through this</h1><p class="s">Seen thanks to a child: <b>yes</b></p><a href="#tab-2">Second tab</a><p class="u">Under a cover</p><div class="c"></div><div class="row"><button>One</button><button>Two</button></div><a href="#">Menu</a><p>Press <button style="all:unset;font-size:14px">ok</button> to go on.</p><section style="opacity:.2"><h2>Not your turn yet</h2><button>Wait</button></section><script>document.querySelector("a").addEventListener("click", e => e.preventDefault())</script>',
    '.g{background:linear-gradient(90deg,#f00,#00f);background-clip:text;-webkit-background-clip:text;color:transparent}.u{color:#eee;margin:0}.c{position:absolute;background:#fff;left:0;right:0;height:40px;margin-top:-30px}.row{overflow-x:auto;white-space:nowrap;width:300px;margin-top:40px}.row button{width:280px}'
  ),
  wide: page(
    '<h1>Prices</h1><table><tr><td><button style="width:700px">Book</button></td></tr></table><button style="width:16px;height:16px;padding:0">i</button>'
  ),
  stuck: page(
    '<h1>Prices</h1><p style="color:#ddd">Nobody can read this.</p><button style="position:absolute;left:100px;top:300px;width:80px">Book</button><div style="width:640px;height:50px;background:#eee"></div>',
    '',
    '<meta name="viewport" content="width=device-width, initial-scale=1">'
  ),
  hidden: page('<h1>Prices</h1><button style="width:700px">Book</button>', 'html,body{overflow-x:hidden}'),
  heavy: page('<h1>Prices</h1><img src="/heavy.png" alt="A court" width="300">'),
  desktop: page('<h1>Prices</h1><p style="color:#ddd">Pale</p>', '', ''),
  // Things that work for people, although they look broken from outside.
  router: page(
    '<h1>Shop</h1><a href="/cart">Cart</a><a href="#:~:text=Shop">Quote</a><script>addEventListener("popstate", () => {}); document.addEventListener("click", e => { if (e.target.href) { e.preventDefault(); history.pushState({}, "", e.target.href); } })</script>'
  ),
  worker: page(
    '<h1>Shop</h1><script>navigator.serviceWorker?.register("/sw.js").then(r => { r.addEventListener("updatefound", () => {}); document.title = r.scope.length; })</script>'
  ),
  followed: page(
    '<h1>Shop</h1><script src="https://cloud.umami.is/script.js"></script><script>umami.track("visit")</script><script src="/_vercel/insights/script.js"></script>'
  ),
  clipped: page(
    '<h1>Shop</h1><div style="width:300px;height:80px;overflow:hidden;background:#123"><p style="margin:100px 0 0;color:#fff">Only on hover</p></div><nav style="max-height:0;overflow:hidden"><p style="color:#fff">A closed menu</p></nav><div style="width:300px;overflow:hidden;display:flex"><p style="flex:0 0 300px">First slide</p><p style="flex:0 0 300px;color:#fff">Second slide</p></div>'
  ),
  sends: page(
    '<h1>Shop</h1><form><input type="submit"></form><img src="/gone.png" alt="A court" width="300" onerror="this.onerror = null; this.src = \'/photo.png\'">'
  ),
  backs: page('<h1>Shop</h1><div class="hero"></div>', '.hero{height:200px;background:#123 url(/gone.png)}'),
  data: page('<h1>Prices</h1><script>fetch("https://api.example.com/prices").then(r => r.json())</script>')
};
let server: Server, camera: Camera, repo: Repo, host: Host, album: Album;
const heavy = Buffer.concat([photo, Buffer.alloc(2_000_000)]);

before(async () => {
  server = createServer((q, r) => {
    const name = q.url!.slice(1),
      png = name === 'photo.png' ? photo : name === 'heavy.png' ? heavy : null,
      text = pages[name];
    if (png) return r.writeHead(200, { 'content-type': 'image/png' }).end(png);
    return text ? r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(text) : r.writeHead(404).end();
  });
  await new Promise<void>(done => {
    server.listen(0, '127.0.0.1', done);
  });
  camera = await Camera.open();
});
after(async () => {
  host?.close();
  await camera?.close();
  server?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

async function wrong(name: string, screen: Screen = 'computer'): Promise<string[]> {
  const { page } = await camera.shoot(
    `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}`,
    '2026-11-01T10:00:00Z',
    { screen }
  );
  return page.problems.map(p => tell(p, page)).sort();
}

test('a page that is fine has no problems', async () => {
  assert.deepEqual(await wrong('fine'), []);
  assert.deepEqual(await wrong('fine', 'phone'), []);
});
test('what does not work is found', async () => {
  const found = await wrong('broken');
  assert.deepEqual(
    found.map(f => f.replace(/error: .*/, 'error')),
    [
      'A button at the top left has no name, so people who listen to the page cannot know what it does',
      'A file of the app is missing: gone.js',
      'A picture does not load: “A court” (gone.png)',
      'Link “Our courts” leads to a page that does not exist: /nowhere',
      'Link “Prices” leads to a part of the page that does not exist: #nothing',
      'The page reports an error'
    ]
  );
  // Asking whether a page is there is not the app asking for data.
  assert.equal(
    (await camera.shoot(`http://127.0.0.1:${(server.address() as AddressInfo).port}/broken`, '2026-11-01T10:00:00Z'))
      .page.missing,
    0
  );
});
test('words are measured against what is behind them', async () => {
  assert.deepEqual(
    await wrong('pale'),
    ['“Nobody can read this line.”', '“Half gone by now.”']
      .map(t => `Text ${t} is hard to read: its color is too close to the background`)
      .sort()
  );
  assert.deepEqual(await wrong('photo'), [
    'Title “White on white” is hard to read: its color is too close to the background'
  ]);
});
test('what only looks like a problem is left alone', async () => {
  assert.deepEqual(await wrong('tricky'), []);
  assert.deepEqual(await wrong('data'), []);
});
test('what works for people is no problem', async () => {
  for (const name of ['router', 'worker', 'followed', 'clipped', 'sends'])
    assert.deepEqual(await wrong(name), [], name);
  assert.deepEqual(await wrong('backs'), ['A picture does not load: gone.png']);
});
test('an error is the same one in every version, and says nothing about this computer', () => {
  const facts = {
      missing: new Map(),
      sizes: new Map(),
      phone: false,
      blocked: false,
      errors: ['Failed to fetch dynamically imported module: http://v0123.localhost:4173/assets/shop-Ab12Cd34.js']
    },
    [note] = ownErrors(facts, 'http://v0123.localhost:4173');
  assert.equal(note, 'Failed to fetch dynamically imported module: /assets/shop-Ab12Cd34.js');
  assert.equal(mark({ kind: 'error', note }), mark({ kind: 'error', note: note.replace('Ab12Cd34', 'Zz98Yy76') }));
  assert.notEqual(mark({ kind: 'file', note: 'main-page.css' }), mark({ kind: 'file', note: 'next-page.css' }));
});
test('a page that sticks out is measured where the picture shows it', async () => {
  const { page: seen } = await camera.shoot(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/stuck`,
      '2026-11-01T10:00:00Z',
      { screen: 'phone' }
    ),
    box = seen.items.find(i => i.name === 'Book')!.box;
  assert.deepEqual([seen.width, box[0], box[2]], [390, 100, 80]);
  assert.deepEqual(seen.problems.map(p => p.kind).sort(), ['hard', 'wide']);
});
test('phones have problems of their own', async () => {
  assert.deepEqual(await wrong('wide'), []);
  assert.deepEqual(await wrong('wide', 'phone'), [
    'Button “i” is too small for a finger',
    'The page is wider than the screen, so it does not fit. Button “Book” sticks out the most'
  ]);
  assert.deepEqual(await wrong('hidden', 'phone'), ['Button “Book” is cut off at the edge of the screen']);
  assert.deepEqual(await wrong('heavy', 'phone'), ['Picture “A court” weighs 2.1 MB, which takes long on a phone']);
  assert.deepEqual(await wrong('desktop', 'phone'), ['This page was not made for phones, so everything is tiny there']);
});

test('a page that GitHub makes, or that lives in another project, is not missing', async () => {
  const at = join(dir, 'pages'),
    run = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-C',
          at,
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
      ).trim(),
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', at]);
  writeFileSync(
    join(at, 'index.html'),
    page('<h1>Dana</h1><a href="/rules.html">Rules</a> <a href="/about">About</a> <a href="/lost">Lost</a>')
  );
  writeFileSync(join(at, 'rules.md'), '# Rules');
  run('add', '--all');
  run('commit', '--quiet', '--message', 'Start');
  // The published website is played by the server of these tests. It has "about", but not "lost".
  const project: Project = {
    repo: 'test/site',
    branch: 'main',
    folder: '',
    base: '/',
    writable: false,
    hidden: false,
    url: address,
    live: null,
    commits: [{ sha: run('rev-parse', 'HEAD'), date: '2026-11-01T12:00:00Z', message: 'Start', author: 'Test' }],
    links: new Map()
  };
  const copy = await Repo.open(at, join(dir, 'pages.git')),
    source = new Source(project, copy, ['/'], new Builder(copy, dir)),
    site = new Album(join(dir, 'pages-shots')),
    local = await serve(project, source, site);
  try {
    await site.fill(project, source, camera);
  } finally {
    local.close();
  }
  assert.deepEqual(
    site.checkup().map(t => t.text),
    ['Link “Lost” leads to a page that does not exist: /lost']
  );
  // Another website is not asked, however the path is written.
  assert.equal(
    await source.elsewhere(project.commits[0]!.sha, `/.//localhost:${(server.address() as AddressInfo).port}/about`),
    false
  );
  // With redirects, only the host knows which addresses exist.
  writeFileSync(join(at, '_redirects'), '/lost /about');
  run('add', '--all');
  run('commit', '--quiet', '--message', 'Redirect');
  await copy.fetch();
  assert.equal(await source.elsewhere(run('rev-parse', 'HEAD'), '/lost'), true);
});
test('a problem is followed from the commit where it began to the one that ended it', async () => {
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
  const home = (title: string, color = '#222') =>
      page(`<h1>${title}</h1><a href="about.html">About</a><p style="color:${color}">Open until ten.</p>`),
    steps: [string, Record<string, string | null>][] = [
      ['Start', { 'index.html': home('Book a court'), 'about.html': pages.about! }],
      ['Softer colors', { 'index.html': home('Book a court', '#ccc') }],
      // Nobody sees this on the home page.
      ['Clean up', { 'about.html': null }],
      ['New title', { 'index.html': home('Book a court today', '#ccc') }],
      ['Darker again', { 'index.html': home('Book a court today') }]
    ];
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
  const project: Project = {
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
  repo = await Repo.open(work, join(dir, 'repo.git'));
  album = new Album(join(dir, 'shots'));
  const source = new Source(project, repo, ['/'], new Builder(repo, dir));
  host = await serve(project, source, album);
  const { versions } = await album.fill(project, source, camera);
  // One pale line is too little to be a version of its own, but it is not too little to be told.
  assert.deepEqual(
    versions.map(v => [v.title, v.unseen]),
    [
      ['Start', ['Softer colors', 'Clean up']],
      ['New title', ['Darker again']]
    ]
  );
  const found = album
    .checkup()
    .map(t => [t.text.split(':')[0], t.began.title, t.since, t.ended?.title, t.until, t.boxes.length]);
  assert.deepEqual(found, [
    ['Text “Open until ten.” is hard to read', 'Softer colors', 0, 'Darker again', 1, 2],
    ['Link “About” leads to a page that does not exist', 'Clean up', 0, undefined, null, 2]
  ]);
  // The version on screen is older than the pale line, so the picture has to be of the commit itself.
  const [pale] = album.checkup(),
    shown = pale!.boxes.map(b => b[2]);
  assert.deepEqual(
    shown.map(s => commits.find(c => c.sha === s)!.message),
    ['Clean up', 'New title']
  );
  assert.ok(!(await album.picture(shown[0]!)).equals(await album.picture(versions[0]!.sha)));
  assert.deepEqual(
    await fetch(`http://localhost:${host.port}/api/checkup?view=0`).then(r => r.json()),
    JSON.parse(JSON.stringify(album.checkup()))
  );
});

test('a page that stays too wide has one problem, whatever sticks out', () => {
  const thing = (name: string) => ({
      kind: 'button' as const,
      name,
      box: [0, 0, 600, 40] as [number, number, number, number],
      size: 16,
      color: '',
      back: '',
      key: '',
      covered: false
    }),
    wide = (name: string): Page => ({
      items: [thing('Start'), thing(name)],
      back: '',
      font: '',
      width: 390,
      height: 800,
      fold: 844,
      tall: 844,
      errors: 0,
      missing: 0,
      problems: [{ kind: 'wide', item: 1 }]
    });
  const trail = [wide('Book'), wide('Something else entirely')].map((page, version) => ({
    version,
    page,
    from: { sha: String(version), date: `2026-11-0${version + 1}T12:00:00Z`, title: `Version ${version}` }
  }));
  assert.deepEqual(
    troubles(trail).map(t => [t.began.title, t.until, t.text]),
    [
      [
        'Version 0',
        null,
        'The page is wider than the screen, so it does not fit. Button “Something else entirely” sticks out the most'
      ]
    ]
  );
});
